import {
  ConditionalCheckFailedException,
  TransactionCanceledException,
} from '@aws-sdk/client-dynamodb';
import { PutCommand, TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import type { AthleteGoal } from '../domain/athlete-goal.js';
import { AthleteGoalEntity } from '../entities/athlete-goal.js';
import { PublicTokenStateEntity } from '../entities/public-token-state.js';
import { dynamoClient } from '../lib/dynamodb.js';
import { ConflictError } from '../lib/errors.js';
import type { UpsertAthleteGoalInput } from '../ports/athlete-goal-repository.js';
import type {
  PublicTokenKind,
  PublicTokenState,
  PublicTokenStateRepository,
  TokenRevocationCheck,
} from '../ports/public-token-state-repository.js';

export function buildJtiStateKey(tokenKind: PublicTokenKind, jti: string): string {
  return `${tokenKind}#${jti}`;
}

export function buildRevokedBeforeStateKey(tokenKind: PublicTokenKind, athleteId: string): string {
  return `REVOKED_BEFORE#${tokenKind}#${athleteId}`;
}

function isConditionalFailure(error: unknown): boolean {
  if (error instanceof ConditionalCheckFailedException) return true;
  if ((error as { name?: string })?.name === 'ConditionalCheckFailedException') return true;
  if (error instanceof TransactionCanceledException) return true;
  if ((error as { name?: string })?.name === 'TransactionCanceledException') return true;
  return false;
}

function normalizeGoalFromItem(
  goal: UpsertAthleteGoalInput,
  item: Record<string, unknown>,
): AthleteGoal {
  const nowIso = new Date().toISOString();
  return {
    ...goal,
    createdAt: (item.createdAt as string | undefined) ?? nowIso,
    updatedAt: (item.updatedAt as string | undefined) ?? nowIso,
  };
}

export class PublicTokenStateDynamoRepository implements PublicTokenStateRepository {
  async getTokenState(
    organizationId: string,
    tokenKind: PublicTokenKind,
    jti: string,
    athleteId?: string,
  ): Promise<TokenRevocationCheck> {
    const jtiPromise = PublicTokenStateEntity.get({
      organizationId,
      stateKey: buildJtiStateKey(tokenKind, jti),
    }).go();

    const athletePromise = athleteId
      ? PublicTokenStateEntity.get({
          organizationId,
          stateKey: buildRevokedBeforeStateKey(tokenKind, athleteId),
        }).go()
      : Promise.resolve({ data: null });

    const [jtiRes, athleteRes] = await Promise.all([jtiPromise, athletePromise]);
    const jtiState = (jtiRes.data as unknown as PublicTokenState | null) ?? null;
    const athleteState = (athleteRes.data as unknown as PublicTokenState | null) ?? null;

    return {
      jtiState,
      revokedBefore:
        typeof athleteState?.revokedBefore === 'number' ? athleteState.revokedBefore : null,
    };
  }

  async consumeOnce(params: {
    organizationId: string;
    tokenKind: PublicTokenKind;
    jti: string;
    athleteId: string;
    ttl: number;
  }): Promise<void> {
    const putParams = PublicTokenStateEntity.put({
      organizationId: params.organizationId,
      stateKey: buildJtiStateKey(params.tokenKind, params.jti),
      tokenKind: params.tokenKind,
      status: 'consumed',
      athleteId: params.athleteId,
      ttl: params.ttl,
    }).params() as { TableName: string; Item: Record<string, unknown> };

    try {
      await dynamoClient.send(
        new PutCommand({
          TableName: putParams.TableName,
          Item: putParams.Item,
          ConditionExpression: 'attribute_not_exists(pk)',
        }),
      );
    } catch (error) {
      if (isConditionalFailure(error)) {
        throw new ConflictError('Token has already been used or revoked', 'TOKEN_ALREADY_USED');
      }
      throw error;
    }
  }

  async revokeJti(params: {
    organizationId: string;
    tokenKind: PublicTokenKind;
    jti: string;
    athleteId?: string;
    ttl: number;
  }): Promise<void> {
    await PublicTokenStateEntity.put({
      organizationId: params.organizationId,
      stateKey: buildJtiStateKey(params.tokenKind, params.jti),
      tokenKind: params.tokenKind,
      status: 'revoked',
      ...(params.athleteId ? { athleteId: params.athleteId } : {}),
      ttl: params.ttl,
    }).go();
  }

  async revokeAthleteTokens(params: {
    organizationId: string;
    tokenKind: PublicTokenKind;
    athleteId: string;
    revokedBefore: number;
    ttl: number;
  }): Promise<void> {
    await PublicTokenStateEntity.put({
      organizationId: params.organizationId,
      stateKey: buildRevokedBeforeStateKey(params.tokenKind, params.athleteId),
      tokenKind: params.tokenKind,
      status: 'revoked',
      athleteId: params.athleteId,
      revokedBefore: params.revokedBefore,
      ttl: params.ttl,
    }).go();
  }

  async consumeGoalTokenAndSave(params: {
    organizationId: string;
    jti: string;
    athleteId: string;
    ttl: number;
    goal: UpsertAthleteGoalInput;
  }): Promise<AthleteGoal> {
    const tokenPutParams = PublicTokenStateEntity.put({
      organizationId: params.organizationId,
      stateKey: buildJtiStateKey('goal_intake', params.jti),
      tokenKind: 'goal_intake',
      status: 'consumed',
      athleteId: params.athleteId,
      ttl: params.ttl,
    }).params() as { TableName: string; Item: Record<string, unknown> };

    const { goal } = params;
    const goalPutParams = AthleteGoalEntity.put({
      organizationId: goal.organizationId,
      seasonYear: goal.seasonYear,
      athleteId: goal.athleteId,
      teamId: goal.teamId,
      primaryFocus: goal.primaryFocus,
      categoryTier: goal.categoryTier,
      committedDaysPerWeek: goal.committedDaysPerWeek,
      committedHoursPerWeek: goal.committedHoursPerWeek,
      riderStatement: goal.riderStatement,
      status: goal.status,
      submittedBy: goal.submittedBy,
      ...(goal.targetEventName ? { targetEventName: goal.targetEventName } : {}),
      ...(goal.targetEventDate ? { targetEventDate: goal.targetEventDate } : {}),
      ...(goal.skillGoal ? { skillGoal: goal.skillGoal } : {}),
      ...(goal.coachNotes ? { coachNotes: goal.coachNotes } : {}),
      ...(goal.targetWeeklyHours !== null && { targetWeeklyHours: goal.targetWeeklyHours }),
      ...(goal.targetWeeklyMiles !== null && { targetWeeklyMiles: goal.targetWeeklyMiles }),
      ...(goal.targetWeeklyElevationFeet !== null && {
        targetWeeklyElevationFeet: goal.targetWeeklyElevationFeet,
      }),
      ...(goal.targetPeakCtl !== null && { targetPeakCtl: goal.targetPeakCtl }),
      ...(goal.baseline !== null && { baseline: goal.baseline }),
    }).params() as { TableName: string; Item: Record<string, unknown> };

    try {
      await dynamoClient.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: tokenPutParams.TableName,
                Item: tokenPutParams.Item,
                ConditionExpression: 'attribute_not_exists(pk)',
              },
            },
            {
              Put: {
                TableName: goalPutParams.TableName,
                Item: goalPutParams.Item,
              },
            },
          ],
        }),
      );
    } catch (error) {
      if (isConditionalFailure(error)) {
        throw new ConflictError('Token has already been used or revoked', 'TOKEN_ALREADY_USED');
      }
      throw error;
    }

    return normalizeGoalFromItem(goal, goalPutParams.Item);
  }
}

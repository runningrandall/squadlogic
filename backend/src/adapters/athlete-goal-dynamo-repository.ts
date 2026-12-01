import type { AthleteGoal } from '../domain/athlete-goal.js';
import type { ListOptions, ListResult } from '../domain/pagination.js';
import { AthleteGoalEntity } from '../entities/athlete-goal.js';
import type {
  AthleteGoalRepository,
  UpsertAthleteGoalInput,
} from '../ports/athlete-goal-repository.js';

function normalizeGoal(raw: Record<string, unknown>): AthleteGoal {
  return {
    ...(raw as unknown as AthleteGoal),
    targetEventName: (raw.targetEventName as string | undefined) ?? null,
    targetEventDate: (raw.targetEventDate as string | undefined) ?? null,
    skillGoal: (raw.skillGoal as string | undefined) ?? null,
    coachNotes: (raw.coachNotes as string | undefined) ?? null,
    targetWeeklyHours: (raw.targetWeeklyHours as number | undefined) ?? null,
    targetWeeklyMiles: (raw.targetWeeklyMiles as number | undefined) ?? null,
    targetWeeklyElevationFeet: (raw.targetWeeklyElevationFeet as number | undefined) ?? null,
    targetPeakCtl: (raw.targetPeakCtl as number | undefined) ?? null,
    baseline: (raw.baseline as AthleteGoal['baseline'] | undefined) ?? null,
  };
}

export class AthleteGoalDynamoRepository implements AthleteGoalRepository {
  async upsert(goal: UpsertAthleteGoalInput): Promise<AthleteGoal> {
    const result = await AthleteGoalEntity.put({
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
    }).go();

    return normalizeGoal(result.data as unknown as Record<string, unknown>);
  }

  async getByAthleteAndSeason(
    organizationId: string,
    seasonYear: number,
    athleteId: string,
  ): Promise<AthleteGoal | null> {
    const result = await AthleteGoalEntity.get({
      organizationId,
      seasonYear,
      athleteId,
    }).go();
    return result.data ? normalizeGoal(result.data as unknown as Record<string, unknown>) : null;
  }

  async listBySeason(
    organizationId: string,
    seasonYear: number,
    options?: ListOptions,
  ): Promise<ListResult<AthleteGoal>> {
    const result = await AthleteGoalEntity.query
      .primary({ organizationId, seasonYear })
      .go({
        limit: options?.limit ?? 200,
        ...(options?.cursor && { cursor: options.cursor }),
      });

    return {
      items: result.data.map((d) => normalizeGoal(d as unknown as Record<string, unknown>)),
      cursor: result.cursor ?? undefined,
    };
  }

  async listByAthlete(
    organizationId: string,
    athleteId: string,
    options?: ListOptions,
  ): Promise<ListResult<AthleteGoal>> {
    const result = await AthleteGoalEntity.query
      .byAthlete({ organizationId, athleteId })
      .go({
        limit: options?.limit ?? 25,
        ...(options?.cursor && { cursor: options.cursor }),
      });

    return {
      items: result.data.map((d) => normalizeGoal(d as unknown as Record<string, unknown>)),
      cursor: result.cursor ?? undefined,
    };
  }

  async delete(organizationId: string, seasonYear: number, athleteId: string): Promise<void> {
    await AthleteGoalEntity.delete({
      organizationId,
      seasonYear,
      athleteId,
    }).go();
  }
}

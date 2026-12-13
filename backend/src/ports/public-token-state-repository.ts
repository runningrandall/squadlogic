import type { AthleteGoal } from '../domain/athlete-goal.js';
import type { UpsertAthleteGoalInput } from './athlete-goal-repository.js';

export type PublicTokenKind = 'strava_connect' | 'goal_intake';
export type PublicTokenStatus = 'consumed' | 'revoked';

export interface PublicTokenState {
  organizationId: string;
  stateKey: string;
  tokenKind: PublicTokenKind;
  status: PublicTokenStatus;
  athleteId?: string;
  revokedBefore?: number;
  ttl: number;
  createdAt: string;
  updatedAt: string;
}

export interface TokenRevocationCheck {
  jtiState: PublicTokenState | null;
  revokedBefore: number | null;
}

export interface PublicTokenStateRepository {
  getTokenState(
    organizationId: string,
    tokenKind: PublicTokenKind,
    jti: string,
    athleteId?: string,
  ): Promise<TokenRevocationCheck>;
  consumeOnce(params: {
    organizationId: string;
    tokenKind: PublicTokenKind;
    jti: string;
    athleteId: string;
    ttl: number;
  }): Promise<void>;
  revokeJti(params: {
    organizationId: string;
    tokenKind: PublicTokenKind;
    jti: string;
    athleteId?: string;
    ttl: number;
  }): Promise<void>;
  revokeAthleteTokens(params: {
    organizationId: string;
    tokenKind: PublicTokenKind;
    athleteId: string;
    revokedBefore: number;
    ttl: number;
  }): Promise<void>;
  consumeGoalTokenAndSave(params: {
    organizationId: string;
    jti: string;
    athleteId: string;
    ttl: number;
    goal: UpsertAthleteGoalInput;
  }): Promise<AthleteGoal>;
}

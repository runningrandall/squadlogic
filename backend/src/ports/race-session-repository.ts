import type { RaceSessionData } from '../domain/race-event.js';

export type { RaceSessionData } from '../domain/race-event.js';
export { LEGACY_ORG_RACE_SESSION_TEAM_ID } from '../domain/race-event.js';

export interface RaceSessionRepository {
  set(
    organizationId: string,
    teamId: string,
    eventId: string,
    data: RaceSessionData,
  ): Promise<void>;
  get(
    organizationId: string,
    teamId: string,
    eventId: string,
  ): Promise<RaceSessionData | null>;
}

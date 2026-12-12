import type { RaceSessionData } from '../domain/race-event.js';

export type { RaceSessionData } from '../domain/race-event.js';

export interface RaceSessionRepository {
  set(organizationId: string, eventId: string, data: RaceSessionData): Promise<void>;
  get(organizationId: string, eventId: string): Promise<RaceSessionData | null>;
}

import type { RaceSessionData } from '../domain/race-event.js';
import { RaceSessionEntity } from '../entities/race-session.js';
import type { RaceSessionRepository } from '../ports/race-session-repository.js';

const TTL_SECONDS = 60 * 60 * 2; // 2 hours

export class RaceSessionDynamoRepository implements RaceSessionRepository {
  async set(
    organizationId: string,
    teamId: string,
    eventId: string,
    data: RaceSessionData,
  ): Promise<void> {
    const ttl = Math.floor(Date.now() / 1000) + TTL_SECONDS;
    await RaceSessionEntity.put({
      organizationId,
      teamId,
      eventId,
      data: JSON.stringify(data),
      ttl,
    }).go();
  }

  async get(
    organizationId: string,
    teamId: string,
    eventId: string,
  ): Promise<RaceSessionData | null> {
    const result = await RaceSessionEntity.get({
      organizationId,
      teamId,
      eventId,
    }).go();

    if (!result.data) return null;
    if (result.data.ttl <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return JSON.parse(result.data.data) as RaceSessionData;
  }
}

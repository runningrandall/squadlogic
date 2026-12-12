import type { ListOptions, ListResult } from '../domain/pagination.js';
import type { RaceResult } from '../domain/race-result.js';
import { RaceResultEntity } from '../entities/race-result.js';
import type {
  RaceResultRepository,
  UpsertRaceResultRecord,
} from '../ports/race-result-repository.js';

export class RaceResultDynamoRepository implements RaceResultRepository {
  async upsert(record: UpsertRaceResultRecord): Promise<RaceResult> {
    const result = await RaceResultEntity.put({
      organizationId: record.organizationId,
      teamId: record.teamId,
      raceId: record.raceId,
      raceName: record.raceName,
      raceDate: record.raceDate,
      seasonYear: record.seasonYear,
      seriesStage: record.seriesStage,
      athleteId: record.athleteId,
      athleteName: record.athleteName,
      category: record.category,
      status: record.status,
      teamPoints: record.teamPoints,
      lapSplitsSeconds: record.lapSplitsSeconds,
      source: record.source,
      ...(record.finishPlace !== undefined && { finishPlace: record.finishPlace }),
      ...(record.categorySize !== undefined && { categorySize: record.categorySize }),
      ...(record.callUpPosition !== undefined && { callUpPosition: record.callUpPosition }),
      ...(record.totalTimeSeconds !== undefined && {
        totalTimeSeconds: record.totalTimeSeconds,
      }),
      ...(record.clientMutationId !== undefined && {
        clientMutationId: record.clientMutationId,
      }),
      ...(record.notes !== undefined && { notes: record.notes }),
    }).go();

    return result.data as unknown as RaceResult;
  }

  async getByRaceAndAthlete(
    organizationId: string,
    raceId: string,
    athleteId: string,
  ): Promise<RaceResult | null> {
    const result = await RaceResultEntity.get({
      organizationId,
      raceId,
      athleteId,
    }).go();
    return (result.data as unknown as RaceResult) ?? null;
  }

  async listByRace(
    organizationId: string,
    raceId: string,
    options?: ListOptions,
  ): Promise<ListResult<RaceResult>> {
    const result = await RaceResultEntity.query
      .primary({ organizationId, raceId })
      .go({
        limit: options?.limit ?? 200,
        ...(options?.cursor && { cursor: options.cursor }),
      });

    return {
      items: result.data as unknown as RaceResult[],
      cursor: result.cursor ?? undefined,
    };
  }

  async listByTeam(
    organizationId: string,
    teamId: string,
    options?: ListOptions,
  ): Promise<ListResult<RaceResult>> {
    const result = await RaceResultEntity.query
      .byTeam({ organizationId, teamId })
      .go({
        limit: options?.limit ?? 200,
        ...(options?.cursor && { cursor: options.cursor }),
      });

    return {
      items: result.data as unknown as RaceResult[],
      cursor: result.cursor ?? undefined,
    };
  }

  async listByAthlete(
    organizationId: string,
    athleteId: string,
    options?: ListOptions,
  ): Promise<ListResult<RaceResult>> {
    const result = await RaceResultEntity.query
      .byAthlete({ organizationId, athleteId })
      .go({
        limit: options?.limit ?? 200,
        ...(options?.cursor && { cursor: options.cursor }),
      });

    return {
      items: result.data as unknown as RaceResult[],
      cursor: result.cursor ?? undefined,
    };
  }

  async delete(organizationId: string, raceId: string, athleteId: string): Promise<void> {
    await RaceResultEntity.delete({ organizationId, raceId, athleteId }).go();
  }
}

import type { ObligationRecord, UpsertObligationDto } from '../domain/obligation.js';
import type { ListOptions, ListResult } from '../domain/pagination.js';
import { ObligationEntity } from '../entities/obligation.js';
import type { ObligationRepository } from '../ports/obligation-repository.js';

export class ObligationDynamoRepository implements ObligationRepository {
  async upsert(
    organizationId: string,
    seasonYear: number,
    athleteId: string,
    data: UpsertObligationDto,
  ): Promise<ObligationRecord> {
    const result = await ObligationEntity.put({
      organizationId,
      seasonYear,
      athleteId,
      teamId: data.teamId ?? '',
      pitzoneVerified: data.pitzoneVerified,
      trailWorkHours: data.trailWorkHours,
      teamShiftsCompleted: data.teamShiftsCompleted,
      leagueShiftsCompleted: data.leagueShiftsCompleted,
      ...(data.notes !== undefined && { notes: data.notes }),
    }).go();

    return result.data as unknown as ObligationRecord;
  }

  async getByAthleteAndSeason(
    organizationId: string,
    seasonYear: number,
    athleteId: string,
  ): Promise<ObligationRecord | null> {
    const result = await ObligationEntity.get({
      organizationId,
      seasonYear,
      athleteId,
    }).go();

    return (result.data as unknown as ObligationRecord) ?? null;
  }

  async listBySeason(
    organizationId: string,
    seasonYear: number,
    options?: ListOptions,
  ): Promise<ListResult<ObligationRecord>> {
    const result = await ObligationEntity.query
      .primary({ organizationId, seasonYear })
      .go({
        limit: options?.limit ?? 100,
        ...(options?.cursor && { cursor: options.cursor }),
      });

    return {
      items: result.data as unknown as ObligationRecord[],
      cursor: result.cursor ?? undefined,
    };
  }

  async delete(
    organizationId: string,
    seasonYear: number,
    athleteId: string,
  ): Promise<void> {
    await ObligationEntity.delete({
      organizationId,
      seasonYear,
      athleteId,
    }).go();
  }
}

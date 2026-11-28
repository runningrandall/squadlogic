import type { ObligationRecord, UpsertObligationDto } from '../domain/obligation.js';
import type { ListOptions, ListResult } from '../domain/pagination.js';

export interface ObligationRepository {
  upsert(
    organizationId: string,
    seasonYear: number,
    athleteId: string,
    data: UpsertObligationDto,
  ): Promise<ObligationRecord>;
  getByAthleteAndSeason(
    organizationId: string,
    seasonYear: number,
    athleteId: string,
  ): Promise<ObligationRecord | null>;
  listBySeason(
    organizationId: string,
    seasonYear: number,
    options?: ListOptions,
  ): Promise<ListResult<ObligationRecord>>;
  delete(organizationId: string, seasonYear: number, athleteId: string): Promise<void>;
}

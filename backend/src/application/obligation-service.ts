import {
  withRaceEligible,
  type LogTrailHoursDto,
  type Obligation,
  type UpsertObligationDto,
} from '../domain/obligation.js';
import type { ListOptions, ListResult } from '../domain/pagination.js';
import { NotFoundError } from '../lib/errors.js';
import type { EventPublisher } from '../ports/event-publisher.js';
import type { ObligationRepository } from '../ports/obligation-repository.js';

export class ObligationService {
  constructor(
    private readonly repository: ObligationRepository,
    private readonly eventPublisher: EventPublisher,
  ) {}

  async upsertObligation(
    organizationId: string,
    seasonYear: number,
    athleteId: string,
    dto: UpsertObligationDto,
  ): Promise<Obligation> {
    const record = await this.repository.upsert(organizationId, seasonYear, athleteId, dto);
    const obligation = withRaceEligible(record);

    await this.eventPublisher.publish('ObligationUpdated', {
      organizationId,
      seasonYear,
      athleteId,
      raceEligible: obligation.raceEligible,
    });

    return obligation;
  }

  async getObligation(
    organizationId: string,
    seasonYear: number,
    athleteId: string,
  ): Promise<Obligation> {
    const record = await this.repository.getByAthleteAndSeason(
      organizationId,
      seasonYear,
      athleteId,
    );
    if (!record) {
      throw new NotFoundError(`Obligation for athlete ${athleteId} (${seasonYear}) not found`);
    }

    return withRaceEligible(record);
  }

  async listBySeason(
    organizationId: string,
    seasonYear: number,
    options?: ListOptions,
  ): Promise<ListResult<Obligation>> {
    const result = await this.repository.listBySeason(organizationId, seasonYear, options);
    return {
      items: result.items.map(withRaceEligible),
      cursor: result.cursor,
    };
  }

  async logTrailHours(
    organizationId: string,
    seasonYear: number,
    athleteId: string,
    dto: LogTrailHoursDto,
  ): Promise<Obligation> {
    const existing = await this.repository.getByAthleteAndSeason(
      organizationId,
      seasonYear,
      athleteId,
    );

    const nextNotes = dto.note
      ? [existing?.notes, dto.note].filter(Boolean).join('\n')
      : existing?.notes ?? undefined;

    return this.upsertObligation(organizationId, seasonYear, athleteId, {
      teamId: existing?.teamId ?? '',
      pitzoneVerified: existing?.pitzoneVerified ?? false,
      trailWorkHours: (existing?.trailWorkHours ?? 0) + dto.hours,
      teamShiftsCompleted: existing?.teamShiftsCompleted ?? 0,
      leagueShiftsCompleted: existing?.leagueShiftsCompleted ?? 0,
      notes: nextNotes,
    });
  }

  async deleteObligation(
    organizationId: string,
    seasonYear: number,
    athleteId: string,
  ): Promise<void> {
    const existing = await this.repository.getByAthleteAndSeason(
      organizationId,
      seasonYear,
      athleteId,
    );
    if (!existing) {
      throw new NotFoundError(`Obligation for athlete ${athleteId} (${seasonYear}) not found`);
    }

    await this.repository.delete(organizationId, seasonYear, athleteId);
  }
}

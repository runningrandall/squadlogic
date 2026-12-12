import {
  ORG_DEFAULT_TEAM_ID,
  toObligationThresholds,
} from '../domain/league-ruleset.js';
import {
  DEFAULT_OBLIGATION_THRESHOLDS,
  withRaceEligible,
  type LogTrailHoursDto,
  type Obligation,
  type ObligationThresholds,
  type UpsertObligationDto,
} from '../domain/obligation.js';
import type { ListOptions, ListResult } from '../domain/pagination.js';
import { NotFoundError } from '../lib/errors.js';
import type { EventPublisher } from '../ports/event-publisher.js';
import type { LeagueRulesetRepository } from '../ports/league-ruleset-repository.js';
import type { ObligationRepository } from '../ports/obligation-repository.js';

export class ObligationService {
  constructor(
    private readonly repository: ObligationRepository,
    private readonly eventPublisher: EventPublisher,
    private readonly rulesetRepo?: LeagueRulesetRepository,
  ) {}

  private async resolveThresholds(
    organizationId: string,
    teamId?: string,
  ): Promise<ObligationThresholds> {
    if (!this.rulesetRepo) {
      return DEFAULT_OBLIGATION_THRESHOLDS;
    }

    if (teamId && teamId !== ORG_DEFAULT_TEAM_ID) {
      const teamRuleset = await this.rulesetRepo.get(organizationId, teamId);
      if (teamRuleset) {
        return toObligationThresholds(teamRuleset);
      }
    }

    const orgRuleset = await this.rulesetRepo.get(organizationId, ORG_DEFAULT_TEAM_ID);
    if (orgRuleset) {
      return toObligationThresholds(orgRuleset);
    }

    return DEFAULT_OBLIGATION_THRESHOLDS;
  }

  async upsertObligation(
    organizationId: string,
    seasonYear: number,
    athleteId: string,
    dto: UpsertObligationDto,
  ): Promise<Obligation> {
    const record = await this.repository.upsert(organizationId, seasonYear, athleteId, dto);
    const thresholds = await this.resolveThresholds(
      organizationId,
      record.teamId || dto.teamId || undefined,
    );
    const obligation = withRaceEligible(record, thresholds);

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

    const thresholds = await this.resolveThresholds(
      organizationId,
      record.teamId || undefined,
    );
    return withRaceEligible(record, thresholds);
  }

  async listBySeason(
    organizationId: string,
    seasonYear: number,
    options?: ListOptions,
  ): Promise<ListResult<Obligation>> {
    const [result, rulesets] = await Promise.all([
      this.repository.listBySeason(organizationId, seasonYear, options),
      this.rulesetRepo
        ? this.rulesetRepo.listByOrganization(organizationId)
        : Promise.resolve([]),
    ]);

    if (rulesets.length === 0) {
      return {
        items: result.items.map((item) => withRaceEligible(item)),
        cursor: result.cursor,
      };
    }

    const thresholdsByTeam = new Map<string, ObligationThresholds>();
    for (const ruleset of rulesets) {
      thresholdsByTeam.set(ruleset.teamId, toObligationThresholds(ruleset));
    }
    const orgDefaultThresholds =
      thresholdsByTeam.get(ORG_DEFAULT_TEAM_ID) ?? DEFAULT_OBLIGATION_THRESHOLDS;

    return {
      items: result.items.map((item) => {
        const thresholds =
          (item.teamId && thresholdsByTeam.get(item.teamId)) || orgDefaultThresholds;
        return withRaceEligible(item, thresholds);
      }),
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

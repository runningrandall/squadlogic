import type { Athlete } from '../domain/athlete.js';
import {
  ORG_DEFAULT_TEAM_ID,
  toObligationThresholds,
} from '../domain/league-ruleset.js';
import {
  computeRaceEligible,
  DEFAULT_OBLIGATION_THRESHOLDS,
  type ObligationRecord,
  type ObligationThresholds,
} from '../domain/obligation.js';
import {
  normalizeRiderNameKey,
  type CheckRaceEligibilityDto,
  type EligibilityCheckItem,
  type RaceEligibilityReport,
} from '../domain/race-eligibility.js';
import type { AthleteRepository } from '../ports/athlete-repository.js';
import type { LeagueRulesetRepository } from '../ports/league-ruleset-repository.js';
import type { ObligationRepository } from '../ports/obligation-repository.js';
import type { TeamMemberRepository } from '../ports/team-member-repository.js';

export class RaceEligibilityService {
  constructor(
    private readonly athleteRepo: AthleteRepository,
    private readonly obligationRepo: ObligationRepository,
    private readonly rulesetRepo?: LeagueRulesetRepository,
    private readonly teamMemberRepo?: TeamMemberRepository,
  ) {}

  private async resolveActiveTeamAthleteIds(
    organizationId: string,
    teamId?: string,
  ): Promise<Set<string> | null> {
    if (!teamId || teamId === ORG_DEFAULT_TEAM_ID || !this.teamMemberRepo) {
      return null;
    }

    const activeIds = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await this.teamMemberRepo.listByTeam(organizationId, teamId, {
        limit: 500,
        ...(cursor && { cursor }),
      });
      for (const member of page.items) {
        if (member.status === 'active' && member.memberType === 'athlete') {
          activeIds.add(member.memberId);
        }
      }
      cursor = page.cursor;
    } while (cursor);

    return activeIds;
  }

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

  async checkEligibility(
    organizationId: string,
    dto: CheckRaceEligibilityDto,
  ): Promise<RaceEligibilityReport> {
    const seasonYear = dto.seasonYear ?? new Date().getUTCFullYear();

    const [athletesPage, obligationsPage, thresholds, teamAthleteIds] = await Promise.all([
      this.athleteRepo.listByOrganization(organizationId, { limit: 200 }),
      this.obligationRepo.listBySeason(organizationId, seasonYear, { limit: 200 }),
      this.resolveThresholds(organizationId, dto.teamId),
      this.resolveActiveTeamAthleteIds(organizationId, dto.teamId),
    ]);

    const registrationLabel = thresholds.registrationSystemLabel ?? 'PitZone';

    const scopedAthletes = teamAthleteIds
      ? athletesPage.items.filter((athlete) => teamAthleteIds.has(athlete.athleteId))
      : athletesPage.items;

    const athleteByName = new Map<string, Athlete>();
    for (const athlete of scopedAthletes) {
      const key = normalizeRiderNameKey(athlete.firstName, athlete.lastName);
      if (!athleteByName.has(key) || athlete.status === 'active') {
        athleteByName.set(key, athlete);
      }
    }

    const obligationByAthlete = new Map<string, ObligationRecord>();
    for (const obl of obligationsPage.items) {
      if (!teamAthleteIds || teamAthleteIds.has(obl.athleteId)) {
        obligationByAthlete.set(obl.athleteId, obl);
      }
    }

    const results: Record<string, EligibilityCheckItem> = {};
    let eligible = 0;
    let actionNeeded = 0;
    let unmatched = 0;

    for (const entry of dto.athletes) {
      const key = normalizeRiderNameKey(entry.firstName, entry.lastName);
      const matched = athleteByName.get(key);

      if (!matched) {
        unmatched++;
        results[key] = {
          key,
          firstName: entry.firstName,
          lastName: entry.lastName,
          matched: false,
          athleteId: null,
          pitzoneVerified: false,
          duesCleared: false,
          obligationsMet: false,
          status: 'unmatched',
          issues: ['Not found on SquadLogic roster'],
        };
        continue;
      }

      const obligation = obligationByAthlete.get(matched.athleteId);
      const pitzoneVerified = matched.pitzoneStatus === 'verified' || Boolean(obligation?.pitzoneVerified);
      const duesCleared = matched.duesStatus === 'paid' || matched.duesStatus === 'scholarship';
      const obligationsMet = obligation
        ? computeRaceEligible(obligation, thresholds)
        : computeRaceEligible(
            {
              pitzoneVerified,
              trailWorkHours: 0,
              teamShiftsCompleted: 0,
              leagueShiftsCompleted: 0,
            },
            thresholds,
          );

      const issues: string[] = [];
      if (thresholds.requireRegistrationVerified && !pitzoneVerified) {
        issues.push(`${registrationLabel} pending`);
      }
      if (!duesCleared) issues.push(`Dues ${matched.duesStatus ?? 'unpaid'}`);
      if (!obligationsMet) issues.push('Trail work / shifts incomplete');

      const isEligible = issues.length === 0;
      if (isEligible) {
        eligible++;
      } else {
        actionNeeded++;
      }

      results[key] = {
        key,
        firstName: entry.firstName,
        lastName: entry.lastName,
        matched: true,
        athleteId: matched.athleteId,
        pitzoneVerified,
        duesCleared,
        obligationsMet,
        status: isEligible ? 'eligible' : 'action_needed',
        issues,
      };
    }

    return {
      seasonYear,
      summary: {
        total: dto.athletes.length,
        eligible,
        actionNeeded,
        unmatched,
      },
      results,
    };
  }
}

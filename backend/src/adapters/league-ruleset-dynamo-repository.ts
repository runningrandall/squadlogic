import {
  MIN_LEADERS_FLOOR,
  getDefaultLeaguePreset,
  type LeagueCategory,
  type LeagueRuleset,
  type LeagueScoringRules,
  type LeagueSeriesStage,
  type LeagueWaveTemplate,
  type SportDiscipline,
  type UpsertLeagueRulesetDto,
} from '../domain/league-ruleset.js';
import { LeagueRulesetEntity } from '../entities/league-ruleset.js';
import type { LeagueRulesetRepository } from '../ports/league-ruleset-repository.js';

function normalizeLeagueRuleset(raw: Record<string, unknown>): LeagueRuleset {
  const defaultPreset = getDefaultLeaguePreset();
  const rawRatio =
    raw.maxRiderToLeaderRatio !== undefined
      ? Number(raw.maxRiderToLeaderRatio)
      : defaultPreset.maxRiderToLeaderRatio;

  return {
    organizationId: raw.organizationId as string,
    teamId: raw.teamId as string,
    presetId: (raw.presetId as string | undefined) ?? null,
    leagueName: raw.leagueName as string,
    sportDiscipline:
      (raw.sportDiscipline as SportDiscipline | undefined) ??
      defaultPreset.sportDiscipline,
    registrationSystemLabel:
      (raw.registrationSystemLabel as string | undefined) ??
      defaultPreset.registrationSystemLabel,
    requireRegistrationVerified:
      raw.requireRegistrationVerified !== undefined
        ? Boolean(raw.requireRegistrationVerified)
        : defaultPreset.requireRegistrationVerified,
    requiredTrailWorkHours: Number(
      raw.requiredTrailWorkHours ?? defaultPreset.requiredTrailWorkHours,
    ),
    requiredTeamShifts: Number(
      raw.requiredTeamShifts ?? defaultPreset.requiredTeamShifts,
    ),
    requiredLeagueShifts: Number(
      raw.requiredLeagueShifts ?? defaultPreset.requiredLeagueShifts,
    ),
    maxRiderToLeaderRatio: Math.max(2, Math.min(20, rawRatio)),
    minLeadersPerGroup: Math.max(
      MIN_LEADERS_FLOOR,
      Number(raw.minLeadersPerGroup ?? defaultPreset.minLeadersPerGroup),
    ),
    categoryLadder: Array.isArray(raw.categoryLadder)
      ? (raw.categoryLadder as LeagueCategory[])
      : [],
    seriesStages: Array.isArray(raw.seriesStages)
      ? (raw.seriesStages as LeagueSeriesStage[])
      : [],
    defaultWaveTemplates: Array.isArray(raw.defaultWaveTemplates)
      ? (raw.defaultWaveTemplates as LeagueWaveTemplate[])
      : [],
    scoringRules: (raw.scoringRules as LeagueScoringRules | undefined) ?? {
      topScorersCount: 4,
      requireMixedGender: true,
    },
    createdAt: (raw.createdAt as string | undefined) ?? '',
    updatedAt: (raw.updatedAt as string | undefined) ?? '',
  };
}

export class LeagueRulesetDynamoRepository implements LeagueRulesetRepository {
  async get(organizationId: string, teamId: string): Promise<LeagueRuleset | null> {
    const result = await LeagueRulesetEntity.get({
      organizationId,
      teamId,
    }).go();

    return result.data
      ? normalizeLeagueRuleset(result.data as unknown as Record<string, unknown>)
      : null;
  }

  async listByOrganization(organizationId: string): Promise<LeagueRuleset[]> {
    const result = await LeagueRulesetEntity.query
      .primary({ organizationId })
      .go();

    return result.data.map((item) =>
      normalizeLeagueRuleset(item as unknown as Record<string, unknown>),
    );
  }

  async upsert(
    organizationId: string,
    teamId: string,
    dto: UpsertLeagueRulesetDto,
  ): Promise<LeagueRuleset> {
    const result = await LeagueRulesetEntity.put({
      organizationId,
      teamId,
      ...(dto.presetId ? { presetId: dto.presetId } : {}),
      leagueName: dto.leagueName,
      sportDiscipline: dto.sportDiscipline,
      registrationSystemLabel: dto.registrationSystemLabel,
      requireRegistrationVerified: dto.requireRegistrationVerified,
      requiredTrailWorkHours: dto.requiredTrailWorkHours,
      requiredTeamShifts: dto.requiredTeamShifts,
      requiredLeagueShifts: dto.requiredLeagueShifts,
      maxRiderToLeaderRatio: dto.maxRiderToLeaderRatio,
      minLeadersPerGroup: dto.minLeadersPerGroup,
      categoryLadder: dto.categoryLadder,
      seriesStages: dto.seriesStages,
      defaultWaveTemplates: dto.defaultWaveTemplates,
      scoringRules: dto.scoringRules,
    }).go();

    return normalizeLeagueRuleset(result.data as unknown as Record<string, unknown>);
  }

  async delete(organizationId: string, teamId: string): Promise<void> {
    await LeagueRulesetEntity.delete({
      organizationId,
      teamId,
    }).go();
  }
}

import { randomUUID } from 'node:crypto';
import {
  BUILT_IN_LEAGUE_PRESETS,
  MIN_LEADERS_FLOOR,
  ORG_DEFAULT_TEAM_ID,
  buildDefaultLeagueRuleset,
  getBuiltInLeaguePreset,
  type EffectiveLeagueRulesetResult,
  type LeagueRuleset,
  type LeagueRulesetPreset,
  type UpsertLeagueRulesetDto,
} from '../domain/league-ruleset.js';
import { NotFoundError, ValidationError } from '../lib/errors.js';
import type { LeagueRulesetRepository } from '../ports/league-ruleset-repository.js';
import type { WaveConfigRepository } from '../ports/wave-config-repository.js';

export interface ApplyPresetResult {
  ruleset: LeagueRuleset;
  source: 'team' | 'organization';
  seededWaveConfigsCount: number;
}

export class LeagueRulesetService {
  constructor(
    private readonly repository: LeagueRulesetRepository,
    private readonly waveConfigRepo?: WaveConfigRepository,
  ) {}

  listPresets(): LeagueRulesetPreset[] {
    return structuredClone([...BUILT_IN_LEAGUE_PRESETS]);
  }

  async getEffectiveRuleset(
    organizationId: string,
    teamId?: string,
  ): Promise<EffectiveLeagueRulesetResult> {
    if (teamId && teamId !== ORG_DEFAULT_TEAM_ID) {
      const teamRuleset = await this.repository.get(organizationId, teamId);
      if (teamRuleset) {
        return { ruleset: teamRuleset, source: 'team' };
      }
    }

    const orgRuleset = await this.repository.get(
      organizationId,
      ORG_DEFAULT_TEAM_ID,
    );
    if (orgRuleset) {
      return { ruleset: orgRuleset, source: 'organization' };
    }

    return {
      ruleset: buildDefaultLeagueRuleset(organizationId, ORG_DEFAULT_TEAM_ID),
      source: 'default',
    };
  }

  async listByOrganization(organizationId: string): Promise<LeagueRuleset[]> {
    return this.repository.listByOrganization(organizationId);
  }

  async upsertRuleset(
    organizationId: string,
    teamId: string,
    dto: UpsertLeagueRulesetDto,
  ): Promise<LeagueRuleset> {
    if (!teamId.trim()) {
      throw new ValidationError('teamId is required');
    }

    if (dto.minLeadersPerGroup < MIN_LEADERS_FLOOR) {
      throw new ValidationError(
        `Two-Adult Rule requires minLeadersPerGroup >= ${MIN_LEADERS_FLOOR}`,
      );
    }

    return this.repository.upsert(organizationId, teamId, dto);
  }

  async applyPreset(
    organizationId: string,
    teamId: string,
    presetId: string,
    options?: { seedWaveConfigs?: boolean },
  ): Promise<ApplyPresetResult> {
    const preset = getBuiltInLeaguePreset(presetId);
    if (!preset) {
      throw new NotFoundError(`League preset "${presetId}" not found`);
    }

    const dto: UpsertLeagueRulesetDto = {
      presetId: preset.presetId,
      leagueName: preset.leagueName,
      sportDiscipline: preset.sportDiscipline,
      registrationSystemLabel: preset.registrationSystemLabel,
      requireRegistrationVerified: preset.requireRegistrationVerified,
      requiredTrailWorkHours: preset.requiredTrailWorkHours,
      requiredTeamShifts: preset.requiredTeamShifts,
      requiredLeagueShifts: preset.requiredLeagueShifts,
      maxRiderToLeaderRatio: preset.maxRiderToLeaderRatio,
      minLeadersPerGroup: preset.minLeadersPerGroup,
      categoryLadder: preset.categoryLadder,
      seriesStages: preset.seriesStages,
      defaultWaveTemplates: preset.defaultWaveTemplates,
      scoringRules: preset.scoringRules,
    };

    const ruleset = await this.upsertRuleset(organizationId, teamId, dto);

    let seededWaveConfigsCount = 0;
    if (
      options?.seedWaveConfigs &&
      this.waveConfigRepo &&
      preset.defaultWaveTemplates.length > 0
    ) {
      const existingWaves = await this.waveConfigRepo.listByOrganization(
        organizationId,
        { limit: 200 },
      );
      const existingNames = new Set(
        existingWaves.items.map((w) => w.waveName.trim().toLowerCase()),
      );

      for (const template of preset.defaultWaveTemplates) {
        const key = template.waveName.trim().toLowerCase();
        if (existingNames.has(key)) {
          continue;
        }
        await this.waveConfigRepo.create({
          configId: randomUUID(),
          organizationId,
          waveName: template.waveName,
          entries: template.entries,
        });
        existingNames.add(key);
        seededWaveConfigsCount += 1;
      }
    }

    return {
      ruleset,
      source: teamId === ORG_DEFAULT_TEAM_ID ? 'organization' : 'team',
      seededWaveConfigsCount,
    };
  }

  async deleteTeamOverride(
    organizationId: string,
    teamId: string,
  ): Promise<void> {
    if (!teamId.trim() || teamId === ORG_DEFAULT_TEAM_ID) {
      throw new ValidationError(
        'Cannot delete organization default ruleset; provide a specific teamId',
      );
    }

    const existing = await this.repository.get(organizationId, teamId);
    if (!existing) {
      throw new NotFoundError(
        `Team league ruleset override for team ${teamId} not found`,
      );
    }

    await this.repository.delete(organizationId, teamId);
  }
}

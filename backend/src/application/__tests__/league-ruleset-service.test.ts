import {
  ORG_DEFAULT_TEAM_ID,
  getBuiltInLeaguePreset,
  type LeagueRuleset,
} from '../../domain/league-ruleset.js';
import { NotFoundError, ValidationError } from '../../lib/errors.js';
import type { LeagueRulesetRepository } from '../../ports/league-ruleset-repository.js';
import type { WaveConfigRepository } from '../../ports/wave-config-repository.js';
import { LeagueRulesetService } from '../league-ruleset-service.js';

function makeRuleset(overrides: Partial<LeagueRuleset> = {}): LeagueRuleset {
  const preset = getBuiltInLeaguePreset('colorado-nica')!;
  return {
    organizationId: 'org-1',
    teamId: ORG_DEFAULT_TEAM_ID,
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
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('LeagueRulesetService', () => {
  const mockRepo: vi.Mocked<LeagueRulesetRepository> = {
    get: vi.fn(),
    listByOrganization: vi.fn(),
    upsert: vi.fn(),
    delete: vi.fn(),
  };

  const mockWaveRepo: vi.Mocked<WaveConfigRepository> = {
    create: vi.fn(),
    getById: vi.fn(),
    listByOrganization: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };

  let service: LeagueRulesetService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new LeagueRulesetService(mockRepo, mockWaveRepo);
  });

  it('lists all 5 built-in presets', () => {
    const presets = service.listPresets();
    expect(presets).toHaveLength(5);
    expect(presets.map((p) => p.presetId)).toContain('utah-nica');
    expect(presets.map((p) => p.presetId)).toContain('junior-cx');
  });

  it('resolves effective ruleset in precedence order: team -> org -> utah-nica default', async () => {
    const teamRuleset = makeRuleset({ teamId: 'team-1', leagueName: 'Team Override CX' });
    const orgRuleset = makeRuleset({ teamId: ORG_DEFAULT_TEAM_ID });

    // 1. Team override wins when present
    mockRepo.get.mockResolvedValueOnce(teamRuleset);
    const res1 = await service.getEffectiveRuleset('org-1', 'team-1');
    expect(res1.source).toBe('team');
    expect(res1.ruleset.leagueName).toBe('Team Override CX');

    // 2. Falls back to org default when team override missing
    mockRepo.get.mockResolvedValueOnce(null);
    mockRepo.get.mockResolvedValueOnce(orgRuleset);
    const res2 = await service.getEffectiveRuleset('org-1', 'team-1');
    expect(res2.source).toBe('organization');
    expect(res2.ruleset.presetId).toBe('colorado-nica');

    // 3. Falls back to built-in Utah NICA default when neither exists
    mockRepo.get.mockResolvedValueOnce(null);
    const res3 = await service.getEffectiveRuleset('org-1');
    expect(res3.source).toBe('default');
    expect(res3.ruleset.presetId).toBe('utah-nica');
    expect(res3.ruleset.requiredTrailWorkHours).toBe(3);
  });

  it('lists all saved rulesets for an organization', async () => {
    const saved = [makeRuleset(), makeRuleset({ teamId: 'team-1' })];
    mockRepo.listByOrganization.mockResolvedValueOnce(saved);
    const result = await service.listByOrganization('org-1');
    expect(result).toHaveLength(2);
  });

  it('validates teamId and Two-Adult Rule minLeadersPerGroup >= 2 on upsert', async () => {
    const base = makeRuleset();

    await expect(
      service.upsertRuleset('org-1', '   ', {
        ...base,
      }),
    ).rejects.toThrow(ValidationError);

    await expect(
      service.upsertRuleset('org-1', 'team-1', {
        ...base,
        minLeadersPerGroup: 1,
      }),
    ).rejects.toThrow(ValidationError);

    mockRepo.upsert.mockResolvedValueOnce(base);
    const saved = await service.upsertRuleset('org-1', ORG_DEFAULT_TEAM_ID, base);
    expect(saved.leagueName).toBe(base.leagueName);
  });

  it('applies a preset and optionally seeds missing WaveConfigs while skipping duplicates', async () => {
    const cxPreset = getBuiltInLeaguePreset('junior-cx')!;
    const savedRuleset = makeRuleset({
      teamId: 'team-1',
      presetId: 'junior-cx',
      leagueName: cxPreset.leagueName,
      sportDiscipline: 'cyclocross',
    });

    mockRepo.upsert.mockResolvedValueOnce(savedRuleset);
    mockWaveRepo.listByOrganization.mockResolvedValueOnce({
      items: [
        {
          configId: 'cfg-existing',
          organizationId: 'org-1',
          waveName: '  junior cx morning wave ',
          entries: [],
          createdAt: '',
          updatedAt: '',
        },
      ],
    });
    mockWaveRepo.create.mockResolvedValue({
      configId: 'cfg-new',
      organizationId: 'org-1',
      waveName: 'Open CX Category Wave',
      entries: [],
      createdAt: '',
      updatedAt: '',
    });

    const applied = await service.applyPreset('org-1', 'team-1', 'junior-cx', {
      seedWaveConfigs: true,
    });
    expect(applied.source).toBe('team');
    expect(applied.seededWaveConfigsCount).toBe(1);
    expect(mockWaveRepo.create).toHaveBeenCalledTimes(1);
    expect(mockWaveRepo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        waveName: 'Open CX Category Wave',
      }),
    );

    // Without seedWaveConfigs, does not touch waveConfigRepo
    mockRepo.upsert.mockResolvedValueOnce(makeRuleset({ teamId: ORG_DEFAULT_TEAM_ID }));
    const orgApplied = await service.applyPreset(
      'org-1',
      ORG_DEFAULT_TEAM_ID,
      'colorado-nica',
    );
    expect(orgApplied.source).toBe('organization');
    expect(orgApplied.seededWaveConfigsCount).toBe(0);

    // Unknown preset throws NotFoundError
    await expect(
      service.applyPreset('org-1', 'team-1', 'does-not-exist'),
    ).rejects.toThrow(NotFoundError);
  });

  it('deletes a team override and prevents deleting ORG_DEFAULT or missing overrides', async () => {
    await expect(
      service.deleteTeamOverride('org-1', ORG_DEFAULT_TEAM_ID),
    ).rejects.toThrow(ValidationError);

    await expect(service.deleteTeamOverride('org-1', '  ')).rejects.toThrow(
      ValidationError,
    );

    mockRepo.get.mockResolvedValueOnce(null);
    await expect(
      service.deleteTeamOverride('org-1', 'team-missing'),
    ).rejects.toThrow(NotFoundError);

    mockRepo.get.mockResolvedValueOnce(makeRuleset({ teamId: 'team-1' }));
    mockRepo.delete.mockResolvedValueOnce(undefined);
    await service.deleteTeamOverride('org-1', 'team-1');
    expect(mockRepo.delete).toHaveBeenCalledWith('org-1', 'team-1');
  });
});

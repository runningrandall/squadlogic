import {
  ApplyLeaguePresetSchema,
  BUILT_IN_LEAGUE_PRESETS,
  MIN_LEADERS_FLOOR,
  ORG_DEFAULT_TEAM_ID,
  UpsertLeagueRulesetSchema,
  buildDefaultLeagueRuleset,
  getBuiltInLeaguePreset,
  toObligationThresholds,
} from '../league-ruleset.js';

describe('league-ruleset domain', () => {
  it('exposes all 5 curated built-in presets with valid schemas and Two-Adult Rule floor', () => {
    expect(BUILT_IN_LEAGUE_PRESETS).toHaveLength(5);
    const ids = BUILT_IN_LEAGUE_PRESETS.map((p) => p.presetId);
    expect(ids).toEqual([
      'utah-nica',
      'nica-standard',
      'colorado-nica',
      'junior-cx',
      'junior-gravel',
    ]);

    for (const preset of BUILT_IN_LEAGUE_PRESETS) {
      expect(preset.minLeadersPerGroup).toBeGreaterThanOrEqual(MIN_LEADERS_FLOOR);
      const parsed = UpsertLeagueRulesetSchema.parse(preset);
      expect(parsed.leagueName).toBe(preset.leagueName);
      expect(parsed.categoryLadder.length).toBeGreaterThan(0);
      expect(parsed.seriesStages.length).toBeGreaterThan(0);
    }
  });

  it('retrieves built-in presets case-insensitively and returns deep clones', () => {
    const cx1 = getBuiltInLeaguePreset('  JUNIOR-CX ');
    expect(cx1).not.toBeNull();
    expect(cx1?.registrationSystemLabel).toBe('USA Cycling');
    expect(cx1?.maxRiderToLeaderRatio).toBe(8);
    expect(cx1?.requiredTrailWorkHours).toBe(0);

    cx1!.categoryLadder.push({
      id: 'mutated',
      name: 'Mutated',
      division: 'open',
      rank: 99,
      defaultLaps: 1,
    });
    const cx2 = getBuiltInLeaguePreset('junior-cx');
    expect(cx2?.categoryLadder.some((c) => c.id === 'mutated')).toBe(false);

    expect(getBuiltInLeaguePreset('unknown-league')).toBeNull();
  });

  it('builds default Utah NICA ruleset fallback and converts to ObligationThresholds', () => {
    const fallback = buildDefaultLeagueRuleset('org-1');
    expect(fallback.organizationId).toBe('org-1');
    expect(fallback.teamId).toBe(ORG_DEFAULT_TEAM_ID);
    expect(fallback.presetId).toBe('utah-nica');
    expect(fallback.requiredTrailWorkHours).toBe(3);
    expect(fallback.requiredTeamShifts).toBe(1);
    expect(fallback.requiredLeagueShifts).toBe(1);

    const thresholds = toObligationThresholds(fallback);
    expect(thresholds).toEqual({
      requiredTrailWorkHours: 3,
      requiredTeamShifts: 1,
      requiredLeagueShifts: 1,
      requireRegistrationVerified: true,
      registrationSystemLabel: 'PitZone',
    });
  });

  it('enforces Two-Adult Rule floor (minLeadersPerGroup >= 2) and HH:MM wave format in Zod schema', () => {
    const utah = getBuiltInLeaguePreset('utah-nica')!;

    expect(() =>
      UpsertLeagueRulesetSchema.parse({
        ...utah,
        minLeadersPerGroup: 1,
      }),
    ).toThrow(/Two-Adult Rule/i);

    expect(() =>
      UpsertLeagueRulesetSchema.parse({
        ...utah,
        defaultWaveTemplates: [
          {
            waveName: 'Bad Wave',
            entries: [
              {
                categoryName: 'Varsity',
                stageTime: '8:00 AM',
                startTime: '08:15',
                laps: 4,
              },
            ],
          },
        ],
      }),
    ).toThrow(/HH:MM/);

    expect(ApplyLeaguePresetSchema.parse({ presetId: 'junior-gravel' })).toEqual({
      presetId: 'junior-gravel',
      seedWaveConfigs: false,
    });
  });
});

const mockGetGo = vi.fn();
const mockQueryPrimaryGo = vi.fn();
const mockPut = vi.fn();
const mockPutGo = vi.fn();
const mockDelete = vi.fn();
const mockDeleteGo = vi.fn();

vi.mock('../../entities/league-ruleset.js', () => ({
  LeagueRulesetEntity: {
    get: () => ({ go: mockGetGo }),
    query: {
      primary: (...args: unknown[]) => ({ go: () => mockQueryPrimaryGo(...args) }),
    },
    put: (...args: unknown[]) => {
      mockPut(...args);
      return { go: mockPutGo };
    },
    delete: (...args: unknown[]) => {
      mockDelete(...args);
      return { go: mockDeleteGo };
    },
  },
}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));

const { LeagueRulesetDynamoRepository } = await import(
  '../league-ruleset-dynamo-repository.js'
);

const sampleRaw = {
  organizationId: 'org-1',
  teamId: 'ORG_DEFAULT',
  presetId: 'junior-cx',
  leagueName: 'Junior Cyclocross (USA Cycling / Club)',
  sportDiscipline: 'cyclocross',
  registrationSystemLabel: 'USA Cycling',
  requireRegistrationVerified: true,
  requiredTrailWorkHours: 0,
  requiredTeamShifts: 1,
  requiredLeagueShifts: 0,
  maxRiderToLeaderRatio: 8,
  minLeadersPerGroup: 2,
  categoryLadder: [
    { id: 'cx-1', name: 'Junior 9-12', division: 'junior', rank: 1, defaultLaps: 3 },
  ],
  seriesStages: [
    { key: 'cx_1', label: 'CX Series 1', order: 1, isChampionship: false },
  ],
  defaultWaveTemplates: [
    {
      waveName: 'Junior CX Wave',
      entries: [
        { categoryName: 'Junior 9-12', stageTime: '08:15', startTime: '08:30', laps: 3 },
      ],
    },
  ],
  scoringRules: { topScorersCount: 3, requireMixedGender: false, notes: 'Top 3' },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
};

describe('LeagueRulesetDynamoRepository', () => {
  let repo: InstanceType<typeof LeagueRulesetDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new LeagueRulesetDynamoRepository();
  });

  it('gets a ruleset by org and teamId and normalizes minimal records with safety floor', async () => {
    mockGetGo.mockResolvedValueOnce({ data: null });
    expect(await repo.get('org-1', 'ORG_DEFAULT')).toBeNull();

    mockGetGo.mockResolvedValueOnce({
      data: {
        organizationId: 'org-1',
        teamId: 'team-1',
        leagueName: 'Minimal League',
        minLeadersPerGroup: 1,
      },
    });

    const minimal = await repo.get('org-1', 'team-1');
    expect(minimal).toEqual({
      organizationId: 'org-1',
      teamId: 'team-1',
      presetId: null,
      leagueName: 'Minimal League',
      sportDiscipline: 'mtb_nica',
      registrationSystemLabel: 'PitZone',
      requireRegistrationVerified: true,
      requiredTrailWorkHours: 3,
      requiredTeamShifts: 1,
      requiredLeagueShifts: 1,
      maxRiderToLeaderRatio: 6,
      minLeadersPerGroup: 2,
      categoryLadder: [],
      seriesStages: [],
      defaultWaveTemplates: [],
      scoringRules: { topScorersCount: 4, requireMixedGender: true },
      createdAt: '',
      updatedAt: '',
    });

    // Defensively clamps legacy out-of-range ratios on read
    mockGetGo.mockResolvedValueOnce({
      data: {
        organizationId: 'org-1',
        teamId: 'team-legacy',
        leagueName: 'Legacy League',
        maxRiderToLeaderRatio: 1,
        minLeadersPerGroup: 1,
      },
    });
    const legacyLow = await repo.get('org-1', 'team-legacy');
    expect(legacyLow?.maxRiderToLeaderRatio).toBe(2);
    expect(legacyLow?.minLeadersPerGroup).toBe(2);

    mockGetGo.mockResolvedValueOnce({
      data: {
        organizationId: 'org-1',
        teamId: 'team-high',
        leagueName: 'High Ratio League',
        maxRiderToLeaderRatio: 25,
      },
    });
    const legacyHigh = await repo.get('org-1', 'team-high');
    expect(legacyHigh?.maxRiderToLeaderRatio).toBe(20);
  });

  it('lists all rulesets for an organization on primary partition', async () => {
    mockQueryPrimaryGo.mockResolvedValueOnce({
      data: [sampleRaw, { ...sampleRaw, teamId: 'team-1' }],
    });

    const items = await repo.listByOrganization('org-1');
    expect(items).toHaveLength(2);
    expect(items[0].teamId).toBe('ORG_DEFAULT');
    expect(items[1].teamId).toBe('team-1');
    expect(mockQueryPrimaryGo).toHaveBeenCalledWith({ organizationId: 'org-1' });
  });

  it('upserts ruleset with and without presetId', async () => {
    mockPutGo.mockResolvedValueOnce({ data: sampleRaw });
    const withPreset = await repo.upsert('org-1', 'ORG_DEFAULT', {
      presetId: 'junior-cx',
      leagueName: sampleRaw.leagueName,
      sportDiscipline: 'cyclocross',
      registrationSystemLabel: 'USA Cycling',
      requireRegistrationVerified: true,
      requiredTrailWorkHours: 0,
      requiredTeamShifts: 1,
      requiredLeagueShifts: 0,
      maxRiderToLeaderRatio: 8,
      minLeadersPerGroup: 2,
      categoryLadder: sampleRaw.categoryLadder as never,
      seriesStages: sampleRaw.seriesStages,
      defaultWaveTemplates: sampleRaw.defaultWaveTemplates,
      scoringRules: sampleRaw.scoringRules,
    });
    expect(withPreset.presetId).toBe('junior-cx');
    expect(mockPut).toHaveBeenCalledWith(
      expect.objectContaining({ presetId: 'junior-cx' }),
    );

    mockPutGo.mockResolvedValueOnce({ data: { ...sampleRaw, presetId: undefined } });
    const custom = await repo.upsert('org-1', 'team-1', {
      presetId: null,
      leagueName: 'Custom Club',
      sportDiscipline: 'road',
      registrationSystemLabel: 'BikeReg',
      requireRegistrationVerified: false,
      requiredTrailWorkHours: 0,
      requiredTeamShifts: 0,
      requiredLeagueShifts: 0,
      maxRiderToLeaderRatio: 10,
      minLeadersPerGroup: 2,
      categoryLadder: sampleRaw.categoryLadder as never,
      seriesStages: sampleRaw.seriesStages,
      defaultWaveTemplates: [],
      scoringRules: { topScorersCount: 3, requireMixedGender: false },
    });
    expect(custom.presetId).toBeNull();
    const secondPut = mockPut.mock.calls[1][0] as Record<string, unknown>;
    expect(secondPut).not.toHaveProperty('presetId');
  });

  it('deletes a team ruleset override', async () => {
    mockDeleteGo.mockResolvedValueOnce({});
    await repo.delete('org-1', 'team-1');
    expect(mockDelete).toHaveBeenCalledWith({
      organizationId: 'org-1',
      teamId: 'team-1',
    });
  });
});

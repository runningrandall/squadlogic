const mockGo = vi.fn();

vi.mock('../../entities/race-result.js', () => ({
  RaceResultEntity: {
    put: vi.fn(() => ({ go: mockGo })),
    get: vi.fn(() => ({ go: mockGo })),
    delete: vi.fn(() => ({ go: mockGo })),
    query: {
      primary: vi.fn(() => ({ go: mockGo })),
      byTeam: vi.fn(() => ({ go: mockGo })),
      byAthlete: vi.fn(() => ({ go: mockGo })),
    },
  },
}));
vi.mock('../../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: {} } }));

const { RaceResultDynamoRepository } = await import('../race-result-dynamo-repository.js');

const sampleRecord = {
  organizationId: 'org-1',
  teamId: 'team-1',
  raceId: 'race-1',
  raceName: 'Region 1',
  raceDate: '2026-08-29',
  seasonYear: 2026,
  seriesStage: 'region_1' as const,
  athleteId: 'ath-1',
  athleteName: 'Maya Jensen',
  category: 'JV A Girls',
  status: 'finished' as const,
  finishPlace: 3,
  categorySize: 40,
  callUpPosition: 10,
  teamPoints: 525,
  totalTimeSeconds: 2400,
  lapSplitsSeconds: [1200, 1200],
  source: 'manual' as const,
  clientMutationId: 'mut-1',
  notes: 'Clean race',
  createdAt: '2026-08-29T20:00:00.000Z',
  updatedAt: '2026-08-29T20:00:00.000Z',
};

describe('RaceResultDynamoRepository', () => {
  let repo: InstanceType<typeof RaceResultDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new RaceResultDynamoRepository();
  });

  it('upserts with full and minimal optional fields, gets, lists, and deletes', async () => {
    mockGo.mockResolvedValueOnce({ data: sampleRecord });
    expect(await repo.upsert(sampleRecord)).toEqual(sampleRecord);

    mockGo.mockResolvedValueOnce({ data: sampleRecord });
    await repo.upsert({
      organizationId: 'org-1',
      teamId: 'team-1',
      raceId: 'race-1',
      raceName: 'Region 1',
      raceDate: '2026-08-29',
      seasonYear: 2026,
      seriesStage: 'region_1',
      athleteId: 'ath-2',
      athleteName: 'Leo Park',
      category: 'Freshman Boys',
      status: 'dns',
      teamPoints: 0,
      lapSplitsSeconds: [],
      source: 'manual',
    });

    mockGo.mockResolvedValueOnce({ data: sampleRecord });
    expect(await repo.getByRaceAndAthlete('org-1', 'race-1', 'ath-1')).toEqual(sampleRecord);

    mockGo.mockResolvedValueOnce({ data: null });
    expect(await repo.getByRaceAndAthlete('org-1', 'race-1', 'missing')).toBeNull();

    mockGo.mockResolvedValueOnce({ data: [sampleRecord], cursor: 'c1' });
    expect(await repo.listByRace('org-1', 'race-1', { limit: 10, cursor: 'c0' })).toEqual({
      items: [sampleRecord],
      cursor: 'c1',
    });

    mockGo.mockResolvedValueOnce({ data: [], cursor: null });
    expect(await repo.listByRace('org-1', 'race-1')).toEqual({ items: [], cursor: undefined });

    mockGo.mockResolvedValueOnce({ data: [sampleRecord], cursor: 't1' });
    expect(await repo.listByTeam('org-1', 'team-1', { limit: 25, cursor: 't0' })).toEqual({
      items: [sampleRecord],
      cursor: 't1',
    });

    mockGo.mockResolvedValueOnce({ data: [], cursor: null });
    expect(await repo.listByTeam('org-1', 'team-1')).toEqual({ items: [], cursor: undefined });

    mockGo.mockResolvedValueOnce({ data: [sampleRecord], cursor: 'a1' });
    expect(await repo.listByAthlete('org-1', 'ath-1', { limit: 25, cursor: 'a0' })).toEqual({
      items: [sampleRecord],
      cursor: 'a1',
    });

    mockGo.mockResolvedValueOnce({ data: [], cursor: null });
    expect(await repo.listByAthlete('org-1', 'ath-1')).toEqual({ items: [], cursor: undefined });

    mockGo.mockResolvedValueOnce({});
    await expect(repo.delete('org-1', 'race-1', 'ath-1')).resolves.toBeUndefined();
  });
});

const mockGo = vi.fn();

vi.mock('../../entities/time-trial.js', () => ({
  TimeTrialEntity: {
    create: vi.fn(() => ({ go: mockGo })),
    get: vi.fn(() => ({ go: mockGo })),
    query: { byTeam: vi.fn(() => ({ go: mockGo })) },
    delete: vi.fn(() => ({ go: mockGo })),
  },
}));

vi.mock('../../entities/time-trial-result.js', () => ({
  TimeTrialResultEntity: {
    put: vi.fn(() => ({ go: mockGo })),
    query: {
      primary: vi.fn(() => ({ go: mockGo })),
      byAthlete: vi.fn(() => ({ go: mockGo })),
    },
  },
}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));

const { TimeTrialDynamoRepository } = await import('../time-trial-dynamo-repository.js');

const mockTrial = {
  timeTrialId: 'tt-1',
  organizationId: 'org-1',
  teamId: 'team-1',
  name: 'TT #1',
  courseName: 'Eagle Mountain',
  date: '2027-05-15',
  laps: 1,
  distanceMiles: 4.2,
  notes: 'Dry',
  createdAt: '',
  updatedAt: '',
};

const mockResult = {
  organizationId: 'org-1',
  timeTrialId: 'tt-1',
  teamId: 'team-1',
  athleteId: 'ath-1',
  recordedDate: '2027-05-15',
  durationSeconds: 900,
  lapsCompleted: 1,
  notes: 'Strong',
  createdAt: '',
  updatedAt: '',
};

describe('TimeTrialDynamoRepository', () => {
  let repo: InstanceType<typeof TimeTrialDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new TimeTrialDynamoRepository();
  });

  it('creates, gets, lists, and deletes time trials', async () => {
    mockGo.mockResolvedValueOnce({ data: mockTrial });
    expect(await repo.create(mockTrial)).toEqual(mockTrial);

    mockGo.mockResolvedValueOnce({ data: { ...mockTrial, distanceMiles: undefined, notes: undefined } });
    await repo.create({
      timeTrialId: 'tt-2',
      organizationId: 'org-1',
      teamId: 'team-1',
      name: 'TT #2',
      courseName: 'Loop',
      date: '2027-07-01',
      laps: 2,
    });

    mockGo.mockResolvedValueOnce({ data: mockTrial });
    expect(await repo.getById('org-1', 'tt-1')).toEqual(mockTrial);

    mockGo.mockResolvedValueOnce({ data: null });
    expect(await repo.getById('org-1', 'missing')).toBeNull();

    mockGo.mockResolvedValueOnce({ data: [mockTrial], cursor: 'c1' });
    expect(await repo.listByTeam('org-1', 'team-1', { limit: 10, cursor: 'p0' })).toEqual({
      items: [mockTrial],
      cursor: 'c1',
    });

    mockGo.mockResolvedValueOnce({ data: [], cursor: null });
    expect(await repo.listByTeam('org-1', 'team-1')).toEqual({ items: [], cursor: undefined });

    mockGo.mockResolvedValueOnce({});
    await repo.delete('org-1', 'tt-1');
  });

  it('upserts and lists time trial results by trial and by athlete', async () => {
    mockGo.mockResolvedValueOnce({ data: mockResult });
    expect(
      await repo.upsertResult('org-1', 'tt-1', 'team-1', 'ath-1', '2027-05-15', {
        durationSeconds: 900,
        lapsCompleted: 1,
        notes: 'Strong',
      }),
    ).toEqual(mockResult);

    mockGo.mockResolvedValueOnce({ data: mockResult });
    await repo.upsertResult('org-1', 'tt-1', 'team-1', 'ath-1', '2027-05-15', {
      durationSeconds: 880,
      lapsCompleted: 1,
    });

    mockGo.mockResolvedValueOnce({ data: [mockResult], cursor: 'r1' });
    expect(await repo.listResultsByTimeTrial('org-1', 'tt-1', { limit: 50, cursor: 'c0' })).toEqual({
      items: [mockResult],
      cursor: 'r1',
    });

    mockGo.mockResolvedValueOnce({ data: [], cursor: null });
    expect(await repo.listResultsByTimeTrial('org-1', 'tt-1')).toEqual({ items: [], cursor: undefined });

    mockGo.mockResolvedValueOnce({ data: [mockResult], cursor: 'a1' });
    expect(await repo.listResultsByAthlete('org-1', 'ath-1', { limit: 10, cursor: 'c0' })).toEqual({
      items: [mockResult],
      cursor: 'a1',
    });

    mockGo.mockResolvedValueOnce({ data: [], cursor: null });
    expect(await repo.listResultsByAthlete('org-1', 'ath-1')).toEqual({ items: [], cursor: undefined });
  });
});

const mockGo = vi.fn();

vi.mock('../../entities/obligation.js', () => ({
  ObligationEntity: {
    put: vi.fn(() => ({ go: mockGo })),
    get: vi.fn(() => ({ go: mockGo })),
    query: {
      primary: vi.fn(() => ({ go: mockGo })),
    },
    delete: vi.fn(() => ({ go: mockGo })),
  },
}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));

const { ObligationDynamoRepository } = await import('../obligation-dynamo-repository.js');
const { ObligationEntity } = await import('../../entities/obligation.js');

const mockRecord = {
  organizationId: 'org-1',
  seasonYear: 2027,
  athleteId: 'ath-1',
  teamId: 'team-1',
  pitzoneVerified: true,
  trailWorkHours: 3,
  teamShiftsCompleted: 1,
  leagueShiftsCompleted: 1,
  notes: 'Done',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('ObligationDynamoRepository', () => {
  let repo: InstanceType<typeof ObligationDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new ObligationDynamoRepository();
  });

  it('upserts obligation with and without optional notes/teamId', async () => {
    mockGo.mockResolvedValueOnce({ data: mockRecord });
    const res = await repo.upsert('org-1', 2027, 'ath-1', {
      teamId: 'team-1',
      pitzoneVerified: true,
      trailWorkHours: 3,
      teamShiftsCompleted: 1,
      leagueShiftsCompleted: 1,
      notes: 'Done',
    });
    expect(ObligationEntity.put).toHaveBeenCalled();
    expect(res).toEqual(mockRecord);

    mockGo.mockResolvedValueOnce({ data: { ...mockRecord, notes: null } });
    await repo.upsert('org-1', 2027, 'ath-1', {
      teamId: undefined as any,
      pitzoneVerified: false,
      trailWorkHours: 0,
      teamShiftsCompleted: 0,
      leagueShiftsCompleted: 0,
    });
    expect(ObligationEntity.put).toHaveBeenCalledTimes(2);
  });

  it('gets obligation or returns null', async () => {
    mockGo.mockResolvedValueOnce({ data: mockRecord });
    expect(await repo.getByAthleteAndSeason('org-1', 2027, 'ath-1')).toEqual(mockRecord);

    mockGo.mockResolvedValueOnce({ data: null });
    expect(await repo.getByAthleteAndSeason('org-1', 2027, 'missing')).toBeNull();
  });

  it('lists obligations by season with and without cursor/limit', async () => {
    mockGo.mockResolvedValueOnce({ data: [mockRecord], cursor: 'next' });
    const res = await repo.listBySeason('org-1', 2027, { limit: 10, cursor: 'c1' });
    expect(res).toEqual({ items: [mockRecord], cursor: 'next' });

    mockGo.mockResolvedValueOnce({ data: [], cursor: null });
    const empty = await repo.listBySeason('org-1', 2027);
    expect(empty).toEqual({ items: [], cursor: undefined });
  });

  it('deletes obligation', async () => {
    mockGo.mockResolvedValueOnce({});
    await repo.delete('org-1', 2027, 'ath-1');
    expect(ObligationEntity.delete).toHaveBeenCalledWith({
      organizationId: 'org-1',
      seasonYear: 2027,
      athleteId: 'ath-1',
    });
  });
});

const mockPutGo = vi.fn();
const mockPrimaryGo = vi.fn();
const mockByTeamGo = vi.fn();
const mockDeleteGo = vi.fn();

vi.mock('../../entities/rider-activity.js', () => ({
  RiderActivityEntity: {
    put: vi.fn(() => ({ go: mockPutGo })),
    delete: vi.fn(() => ({ go: mockDeleteGo })),
    query: {
      primary: vi.fn(() => ({ go: mockPrimaryGo })),
      byTeam: vi.fn(() => ({ go: mockByTeamGo })),
    },
  },
}));

const { RiderActivityEntity } = await import('../../entities/rider-activity.js');
const { RiderActivityDynamoRepository } = await import('../rider-activity-dynamo-repository.js');

describe('RiderActivityDynamoRepository', () => {
  let repo: InstanceType<typeof RiderActivityDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new RiderActivityDynamoRepository();
  });

  it('upserts aggregate activity metrics', async () => {
    mockPutGo.mockResolvedValueOnce({ data: { externalId: 'act-1', distanceMeters: 10000 } });
    const res = await repo.upsert({
      organizationId: 'org-1',
      athleteId: 'ath-1',
      teamId: 't1',
      externalId: 'act-1',
      activityDate: '2027-06-10',
      sportType: 'MountainBikeRide',
      distanceMeters: 10000,
      elevationGainMeters: 300,
      movingTimeSeconds: 2400,
    });
    expect(res.externalId).toBe('act-1');
    expect(RiderActivityEntity.put).toHaveBeenCalled();

    mockPutGo.mockResolvedValueOnce({ data: { externalId: 'act-2', trainingLoad: 75 } });
    const enriched = await repo.upsert({
      organizationId: 'org-1',
      athleteId: 'ath-1',
      teamId: 't1',
      externalId: 'act-2',
      activityDate: '2027-06-11',
      sportType: 'MountainBikeRide',
      distanceMeters: 15000,
      elevationGainMeters: 400,
      movingTimeSeconds: 3600,
      elapsedTimeSeconds: 3900,
      averageHeartrate: 155,
      maxHeartrate: 182,
      averageWatts: 195,
      sufferScore: 65,
      trainingLoad: 75,
      loadSource: 'suffer_score',
    });
    expect(enriched.trainingLoad).toBe(75);
  });

  it('lists by athlete and by team with optional pagination', async () => {
    mockPrimaryGo
      .mockResolvedValueOnce({ data: [{ externalId: 'act-1' }], cursor: 'c1' })
      .mockResolvedValueOnce({ data: [], cursor: null });
    expect(await repo.listByAthlete('org-1', 'ath-1')).toEqual({
      items: [{ externalId: 'act-1' }],
      cursor: 'c1',
    });
    expect(await repo.listByAthlete('org-1', 'ath-1', { limit: 5, cursor: 'c1' })).toEqual({
      items: [],
      cursor: undefined,
    });

    mockByTeamGo
      .mockResolvedValueOnce({ data: [{ externalId: 'act-1' }], cursor: 'c2' })
      .mockResolvedValueOnce({ data: [], cursor: null });
    expect(await repo.listByTeam('org-1', 't1')).toEqual({
      items: [{ externalId: 'act-1' }],
      cursor: 'c2',
    });
    expect(await repo.listByTeam('org-1', 't1', { limit: 10, cursor: 'c2' })).toEqual({
      items: [],
      cursor: undefined,
    });
  });

  it('deletes all activities for an athlete on opt-out', async () => {
    mockPrimaryGo.mockResolvedValueOnce({
      data: [
        { activityDate: '2027-06-10', externalId: 'act-1' },
        { activityDate: '2027-06-12', externalId: 'act-2' },
      ],
      cursor: null,
    });
    mockDeleteGo.mockResolvedValue({});

    const deleted = await repo.deleteByAthlete('org-1', 'ath-1');
    expect(deleted).toBe(2);
    expect(RiderActivityEntity.delete).toHaveBeenCalledTimes(2);
  });
});

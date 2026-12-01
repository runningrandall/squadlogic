const mockPutGo = vi.fn();
const mockGetGo = vi.fn();
const mockPrimaryGo = vi.fn();
const mockByAthleteGo = vi.fn();
const mockDeleteGo = vi.fn();

vi.mock('../../entities/athlete-goal.js', () => ({
  AthleteGoalEntity: {
    put: vi.fn(() => ({ go: mockPutGo })),
    get: vi.fn(() => ({ go: mockGetGo })),
    delete: vi.fn(() => ({ go: mockDeleteGo })),
    query: {
      primary: vi.fn(() => ({ go: mockPrimaryGo })),
      byAthlete: vi.fn(() => ({ go: mockByAthleteGo })),
    },
  },
}));

const { AthleteGoalDynamoRepository } = await import('../athlete-goal-dynamo-repository.js');

describe('AthleteGoalDynamoRepository', () => {
  let repo: InstanceType<typeof AthleteGoalDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new AthleteGoalDynamoRepository();
  });

  it('upserts, fetches, lists by season/athlete, and deletes goals', async () => {
    const baseData = {
      organizationId: 'org-1',
      seasonYear: 2027,
      athleteId: 'ath-1',
      teamId: 't1',
      primaryFocus: 'finish_races' as const,
      categoryTier: 'freshman_jvb' as const,
      targetEventName: 'State Champs',
      targetEventDate: '2027-10-23',
      committedDaysPerWeek: 3,
      committedHoursPerWeek: 4,
      riderStatement: 'Finish strong',
      skillGoal: 'Cornering',
      coachNotes: 'Great attitude',
      status: 'active' as const,
      submittedBy: 'coach' as const,
      targetWeeklyHours: 4,
      targetWeeklyMiles: 25,
      targetWeeklyElevationFeet: 2000,
      targetPeakCtl: 30,
      baseline: {
        capturedAt: '2027-04-01T00:00:00Z',
        startingCtl: 12,
        baselineWeeklyHours: 2.5,
        baselineWeeklyMiles: 15,
        baselineWeeklyElevationFeet: 1000,
        baselineTimeTrialSeconds: null,
        baselineSkillAverage: null,
      },
    };

    mockPutGo.mockResolvedValueOnce({ data: baseData });
    const upserted = await repo.upsert(baseData);
    expect(upserted.riderStatement).toBe('Finish strong');

    // Minimal optional fields (all nulls)
    const minimalData = {
      ...baseData,
      targetEventName: null,
      targetEventDate: null,
      skillGoal: null,
      coachNotes: null,
      targetWeeklyHours: null,
      targetWeeklyMiles: null,
      targetWeeklyElevationFeet: null,
      targetPeakCtl: null,
      baseline: null,
    };
    mockPutGo.mockResolvedValueOnce({ data: minimalData });
    const upsertedMin = await repo.upsert(minimalData);
    expect(upsertedMin.baseline).toBeNull();

    mockGetGo.mockResolvedValueOnce({ data: { ...baseData, targetEventName: undefined } });
    const fetched = await repo.getByAthleteAndSeason('org-1', 2027, 'ath-1');
    expect(fetched?.targetEventName).toBeNull();

    mockGetGo.mockResolvedValueOnce({ data: null });
    expect(await repo.getByAthleteAndSeason('org-1', 2027, 'missing')).toBeNull();

    mockPrimaryGo
      .mockResolvedValueOnce({ data: [baseData], cursor: 'c1' })
      .mockResolvedValueOnce({ data: [], cursor: null });
    expect(await repo.listBySeason('org-1', 2027, { limit: 10, cursor: 'prev' })).toEqual({
      items: [expect.objectContaining({ athleteId: 'ath-1' })],
      cursor: 'c1',
    });
    expect(await repo.listBySeason('org-1', 2027)).toEqual({
      items: [],
      cursor: undefined,
    });

    mockByAthleteGo
      .mockResolvedValueOnce({ data: [baseData], cursor: 'c2' })
      .mockResolvedValueOnce({ data: [], cursor: null });
    expect(await repo.listByAthlete('org-1', 'ath-1', { limit: 5, cursor: 'x' })).toEqual({
      items: [expect.objectContaining({ seasonYear: 2027 })],
      cursor: 'c2',
    });
    expect(await repo.listByAthlete('org-1', 'ath-1')).toEqual({
      items: [],
      cursor: undefined,
    });

    mockDeleteGo.mockResolvedValueOnce({});
    await repo.delete('org-1', 2027, 'ath-1');
    expect(mockDeleteGo).toHaveBeenCalled();
  });
});

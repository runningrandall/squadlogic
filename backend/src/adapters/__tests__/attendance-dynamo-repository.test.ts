const mockGo = vi.fn();

vi.mock('../../entities/attendance.js', () => ({
  AttendanceEntity: {
    put: vi.fn(() => ({ go: mockGo })),
    get: vi.fn(() => ({ go: mockGo })),
    query: {
      primary: vi.fn(() => ({ go: mockGo })),
      byAthlete: vi.fn(() => ({ go: mockGo })),
    },
  },
}));
vi.mock('../../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: {} } }));

const { AttendanceDynamoRepository } = await import('../attendance-dynamo-repository.js');

const mockRec = {
  organizationId: 'org-1',
  eventId: 'ev-1',
  teamId: 'team-1',
  athleteId: 'ath-1',
  eventDate: '2027-06-01',
  groupId: 'g-1',
  abcdePassed: true,
  checkedInAt: '2027-06-01T23:30:00.000Z',
  checkedOutAt: '2027-06-02T01:30:00.000Z',
  checkedInBy: 'rl-1',
  clientMutationId: 'mut-1',
  notes: 'All good',
  createdAt: '',
  updatedAt: '',
};

describe('AttendanceDynamoRepository', () => {
  let repo: InstanceType<typeof AttendanceDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new AttendanceDynamoRepository();
  });

  it('upserts, gets, and lists attendance by event and athlete', async () => {
    mockGo.mockResolvedValueOnce({ data: mockRec });
    expect(
      await repo.upsert('org-1', 'ev-1', 'team-1', '2027-06-01', 'rl-1', {
        athleteId: 'ath-1',
        groupId: 'g-1',
        abcdePassed: true,
        checkedInAt: '2027-06-01T23:30:00.000Z',
        checkedOutAt: '2027-06-02T01:30:00.000Z',
        clientMutationId: 'mut-1',
        notes: 'All good',
      }),
    ).toEqual(mockRec);

    mockGo.mockResolvedValueOnce({ data: mockRec });
    await repo.upsert('org-1', 'ev-1', 'team-1', '2027-06-01', 'rl-1', {
      athleteId: 'ath-1',
      abcdePassed: false,
      clientMutationId: 'mut-2',
    });

    mockGo.mockResolvedValueOnce({ data: mockRec });
    expect(await repo.getByEventAndAthlete('org-1', 'ev-1', 'ath-1')).toEqual(mockRec);

    mockGo.mockResolvedValueOnce({ data: null });
    expect(await repo.getByEventAndAthlete('org-1', 'ev-1', 'missing')).toBeNull();

    mockGo.mockResolvedValueOnce({ data: [mockRec], cursor: 'c1' });
    expect(await repo.listByEvent('org-1', 'ev-1', { limit: 10, cursor: 'c0' })).toEqual({
      items: [mockRec],
      cursor: 'c1',
    });

    mockGo.mockResolvedValueOnce({ data: [], cursor: null });
    expect(await repo.listByEvent('org-1', 'ev-1')).toEqual({ items: [], cursor: undefined });

    mockGo.mockResolvedValueOnce({ data: [mockRec], cursor: 'a1' });
    expect(await repo.listByAthlete('org-1', 'ath-1', { limit: 10, cursor: 'c0' })).toEqual({
      items: [mockRec],
      cursor: 'a1',
    });

    mockGo.mockResolvedValueOnce({ data: [], cursor: null });
    expect(await repo.listByAthlete('org-1', 'ath-1')).toEqual({ items: [], cursor: undefined });
  });
});

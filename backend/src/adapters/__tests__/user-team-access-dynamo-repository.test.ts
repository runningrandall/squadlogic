import { trace } from '../../test-utils/trace.js';

const mockGo = vi.fn();
const mockSet = vi.fn(() => ({ go: mockGo }));
const mockPrimaryQuery = vi.fn(() => ({ go: mockGo }));
const mockByTeamQuery = vi.fn(() => ({ go: mockGo }));
const mockScan = vi.fn();

vi.mock('../../entities/user-team-access.js', () => ({
  UserTeamAccessEntity: {
    query: {
      primary: mockPrimaryQuery,
      byTeam: mockByTeamQuery,
    },
    scan: mockScan,
    get: vi.fn(() => ({ go: mockGo })),
    put: vi.fn(() => ({ go: mockGo })),
    patch: vi.fn(() => ({ set: mockSet })),
  },
}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));

const { UserTeamAccessDynamoRepository } = await import(
  '../user-team-access-dynamo-repository.js'
);
const { UserTeamAccessEntity } = await import(
  '../../entities/user-team-access.js'
);

const sampleRow = {
  organizationId: 'org-1',
  userId: 'user-1',
  teamId: 'team-a',
  role: 'TeamAdmin' as const,
  status: 'active' as const,
  linkedCoachId: 'coach-1',
  createdAt: '2026-12-12T00:00:00.000Z',
  updatedAt: '2026-12-12T00:00:00.000Z',
};

describe('UserTeamAccessDynamoRepository', () => {
  let repo: InstanceType<typeof UserTeamAccessDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new UserTeamAccessDynamoRepository();
  });

  it('listByUser executes a single DynamoDB Query on primary(organizationId, userId) with zero Scans', async () => {
    trace("NFR-006-AC-1");
    mockGo.mockResolvedValueOnce({ data: [sampleRow] });

    const rows = await repo.listByUser('org-1', 'user-1');

    expect(rows).toEqual([sampleRow]);
    expect(mockPrimaryQuery).toHaveBeenCalledTimes(1);
    expect(mockPrimaryQuery).toHaveBeenCalledWith({
      organizationId: 'org-1',
      userId: 'user-1',
    });
    expect(mockGo).toHaveBeenCalledWith({ pages: 'all' });
    expect(mockScan).not.toHaveBeenCalled();
  });

  it('listByTeam executes a single GSI1 Query on byTeam(organizationId, teamId) with zero Scans', async () => {
    trace("NFR-006-AC-1");
    mockGo.mockResolvedValueOnce({ data: [sampleRow] });

    const rows = await repo.listByTeam('org-1', 'team-a');

    expect(rows).toEqual([sampleRow]);
    expect(mockByTeamQuery).toHaveBeenCalledTimes(1);
    expect(mockByTeamQuery).toHaveBeenCalledWith({
      organizationId: 'org-1',
      teamId: 'team-a',
    });
    expect(mockGo).toHaveBeenCalledWith({ pages: 'all' });
    expect(mockScan).not.toHaveBeenCalled();
  });

  it('getByUserAndTeam returns matching row or null', async () => {
    mockGo.mockResolvedValueOnce({ data: sampleRow });
    expect(await repo.getByUserAndTeam('org-1', 'user-1', 'team-a')).toEqual(
      sampleRow,
    );

    mockGo.mockResolvedValueOnce({ data: null });
    expect(await repo.getByUserAndTeam('org-1', 'user-1', 'team-z')).toBeNull();
  });

  it('upsert writes active row with optional linkedCoachId', async () => {
    mockGo.mockResolvedValueOnce({ data: sampleRow });
    const withCoach = await repo.upsert({
      organizationId: 'org-1',
      userId: 'user-1',
      teamId: 'team-a',
      role: 'TeamAdmin',
      linkedCoachId: 'coach-1',
    });
    expect(withCoach).toEqual(sampleRow);
    expect(UserTeamAccessEntity.put).toHaveBeenCalledWith({
      organizationId: 'org-1',
      userId: 'user-1',
      teamId: 'team-a',
      role: 'TeamAdmin',
      status: 'active',
      linkedCoachId: 'coach-1',
    });

    const withoutCoachRow = { ...sampleRow, linkedCoachId: undefined };
    mockGo.mockResolvedValueOnce({ data: withoutCoachRow });
    await repo.upsert({
      organizationId: 'org-1',
      userId: 'user-1',
      teamId: 'team-a',
      role: 'RideLeader',
    });
    expect(UserTeamAccessEntity.put).toHaveBeenLastCalledWith({
      organizationId: 'org-1',
      userId: 'user-1',
      teamId: 'team-a',
      role: 'RideLeader',
      status: 'active',
    });
  });

  it('upsert persists Parent and Athlete family roles without linkedCoachId', async () => {
    trace("FR-026-AC-1");
    const parentRow = {
      ...sampleRow,
      userId: 'parent-1',
      role: 'Parent' as const,
      linkedCoachId: undefined,
    };
    mockGo.mockResolvedValueOnce({ data: parentRow });
    const savedParent = await repo.upsert({
      organizationId: 'org-1',
      userId: 'parent-1',
      teamId: 'team-a',
      role: 'Parent',
    });
    expect(savedParent).toEqual(parentRow);
    expect(UserTeamAccessEntity.put).toHaveBeenLastCalledWith({
      organizationId: 'org-1',
      userId: 'parent-1',
      teamId: 'team-a',
      role: 'Parent',
      status: 'active',
    });

    const athleteRow = {
      ...sampleRow,
      userId: 'athlete-1',
      role: 'Athlete' as const,
      linkedCoachId: undefined,
    };
    mockGo.mockResolvedValueOnce({ data: athleteRow });
    const savedAthlete = await repo.upsert({
      organizationId: 'org-1',
      userId: 'athlete-1',
      teamId: 'team-a',
      role: 'Athlete',
    });
    expect(savedAthlete).toEqual(athleteRow);
    expect(UserTeamAccessEntity.put).toHaveBeenLastCalledWith({
      organizationId: 'org-1',
      userId: 'athlete-1',
      teamId: 'team-a',
      role: 'Athlete',
      status: 'active',
    });
  });

  it('softRevoke updates status to revoked with timestamp and revoker without deleting', async () => {
    const revokedRow = {
      ...sampleRow,
      status: 'revoked' as const,
      revokedAt: '2026-12-13T00:00:00.000Z',
      revokedByUserId: 'admin-1',
    };
    mockGo
      .mockResolvedValueOnce({ data: sampleRow })
      .mockResolvedValueOnce({ data: revokedRow });

    const res = await repo.softRevoke('org-1', 'user-1', 'team-a', 'admin-1');
    expect(res).toEqual(revokedRow);
    expect(UserTeamAccessEntity.patch).toHaveBeenCalledWith({
      organizationId: 'org-1',
      userId: 'user-1',
      teamId: 'team-a',
    });
    expect(mockSet).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'revoked',
        revokedByUserId: 'admin-1',
      }),
    );

    // Returns null when record does not exist
    mockGo.mockResolvedValueOnce({ data: null });
    expect(
      await repo.softRevoke('org-1', 'user-1', 'team-missing', 'admin-1'),
    ).toBeNull();

    // Returns null if patch yields empty data
    mockGo
      .mockResolvedValueOnce({ data: sampleRow })
      .mockResolvedValueOnce({ data: null });
    expect(
      await repo.softRevoke('org-1', 'user-1', 'team-a', 'admin-1'),
    ).toBeNull();
  });
});

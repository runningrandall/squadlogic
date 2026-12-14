import { trace } from '../../test-utils/trace.js';

const mockGo = vi.fn();
const mockSet = vi.fn(() => ({ go: mockGo }));
const mockPrimaryQuery = vi.fn(() => ({ go: mockGo }));
const mockByAthleteQuery = vi.fn(() => ({ go: mockGo }));
const mockScan = vi.fn();

vi.mock('../../entities/guardian-link.js', () => ({
  GuardianLinkEntity: {
    query: {
      primary: mockPrimaryQuery,
      byAthlete: mockByAthleteQuery,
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

const { GuardianLinkDynamoRepository } = await import(
  '../guardian-link-dynamo-repository.js'
);
const { GuardianLinkEntity } = await import('../../entities/guardian-link.js');

const sampleLink = {
  organizationId: 'org-1',
  parentUserId: 'parent-1',
  athleteId: 'ath-1',
  relationship: 'parent' as const,
  status: 'active' as const,
  createdAt: '2026-12-14T00:00:00.000Z',
  updatedAt: '2026-12-14T00:00:00.000Z',
};

describe('GuardianLinkDynamoRepository', () => {
  let repo: InstanceType<typeof GuardianLinkDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new GuardianLinkDynamoRepository();
  });

  it('upsert writes active guardian link with default parent or explicit guardian relationship', async () => {
    trace("FR-026-AC-1");
    mockGo.mockResolvedValueOnce({ data: sampleLink });
    const createdDefault = await repo.upsert({
      organizationId: 'org-1',
      parentUserId: 'parent-1',
      athleteId: 'ath-1',
    });

    expect(createdDefault).toEqual(sampleLink);
    expect(GuardianLinkEntity.put).toHaveBeenCalledWith({
      organizationId: 'org-1',
      parentUserId: 'parent-1',
      athleteId: 'ath-1',
      relationship: 'parent',
      status: 'active',
    });

    const guardianLink = { ...sampleLink, relationship: 'guardian' as const };
    mockGo.mockResolvedValueOnce({ data: guardianLink });
    const createdGuardian = await repo.upsert({
      organizationId: 'org-1',
      parentUserId: 'parent-1',
      athleteId: 'ath-1',
      relationship: 'guardian',
    });

    expect(createdGuardian).toEqual(guardianLink);
    expect(GuardianLinkEntity.put).toHaveBeenLastCalledWith({
      organizationId: 'org-1',
      parentUserId: 'parent-1',
      athleteId: 'ath-1',
      relationship: 'guardian',
      status: 'active',
    });
  });

  it('get returns matching link or null when missing', async () => {
    mockGo.mockResolvedValueOnce({ data: sampleLink });
    expect(await repo.get('org-1', 'parent-1', 'ath-1')).toEqual(sampleLink);
    expect(GuardianLinkEntity.get).toHaveBeenCalledWith({
      organizationId: 'org-1',
      parentUserId: 'parent-1',
      athleteId: 'ath-1',
    });

    mockGo.mockResolvedValueOnce({ data: null });
    expect(await repo.get('org-1', 'parent-1', 'ath-missing')).toBeNull();
  });

  it('listByParent executes a single primary Query on (organizationId, parentUserId) with zero Scans', async () => {
    trace("FR-026-AC-1");
    mockGo.mockResolvedValueOnce({ data: [sampleLink] });

    const rows = await repo.listByParent('org-1', 'parent-1');

    expect(rows).toEqual([sampleLink]);
    expect(mockPrimaryQuery).toHaveBeenCalledTimes(1);
    expect(mockPrimaryQuery).toHaveBeenCalledWith({
      organizationId: 'org-1',
      parentUserId: 'parent-1',
    });
    expect(mockGo).toHaveBeenCalledWith({ pages: 'all' });
    expect(mockScan).not.toHaveBeenCalled();
  });

  it('listByAthlete executes a single GSI1 Query on byAthlete(organizationId, athleteId) with zero Scans', async () => {
    trace("FR-026-AC-1");
    mockGo.mockResolvedValueOnce({ data: [sampleLink] });

    const rows = await repo.listByAthlete('org-1', 'ath-1');

    expect(rows).toEqual([sampleLink]);
    expect(mockByAthleteQuery).toHaveBeenCalledTimes(1);
    expect(mockByAthleteQuery).toHaveBeenCalledWith({
      organizationId: 'org-1',
      athleteId: 'ath-1',
    });
    expect(mockGo).toHaveBeenCalledWith({ pages: 'all' });
    expect(mockScan).not.toHaveBeenCalled();
  });

  it('softRevoke transitions existing link to revoked and returns null when missing or patch returns empty', async () => {
    trace("FR-026-AC-1");
    const revokedLink = { ...sampleLink, status: 'revoked' as const };
    mockGo
      .mockResolvedValueOnce({ data: sampleLink })
      .mockResolvedValueOnce({ data: revokedLink });

    const revoked = await repo.softRevoke('org-1', 'parent-1', 'ath-1');
    expect(revoked).toEqual(revokedLink);
    expect(GuardianLinkEntity.patch).toHaveBeenCalledWith({
      organizationId: 'org-1',
      parentUserId: 'parent-1',
      athleteId: 'ath-1',
    });
    expect(mockSet).toHaveBeenCalledWith({ status: 'revoked' });

    mockGo.mockResolvedValueOnce({ data: null });
    expect(await repo.softRevoke('org-1', 'parent-1', 'ath-missing')).toBeNull();

    mockGo
      .mockResolvedValueOnce({ data: sampleLink })
      .mockResolvedValueOnce({ data: null });
    expect(await repo.softRevoke('org-1', 'parent-1', 'ath-1')).toBeNull();
  });
});

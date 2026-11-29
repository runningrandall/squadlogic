const mockCreateGo = vi.fn();
const mockQueryGo = vi.fn();

vi.mock('../../entities/teams-sync-log.js', () => ({
  TeamsSyncLogEntity: {
    create: vi.fn(() => ({ go: mockCreateGo })),
    query: {
      byTeam: vi.fn(() => ({ go: mockQueryGo })),
    },
  },
}));

const { TeamsSyncLogEntity } = await import('../../entities/teams-sync-log.js');
const { TeamsSyncLogDynamoRepository } = await import('../teams-sync-log-dynamo-repository.js');

describe('TeamsSyncLogDynamoRepository', () => {
  let repo: InstanceType<typeof TeamsSyncLogDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new TeamsSyncLogDynamoRepository();
  });

  it('creates log with default 90-day TTL and optional details', async () => {
    mockCreateGo.mockResolvedValueOnce({
      data: {
        syncId: 's1',
        organizationId: 'org-1',
        teamId: 't1',
        action: 'webhook_post',
        status: 'success',
        summary: 'Posted',
        createdAt: '2027-01-01T00:00:00.000Z',
      },
    });

    const created = await repo.create({
      syncId: 's1',
      organizationId: 'org-1',
      teamId: 't1',
      action: 'webhook_post',
      status: 'success',
      summary: 'Posted',
      details: { channel: 'announcements' },
    });

    expect(created.syncId).toBe('s1');
    expect(TeamsSyncLogEntity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        syncId: 's1',
        details: { channel: 'announcements' },
        ttl: expect.any(Number),
      }),
    );

    mockCreateGo.mockResolvedValueOnce({ data: { syncId: 's2' } });
    await repo.create({
      syncId: 's2',
      organizationId: 'org-1',
      teamId: 't1',
      action: 'roster_sync',
      status: 'warning',
      summary: 'Warn',
      ttl: 123456,
    });
    expect(TeamsSyncLogEntity.create).toHaveBeenLastCalledWith(
      expect.objectContaining({ syncId: 's2', ttl: 123456 }),
    );
  });

  it('lists logs by team with default and explicit pagination options', async () => {
    mockQueryGo.mockResolvedValueOnce({ data: [{ syncId: 's1' }], cursor: 'next-1' });
    const page1 = await repo.listByTeam('org-1', 't1');
    expect(page1).toEqual({ items: [{ syncId: 's1' }], cursor: 'next-1' });
    expect(mockQueryGo).toHaveBeenCalledWith({ limit: 50 });

    mockQueryGo.mockResolvedValueOnce({ data: [], cursor: null });
    const page2 = await repo.listByTeam('org-1', 't1', { limit: 10, cursor: 'next-1' });
    expect(page2).toEqual({ items: [], cursor: undefined });
    expect(mockQueryGo).toHaveBeenCalledWith({ limit: 10, cursor: 'next-1' });
  });
});

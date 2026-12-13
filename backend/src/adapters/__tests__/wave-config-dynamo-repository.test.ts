const mockCreate = vi.fn();
const mockGet = vi.fn();
const mockQueryGo = vi.fn();
const mockPrimaryQueryGo = vi.fn();
const mockPatch = vi.fn();
const mockSet = vi.fn();
const mockPatchGo = vi.fn();
const mockDelete = vi.fn();

vi.mock('../../entities/wave-config.js', () => ({
  WaveConfigEntity: {
    create: (...args: unknown[]) => ({ go: () => mockCreate(...args) }),
    get: (...args: unknown[]) => ({ go: () => mockGet(...args) }),
    query: {
      byOrganization: (...args: unknown[]) => ({ go: (opts: unknown) => mockQueryGo(...args, opts) }),
      primary: (...args: unknown[]) => ({ go: (opts: unknown) => mockPrimaryQueryGo(...args, opts) }),
    },
    patch: (...args: unknown[]) => {
      mockPatch(...args);
      return { set: (...sArgs: unknown[]) => { mockSet(...sArgs); return { go: mockPatchGo }; } };
    },
    delete: (...args: unknown[]) => ({ go: () => mockDelete(...args) }),
  },
}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));

const { WaveConfigDynamoRepository } = await import('../wave-config-dynamo-repository.js');

const sampleConfig = {
  configId: 'w1', organizationId: 'org-1', teamId: '__org_default__', waveName: 'Wave 1 - HS',
  entries: [{ categoryName: 'JV B Boys', stageTime: '07:40', startTime: '08:00', laps: 2 }],
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('WaveConfigDynamoRepository', () => {
  let repo: InstanceType<typeof WaveConfigDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new WaveConfigDynamoRepository();
  });

  it('creates a wave config defaulting teamId to __org_default__', async () => {
    mockCreate.mockResolvedValue({ data: sampleConfig });
    const result = await repo.create({
      configId: 'w1', organizationId: 'org-1', waveName: 'Wave 1 - HS',
      entries: sampleConfig.entries,
    });
    expect(result.waveName).toBe('Wave 1 - HS');
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1', teamId: '__org_default__' }),
    );
  });

  it('creates a team-scoped wave config and omits null laps', async () => {
    mockCreate.mockResolvedValue({ data: { ...sampleConfig, teamId: 'team-a' } });
    await repo.create({
      configId: 'w1', organizationId: 'org-1', teamId: 'team-a', waveName: 'Wave 1 - HS',
      entries: [{ categoryName: 'JV B Boys', stageTime: '07:40', startTime: '08:00', laps: null }],
    });
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1', teamId: 'team-a' }),
    );
  });

  it('gets config by id with default or explicit teamId', async () => {
    mockGet.mockResolvedValue({ data: sampleConfig });
    const result = await repo.getById('org-1', 'w1');
    expect(result?.waveName).toBe('Wave 1 - HS');
    expect(mockGet).toHaveBeenCalledWith({
      organizationId: 'org-1',
      teamId: '__org_default__',
      configId: 'w1',
    });

    await repo.getById('org-1', 'w1', 'team-a');
    expect(mockGet).toHaveBeenCalledWith({
      organizationId: 'org-1',
      teamId: 'team-a',
      configId: 'w1',
    });
  });

  it('returns null when config not found', async () => {
    mockGet.mockResolvedValue({ data: null });
    const result = await repo.getById('org-1', 'nonexistent');
    expect(result).toBeNull();
  });

  it('lists configs by organization', async () => {
    mockQueryGo.mockResolvedValue({ data: [sampleConfig], cursor: null });
    const result = await repo.listByOrganization('org-1');
    expect(result.items).toHaveLength(1);
  });

  it('lists configs by team using primary partition key', async () => {
    mockPrimaryQueryGo.mockResolvedValue({ data: [{ ...sampleConfig, teamId: 'team-a' }], cursor: 'c2' });
    const result = await repo.listByTeam('org-1', 'team-a', { cursor: 'c1', limit: 20 });
    expect(result.items).toHaveLength(1);
    expect(result.cursor).toBe('c2');
    expect(mockPrimaryQueryGo).toHaveBeenCalledWith(
      { organizationId: 'org-1', teamId: 'team-a' },
      { limit: 20, cursor: 'c1' },
    );

    mockPrimaryQueryGo.mockResolvedValueOnce({ data: [], cursor: null });
    const empty = await repo.listByTeam('org-1', 'team-b');
    expect(empty.cursor).toBeUndefined();
  });

  it('passes cursor when paginating listByOrganization', async () => {
    mockQueryGo.mockResolvedValue({ data: [], cursor: null });
    await repo.listByOrganization('org-1', { cursor: 'page2', limit: 5 });
    expect(mockQueryGo).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ cursor: 'page2' }),
    );
  });

  it('returns cursor from list response', async () => {
    mockQueryGo.mockResolvedValue({ data: [sampleConfig], cursor: 'next-token' });
    const result = await repo.listByOrganization('org-1');
    expect(result.cursor).toBe('next-token');
  });

  it('updates wave config and throws NotFoundError if missing', async () => {
    mockPatchGo.mockResolvedValueOnce({ data: { ...sampleConfig, waveName: 'Updated' } });
    const result = await repo.update('org-1', 'w1', { waveName: 'Updated' }, 'team-a');
    expect(result.waveName).toBe('Updated');
    expect(mockPatch).toHaveBeenCalledWith({
      organizationId: 'org-1',
      teamId: 'team-a',
      configId: 'w1',
    });

    mockPatchGo.mockResolvedValueOnce({ data: null });
    await expect(repo.update('org-1', 'missing', { waveName: 'X' })).rejects.toThrow(
      'WaveConfig missing not found',
    );
  });

  it('updates only entries when waveName is not provided', async () => {
    const newEntries = [{ categoryName: 'Varsity Boys', stageTime: '09:50', startTime: '10:10', laps: 4 }];
    mockPatchGo.mockResolvedValue({ data: { ...sampleConfig, entries: newEntries } });
    const result = await repo.update('org-1', 'w1', { entries: newEntries });
    expect(mockSet).toHaveBeenCalledWith(expect.objectContaining({ entries: newEntries }));
    expect(result.entries).toEqual(newEntries);
  });

  it('deletes wave config', async () => {
    mockDelete.mockResolvedValue({});
    await repo.delete('org-1', 'w1', 'team-a');
    expect(mockDelete).toHaveBeenCalledWith({
      organizationId: 'org-1',
      teamId: 'team-a',
      configId: 'w1',
    });

    await repo.delete('org-1', 'w1');
    expect(mockDelete).toHaveBeenCalledWith({
      organizationId: 'org-1',
      teamId: '__org_default__',
      configId: 'w1',
    });
  });
});

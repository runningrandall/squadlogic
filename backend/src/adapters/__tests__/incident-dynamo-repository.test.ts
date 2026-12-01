import { NotFoundError } from '../../lib/errors.js';

const mockGo = vi.fn();
const mockSet = vi.fn(() => ({ go: mockGo }));

vi.mock('../../entities/incident.js', () => ({
  IncidentEntity: {
    create: vi.fn(() => ({ go: mockGo })),
    get: vi.fn(() => ({ go: mockGo })),
    query: { byTeam: vi.fn(() => ({ go: mockGo })) },
    patch: vi.fn(() => ({ set: mockSet })),
  },
}));
vi.mock('../../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: {} } }));

const { IncidentDynamoRepository } = await import('../incident-dynamo-repository.js');

const mockIncident = {
  incidentId: 'inc-1',
  organizationId: 'org-1',
  teamId: 'team-1',
  eventId: 'ev-1',
  athleteId: 'ath-1',
  occurredAt: '2027-06-01T23:50:00.000Z',
  severity: 'minor' as const,
  description: 'Scraped knee on corner',
  actionTaken: 'Cleaned and bandaged',
  pitzoneFiled: false,
  reportedBy: 'rl-1',
  clientMutationId: 'mut-inc-1',
  createdAt: '',
  updatedAt: '',
};

describe('IncidentDynamoRepository', () => {
  let repo: InstanceType<typeof IncidentDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new IncidentDynamoRepository();
  });

  it('creates, gets, lists, and updates incidents', async () => {
    mockGo.mockResolvedValueOnce({ data: mockIncident });
    expect(await repo.create(mockIncident)).toEqual(mockIncident);

    mockGo.mockResolvedValueOnce({ data: mockIncident });
    await repo.create({
      incidentId: 'inc-2',
      organizationId: 'org-1',
      teamId: 'team-1',
      athleteId: 'ath-1',
      occurredAt: '2027-06-01T23:50:00.000Z',
      severity: 'minor',
      description: 'Flat',
      actionTaken: 'Swapped tube',
      reportedBy: 'rl-1',
    });

    mockGo.mockResolvedValueOnce({ data: mockIncident });
    expect(await repo.getById('org-1', 'inc-1')).toEqual(mockIncident);

    mockGo.mockResolvedValueOnce({ data: null });
    expect(await repo.getById('org-1', 'missing')).toBeNull();

    mockGo.mockResolvedValueOnce({ data: [mockIncident], cursor: 'c1' });
    expect(await repo.listByTeam('org-1', 'team-1', { limit: 10, cursor: 'c0' })).toEqual({
      items: [mockIncident],
      cursor: 'c1',
    });

    mockGo.mockResolvedValueOnce({ data: [], cursor: null });
    expect(await repo.listByTeam('org-1', 'team-1')).toEqual({ items: [], cursor: undefined });

    mockGo.mockResolvedValueOnce({ data: { ...mockIncident, pitzoneFiled: true } });
    expect((await repo.update('org-1', 'inc-1', { pitzoneFiled: true })).pitzoneFiled).toBe(true);

    mockGo.mockResolvedValueOnce({ data: null });
    await expect(repo.update('org-1', 'missing', { pitzoneFiled: true })).rejects.toThrow(
      NotFoundError,
    );
  });
});

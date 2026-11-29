import { NotFoundError } from '../../lib/errors.js';

const mockGo = vi.fn();
const mockSet = vi.fn(() => ({ go: mockGo }));

vi.mock('../../entities/practice-event.js', () => ({
  PracticeEventEntity: {
    create: vi.fn(() => ({ go: mockGo })),
    get: vi.fn(() => ({ go: mockGo })),
    query: { byTeam: vi.fn(() => ({ go: mockGo })) },
    patch: vi.fn(() => ({ set: mockSet })),
    delete: vi.fn(() => ({ go: mockGo })),
  },
}));
vi.mock('../../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: {} } }));

const { PracticeEventDynamoRepository } = await import('../practice-event-dynamo-repository.js');

const mockEvent = {
  eventId: 'ev-1',
  organizationId: 'org-1',
  teamId: 'team-1',
  type: 'practice' as const,
  title: 'Tuesday Practice',
  startsAt: '2027-06-01T23:30:00.000Z',
  endsAt: '2027-06-02T01:30:00.000Z',
  locationName: 'Corner Canyon',
  trailheadUrl: 'https://maps.google.com',
  trailSyncBooked: true,
  weatherStatus: 'scheduled' as const,
  weatherNote: 'Clear',
  sessionPlan: { warmup: '10m', skillFocus: 'Corners', mainSet: 'Z2', coachNotes: '' },
  createdAt: '',
  updatedAt: '',
};

describe('PracticeEventDynamoRepository', () => {
  let repo: InstanceType<typeof PracticeEventDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new PracticeEventDynamoRepository();
  });

  it('creates, gets, lists, updates, and deletes practice events', async () => {
    mockGo.mockResolvedValueOnce({ data: mockEvent });
    expect(await repo.create(mockEvent)).toEqual(mockEvent);

    mockGo.mockResolvedValueOnce({ data: mockEvent });
    await repo.create({
      eventId: 'ev-2',
      organizationId: 'org-1',
      teamId: 'team-1',
      type: 'skills',
      title: 'Skills',
      startsAt: '2027-06-01T23:30:00.000Z',
      endsAt: '2027-06-02T01:30:00.000Z',
      locationName: 'Park',
      trailSyncBooked: false,
      weatherStatus: 'scheduled',
    });

    mockGo.mockResolvedValueOnce({ data: mockEvent });
    expect(await repo.getById('org-1', 'ev-1')).toEqual(mockEvent);

    mockGo.mockResolvedValueOnce({ data: null });
    expect(await repo.getById('org-1', 'missing')).toBeNull();

    mockGo.mockResolvedValueOnce({ data: [mockEvent], cursor: 'c1' });
    expect(await repo.listByTeam('org-1', 'team-1', { limit: 10, cursor: 'c0' })).toEqual({
      items: [mockEvent],
      cursor: 'c1',
    });

    mockGo.mockResolvedValueOnce({ data: [], cursor: null });
    expect(await repo.listByTeam('org-1', 'team-1')).toEqual({ items: [], cursor: undefined });

    mockGo.mockResolvedValueOnce({ data: mockEvent });
    expect(await repo.update('org-1', 'ev-1', { weatherStatus: 'cancelled' })).toEqual(mockEvent);

    mockGo.mockResolvedValueOnce({ data: null });
    await expect(repo.update('org-1', 'missing', { weatherStatus: 'cancelled' })).rejects.toThrow(
      NotFoundError,
    );

    mockGo.mockResolvedValueOnce({});
    await repo.delete('org-1', 'ev-1');
  });
});

import Fastify from 'fastify';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';

const mockService = {
  buildTeamIcsFeed: vi.fn(),
  createEvent: vi.fn(),
  listEventsByTeam: vi.fn(),
  getEvent: vi.fn(),
  updateEvent: vi.fn(),
  deleteEvent: vi.fn(),
};

vi.mock('../../../adapters/practice-event-dynamo-repository.js', () => ({
  PracticeEventDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/team-brand-profile-dynamo-repository.js', () => ({
  TeamBrandProfileDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/team-dynamo-repository.js', () => ({
  TeamDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/eventbridge-publisher.js', () => ({
  EventBridgePublisher: vi.fn(),
}));
vi.mock('../../../application/practice-event-service.js', () => ({
  PracticeEventService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: {} } }));
vi.mock('../../../lib/eventbridge.js', () => ({ putEvent: vi.fn(), eventBridgeClient: {} }));

const { default: practiceEventRoutes } = await import('../routes.js');

const adminHeaders = { 'x-user-role': 'OrgAdmin', 'x-organization-id': 'org-1' };
const rideLeaderHeaders = { 'x-user-role': 'RideLeader', 'x-organization-id': 'org-1' };

describe('PracticeEvent routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(practiceEventRoutes);
  });

  it('serves public .ics calendar feed without auth headers', async () => {
    mockService.buildTeamIcsFeed.mockResolvedValue('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n');
    const res = await app.inject({
      method: 'GET',
      url: '/public/calendars/org-1/team-1.ics',
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/calendar');
    expect(res.body).toContain('BEGIN:VCALENDAR');
  });

  it('handles CRUD on practice events with RBAC', async () => {
    mockService.createEvent.mockResolvedValue({ eventId: 'ev-1' });
    const created = await app.inject({
      method: 'POST',
      url: '/teams/t1/events',
      headers: adminHeaders,
      payload: {
        title: 'Tuesday Practice',
        startsAt: '2027-06-01T23:30:00.000Z',
        endsAt: '2027-06-02T01:30:00.000Z',
        locationName: 'Trailhead',
      },
    });
    expect(created.statusCode).toBe(201);

    const blocked = await app.inject({
      method: 'POST',
      url: '/teams/t1/events',
      headers: rideLeaderHeaders,
      payload: {
        title: 'Tuesday Practice',
        startsAt: '2027-06-01T23:30:00.000Z',
        endsAt: '2027-06-02T01:30:00.000Z',
        locationName: 'Trailhead',
      },
    });
    expect(blocked.statusCode).toBe(403);

    mockService.listEventsByTeam.mockResolvedValue({ items: [], cursor: undefined });
    expect((await app.inject({ method: 'GET', url: '/teams/t1/events?limit=5&cursor=x', headers: rideLeaderHeaders })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/teams/t1/events', headers: rideLeaderHeaders })).statusCode).toBe(200);

    mockService.getEvent.mockResolvedValue({ eventId: 'ev-1' });
    expect((await app.inject({ method: 'GET', url: '/events/ev-1', headers: rideLeaderHeaders })).statusCode).toBe(200);

    mockService.updateEvent.mockResolvedValue({ eventId: 'ev-1', weatherStatus: 'cancelled' });
    expect((await app.inject({ method: 'PUT', url: '/events/ev-1', headers: adminHeaders, payload: { weatherStatus: 'cancelled' } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'PUT', url: '/events/ev-1', headers: rideLeaderHeaders, payload: { weatherStatus: 'cancelled' } })).statusCode).toBe(403);

    mockService.deleteEvent.mockResolvedValue(undefined);
    expect((await app.inject({ method: 'DELETE', url: '/events/ev-1', headers: adminHeaders })).statusCode).toBe(204);
    expect((await app.inject({ method: 'DELETE', url: '/events/ev-1', headers: rideLeaderHeaders })).statusCode).toBe(403);
  });
});

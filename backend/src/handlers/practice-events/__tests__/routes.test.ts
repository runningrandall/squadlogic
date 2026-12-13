import Fastify from 'fastify';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin, { RateLimitExceededError } from '../../../lib/errors.js';
import { trace } from '../../../test-utils/trace.js';

const mockService = {
  buildTeamIcsFeed: vi.fn(),
  createEvent: vi.fn(),
  listEventsByTeam: vi.fn(),
  getEvent: vi.fn(),
  updateEvent: vi.fn(),
  deleteEvent: vi.fn(),
};

const mockCalendarTokenRepo = {
  getByToken: vi.fn(),
  getByTeam: vi.fn(),
  getOrCreateForTeam: vi.fn(),
  rotateToken: vi.fn(),
};

const mockRateLimiter = {
  enforce: vi.fn(),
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
vi.mock('../../../adapters/calendar-token-dynamo-repository.js', () => ({
  CalendarTokenDynamoRepository: vi.fn(() => mockCalendarTokenRepo),
}));
vi.mock('../../../adapters/dynamo-rate-limiter-adapter.js', () => ({
  DynamoRateLimiterAdapter: vi.fn(() => mockRateLimiter),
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
const teamAdminHeaders = {
  'x-user-role': 'TeamAdmin',
  'x-organization-id': 'org-1',
  'x-team-id': 't1',
};
const rideLeaderHeaders = {
  'x-user-role': 'RideLeader',
  'x-organization-id': 'org-1',
  'x-team-id': 't1',
};

describe('PracticeEvent routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockRateLimiter.enforce.mockResolvedValue(undefined);
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(practiceEventRoutes);
  });

  it('serves scan-free opaque .ics calendar feed, rotates tokens, returns 404 on prior token, and 410 Gone on legacy raw-ID URL', async () => {
    trace("FR-023-AC-6");
    // Read or create opaque calendar token via GET /teams/:teamId/calendar-token
    mockCalendarTokenRepo.getOrCreateForTeam.mockResolvedValueOnce({
      calendarToken: 'initial-opaque-token-001',
      organizationId: 'org-1',
      teamId: 't1',
      createdAt: '2027-05-01T00:00:00.000Z',
    });
    const fetchedToken = await app.inject({
      method: 'GET',
      url: '/teams/t1/calendar-token',
      headers: rideLeaderHeaders,
    });
    expect(fetchedToken.statusCode).toBe(200);
    expect(fetchedToken.json()).toEqual({
      calendarToken: 'initial-opaque-token-001',
      calendarFeedPath: '/public/calendars/initial-opaque-token-001.ics',
      createdAt: '2027-05-01T00:00:00.000Z',
    });

    // Cross-team calendar token read is blocked with 403
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/teams/t2/calendar-token',
          headers: rideLeaderHeaders,
        })
      ).statusCode,
    ).toBe(403);

    // Rotate token via TeamAdmin+
    mockCalendarTokenRepo.rotateToken.mockResolvedValueOnce({
      calendarToken: 'new-opaque-token-123',
      organizationId: 'org-1',
      teamId: 't1',
      createdAt: '2027-06-01T00:00:00.000Z',
    });
    const rotated = await app.inject({
      method: 'POST',
      url: '/teams/t1/calendar-token/rotate',
      headers: teamAdminHeaders,
    });
    expect(rotated.statusCode).toBe(200);
    expect(rotated.json()).toEqual({
      calendarToken: 'new-opaque-token-123',
      calendarFeedPath: '/public/calendars/new-opaque-token-123.ics',
      createdAt: '2027-06-01T00:00:00.000Z',
    });

    // RideLeader cannot rotate calendar token
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/calendar-token/rotate',
          headers: rideLeaderHeaders,
        })
      ).statusCode,
    ).toBe(403);

    // New opaque token returns 200 text/calendar via O(1) lookup
    mockCalendarTokenRepo.getByToken.mockResolvedValueOnce({
      calendarToken: 'new-opaque-token-123',
      organizationId: 'org-1',
      teamId: 't1',
      createdAt: '2027-06-01T00:00:00.000Z',
    });
    mockService.buildTeamIcsFeed.mockResolvedValueOnce('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n');
    const okRes = await app.inject({
      method: 'GET',
      url: '/public/calendars/new-opaque-token-123.ics',
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.headers['content-type']).toContain('text/calendar');
    expect(okRes.body).toContain('BEGIN:VCALENDAR');
    expect(mockCalendarTokenRepo.getByToken).toHaveBeenCalledWith('new-opaque-token-123');
    expect(mockRateLimiter.enforce).toHaveBeenCalledWith(
      expect.stringMatching(/^public:calendars:/),
      30,
      60,
    );

    // Prior/unknown token returns 404 Not Found
    mockCalendarTokenRepo.getByToken.mockResolvedValueOnce(null);
    const oldRes = await app.inject({
      method: 'GET',
      url: '/public/calendars/old-rotated-token.ics',
    });
    expect(oldRes.statusCode).toBe(404);

    // Legacy raw-ID URL returns 410 Gone
    const legacyRes = await app.inject({
      method: 'GET',
      url: '/public/calendars/org-1/team-1.ics',
    });
    expect(legacyRes.statusCode).toBe(410);
    expect(legacyRes.json().error).toBe('Gone');

    // Rate limit returns 429 with Retry-After
    mockRateLimiter.enforce.mockRejectedValueOnce(new RateLimitExceededError('Limit', 18));
    const limited = await app.inject({
      method: 'GET',
      url: '/public/calendars/new-opaque-token-123.ics',
    });
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBe('18');
  });

  it('enforces owning-teamId requireTeamRole authorization on team and direct-ID /events/:eventId routes', async () => {
    trace("FR-021-AC-3");
    mockService.createEvent.mockResolvedValue({ eventId: 'ev-1', teamId: 't1' });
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
    expect(
      (await app.inject({ method: 'GET', url: '/teams/t1/events?limit=5&cursor=x', headers: rideLeaderHeaders }))
        .statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: 'GET', url: '/teams/t1/events', headers: rideLeaderHeaders }))
        .statusCode,
    ).toBe(200);
    // Cross-team list blocked
    expect(
      (await app.inject({ method: 'GET', url: '/teams/t2/events', headers: rideLeaderHeaders }))
        .statusCode,
    ).toBe(403);

    // Direct-ID GET /events/:eventId checks owning teamId
    mockService.getEvent.mockResolvedValue({ eventId: 'ev-1', teamId: 't1' });
    expect(
      (await app.inject({ method: 'GET', url: '/events/ev-1', headers: rideLeaderHeaders })).statusCode,
    ).toBe(200);

    mockService.getEvent.mockResolvedValueOnce({ eventId: 'ev-other', teamId: 't-other' });
    expect(
      (await app.inject({ method: 'GET', url: '/events/ev-other', headers: rideLeaderHeaders })).statusCode,
    ).toBe(403);

    // Direct-ID PUT /events/:eventId checks owning teamId and manager role
    mockService.getEvent.mockResolvedValue({ eventId: 'ev-1', teamId: 't1' });
    mockService.updateEvent.mockResolvedValue({ eventId: 'ev-1', teamId: 't1', weatherStatus: 'cancelled' });
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/events/ev-1',
          headers: teamAdminHeaders,
          payload: { weatherStatus: 'cancelled' },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/events/ev-1',
          headers: rideLeaderHeaders,
          payload: { weatherStatus: 'cancelled' },
        })
      ).statusCode,
    ).toBe(403);
    mockService.getEvent.mockResolvedValueOnce({ eventId: 'ev-other', teamId: 't-other' });
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/events/ev-other',
          headers: teamAdminHeaders,
          payload: { weatherStatus: 'cancelled' },
        })
      ).statusCode,
    ).toBe(403);

    // Direct-ID DELETE /events/:eventId checks owning teamId and admin role
    mockService.getEvent.mockResolvedValue({ eventId: 'ev-1', teamId: 't1' });
    mockService.deleteEvent.mockResolvedValue(undefined);
    expect(
      (await app.inject({ method: 'DELETE', url: '/events/ev-1', headers: teamAdminHeaders })).statusCode,
    ).toBe(204);
    expect(
      (await app.inject({ method: 'DELETE', url: '/events/ev-1', headers: rideLeaderHeaders })).statusCode,
    ).toBe(403);
    mockService.getEvent.mockResolvedValueOnce({ eventId: 'ev-other', teamId: 't-other' });
    expect(
      (await app.inject({ method: 'DELETE', url: '/events/ev-other', headers: teamAdminHeaders })).statusCode,
    ).toBe(403);
  });
});

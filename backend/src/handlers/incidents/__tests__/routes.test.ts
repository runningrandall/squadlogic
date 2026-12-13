import Fastify from 'fastify';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';

const mockService = {
  reportIncident: vi.fn(),
  getIncident: vi.fn(),
  listByTeam: vi.fn(),
  updateIncident: vi.fn(),
};

vi.mock('../../../adapters/incident-dynamo-repository.js', () => ({ IncidentDynamoRepository: vi.fn() }));
vi.mock('../../../adapters/eventbridge-publisher.js', () => ({ EventBridgePublisher: vi.fn() }));
vi.mock('../../../application/incident-service.js', () => ({
  IncidentService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: {} } }));
vi.mock('../../../lib/eventbridge.js', () => ({ putEvent: vi.fn(), eventBridgeClient: {} }));

const { default: incidentRoutes } = await import('../routes.js');

const adminHeaders = { 'x-user-role': 'OrgAdmin', 'x-organization-id': 'org-1', 'x-user-id': 'admin-1' };
const rideLeaderHeaders = { 'x-user-role': 'RideLeader', 'x-organization-id': 'org-1', 'x-user-id': 'rl-1', 'x-team-id': 't1' };
const athleteHeaders = { 'x-user-role': 'Athlete', 'x-organization-id': 'org-1', 'x-team-id': 't1' };

describe('Incident routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(incidentRoutes);
  });

  it('allows RideLeader to report incidents and restricts list/update to managers', async () => {
    mockService.reportIncident.mockResolvedValue({ incidentId: 'inc-1' });
    expect(
      (await app.inject({
        method: 'POST',
        url: '/teams/t1/incidents',
        headers: rideLeaderHeaders,
        payload: {
          athleteId: 'a1',
          occurredAt: '2027-06-01T23:50:00.000Z',
          severity: 'minor',
          description: 'Scraped knee',
          actionTaken: 'Cleaned',
        },
      })).statusCode,
    ).toBe(201);

    expect(
      (await app.inject({
        method: 'POST',
        url: '/teams/t1/incidents',
        headers: athleteHeaders,
        payload: {
          athleteId: 'a1',
          occurredAt: '2027-06-01T23:50:00.000Z',
          severity: 'minor',
          description: 'Scraped knee',
          actionTaken: 'Cleaned',
        },
      })).statusCode,
    ).toBe(403);

    mockService.listByTeam.mockResolvedValue({ items: [], cursor: undefined });
    expect((await app.inject({ method: 'GET', url: '/teams/t1/incidents?limit=10&cursor=a', headers: adminHeaders })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/teams/t1/incidents', headers: adminHeaders })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/teams/t1/incidents', headers: rideLeaderHeaders })).statusCode).toBe(403);

    mockService.getIncident.mockResolvedValue({ incidentId: 'inc-1', teamId: 't1' });
    mockService.updateIncident.mockResolvedValue({ incidentId: 'inc-1', pitzoneFiled: true });
    expect((await app.inject({ method: 'PUT', url: '/incidents/inc-1', headers: adminHeaders, payload: { pitzoneFiled: true } })).statusCode).toBe(200);
    expect((await app.inject({ method: 'PUT', url: '/incidents/inc-1', headers: rideLeaderHeaders, payload: { pitzoneFiled: true } })).statusCode).toBe(403);
  });
});

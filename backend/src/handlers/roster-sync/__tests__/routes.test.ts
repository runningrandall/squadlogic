import Fastify from 'fastify';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';
import { trace } from '../../../test-utils/trace.js';

const mockService = {
  importZeffyCsv: vi.fn(),
  reconcilePitzoneCsv: vi.fn(),
  exportRosterCsv: vi.fn(),
  exportDietaryCsv: vi.fn(),
};

vi.mock('../../../adapters/athlete-dynamo-repository.js', () => ({
  AthleteDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/coach-dynamo-repository.js', () => ({
  CoachDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/obligation-dynamo-repository.js', () => ({
  ObligationDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/eventbridge-publisher.js', () => ({
  EventBridgePublisher: vi.fn(),
}));
vi.mock('../../../application/roster-sync-service.js', () => ({
  RosterSyncService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));
vi.mock('../../../lib/eventbridge.js', () => ({
  putEvent: vi.fn(),
  eventBridgeClient: {},
}));

const { default: rosterSyncRoutes } = await import('../routes.js');

const adminHeaders = { 'x-user-role': 'OrgAdmin', 'x-organization-id': 'org-1' };
const rideLeaderHeaders = { 'x-user-role': 'RideLeader', 'x-organization-id': 'org-1' };

describe('Roster sync routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(rosterSyncRoutes);
  });

  it('POST /roster/import/zeffy imports CSV for managers and blocks RideLeader', async () => {
    mockService.importZeffyCsv.mockResolvedValue({ created: 2, updated: 1, skipped: 0, errors: [] });
    const res = await app.inject({
      method: 'POST',
      url: '/roster/import/zeffy',
      headers: adminHeaders,
      payload: { csvText: 'First Name,Last Name\nAlex,Rider', seasonYear: 2027 },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().created).toBe(2);

    const forbidden = await app.inject({
      method: 'POST',
      url: '/roster/import/zeffy',
      headers: rideLeaderHeaders,
      payload: { csvText: 'First Name,Last Name\nAlex,Rider' },
    });
    expect(forbidden.statusCode).toBe(403);
  });

  it('POST /roster/reconcile/pitzone reconciles PitZone CSV', async () => {
    mockService.reconcilePitzoneCsv.mockResolvedValue({
      athletesVerified: 5,
      coachesUpdated: 2,
      unmatchedRows: [],
    });
    const res = await app.inject({
      method: 'POST',
      url: '/roster/reconcile/pitzone',
      headers: adminHeaders,
      payload: { csvText: 'First Name,Last Name\nAlex,Rider' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().athletesVerified).toBe(5);
  });

  it('GET /roster/export/csv returns CSV attachment and rejects invalid year', async () => {
    mockService.exportRosterCsv.mockResolvedValue('First Name,Last Name\r\nAlex,Rider\r\n');
    const res = await app.inject({
      method: 'GET',
      url: '/roster/export/csv?seasonYear=2027',
      headers: adminHeaders,
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.body).toContain('Alex,Rider');

    const defaultYear = await app.inject({
      method: 'GET',
      url: '/roster/export/csv',
      headers: adminHeaders,
    });
    expect(defaultYear.statusCode).toBe(200);

    const badYear = await app.inject({
      method: 'GET',
      url: '/roster/export/csv?seasonYear=1999',
      headers: adminHeaders,
    });
    expect(badYear.statusCode).toBe(400);
  });

  it('GET /roster/export/dietary-csv returns restricted dietary CSV and blocks TeamAdmin/TeamManager', async () => {
    trace("FR-021-AC-3");
    mockService.exportDietaryCsv.mockResolvedValue('First Name,Allergies\r\nAlex,Peanuts\r\n');
    const res = await app.inject({
      method: 'GET',
      url: '/roster/export/dietary-csv',
      headers: adminHeaders,
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toContain('dietary-allergies.csv');
    expect(res.body).toContain('Peanuts');

    const teamAdminBlocked = await app.inject({
      method: 'GET',
      url: '/roster/export/dietary-csv',
      headers: { 'x-user-role': 'TeamAdmin', 'x-organization-id': 'org-1', 'x-team-id': 'team-a' },
    });
    expect(teamAdminBlocked.statusCode).toBe(403);

    const teamManagerBlocked = await app.inject({
      method: 'POST',
      url: '/roster/import/zeffy',
      headers: { 'x-user-role': 'TeamManager', 'x-organization-id': 'org-1', 'x-team-id': 'team-a' },
      payload: { csvText: 'First Name,Last Name\nAlex,Rider' },
    });
    expect(teamManagerBlocked.statusCode).toBe(403);
  });
});

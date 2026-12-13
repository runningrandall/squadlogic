import Fastify from 'fastify';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';

const mockService = {
  createTimeTrial: vi.fn(),
  listTimeTrialsByTeam: vi.fn(),
  getTimeTrial: vi.fn(),
  deleteTimeTrial: vi.fn(),
  recordResult: vi.fn(),
  listRankedResults: vi.fn(),
  listAthleteHistory: vi.fn(),
};

const mockTeamMemberRepo = {
  listByMember: vi.fn(),
};

vi.mock('../../../adapters/time-trial-dynamo-repository.js', () => ({
  TimeTrialDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/team-member-dynamo-repository.js', () => ({
  TeamMemberDynamoRepository: vi.fn(() => mockTeamMemberRepo),
}));
vi.mock('../../../adapters/eventbridge-publisher.js', () => ({
  EventBridgePublisher: vi.fn(),
}));
vi.mock('../../../application/time-trial-service.js', () => ({
  TimeTrialService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: {} } }));
vi.mock('../../../lib/eventbridge.js', () => ({ putEvent: vi.fn(), eventBridgeClient: {} }));

const { default: timeTrialRoutes } = await import('../routes.js');

const adminHeaders = { 'x-user-role': 'OrgAdmin', 'x-organization-id': 'org-1' };
const rideLeaderHeaders = { 'x-user-role': 'RideLeader', 'x-organization-id': 'org-1', 'x-team-id': 'team-1' };
const athleteHeaders = { 'x-user-role': 'Athlete', 'x-organization-id': 'org-1', 'x-team-id': 'team-1' };

describe('TimeTrial routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockService.getTimeTrial.mockResolvedValue({ timeTrialId: 'tt-1', teamId: 'team-1' });
    mockTeamMemberRepo.listByMember.mockResolvedValue({
      items: [{ teamMemberId: 'tm-1', teamId: 'team-1', organizationId: 'org-1', memberId: 'ath-1', memberType: 'athlete', role: 'player', status: 'active' }],
      cursor: undefined,
    });
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(timeTrialRoutes);
  });

  it('creates, lists, gets, and deletes time trials with RBAC', async () => {
    mockService.createTimeTrial.mockResolvedValue({ timeTrialId: 'tt-1', name: 'TT #1' });
    const created = await app.inject({
      method: 'POST',
      url: '/teams/team-1/time-trials',
      headers: adminHeaders,
      payload: { name: 'TT #1', courseName: 'Loop', date: '2027-05-15' },
    });
    expect(created.statusCode).toBe(201);

    const blocked = await app.inject({
      method: 'POST',
      url: '/teams/team-1/time-trials',
      headers: rideLeaderHeaders,
      payload: { name: 'TT #1', courseName: 'Loop', date: '2027-05-15' },
    });
    expect(blocked.statusCode).toBe(403);

    mockService.listTimeTrialsByTeam.mockResolvedValue({ items: [], cursor: undefined });
    expect((await app.inject({ method: 'GET', url: '/teams/team-1/time-trials?limit=10&cursor=a', headers: adminHeaders })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/teams/team-1/time-trials', headers: adminHeaders })).statusCode).toBe(200);

    mockService.getTimeTrial.mockResolvedValue({ timeTrialId: 'tt-1', teamId: 'team-1' });
    expect((await app.inject({ method: 'GET', url: '/time-trials/tt-1', headers: athleteHeaders })).statusCode).toBe(200);

    mockService.deleteTimeTrial.mockResolvedValue(undefined);
    expect((await app.inject({ method: 'DELETE', url: '/time-trials/tt-1', headers: adminHeaders })).statusCode).toBe(204);
    expect((await app.inject({ method: 'DELETE', url: '/time-trials/tt-1', headers: rideLeaderHeaders })).statusCode).toBe(403);
  });

  it('records results for RideLeader+ and lists ranked/history', async () => {
    mockService.recordResult.mockResolvedValue({ durationSeconds: 900 });
    expect(
      (await app.inject({
        method: 'PUT',
        url: '/time-trials/tt-1/results/ath-1',
        headers: rideLeaderHeaders,
        payload: { durationSeconds: 900 },
      })).statusCode,
    ).toBe(200);

    expect(
      (await app.inject({
        method: 'PUT',
        url: '/time-trials/tt-1/results/ath-1',
        headers: athleteHeaders,
        payload: { durationSeconds: 900 },
      })).statusCode,
    ).toBe(403);

    mockService.listRankedResults.mockResolvedValue([]);
    expect((await app.inject({ method: 'GET', url: '/time-trials/tt-1/results', headers: adminHeaders })).statusCode).toBe(200);

    mockService.listAthleteHistory.mockResolvedValue([]);
    expect((await app.inject({ method: 'GET', url: '/athletes/ath-1/time-trials', headers: adminHeaders })).statusCode).toBe(200);
  });
});

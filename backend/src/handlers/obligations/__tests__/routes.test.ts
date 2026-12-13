import Fastify from 'fastify';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';

const mockService = {
  listBySeason: vi.fn(),
  getObligation: vi.fn(),
  upsertObligation: vi.fn(),
  logTrailHours: vi.fn(),
  deleteObligation: vi.fn(),
};

const mockTeamMemberRepo = {
  listByTeam: vi.fn(),
  listByMember: vi.fn(),
};

vi.mock('../../../adapters/obligation-dynamo-repository.js', () => ({
  ObligationDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/team-member-dynamo-repository.js', () => ({
  TeamMemberDynamoRepository: vi.fn(() => mockTeamMemberRepo),
}));
vi.mock('../../../adapters/league-ruleset-dynamo-repository.js', () => ({
  LeagueRulesetDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/eventbridge-publisher.js', () => ({
  EventBridgePublisher: vi.fn(),
}));
vi.mock('../../../application/obligation-service.js', () => ({
  ObligationService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));
vi.mock('../../../lib/eventbridge.js', () => ({
  putEvent: vi.fn(),
  eventBridgeClient: {},
}));

const { default: obligationRoutes } = await import('../routes.js');

const mockOb = {
  organizationId: 'org-1',
  seasonYear: 2027,
  athleteId: 'ath-1',
  teamId: 'team-1',
  pitzoneVerified: true,
  trailWorkHours: 3,
  teamShiftsCompleted: 1,
  leagueShiftsCompleted: 1,
  raceEligible: true,
  notes: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const adminHeaders = { 'x-user-role': 'OrgAdmin', 'x-organization-id': 'org-1' };
const rideLeaderHeaders = { 'x-user-role': 'RideLeader', 'x-organization-id': 'org-1', 'x-team-id': 'team-1' };
const athleteHeaders = { 'x-user-role': 'Athlete', 'x-organization-id': 'org-1', 'x-team-id': 'team-1' };

describe('Obligation routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockTeamMemberRepo.listByTeam.mockResolvedValue({
      items: [{ teamMemberId: 'tm-1', teamId: 'team-1', organizationId: 'org-1', memberId: 'ath-1', memberType: 'athlete', role: 'player', status: 'active' }],
      cursor: undefined,
    });
    mockTeamMemberRepo.listByMember.mockResolvedValue({
      items: [{ teamMemberId: 'tm-1', teamId: 'team-1', organizationId: 'org-1', memberId: 'ath-1', memberType: 'athlete', role: 'player', status: 'active' }],
      cursor: undefined,
    });
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(obligationRoutes);
  });

  it('lists obligations for seasonYear (default and explicit)', async () => {
    mockService.listBySeason.mockResolvedValue({ items: [mockOb], cursor: undefined });

    const res1 = await app.inject({ method: 'GET', url: '/obligations', headers: adminHeaders });
    expect(res1.statusCode).toBe(200);

    const res2 = await app.inject({
      method: 'GET',
      url: '/obligations?seasonYear=2027&limit=50&cursor=abc',
      headers: adminHeaders,
    });
    expect(res2.statusCode).toBe(200);
    expect(mockService.listBySeason).toHaveBeenLastCalledWith('org-1', 2027, {
      limit: 50,
      cursor: 'abc',
    });
  });

  it('rejects invalid seasonYear with 400', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/obligations?seasonYear=abc',
      headers: adminHeaders,
    });
    expect(res.statusCode).toBe(400);
  });

  it('gets obligation by seasonYear and athleteId', async () => {
    mockService.getObligation.mockResolvedValue(mockOb);
    const res = await app.inject({
      method: 'GET',
      url: '/obligations/2027/ath-1',
      headers: rideLeaderHeaders,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().raceEligible).toBe(true);
  });

  it('upserts obligation for manager and blocks RideLeader', async () => {
    mockService.upsertObligation.mockResolvedValue(mockOb);
    const ok = await app.inject({
      method: 'PUT',
      url: '/obligations/2027/ath-1',
      headers: adminHeaders,
      payload: { pitzoneVerified: true, trailWorkHours: 3, teamShiftsCompleted: 1, leagueShiftsCompleted: 1 },
    });
    expect(ok.statusCode).toBe(200);

    const forbidden = await app.inject({
      method: 'PUT',
      url: '/obligations/2027/ath-1',
      headers: rideLeaderHeaders,
      payload: { pitzoneVerified: true },
    });
    expect(forbidden.statusCode).toBe(403);
  });

  it('allows RideLeader to log trail hours and blocks Athlete', async () => {
    mockService.logTrailHours.mockResolvedValue(mockOb);
    const ok = await app.inject({
      method: 'POST',
      url: '/obligations/2027/ath-1/trail-hours',
      headers: rideLeaderHeaders,
      payload: { hours: 2, note: 'Trail day' },
    });
    expect(ok.statusCode).toBe(200);

    const forbidden = await app.inject({
      method: 'POST',
      url: '/obligations/2027/ath-1/trail-hours',
      headers: athleteHeaders,
      payload: { hours: 2 },
    });
    expect(forbidden.statusCode).toBe(403);
  });

  it('deletes obligation for OrgAdmin only', async () => {
    mockService.deleteObligation.mockResolvedValue(undefined);
    const ok = await app.inject({
      method: 'DELETE',
      url: '/obligations/2027/ath-1',
      headers: adminHeaders,
    });
    expect(ok.statusCode).toBe(204);

    const forbidden = await app.inject({
      method: 'DELETE',
      url: '/obligations/2027/ath-1',
      headers: rideLeaderHeaders,
    });
    expect(forbidden.statusCode).toBe(403);
  });
});

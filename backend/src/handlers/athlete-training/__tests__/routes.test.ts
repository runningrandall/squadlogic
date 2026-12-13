import Fastify from 'fastify';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';

const mockService = {
  getAthleteDashboard: vi.fn(),
  getTeamWatchlist: vi.fn(),
};

const mockTeamMemberRepo = {
  listByMember: vi.fn(),
  listByTeam: vi.fn(),
};

vi.mock('../../../adapters/athlete-dynamo-repository.js', () => ({
  AthleteDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/team-member-dynamo-repository.js', () => ({
  TeamMemberDynamoRepository: vi.fn(() => mockTeamMemberRepo),
}));
vi.mock('../../../adapters/athlete-goal-dynamo-repository.js', () => ({
  AthleteGoalDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/rider-activity-dynamo-repository.js', () => ({
  RiderActivityDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/time-trial-dynamo-repository.js', () => ({
  TimeTrialDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/attendance-dynamo-repository.js', () => ({
  AttendanceDynamoRepository: vi.fn(),
}));
vi.mock('../../../application/athlete-training-service.js', () => ({
  AthleteTrainingService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: {} } }));

const { default: athleteTrainingRoutes } = await import('../routes.js');

const rideLeaderHeaders = { 'x-user-role': 'RideLeader', 'x-organization-id': 'org-1', 'x-team-id': 't1' };
const athleteHeaders = { 'x-user-role': 'Athlete', 'x-organization-id': 'org-1', 'x-team-id': 't1' };

describe('AthleteTraining routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockTeamMemberRepo.listByMember.mockResolvedValue({
      items: [{ teamMemberId: 'tm-1', teamId: 't1', organizationId: 'org-1', memberId: 'a1', memberType: 'athlete', role: 'player', status: 'active' }],
      cursor: undefined,
    });
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(athleteTrainingRoutes);
  });

  it('serves athlete training dashboard and team watchlist to coaches/ride leaders and blocks Athlete role', async () => {
    mockService.getAthleteDashboard.mockResolvedValueOnce({ athlete: { athleteId: 'a1' } });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/athletes/a1/training-dashboard?seasonStart=2027-04-01&seasonEnd=2027-11-15',
          headers: rideLeaderHeaders,
        })
      ).statusCode,
    ).toBe(200);
    expect(mockService.getAthleteDashboard).toHaveBeenCalledWith('org-1', 'a1', {
      seasonStart: '2027-04-01',
      seasonEnd: '2027-11-15',
    });

    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/athletes/a1/training-dashboard',
          headers: athleteHeaders,
        })
      ).statusCode,
    ).toBe(403);

    mockService.getTeamWatchlist.mockResolvedValueOnce({ teamId: 't1', flaggedCount: 0 });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/teams/t1/strava/watchlist?seasonStart=2027-01-01&seasonEnd=2027-12-31',
          headers: rideLeaderHeaders,
        })
      ).statusCode,
    ).toBe(200);

    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/teams/t1/strava/watchlist',
          headers: athleteHeaders,
        })
      ).statusCode,
    ).toBe(403);
  });
});

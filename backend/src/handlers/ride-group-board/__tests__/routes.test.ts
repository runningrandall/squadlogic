import Fastify from 'fastify';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';
import { trace } from '../../../test-utils/trace.js';

const mockService = {
  getBoard: vi.fn(),
  moveAthlete: vi.fn(),
  updateGroupLeaders: vi.fn(),
};

vi.mock('../../../adapters/group-dynamo-repository.js', () => ({ GroupDynamoRepository: vi.fn() }));
vi.mock('../../../adapters/group-member-dynamo-repository.js', () => ({ GroupMemberDynamoRepository: vi.fn() }));
vi.mock('../../../adapters/athlete-dynamo-repository.js', () => ({ AthleteDynamoRepository: vi.fn() }));
vi.mock('../../../adapters/coach-dynamo-repository.js', () => ({ CoachDynamoRepository: vi.fn() }));
vi.mock('../../../adapters/time-trial-dynamo-repository.js', () => ({ TimeTrialDynamoRepository: vi.fn() }));
vi.mock('../../../adapters/skill-assessment-dynamo-repository.js', () => ({ SkillAssessmentDynamoRepository: vi.fn() }));
vi.mock('../../../adapters/rider-activity-dynamo-repository.js', () => ({ RiderActivityDynamoRepository: vi.fn() }));
vi.mock('../../../adapters/league-ruleset-dynamo-repository.js', () => ({ LeagueRulesetDynamoRepository: vi.fn() }));
vi.mock('../../../adapters/team-member-dynamo-repository.js', () => ({ TeamMemberDynamoRepository: vi.fn() }));
vi.mock('../../../adapters/eventbridge-publisher.js', () => ({ EventBridgePublisher: vi.fn() }));
vi.mock('../../../application/league-ruleset-service.js', () => ({ LeagueRulesetService: vi.fn() }));
vi.mock('../../../application/ride-group-board-service.js', () => ({
  RideGroupBoardService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: {} } }));
vi.mock('../../../lib/eventbridge.js', () => ({ putEvent: vi.fn(), eventBridgeClient: {} }));

const { default: rideGroupBoardRoutes } = await import('../routes.js');

const adminHeaders = { 'x-user-role': 'OrgAdmin', 'x-organization-id': 'org-1' };
const rideLeaderHeaders = { 'x-user-role': 'RideLeader', 'x-organization-id': 'org-1', 'x-team-id': 't1' };

describe('RideGroupBoard routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(rideGroupBoardRoutes);
  });

  it('gets board for any org user, moves athlete and updates leaders for managers only', async () => {
    mockService.getBoard.mockResolvedValue({ teamId: 't1', groups: [] });
    expect((await app.inject({ method: 'GET', url: '/teams/t1/ride-group-board', headers: rideLeaderHeaders })).statusCode).toBe(200);

    mockService.moveAthlete.mockResolvedValue({ moved: true });
    expect(
      (await app.inject({
        method: 'POST',
        url: '/teams/t1/ride-group-board/move-athlete',
        headers: adminHeaders,
        payload: { athleteId: 'a1', fromGroupId: 'g1', toGroupId: 'g2' },
      })).statusCode,
    ).toBe(200);

    expect(
      (await app.inject({
        method: 'POST',
        url: '/teams/t1/ride-group-board/move-athlete',
        headers: rideLeaderHeaders,
        payload: { athleteId: 'a1', toGroupId: 'g2' },
      })).statusCode,
    ).toBe(403);

    mockService.updateGroupLeaders.mockResolvedValue({ groupId: 'g1', leaderCoachIds: ['c1', 'c2'] });
    expect(
      (await app.inject({
        method: 'PUT',
        url: '/teams/t1/ride-group-board/groups/g1/leaders',
        headers: adminHeaders,
        payload: { leaderCoachIds: ['c1', 'c2'] },
      })).statusCode,
    ).toBe(200);

    expect(
      (await app.inject({
        method: 'PUT',
        url: '/teams/t1/ride-group-board/groups/g1/leaders',
        headers: rideLeaderHeaders,
        payload: { leaderCoachIds: ['c1', 'c2'] },
      })).statusCode,
    ).toBe(403);
  });

  it('enforces targetRatio [2, 20] and minLeaders [2, 6] boundary validation on UpdateLeadersSchema', async () => {
    trace("FR-022-AC-4");
    mockService.updateGroupLeaders.mockResolvedValue({ groupId: 'g1', leaderCoachIds: ['c1', 'c2'] });

    for (const validPayload of [
      { leaderCoachIds: ['c1', 'c2'], targetRatio: 2, minLeaders: 2 },
      { leaderCoachIds: ['c1', 'c2'], targetRatio: 20, minLeaders: 6 },
    ]) {
      const ok = await app.inject({
        method: 'PUT',
        url: '/teams/t1/ride-group-board/groups/g1/leaders',
        headers: adminHeaders,
        payload: validPayload,
      });
      expect(ok.statusCode).toBe(200);
    }

    for (const invalidPayload of [
      { leaderCoachIds: ['c1', 'c2'], targetRatio: 1 },
      { leaderCoachIds: ['c1', 'c2'], targetRatio: 21 },
      { leaderCoachIds: ['c1', 'c2'], targetRatio: 4.5 },
      { leaderCoachIds: ['c1', 'c2'], minLeaders: 1 },
      { leaderCoachIds: ['c1', 'c2'], minLeaders: 7 },
    ]) {
      const bad = await app.inject({
        method: 'PUT',
        url: '/teams/t1/ride-group-board/groups/g1/leaders',
        headers: adminHeaders,
        payload: invalidPayload,
      });
      expect(bad.statusCode).toBe(400);
    }
  });
});

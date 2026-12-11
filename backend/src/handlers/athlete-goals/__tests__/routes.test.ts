import Fastify from 'fastify';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';

const mockService = {
  inspectIntakeToken: vi.fn(),
  submitPublicGoalIntake: vi.fn(),
  getAthleteGoal: vi.fn(),
  saveAthleteGoal: vi.fn(),
  generateIntakeLink: vi.fn(),
  listSeasonGoals: vi.fn(),
};

vi.mock('../../../adapters/athlete-goal-dynamo-repository.js', () => ({
  AthleteGoalDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/athlete-dynamo-repository.js', () => ({
  AthleteDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/rider-activity-dynamo-repository.js', () => ({
  RiderActivityDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/time-trial-dynamo-repository.js', () => ({
  TimeTrialDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/skill-assessment-dynamo-repository.js', () => ({
  SkillAssessmentDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/secrets-manager-org-secrets-adapter.js', () => ({
  SecretsManagerOrgSecretsAdapter: vi.fn(),
}));
vi.mock('../../../adapters/team-brand-profile-dynamo-repository.js', () => ({
  TeamBrandProfileDynamoRepository: vi.fn(),
}));
vi.mock('../../../application/athlete-goal-service.js', () => ({
  AthleteGoalService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: {} } }));

const { default: athleteGoalRoutes } = await import('../routes.js');

const managerHeaders = { 'x-user-role': 'TeamManager', 'x-organization-id': 'org-1' };
const rideLeaderHeaders = { 'x-user-role': 'RideLeader', 'x-organization-id': 'org-1' };

describe('AthleteGoal routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(athleteGoalRoutes);
  });

  it('serves public zero-login intake endpoints without auth', async () => {
    mockService.inspectIntakeToken.mockResolvedValue({ athleteFirstName: 'Alex' });
    expect(
      (await app.inject({ method: 'GET', url: '/public/goals/intake-info?orgId=org-1&token=abc' }))
        .statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: 'GET', url: '/public/goals/intake-info' })).statusCode,
    ).toBe(200);

    mockService.submitPublicGoalIntake.mockResolvedValue({ goal: { status: 'pending_review' } });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/public/goals/intake-submit',
          payload: {
            organizationId: 'org-1',
            token: '1234567890.sig',
            primaryFocus: 'finish_races',
            committedDaysPerWeek: 3,
            committedHoursPerWeek: 4,
            riderStatement: 'Finish every race!',
          },
        })
      ).statusCode,
    ).toBe(200);
  });

  it('enforces RBAC on authenticated goal read, save, intake link, and team list endpoints', async () => {
    mockService.getAthleteGoal.mockResolvedValue({ goal: { athleteId: 'a1' } });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/athletes/a1/goals?seasonYear=2027',
          headers: rideLeaderHeaders,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: 'GET', url: '/athletes/a1/goals', headers: rideLeaderHeaders }))
        .statusCode,
    ).toBe(200);

    mockService.saveAthleteGoal.mockResolvedValue({ goal: { status: 'active' } });
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/athletes/a1/goals',
          headers: managerHeaders,
          payload: {
            primaryFocus: 'move_up_group',
            riderStatement: 'Move up to Group 2',
          },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/athletes/a1/goals',
          headers: rideLeaderHeaders,
          payload: {
            primaryFocus: 'move_up_group',
            riderStatement: 'Blocked',
          },
        })
      ).statusCode,
    ).toBe(403);

    mockService.generateIntakeLink.mockResolvedValue({ intakeUrl: 'https://squadlogic.io/goals/intake' });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/athletes/a1/goals/intake-link',
          headers: managerHeaders,
          payload: { seasonYear: 2027, teamId: 't1' },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/athletes/a1/goals/intake-link',
          headers: managerHeaders,
        })
      ).statusCode,
    ).toBe(200);

    mockService.listSeasonGoals.mockResolvedValue([]);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/teams/t1/goals?seasonYear=2027',
          headers: rideLeaderHeaders,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: 'GET', url: '/teams/t1/goals', headers: rideLeaderHeaders }))
        .statusCode,
    ).toBe(200);
  });
});

import Fastify from 'fastify';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin, { RateLimitExceededError } from '../../../lib/errors.js';
import { trace } from '../../../test-utils/trace.js';

const mockService = {
  inspectIntakeToken: vi.fn(),
  submitPublicGoalIntake: vi.fn(),
  getAthleteGoal: vi.fn(),
  saveAthleteGoal: vi.fn(),
  generateIntakeLink: vi.fn(),
  revokeIntakeLink: vi.fn(),
  listSeasonGoals: vi.fn(),
};

const mockRateLimiter = {
  enforce: vi.fn(),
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
vi.mock('../../../adapters/team-member-dynamo-repository.js', () => ({
  TeamMemberDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/public-token-state-dynamo-repository.js', () => ({
  PublicTokenStateDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/dynamo-rate-limiter-adapter.js', () => ({
  DynamoRateLimiterAdapter: vi.fn(() => mockRateLimiter),
}));
vi.mock('../../../application/athlete-goal-service.js', () => ({
  AthleteGoalService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: {} } }));

const { default: athleteGoalRoutes } = await import('../routes.js');

const managerHeaders = {
  'x-user-role': 'TeamManager',
  'x-organization-id': 'org-1',
  'x-team-id': 't1',
};
const rideLeaderHeaders = {
  'x-user-role': 'RideLeader',
  'x-organization-id': 'org-1',
  'x-team-id': 't1',
};

describe('AthleteGoal routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockRateLimiter.enforce.mockResolvedValue(undefined);
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(athleteGoalRoutes);
  });

  it('serves public zero-login intake endpoints with anti-leakage headers and rate limits', async () => {
    trace("FR-023-AC-5", "FR-023-AC-8");
    mockService.inspectIntakeToken.mockResolvedValue({ athleteFirstName: 'Alex' });
    const infoRes = await app.inject({
      method: 'GET',
      url: '/public/goals/intake-info?orgId=org-1&token=abc',
    });
    expect(infoRes.statusCode).toBe(200);
    expect(infoRes.headers['cache-control']).toBe('no-store');
    expect(infoRes.headers['referrer-policy']).toBe('no-referrer');
    expect(mockRateLimiter.enforce).toHaveBeenCalledWith(
      expect.stringMatching(/^public:goals:intake-info:/),
      30,
      60,
    );

    expect(
      (await app.inject({ method: 'GET', url: '/public/goals/intake-info' })).statusCode,
    ).toBe(200);

    mockService.submitPublicGoalIntake.mockResolvedValue({ goal: { status: 'pending_review' } });
    const submitRes = await app.inject({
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
    });
    expect(submitRes.statusCode).toBe(200);
    expect(submitRes.headers['cache-control']).toBe('no-store');
    expect(submitRes.headers['referrer-policy']).toBe('no-referrer');
    expect(mockRateLimiter.enforce).toHaveBeenCalledWith(
      expect.stringMatching(/^public:goals:intake-submit:/),
      10,
      60,
    );

    // Rate limit on intake-submit -> 429 + Retry-After
    mockRateLimiter.enforce.mockRejectedValueOnce(new RateLimitExceededError('Too many', 22));
    const limited = await app.inject({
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
    });
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBe('22');
    expect(limited.headers['cache-control']).toBe('no-store');
    expect(limited.headers['referrer-policy']).toBe('no-referrer');
  });

  it('enforces team-scoped RBAC on canonical and legacy intake-link, revoke, goal read/save, and team list endpoints', async () => {
    trace("FR-023-AC-3");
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

    // Canonical team-scoped intake link + revoke
    mockService.generateIntakeLink.mockResolvedValue({
      intakeUrl: 'https://squadlogic.io/goals/intake',
      jti: 'j1',
    });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/athletes/a1/goal-intake-link',
          headers: managerHeaders,
          payload: { seasonYear: 2027 },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/athletes/a1/goal-intake-link',
          headers: managerHeaders,
        })
      ).statusCode,
    ).toBe(200);
    // Cross-team denied
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t2/athletes/a1/goal-intake-link',
          headers: managerHeaders,
        })
      ).statusCode,
    ).toBe(403);

    mockService.revokeIntakeLink.mockResolvedValue({ revoked: true, jti: 'j1' });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/athletes/a1/goal-intake-link/revoke',
          headers: managerHeaders,
          payload: { jti: 'j1' },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/athletes/a1/goal-intake-link/revoke',
          headers: managerHeaders,
        })
      ).statusCode,
    ).toBe(200);

    // Legacy intake link requires teamId + team-scoped role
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
          payload: { teamId: 't1' },
        })
      ).statusCode,
    ).toBe(200);
    // Missing teamId on legacy endpoint -> 400
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/athletes/a1/goals/intake-link',
          headers: managerHeaders,
        })
      ).statusCode,
    ).toBe(400);
    // Cross-team on legacy endpoint -> 403
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/athletes/a1/goals/intake-link',
          headers: managerHeaders,
          payload: { teamId: 't2' },
        })
      ).statusCode,
    ).toBe(403);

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
    expect(mockService.listSeasonGoals).toHaveBeenCalledWith('org-1', 2027, 't1');
    expect(
      (await app.inject({ method: 'GET', url: '/teams/t1/goals', headers: rideLeaderHeaders }))
        .statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: 'GET', url: '/teams/t2/goals', headers: rideLeaderHeaders }))
        .statusCode,
    ).toBe(403);
  });
});

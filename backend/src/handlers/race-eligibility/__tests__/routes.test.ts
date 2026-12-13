import Fastify from 'fastify';
import { TeamAuthorizationService } from '../../../application/team-authorization-service.js';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';
import { trace } from '../../../test-utils/trace.js';

const mockService = {
  checkEligibility: vi.fn(),
};

vi.mock('../../../adapters/athlete-dynamo-repository.js', () => ({
  AthleteDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/obligation-dynamo-repository.js', () => ({
  ObligationDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/league-ruleset-dynamo-repository.js', () => ({
  LeagueRulesetDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/team-member-dynamo-repository.js', () => ({
  TeamMemberDynamoRepository: vi.fn(),
}));
vi.mock('../../../application/race-eligibility-service.js', () => ({
  RaceEligibilityService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: {} } }));

const { default: raceEligibilityRoutes } = await import('../routes.js');

const sampleReport = {
  seasonYear: 2027,
  summary: { total: 1, eligible: 1, actionNeeded: 0, unmatched: 0 },
  results: {},
};

describe('RaceEligibility routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    const teamAuthService = new TeamAuthorizationService({
      listByUser: vi.fn(async (_orgId: string, userId: string) => {
        if (userId === 'rl-team-a') {
          return [
            {
              organizationId: 'org-1',
              userId,
              teamId: 'team-a',
              role: 'RideLeader' as const,
              status: 'active' as const,
              createdAt: '2027-01-01T00:00:00.000Z',
              updatedAt: '2027-01-01T00:00:00.000Z',
            },
          ];
        }
        if (userId === 'multi-staff') {
          return [
            {
              organizationId: 'org-1',
              userId,
              teamId: 'team-a',
              role: 'TeamAdmin' as const,
              status: 'active' as const,
              createdAt: '2027-01-01T00:00:00.000Z',
              updatedAt: '2027-01-01T00:00:00.000Z',
            },
            {
              organizationId: 'org-1',
              userId,
              teamId: 'team-b',
              role: 'TeamUser' as const,
              status: 'active' as const,
              createdAt: '2027-01-01T00:00:00.000Z',
              updatedAt: '2027-01-01T00:00:00.000Z',
            },
          ];
        }
        return [];
      }),
      listByTeam: vi.fn(),
      getByUserAndTeam: vi.fn(),
      upsert: vi.fn(),
      softRevoke: vi.fn(),
    });

    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin, { teamAuthorizationService: teamAuthService });
    await app.register(raceEligibilityRoutes);
  });

  it('handles canonical POST /teams/:teamId/race-eligibility/check with per-team RBAC', async () => {
    trace("FR-017-AC-2");
    mockService.checkEligibility.mockResolvedValueOnce(sampleReport);

    const ok = await app.inject({
      method: 'POST',
      url: '/teams/team-a/race-eligibility/check',
      headers: { 'x-user-role': 'RideLeader', 'x-user-id': 'rl-team-a', 'x-organization-id': 'org-1' },
      payload: {
        seasonYear: 2027,
        athletes: [{ firstName: 'John', lastName: 'Adams' }],
      },
    });
    expect(ok.statusCode).toBe(200);
    expect(mockService.checkEligibility).toHaveBeenCalledWith('org-1', {
      seasonYear: 2027,
      teamId: 'team-a',
      athletes: [{ firstName: 'John', lastName: 'Adams' }],
    });

    // Unauthorized team -> 403
    const forbiddenTeam = await app.inject({
      method: 'POST',
      url: '/teams/team-b/race-eligibility/check',
      headers: { 'x-user-role': 'RideLeader', 'x-user-id': 'rl-team-a', 'x-organization-id': 'org-1' },
      payload: { athletes: [{ firstName: 'John', lastName: 'Adams' }] },
    });
    expect(forbiddenTeam.statusCode).toBe(403);

    // Mismatched body.teamId -> 403
    const mismatched = await app.inject({
      method: 'POST',
      url: '/teams/team-a/race-eligibility/check',
      headers: { 'x-user-role': 'RideLeader', 'x-user-id': 'rl-team-a', 'x-organization-id': 'org-1' },
      payload: { teamId: 'team-b', athletes: [{ firstName: 'John', lastName: 'Adams' }] },
    });
    expect(mismatched.statusCode).toBe(403);
  });

  it('guards legacy POST /race-eligibility/check with org context and authorized team scope', async () => {
    // Missing org context -> 403
    const noOrg = await app.inject({
      method: 'POST',
      url: '/race-eligibility/check',
      headers: { 'x-user-role': 'OrgAdmin', 'x-organization-id': '' },
      payload: { athletes: [] },
    });
    expect(noOrg.statusCode).toBe(403);

    // Single-team RideLeader is forced to their authorized teamId
    mockService.checkEligibility.mockResolvedValueOnce(sampleReport);
    const singleTeam = await app.inject({
      method: 'POST',
      url: '/race-eligibility/check',
      headers: { 'x-user-role': 'RideLeader', 'x-user-id': 'rl-team-a', 'x-organization-id': 'org-1' },
      payload: {
        seasonYear: 2027,
        athletes: [{ firstName: 'John', lastName: 'Adams' }],
      },
    });
    expect(singleTeam.statusCode).toBe(200);
    expect(mockService.checkEligibility).toHaveBeenCalledWith('org-1', {
      seasonYear: 2027,
      teamId: 'team-a',
      athletes: [{ firstName: 'John', lastName: 'Adams' }],
    });

    // Explicit teamId allowed for authorized team, rejected for unauthorized team
    mockService.checkEligibility.mockResolvedValueOnce(sampleReport);
    const explicitOk = await app.inject({
      method: 'POST',
      url: '/race-eligibility/check',
      headers: { 'x-user-role': 'TeamAdmin', 'x-user-id': 'multi-staff', 'x-organization-id': 'org-1' },
      payload: { teamId: 'team-a', athletes: [] },
    });
    expect(explicitOk.statusCode).toBe(200);

    const explicitDenied = await app.inject({
      method: 'POST',
      url: '/race-eligibility/check',
      headers: { 'x-user-role': 'TeamAdmin', 'x-user-id': 'multi-staff', 'x-organization-id': 'org-1' },
      payload: { teamId: 'team-b', athletes: [] },
    });
    expect(explicitDenied.statusCode).toBe(403);

    // Multi-team user without body.teamId -> 403 (ambiguous team scope)
    const ambiguous = await app.inject({
      method: 'POST',
      url: '/race-eligibility/check',
      headers: { 'x-user-role': 'TeamAdmin', 'x-user-id': 'multi-staff', 'x-organization-id': 'org-1' },
      payload: { athletes: [] },
    });
    expect(ambiguous.statusCode).toBe(403);

    // OrgAdmin without teamId -> allowed
    mockService.checkEligibility.mockResolvedValueOnce(sampleReport);
    const orgWide = await app.inject({
      method: 'POST',
      url: '/race-eligibility/check',
      headers: { 'x-user-role': 'OrgAdmin', 'x-organization-id': 'org-1' },
      payload: { seasonYear: 2027, athletes: [] },
    });
    expect(orgWide.statusCode).toBe(200);
  });
});

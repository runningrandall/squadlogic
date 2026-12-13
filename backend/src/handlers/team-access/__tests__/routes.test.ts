import Fastify from 'fastify';
import { TeamAuthorizationService } from '../../../application/team-authorization-service.js';
import type { UserTeamAccess } from '../../../domain/user-team-access.js';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';
import { trace } from '../../../test-utils/trace.js';

vi.mock('../../../adapters/user-team-access-dynamo-repository.js', () => ({
  UserTeamAccessDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/team-dynamo-repository.js', () => ({
  TeamDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/cognito-identity-adapter.js', () => ({
  CognitoIdentityAdapter: vi.fn(),
}));
vi.mock('../../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));

const { default: teamAccessRoutes } = await import('../routes.js');

describe('Team access admin routes', () => {
  let rows: UserTeamAccess[];
  let teamAuthService: TeamAuthorizationService;
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    rows = [
      {
        organizationId: 'org-1',
        userId: 'admin-a',
        teamId: 'team-a',
        role: 'TeamAdmin',
        status: 'active',
        createdAt: '2026-12-12T00:00:00.000Z',
        updatedAt: '2026-12-12T00:00:00.000Z',
      },
      {
        organizationId: 'org-1',
        userId: 'admin-a',
        teamId: 'team-b',
        role: 'RideLeader',
        status: 'active',
        createdAt: '2026-12-12T00:00:00.000Z',
        updatedAt: '2026-12-12T00:00:00.000Z',
      },
      {
        organizationId: 'org-1',
        userId: 'coach-2',
        teamId: 'team-a',
        role: 'RideLeader',
        status: 'active',
        createdAt: '2026-12-12T00:00:00.000Z',
        updatedAt: '2026-12-12T00:00:00.000Z',
      },
    ];

    const repo = {
      listByUser: vi.fn(async (orgId: string, userId: string) =>
        rows.filter((r) => r.organizationId === orgId && r.userId === userId),
      ),
      listByTeam: vi.fn(async (orgId: string, teamId: string) =>
        rows.filter((r) => r.organizationId === orgId && r.teamId === teamId),
      ),
      getByUserAndTeam: vi.fn(async (orgId: string, userId: string, teamId: string) =>
        rows.find(
          (r) =>
            r.organizationId === orgId &&
            r.userId === userId &&
            r.teamId === teamId,
        ) ?? null,
      ),
      upsert: vi.fn(async (input) => {
        const idx = rows.findIndex(
          (r) =>
            r.organizationId === input.organizationId &&
            r.userId === input.userId &&
            r.teamId === input.teamId,
        );
        const now = '2026-12-13T00:00:00.000Z';
        const record: UserTeamAccess = {
          organizationId: input.organizationId,
          userId: input.userId,
          teamId: input.teamId,
          role: input.role,
          status: 'active',
          linkedCoachId: input.linkedCoachId,
          createdAt: idx >= 0 ? rows[idx]!.createdAt : now,
          updatedAt: now,
        };
        if (idx >= 0) {
          rows[idx] = record;
        } else {
          rows.push(record);
        }
        return record;
      }),
      softRevoke: vi.fn(
        async (
          orgId: string,
          userId: string,
          teamId: string,
          revokedByUserId: string,
        ) => {
          const idx = rows.findIndex(
            (r) =>
              r.organizationId === orgId &&
              r.userId === userId &&
              r.teamId === teamId,
          );
          if (idx < 0) return null;
          const updated: UserTeamAccess = {
            ...rows[idx]!,
            status: 'revoked',
            revokedAt: '2026-12-13T01:00:00.000Z',
            revokedByUserId,
          };
          rows[idx] = updated;
          return updated;
        },
      ),
    };

    teamAuthService = new TeamAuthorizationService(repo);

    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin, { teamAuthorizationService: teamAuthService });
    await app.register(teamAccessRoutes, { service: teamAuthService });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it('GET /teams/:teamId/access allows TeamAdmin on team-a and rejects RideLeader on team-b and unassigned team-c', async () => {
    trace("FR-021-AC-2", "FR-021-AC-3");
    const okRes = await app.inject({
      method: 'GET',
      url: '/teams/team-a/access',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'admin-a',
        'x-user-role': 'TeamAdmin',
      },
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json().items).toHaveLength(2);

    const teamBRes = await app.inject({
      method: 'GET',
      url: '/teams/team-b/access',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'admin-a',
        'x-user-role': 'TeamAdmin',
      },
    });
    expect(teamBRes.statusCode).toBe(403);

    const teamCRes = await app.inject({
      method: 'GET',
      url: '/teams/team-c/access',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'admin-a',
        'x-user-role': 'TeamAdmin',
      },
    });
    expect(teamCRes.statusCode).toBe(403);
  });

  it('PUT and DELETE /teams/:teamId/access/:userId update/soft-revoke immediately and enforce self-lockout', async () => {
    trace("FR-021-AC-5");
    // Promote coach-2 on team-a
    const putRes = await app.inject({
      method: 'PUT',
      url: '/teams/team-a/access/coach-2',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'admin-a',
        'x-user-role': 'TeamAdmin',
      },
      payload: { role: 'TeamManager' },
    });
    expect(putRes.statusCode).toBe(200);
    expect(putRes.json().role).toBe('TeamManager');

    // admin-a cannot revoke their own sole TeamAdmin access on team-a
    const selfLockout = await app.inject({
      method: 'DELETE',
      url: '/teams/team-a/access/admin-a',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'admin-a',
        'x-user-role': 'TeamAdmin',
      },
    });
    expect(selfLockout.statusCode).toBe(409);

    // Revoke coach-2 on team-a
    const delRes = await app.inject({
      method: 'DELETE',
      url: '/teams/team-a/access/coach-2',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'admin-a',
        'x-user-role': 'TeamAdmin',
      },
    });
    expect(delRes.statusCode).toBe(200);
    expect(delRes.json().status).toBe('revoked');

    // Very next request from coach-2 (even with stale x-team-id: team-a) is immediately 403!
    const afterRevoke = await app.inject({
      method: 'GET',
      url: '/teams/team-a/access',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'coach-2',
        'x-user-role': 'TeamManager',
        'x-team-id': 'team-a',
      },
    });
    expect(afterRevoke.statusCode).toBe(403);

    // includeRevoked=true surfaces soft-revoked records to admins
    const withRevoked = await app.inject({
      method: 'GET',
      url: '/teams/team-a/access?includeRevoked=true',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'admin-a',
        'x-user-role': 'TeamAdmin',
      },
    });
    expect(withRevoked.statusCode).toBe(200);
    expect(withRevoked.json().items).toHaveLength(2);
    expect(
      withRevoked.json().items.find((r: UserTeamAccess) => r.userId === 'coach-2')?.status,
    ).toBe('revoked');
  });

  it('registers with default service factory when no service option is passed', async () => {
    const defaultApp = Fastify();
    await defaultApp.register(errorHandlerPlugin);
    await defaultApp.register(authPlugin);
    await defaultApp.register(teamAccessRoutes);
    await defaultApp.ready();
    await defaultApp.close();
  });
});

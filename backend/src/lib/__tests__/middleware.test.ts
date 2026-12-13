import Fastify from 'fastify';
import { TeamAuthorizationService } from '../../application/team-authorization-service.js';
import authPlugin from '../auth.js';
import errorHandlerPlugin from '../errors.js';
import { requireRole, requireOrgContext, requireTeamRole } from '../middleware.js';
import { trace } from '../../test-utils/trace.js';

describe('requireRole', () => {
  async function buildApp(allowedRoles: string[]) {
    const app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    app.get('/test', { preHandler: requireRole(...allowedRoles) }, async () => ({ ok: true }));
    return app;
  }

  it('allows matching role', async () => {
    const app = await buildApp(['SuperAdmin', 'OrgAdmin']);
    const res = await app.inject({
      method: 'GET',
      url: '/test',
      headers: { 'x-user-role': 'SuperAdmin' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().ok).toBe(true);
  });

  it('rejects non-matching role with 403', async () => {
    const app = await buildApp(['SuperAdmin']);
    const res = await app.inject({
      method: 'GET',
      url: '/test',
      headers: { 'x-user-role': 'OrgUser' },
    });
    expect(res.statusCode).toBe(403);
  });

  it('rejects when using default role not in allowed list', async () => {
    const app = await buildApp(['SuperAdmin']);
    const res = await app.inject({
      method: 'GET',
      url: '/test',
    });
    // Default role in dev is OrgAdmin, not SuperAdmin
    expect(res.statusCode).toBe(403);
  });

  it('allows any of multiple roles', async () => {
    const app = await buildApp(['OrgAdmin', 'OrgManager']);
    const res = await app.inject({
      method: 'GET',
      url: '/test',
      headers: { 'x-user-role': 'OrgManager' },
    });
    expect(res.statusCode).toBe(200);
  });
});

describe('requireOrgContext', () => {
  async function buildApp() {
    const app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    app.get('/test', { preHandler: requireOrgContext() }, async (request) => ({
      organizationId: request.organizationId,
    }));
    return app;
  }

  it('allows when organizationId is present', async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: 'GET',
      url: '/test',
      headers: { 'x-organization-id': 'org-123' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().organizationId).toBe('org-123');
  });

  it('rejects when organizationId is missing with 403', async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: 'GET',
      url: '/test',
    });
    expect(res.statusCode).toBe(403);
  });
});

describe('requireTeamRole', () => {
  it('enforces per-team role assignments, hybrid maxRank, and immediate revocation', async () => {
    trace("FR-021-AC-2", "FR-021-AC-3", "FR-021-AC-4", "FR-021-AC-5");
    const rowsByUser: Record<string, Array<{ teamId: string; role: string; status: string }>> = {
      'multi-user': [
        { teamId: 'team-a', role: 'TeamAdmin', status: 'active' },
        { teamId: 'team-b', role: 'RideLeader', status: 'active' },
      ],
      'hybrid-user': [
        { teamId: 'team-a', role: 'TeamAdmin', status: 'active' },
      ],
      'revoked-user': [
        { teamId: 'team-a', role: 'TeamAdmin', status: 'revoked' },
      ],
    };

    const teamAuthService = new TeamAuthorizationService({
      listByUser: vi.fn(async (_orgId: string, userId: string) =>
        (rowsByUser[userId] ?? []).map((r) => ({
          organizationId: 'org-1',
          userId,
          teamId: r.teamId,
          role: r.role as 'TeamAdmin' | 'RideLeader',
          status: r.status as 'active' | 'revoked',
          createdAt: '2026-12-12T00:00:00.000Z',
          updatedAt: '2026-12-12T00:00:00.000Z',
        })),
      ),
      listByTeam: vi.fn(),
      getByUserAndTeam: vi.fn(),
      upsert: vi.fn(),
      softRevoke: vi.fn(),
    });

    const app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin, { teamAuthorizationService: teamAuthService });

    app.put(
      '/teams/:teamId/brand-profile',
      { preHandler: requireTeamRole('SuperAdmin', 'OrgAdmin', 'TeamAdmin') },
      async () => ({ ok: true }),
    );
    app.get(
      '/custom-team',
      {
        preHandler: requireTeamRole(
          ['SuperAdmin', 'OrgAdmin', 'OrgUser', 'TeamAdmin', 'RideLeader'],
          (req) => (req.query as { teamId?: string }).teamId,
        ),
      },
      async () => ({ ok: true }),
    );

    // Multi-team user: TeamAdmin on team-a (200), RideLeader on team-b (403), unassigned team-c (403)
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/teams/team-a/brand-profile',
          headers: { 'x-organization-id': 'org-1', 'x-user-id': 'multi-user', 'x-user-role': 'TeamAdmin' },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/teams/team-b/brand-profile',
          headers: { 'x-organization-id': 'org-1', 'x-user-id': 'multi-user', 'x-user-role': 'TeamAdmin' },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/teams/team-c/brand-profile',
          headers: { 'x-organization-id': 'org-1', 'x-user-id': 'multi-user', 'x-user-role': 'TeamAdmin' },
        })
      ).statusCode,
    ).toBe(403);

    // Hybrid OrgUser + TeamAdmin on team-a: writes team-a (200), reads team-b (200), writes team-b (403)
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/teams/team-a/brand-profile',
          headers: { 'x-organization-id': 'org-1', 'x-user-id': 'hybrid-user', 'x-user-groups': 'OrgUser,TeamAdmin' },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/teams/team-b/brand-profile',
          headers: { 'x-organization-id': 'org-1', 'x-user-id': 'hybrid-user', 'x-user-groups': 'OrgUser,TeamAdmin' },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/custom-team?teamId=team-b',
          headers: { 'x-organization-id': 'org-1', 'x-user-id': 'hybrid-user', 'x-user-groups': 'OrgUser,TeamAdmin' },
        })
      ).statusCode,
    ).toBe(200);

    // Soft-revoked user with stale custom:teamId = team-a -> 403
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/teams/team-a/brand-profile',
          headers: {
            'x-organization-id': 'org-1',
            'x-user-id': 'revoked-user',
            'x-user-role': 'TeamAdmin',
            'x-team-id': 'team-a',
          },
        })
      ).statusCode,
    ).toBe(403);

    // Missing teamId from custom resolver -> 403
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/custom-team',
          headers: { 'x-organization-id': 'org-1', 'x-user-id': 'hybrid-user', 'x-user-role': 'OrgAdmin' },
        })
      ).statusCode,
    ).toBe(403);
  });
});

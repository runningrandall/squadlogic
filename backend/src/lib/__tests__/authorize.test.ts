import Fastify from 'fastify';
import { LocalCedarPolicyAdapter } from '../../adapters/local-cedar-policy-adapter.js';
import { VerifiedPermissionsAdapter } from '../../adapters/verified-permissions-adapter.js';
import { TeamAuthorizationService } from '../../application/team-authorization-service.js';
import type { AuthorizationPort } from '../../ports/authorization.js';
import authPlugin from '../auth.js';
import {
  createAuthorizationAdapter,
  requirePermission,
  resetAuthorizationAdapterCache,
} from '../authorize.js';
import errorHandlerPlugin from '../errors.js';
import { trace } from '../../test-utils/trace.js';

describe('createAuthorizationAdapter', () => {
  beforeEach(() => {
    resetAuthorizationAdapterCache();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    resetAuthorizationAdapterCache();
  });

  it('returns LocalCedarPolicyAdapter when POLICY_STORE_ID is unset and caches it', () => {
    vi.stubEnv('POLICY_STORE_ID', '');
    const first = createAuthorizationAdapter();
    const second = createAuthorizationAdapter();
    expect(first).toBeInstanceOf(LocalCedarPolicyAdapter);
    expect(second).toBe(first);
  });

  it('returns VerifiedPermissionsAdapter when POLICY_STORE_ID is configured', () => {
    vi.stubEnv('POLICY_STORE_ID', 'ps-prod-123');
    const adapter = createAuthorizationAdapter();
    expect(adapter).toBeInstanceOf(VerifiedPermissionsAdapter);
  });
});

describe('requirePermission', () => {
  const mockIsAuthorized = vi.fn();
  const mockAdapter: AuthorizationPort = {
    isAuthorized: mockIsAuthorized,
  };

  async function buildApp(
    action: string,
    resourceType: string,
    opts?: {
      getResourceOrgId?: (req: any) => string;
      getResourceTeamId?: (req: any) => string | undefined;
      adapter?: AuthorizationPort;
    },
  ) {
    const app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);

    const handler = requirePermission(
      action,
      resourceType,
      (req: any) => req.params?.id ?? 'resource-1',
      opts?.getResourceOrgId,
      opts?.getResourceTeamId,
      opts?.adapter,
    );

    app.get('/resource/:id', { preHandler: handler }, async () => ({ ok: true }));
    return app;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    resetAuthorizationAdapterCache();
  });

  it('allows request when injected adapter returns true', async () => {
    mockIsAuthorized.mockResolvedValue(true);
    const app = await buildApp('View', 'Resource', { adapter: mockAdapter });
    const res = await app.inject({
      method: 'GET',
      url: '/resource/res-123',
      headers: {
        'x-user-id': 'user-1',
        'x-user-role': 'OrgAdmin',
        'x-organization-id': 'org-1',
      },
    });
    expect(res.statusCode).toBe(200);
    expect(mockIsAuthorized).toHaveBeenCalledWith(
      expect.objectContaining({
        principal: { entityType: 'SquadLogic::User', entityId: 'user-1' },
        action: { actionType: 'SquadLogic::Action', actionId: 'View' },
        resource: { entityType: 'SquadLogic::Resource', entityId: 'res-123' },
      }),
    );
  });

  it('rejects with 403 when injected adapter returns false', async () => {
    mockIsAuthorized.mockResolvedValue(false);
    const app = await buildApp('Delete', 'Resource', { adapter: mockAdapter });
    const res = await app.inject({
      method: 'GET',
      url: '/resource/res-123',
      headers: {
        'x-user-id': 'user-1',
        'x-user-role': 'OrgUser',
        'x-organization-id': 'org-1',
      },
    });
    expect(res.statusCode).toBe(403);
  });

  it('includes user entity with role parents and email in entities', async () => {
    mockIsAuthorized.mockResolvedValue(true);
    const app = await buildApp('View', 'Resource', { adapter: mockAdapter });
    await app.inject({
      method: 'GET',
      url: '/resource/res-123',
      headers: {
        'x-user-id': 'user-1',
        'x-user-role': 'OrgAdmin',
        'x-organization-id': 'org-1',
        'x-user-email': 'coach@squadlogic.io',
      },
    });

    const call = mockIsAuthorized.mock.calls[0][0];
    const userEntity = call.entities.find((e: any) => e.entityType === 'SquadLogic::User');
    expect(userEntity).toBeDefined();
    expect(userEntity.entityId).toBe('user-1');
    expect(userEntity.attributes.email).toEqual({ string: 'coach@squadlogic.io' });
    expect(userEntity.parents).toEqual([{ entityType: 'SquadLogic::Role', entityId: 'OrgAdmin' }]);
  });

  it('includes teamId in user and resource entities when provided', async () => {
    mockIsAuthorized.mockResolvedValue(true);
    const app = await buildApp('View', 'Team', {
      getResourceTeamId: () => 'team-1',
      adapter: mockAdapter,
    });
    await app.inject({
      method: 'GET',
      url: '/resource/team-1',
      headers: {
        'x-user-id': 'user-1',
        'x-user-role': 'TeamAdmin',
        'x-organization-id': 'org-1',
        'x-team-id': 'team-1',
      },
    });

    const call = mockIsAuthorized.mock.calls[0][0];
    const userEntity = call.entities.find((e: any) => e.entityType === 'SquadLogic::User');
    expect(userEntity.attributes.teamId).toEqual({ string: 'team-1' });

    const resourceEntity = call.entities.find((e: any) => e.entityType === 'SquadLogic::Team');
    expect(resourceEntity.attributes.teamId).toEqual({ string: 'team-1' });
  });

  it('uses custom getResourceOrgId and denies cross-org access with default LocalCedarPolicyAdapter', async () => {
    const app = await buildApp('View', 'Resource', {
      getResourceOrgId: () => 'org-victim',
    });

    const denied = await app.inject({
      method: 'GET',
      url: '/resource/res-1',
      headers: {
        'x-user-id': 'user-1',
        'x-user-role': 'OrgAdmin',
        'x-organization-id': 'org-attacker',
      },
    });
    expect(denied.statusCode).toBe(403);

    const allowedSuperAdmin = await app.inject({
      method: 'GET',
      url: '/resource/res-1',
      headers: {
        'x-user-id': 'sa-1',
        'x-user-role': 'SuperAdmin',
        'x-organization-id': 'org-root',
      },
    });
    expect(allowedSuperAdmin.statusCode).toBe(200);
  });

  it('enforces RideLeader field-ops allow on Create and deny on Delete via default LocalCedarPolicyAdapter', async () => {
    const createApp = await buildApp('Create', 'Resource', {
      getResourceTeamId: () => 'team-1',
    });
    const createRes = await createApp.inject({
      method: 'GET',
      url: '/resource/inc-1',
      headers: {
        'x-user-id': 'rl-1',
        'x-user-role': 'RideLeader',
        'x-organization-id': 'org-1',
        'x-team-id': 'team-1',
      },
    });
    expect(createRes.statusCode).toBe(200);

    const crossTeamRes = await createApp.inject({
      method: 'GET',
      url: '/resource/inc-1',
      headers: {
        'x-user-id': 'rl-1',
        'x-user-role': 'RideLeader',
        'x-organization-id': 'org-1',
        'x-team-id': 'team-2',
      },
    });
    expect(crossTeamRes.statusCode).toBe(403);

    const deleteApp = await buildApp('Delete', 'Resource', {
      getResourceTeamId: () => 'team-1',
    });
    const deleteRes = await deleteApp.inject({
      method: 'GET',
      url: '/resource/inc-1',
      headers: {
        'x-user-id': 'rl-1',
        'x-user-role': 'RideLeader',
        'x-organization-id': 'org-1',
        'x-team-id': 'team-1',
      },
    });
    expect(deleteRes.statusCode).toBe(403);
  });

  it('constructs team-scoped Cedar principal with only resolved effective role for targetTeamId (never global groups)', async () => {
    trace("FR-021-AC-2", "FR-021-AC-3", "FR-021-AC-4", "FR-021-AC-5");
    const listByUser = vi.fn(async (_orgId: string, userId: string) => {
      if (userId === 'multi-user') {
        return [
          {
            organizationId: 'org-1',
            userId: 'multi-user',
            teamId: 'team-a',
            role: 'TeamAdmin' as const,
            status: 'active' as const,
            createdAt: '2026-12-12T00:00:00.000Z',
            updatedAt: '2026-12-12T00:00:00.000Z',
          },
          {
            organizationId: 'org-1',
            userId: 'multi-user',
            teamId: 'team-b',
            role: 'RideLeader' as const,
            status: 'active' as const,
            createdAt: '2026-12-12T00:00:00.000Z',
            updatedAt: '2026-12-12T00:00:00.000Z',
          },
        ];
      }
      if (userId === 'hybrid-user') {
        return [
          {
            organizationId: 'org-1',
            userId: 'hybrid-user',
            teamId: 'team-a',
            role: 'TeamAdmin' as const,
            status: 'active' as const,
            createdAt: '2026-12-12T00:00:00.000Z',
            updatedAt: '2026-12-12T00:00:00.000Z',
          },
        ];
      }
      return [];
    });

    const teamAuthService = new TeamAuthorizationService({
      listByUser,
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
      {
        preHandler: requirePermission(
          'Update',
          'Team',
          (req) => (req.params as { teamId: string }).teamId,
          undefined,
          (req) => (req.params as { teamId: string }).teamId,
        ),
      },
      async () => ({ ok: true }),
    );
    app.get(
      '/org-only',
      {
        preHandler: requirePermission('View', 'Organization', () => 'org-1'),
      },
      async () => ({ ok: true }),
    );

    // Multi-team user (JWT group TeamAdmin): allowed on team-a, denied on team-b (RideLeader on Team Update), denied on team-c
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

    // Team-only user denied on org-only resource without teamId
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/org-only',
          headers: { 'x-organization-id': 'org-1', 'x-user-id': 'multi-user', 'x-user-role': 'TeamAdmin' },
        })
      ).statusCode,
    ).toBe(403);

    // Hybrid OrgUser + TeamAdmin on team-a: writes team-a (200), cannot write team-b (403), can view org-only (200)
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
          url: '/org-only',
          headers: { 'x-organization-id': 'org-1', 'x-user-id': 'hybrid-user', 'x-user-groups': 'OrgUser,TeamAdmin' },
        })
      ).statusCode,
    ).toBe(200);
  });
});

import Fastify from 'fastify';
import { TeamAuthorizationService } from '../../application/team-authorization-service.js';
import authPlugin, { getHighestRole, ROLE_PRIORITY } from '../auth.js';
import { trace } from '../../test-utils/trace.js';

describe('getHighestRole', () => {
  it('returns SuperAdmin when present', () => {
    expect(getHighestRole(['OrgUser', 'SuperAdmin'])).toBe('SuperAdmin');
  });

  it('returns OrgAdmin over OrgManager', () => {
    expect(getHighestRole(['OrgManager', 'OrgAdmin'])).toBe('OrgAdmin');
  });

  it('returns Athlete as default when no matching role', () => {
    expect(getHighestRole([])).toBe('Athlete');
    expect(getHighestRole(['UnknownRole'])).toBe('Athlete');
  });

  it('respects full priority order', () => {
    for (let i = 0; i < ROLE_PRIORITY.length; i++) {
      const role = ROLE_PRIORITY[i];
      expect(getHighestRole([role])).toBe(role);
    }
  });
});

describe('auth plugin (dev/test mode)', () => {
  async function buildApp() {
    const app = Fastify();
    await app.register(authPlugin);
    app.get('/test', async (request) => ({
      userId: request.userId,
      userEmail: request.userEmail,
      organizationId: request.organizationId,
      userRole: request.userRole,
      userGroups: request.userGroups,
      teamId: request.teamId,
    }));
    app.get('/health', async () => ({ status: 'ok' }));
    return app;
  }

  it('skips auth for /health endpoint', async () => {
    const app = await buildApp();
    const res = await app.inject({ method: 'GET', url: '/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('ok');
  });

  it('uses header-based auth in test mode', async () => {
    const app = await buildApp();
    const res = await app.inject({
      method: 'GET',
      url: '/test',
      headers: {
        'x-organization-id': 'org-123',
        'x-user-role': 'OrgAdmin',
        'x-user-id': 'user-456',
        'x-team-id': 'team-789',
      },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.userId).toBe('user-456');
    expect(body.organizationId).toBe('org-123');
    expect(body.userRole).toBe('OrgAdmin');
    expect(body.userGroups).toEqual(['OrgAdmin']);
    expect(body.teamId).toBe('team-789');
  });

  it('uses default values when headers not provided in dev mode', async () => {
    const app = await buildApp();
    const res = await app.inject({ method: 'GET', url: '/test' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.userId).toBe('dev-user');
    expect(body.userRole).toBe('OrgAdmin');
    expect(body.organizationId).toBe('');
  });

  it('supports x-user-groups header and memoizes resolveTeamAccess per request', async () => {
    trace("NFR-006-AC-1");
    const listByUser = vi.fn().mockResolvedValue([
      {
        organizationId: 'org-123',
        userId: 'user-hybrid',
        teamId: 'team-a',
        role: 'TeamAdmin',
        status: 'active',
        createdAt: '2026-12-12T00:00:00.000Z',
        updatedAt: '2026-12-12T00:00:00.000Z',
      },
    ]);
    const teamAuthService = new TeamAuthorizationService({
      listByUser,
      listByTeam: vi.fn(),
      getByUserAndTeam: vi.fn(),
      upsert: vi.fn(),
      softRevoke: vi.fn(),
    });

    const app = Fastify();
    await app.register(authPlugin, { teamAuthorizationService: teamAuthService });
    app.get('/memo', async (request) => {
      const first = await request.resolveTeamAccess();
      const second = await request.resolveTeamAccess();
      return {
        sameInstance: first === second,
        roleA: first.resolveRole('team-a'),
        roleB: first.resolveRole('team-b'),
        groups: request.userGroups,
      };
    });

    const res = await app.inject({
      method: 'GET',
      url: '/memo',
      headers: {
        'x-organization-id': 'org-123',
        'x-user-id': 'user-hybrid',
        'x-user-groups': 'OrgUser, TeamAdmin',
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      sameInstance: true,
      roleA: 'TeamAdmin',
      roleB: 'OrgUser',
      groups: ['OrgUser', 'TeamAdmin'],
    });
    expect(listByUser).toHaveBeenCalledTimes(1);
  });

  it('builds fallback teamAccess when no teamAuthorizationService is provided', async () => {
    const app = Fastify();
    await app.register(authPlugin);
    app.get('/fallback', async (request) => {
      const access = await request.resolveTeamAccess();
      return {
        isOrgWide: access.isOrgWide,
        roleA: access.resolveRole('team-a'),
        roleB: access.resolveRole('team-b'),
      };
    });

    const res = await app.inject({
      method: 'GET',
      url: '/fallback',
      headers: {
        'x-organization-id': 'org-123',
        'x-user-role': 'RideLeader',
        'x-team-id': 'team-a',
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      isOrgWide: false,
      roleA: 'RideLeader',
      roleB: undefined,
    });
  });
});

describe('auth plugin (production mode)', () => {
  const mockVerify = vi.fn();

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  async function buildProdApp() {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('COGNITO_USER_POOL_ID', 'us-east-1_test');
    vi.stubEnv('COGNITO_CLIENT_ID', 'test-client-id');

    vi.doMock('aws-jwt-verify', () => ({
      CognitoJwtVerifier: {
        create: vi.fn(() => ({ verify: mockVerify })),
      },
    }));

    const { default: freshAuthPlugin } = await import('../auth.js');

    const app = Fastify();
    await app.register(freshAuthPlugin);
    app.get('/test', async (request) => ({
      userId: request.userId,
      userEmail: request.userEmail,
      organizationId: request.organizationId,
      userRole: request.userRole,
      userGroups: request.userGroups,
      teamId: request.teamId,
    }));
    app.get('/health', async () => ({ status: 'ok' }));
    return app;
  }

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('verifies JWT token and extracts claims', async () => {
    mockVerify.mockResolvedValue({
      sub: 'user-jwt-1',
      'cognito:groups': ['OrgAdmin', 'OrgUser'],
      'custom:organizationId': 'org-jwt',
      'custom:teamId': 'team-jwt',
    });

    const app = await buildProdApp();
    const res = await app.inject({
      method: 'GET',
      url: '/test',
      headers: { authorization: 'Bearer valid-token-here' },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.userId).toBe('user-jwt-1');
    expect(body.organizationId).toBe('org-jwt');
    expect(body.userRole).toBe('OrgAdmin');
    expect(body.userGroups).toEqual(['OrgAdmin', 'OrgUser']);
    expect(body.teamId).toBe('team-jwt');
  });

  it('returns 401 for invalid JWT token', async () => {
    mockVerify.mockRejectedValue(new Error('Token expired'));

    const app = await buildProdApp();
    const res = await app.inject({
      method: 'GET',
      url: '/test',
      headers: { authorization: 'Bearer invalid-token' },
    });

    expect(res.statusCode).toBe(401);
    expect(res.json().error).toBe('Unauthorized');
  });

  it('returns 401 when no auth header in production', async () => {
    const app = await buildProdApp();
    const res = await app.inject({
      method: 'GET',
      url: '/test',
    });

    expect(res.statusCode).toBe(401);
    expect(res.json().message).toBe('Missing authorization header');
  });

  it('handles missing cognito:groups gracefully', async () => {
    mockVerify.mockResolvedValue({
      sub: 'user-no-groups',
      'custom:organizationId': 'org-1',
    });

    const app = await buildProdApp();
    const res = await app.inject({
      method: 'GET',
      url: '/test',
      headers: { authorization: 'Bearer valid-token' },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.userGroups).toEqual([]);
    expect(body.userRole).toBe('Athlete');
  });

  it('ignores spoofed x-organization-id, x-team-id, and x-user-email headers in production JWT mode', async () => {
    trace("NFR-003-AC-1", "FR-020-AC-4");
    mockVerify.mockResolvedValue({
      sub: 'user-unonboarded',
      username: 'new-user',
      'cognito:groups': ['OrgUser'],
    });

    const app = await buildProdApp();
    const res = await app.inject({
      method: 'GET',
      url: '/test',
      headers: {
        authorization: 'Bearer valid-token',
        'x-organization-id': 'victim-org-999',
        'x-team-id': 'victim-team-999',
        'x-user-email': 'victim@example.com',
      },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.userId).toBe('user-unonboarded');
    expect(body.organizationId).toBe('');
    expect(body.teamId).toBeUndefined();
    expect(body.userEmail).toBe('');
  });

  it('resolves organizationId and teamId strictly from verified JWT claims even when spoofed headers differ', async () => {
    trace("NFR-003-AC-1");
    mockVerify.mockResolvedValue({
      sub: 'user-org-a',
      email: 'coach@org-a.com',
      'cognito:groups': ['TeamAdmin'],
      'custom:organizationId': 'org-a',
      'custom:teamId': 'team-a',
    });

    const app = await buildProdApp();
    const res = await app.inject({
      method: 'GET',
      url: '/test',
      headers: {
        authorization: 'Bearer valid-token',
        'x-organization-id': 'org-b',
        'x-team-id': 'team-b',
      },
    });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.organizationId).toBe('org-a');
    expect(body.teamId).toBe('team-a');
    expect(body.userEmail).toBe('coach@org-a.com');
  });
});

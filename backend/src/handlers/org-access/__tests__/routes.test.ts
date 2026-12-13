import Fastify from 'fastify';
import { OrgAccessService } from '../../../application/org-access-service.js';
import type { OrgAccessMember } from '../../../domain/org-access.js';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin, {
  ConflictError,
  NotFoundError,
} from '../../../lib/errors.js';
import { trace } from '../../../test-utils/trace.js';

vi.mock('../../../adapters/cognito-identity-adapter.js', () => ({
  CognitoIdentityAdapter: vi.fn(),
}));
vi.mock('../../../adapters/user-team-access-dynamo-repository.js', () => ({
  UserTeamAccessDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/coach-dynamo-repository.js', () => ({
  CoachDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/eventbridge-publisher.js', () => ({
  EventBridgePublisher: vi.fn(),
}));
vi.mock('../../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));
vi.mock('../../../lib/eventbridge.js', () => ({
  putEvent: vi.fn(),
  eventBridgeClient: {},
}));

const { default: orgAccessRoutes } = await import('../routes.js');

describe('Org access routes (FR-024)', () => {
  let mockService: {
    listOrgAccess: ReturnType<typeof vi.fn>;
    updateOrgRole: ReturnType<typeof vi.fn>;
  };
  let app: ReturnType<typeof Fastify>;

  const sampleMember: OrgAccessMember = {
    userId: 'u-2',
    username: 'coach2',
    email: 'coach2@example.com',
    enabled: true,
    orgRole: 'OrgManager',
    coachId: 'coach-2',
    coachName: 'Alex Coach',
    teamRoles: { 'team-a': 'TeamAdmin' },
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    mockService = {
      listOrgAccess: vi.fn().mockResolvedValue([sampleMember]),
      updateOrgRole: vi.fn().mockResolvedValue({ ...sampleMember, orgRole: null }),
    };

    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(orgAccessRoutes, {
      service: mockService as unknown as OrgAccessService,
    });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it('GET /org-access allows SuperAdmin, OrgAdmin, and OrgManager, and rejects non-org-wide / OrgUser callers with 403', async () => {
    trace("FR-024-AC-1");

    for (const role of ['SuperAdmin', 'OrgAdmin', 'OrgManager']) {
      const okRes = await app.inject({
        method: 'GET',
        url: '/org-access',
        headers: {
          'x-organization-id': 'org-1',
          'x-user-id': 'u-caller',
          'x-user-role': role,
        },
      });
      expect(okRes.statusCode).toBe(200);
      expect(okRes.json()).toEqual({ items: [sampleMember] });
    }

    const noOrgRes = await app.inject({
      method: 'GET',
      url: '/org-access',
      headers: {
        'x-user-role': 'OrgAdmin',
      },
    });
    expect(noOrgRes.statusCode).toBe(403);

    for (const forbiddenRole of [
      'OrgUser',
      'TeamAdmin',
      'TeamManager',
      'RideLeader',
      'TeamUser',
      'Athlete',
    ]) {
      const deniedRes = await app.inject({
        method: 'GET',
        url: '/org-access',
        headers: {
          'x-organization-id': 'org-1',
          'x-user-id': 'u-low',
          'x-user-role': forbiddenRole,
        },
      });
      expect(deniedRes.statusCode).toBe(403);
    }
  });

  it('PUT /org-access/:userId allows OrgAdmin and SuperAdmin, rejects OrgManager/TeamAdmin with 403, validates body, and maps 404/409', async () => {
    trace("FR-024-AC-2", "FR-024-AC-3");

    const okRes = await app.inject({
      method: 'PUT',
      url: '/org-access/u-2',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'u-admin',
        'x-user-role': 'OrgAdmin',
      },
      payload: { orgRole: null },
    });
    expect(okRes.statusCode).toBe(200);
    expect(okRes.json()).toMatchObject({ userId: 'u-2', orgRole: null });
    expect(mockService.updateOrgRole).toHaveBeenCalledWith(
      'org-1',
      'u-2',
      'u-admin',
      { orgRole: null },
    );

    const superAdminRes = await app.inject({
      method: 'PUT',
      url: '/org-access/u-2',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'u-super',
        'x-user-role': 'SuperAdmin',
      },
      payload: { orgRole: 'OrgAdmin' },
    });
    expect(superAdminRes.statusCode).toBe(200);

    for (const forbiddenRole of ['OrgManager', 'OrgUser', 'TeamAdmin', 'RideLeader']) {
      const deniedRes = await app.inject({
        method: 'PUT',
        url: '/org-access/u-2',
        headers: {
          'x-organization-id': 'org-1',
          'x-user-id': 'u-other',
          'x-user-role': forbiddenRole,
        },
        payload: { orgRole: 'OrgUser' },
      });
      expect(deniedRes.statusCode).toBe(403);
    }

    const badPayloadRes = await app.inject({
      method: 'PUT',
      url: '/org-access/u-2',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'u-admin',
        'x-user-role': 'OrgAdmin',
      },
      payload: { orgRole: 'SuperAdmin' },
    });
    expect(badPayloadRes.statusCode).toBe(400);

    mockService.updateOrgRole.mockRejectedValueOnce(
      new NotFoundError('User u-cross not found in organization'),
    );
    const notFoundRes = await app.inject({
      method: 'PUT',
      url: '/org-access/u-cross',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'u-admin',
        'x-user-role': 'OrgAdmin',
      },
      payload: { orgRole: 'OrgUser' },
    });
    expect(notFoundRes.statusCode).toBe(404);

    mockService.updateOrgRole.mockRejectedValueOnce(
      new ConflictError('You cannot demote or revoke your own OrgAdmin role'),
    );
    const conflictRes = await app.inject({
      method: 'PUT',
      url: '/org-access/u-admin',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'u-admin',
        'x-user-role': 'OrgAdmin',
      },
      payload: { orgRole: null },
    });
    expect(conflictRes.statusCode).toBe(409);
  });

  it('registers with default service factory when no service option is passed', async () => {
    const defaultApp = Fastify();
    await defaultApp.register(errorHandlerPlugin);
    await defaultApp.register(authPlugin);
    await defaultApp.register(orgAccessRoutes);
    await defaultApp.ready();
    await defaultApp.close();
  });
});

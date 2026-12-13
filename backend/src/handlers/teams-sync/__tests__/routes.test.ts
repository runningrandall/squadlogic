import Fastify from 'fastify';
import { TeamAuthorizationService } from '../../../application/team-authorization-service.js';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';
import { trace } from '../../../test-utils/trace.js';

const mockService = {
  getPublicConfig: vi.fn(),
  saveConfig: vi.fn(),
  postAnnouncement: vi.fn(),
  syncTeamGuestsAndChannels: vi.fn(),
  offboardInactiveGuests: vi.fn(),
  listLogs: vi.fn(),
};

vi.mock('../../../adapters/secrets-manager-org-secrets-adapter.js', () => ({
  SecretsManagerOrgSecretsAdapter: vi.fn(),
}));
vi.mock('../../../adapters/ms-teams-graph-adapter.js', () => ({
  MsTeamsGraphAdapter: vi.fn(),
}));
vi.mock('../../../adapters/teams-sync-log-dynamo-repository.js', () => ({
  TeamsSyncLogDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/athlete-dynamo-repository.js', () => ({
  AthleteDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/group-dynamo-repository.js', () => ({
  GroupDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/group-member-dynamo-repository.js', () => ({
  GroupMemberDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/team-member-dynamo-repository.js', () => ({
  TeamMemberDynamoRepository: vi.fn(),
}));
vi.mock('../../../application/teams-sync-service.js', () => ({
  TeamsSyncService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: {} } }));

const { default: teamsSyncRoutes } = await import('../routes.js');

const orgAdminHeaders = { 'x-user-role': 'OrgAdmin', 'x-organization-id': 'org-1' };
const teamAdminHeaders = {
  'x-user-role': 'TeamAdmin',
  'x-user-id': 'ta-t1',
  'x-organization-id': 'org-1',
};
const teamManagerHeaders = {
  'x-user-role': 'TeamManager',
  'x-user-id': 'tm-t1',
  'x-organization-id': 'org-1',
};
const rideLeaderHeaders = {
  'x-user-role': 'RideLeader',
  'x-user-id': 'rl-t1',
  'x-organization-id': 'org-1',
};

describe('TeamsSync routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    const teamAuthService = new TeamAuthorizationService({
      listByUser: vi.fn(async (_orgId: string, userId: string) => {
        if (userId === 'ta-t1') {
          return [
            {
              organizationId: 'org-1',
              userId,
              teamId: 't1',
              role: 'TeamAdmin' as const,
              status: 'active' as const,
              createdAt: '2027-01-01T00:00:00.000Z',
              updatedAt: '2027-01-01T00:00:00.000Z',
            },
          ];
        }
        if (userId === 'tm-t1') {
          return [
            {
              organizationId: 'org-1',
              userId,
              teamId: 't1',
              role: 'TeamManager' as const,
              status: 'active' as const,
              createdAt: '2027-01-01T00:00:00.000Z',
              updatedAt: '2027-01-01T00:00:00.000Z',
            },
          ];
        }
        if (userId === 'rl-t1') {
          return [
            {
              organizationId: 'org-1',
              userId,
              teamId: 't1',
              role: 'RideLeader' as const,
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
    await app.register(teamsSyncRoutes);
  });

  it('gets and updates Teams sync configuration with strict OrgAdmin/SuperAdmin credential write guard', async () => {
    trace("FR-017-AC-5");
    mockService.getPublicConfig.mockResolvedValue({ enabled: true, hasClientSecret: true });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/teams/t1/teams-sync/config',
          headers: teamManagerHeaders,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/teams/t2/teams-sync/config',
          headers: teamManagerHeaders,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/teams/t1/teams-sync/config',
          headers: rideLeaderHeaders,
        })
      ).statusCode,
    ).toBe(403);

    mockService.saveConfig.mockResolvedValue({ enabled: true, hasClientSecret: false });
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/teams/t1/teams-sync/config',
          headers: orgAdminHeaders,
          payload: { enabled: true, inviteMode: 'guardians_and_riders', webhooks: {} },
        })
      ).statusCode,
    ).toBe(200);

    // TeamAdmin MUST be rejected from mutating org-level MS Teams Graph credentials
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/teams/t1/teams-sync/config',
          headers: teamAdminHeaders,
          payload: {
            enabled: true,
            tenantId: 't',
            clientId: 'c',
            clientSecret: 'secret',
            inviteMode: 'guardians_and_riders',
            webhooks: {},
          },
        })
      ).statusCode,
    ).toBe(403);

    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/teams/t1/teams-sync/config',
          headers: teamManagerHeaders,
          payload: { enabled: true },
        })
      ).statusCode,
    ).toBe(403);
  });

  it('posts announcements, runs roster sync, offboards guests, and lists logs with per-team RBAC', async () => {
    mockService.postAnnouncement.mockResolvedValue({ posted: true });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/teams-sync/announce',
          headers: teamManagerHeaders,
          payload: { channel: 'announcements', title: 'Update', body: 'Meet at 5:30' },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t2/teams-sync/announce',
          headers: teamManagerHeaders,
          payload: { channel: 'announcements', title: 'Update', body: 'Meet at 5:30' },
        })
      ).statusCode,
    ).toBe(403);

    mockService.syncTeamGuestsAndChannels.mockResolvedValue({ dryRun: true });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/teams-sync/sync-roster',
          headers: teamManagerHeaders,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t2/teams-sync/sync-roster',
          headers: teamManagerHeaders,
        })
      ).statusCode,
    ).toBe(403);

    mockService.offboardInactiveGuests.mockResolvedValue({ candidateCount: 0, removedCount: 0 });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/teams-sync/offboard',
          headers: orgAdminHeaders,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/teams-sync/offboard',
          headers: teamManagerHeaders,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/teams-sync/offboard',
          headers: teamAdminHeaders,
        })
      ).statusCode,
    ).toBe(403);

    mockService.listLogs.mockResolvedValue({ items: [], cursor: undefined });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/teams/t1/teams-sync/logs?limit=10&cursor=c1',
          headers: teamManagerHeaders,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/teams/t1/teams-sync/logs',
          headers: teamManagerHeaders,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/teams/t2/teams-sync/logs',
          headers: teamManagerHeaders,
        })
      ).statusCode,
    ).toBe(403);
  });
});

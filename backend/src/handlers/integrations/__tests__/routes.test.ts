import Fastify from 'fastify';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';

const mockService = {
  getConfig: vi.fn(),
  saveConfig: vi.fn(),
  sendTestMessage: vi.fn(),
  dispatchAnnouncement: vi.fn(),
  syncSlackChannels: vi.fn(),
};

vi.mock('../../../adapters/secrets-manager-org-secrets-adapter.js', () => ({
  SecretsManagerOrgSecretsAdapter: vi.fn(),
}));
vi.mock('../../../adapters/ms-teams-graph-adapter.js', () => ({
  MsTeamsGraphAdapter: vi.fn(),
}));
vi.mock('../../../adapters/slack-gateway-adapter.js', () => ({
  SlackGatewayAdapter: vi.fn(),
}));
vi.mock('../../../adapters/ses-email-adapter.js', () => ({
  SesEmailAdapter: vi.fn(),
}));
vi.mock('../../../adapters/teams-sync-log-dynamo-repository.js', () => ({
  TeamsSyncLogDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/team-member-dynamo-repository.js', () => ({
  TeamMemberDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/athlete-dynamo-repository.js', () => ({
  AthleteDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/coach-dynamo-repository.js', () => ({
  CoachDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/group-dynamo-repository.js', () => ({
  GroupDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/group-member-dynamo-repository.js', () => ({
  GroupMemberDynamoRepository: vi.fn(),
}));
vi.mock('../../../application/integrations-hub-service.js', () => ({
  IntegrationsHubService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: {} } }));

const { default: integrationsRoutes } = await import('../routes.js');

const orgAdminHeaders = { 'x-user-role': 'OrgAdmin', 'x-organization-id': 'org-1' };
const teamAdminHeaders = { 'x-user-role': 'TeamAdmin', 'x-organization-id': 'org-1', 'x-team-id': 't1' };
const teamManagerHeaders = { 'x-user-role': 'TeamManager', 'x-organization-id': 'org-1', 'x-team-id': 't1' };
const rideLeaderHeaders = { 'x-user-role': 'RideLeader', 'x-organization-id': 'org-1', 'x-team-id': 't1' };

describe('Integrations routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(integrationsRoutes);
  });

  it('enforces RBAC on GET and PUT /teams/:teamId/integrations', async () => {
    mockService.getConfig.mockResolvedValue({ teamId: 't1' });
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/teams/t1/integrations',
          headers: teamManagerHeaders,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/teams/t1/integrations',
          headers: rideLeaderHeaders,
        })
      ).statusCode,
    ).toBe(403);

    mockService.saveConfig.mockResolvedValue({ teamId: 't1' });
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/teams/t1/integrations',
          headers: teamAdminHeaders,
          payload: {
            slack: { enabled: true, webhooks: {} },
            sesEmail: { enabled: false, audienceMode: 'guardians_and_riders' },
          },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/teams/t1/integrations',
          headers: teamManagerHeaders,
          payload: { slack: { enabled: true } },
        })
      ).statusCode,
    ).toBe(403);
  });

  it('handles test messages, announcements, and Slack channel sync endpoints', async () => {
    mockService.sendTestMessage.mockResolvedValue({
      provider: 'slack',
      delivered: true,
      message: 'Sent',
    });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/integrations/test',
          headers: orgAdminHeaders,
          payload: { provider: 'slack', channel: 'announcements' },
        })
      ).statusCode,
    ).toBe(200);

    mockService.dispatchAnnouncement.mockResolvedValue({
      channel: 'announcements',
      deliveredCount: 2,
      results: [],
    });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/integrations/announce',
          headers: teamManagerHeaders,
          payload: {
            channel: 'announcements',
            title: 'Weather Alert',
            message: 'Moved indoors',
            urgentEmail: true,
          },
        })
      ).statusCode,
    ).toBe(200);

    mockService.syncSlackChannels.mockResolvedValue({ dryRun: true, groupCount: 0, results: [] });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/integrations/slack/sync-channels',
          headers: teamManagerHeaders,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/integrations/slack/sync-channels',
          headers: rideLeaderHeaders,
        })
      ).statusCode,
    ).toBe(403);
  });
});

import Fastify from 'fastify';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';

const mockService = {
  inspectConnectToken: vi.fn(),
  completeOAuthConnect: vi.fn(),
  verifyWebhookChallenge: vi.fn(),
  handleWebhookEvent: vi.fn(),
  getPublicConfig: vi.fn(),
  saveConfig: vi.fn(),
  generateConnectLink: vi.fn(),
  syncTeamActivities: vi.fn(),
  syncRiderHistory: vi.fn(),
  getTeamVolumeSummary: vi.fn(),
  revokeRiderConnection: vi.fn(),
  publishWeeklyCoachesBrief: vi.fn(),
};

vi.mock('../../../adapters/secrets-manager-org-secrets-adapter.js', () => ({
  SecretsManagerOrgSecretsAdapter: vi.fn(),
}));
vi.mock('../../../adapters/strava-api-adapter.js', () => ({
  StravaApiAdapter: vi.fn(),
}));
vi.mock('../../../adapters/rider-activity-dynamo-repository.js', () => ({
  RiderActivityDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/athlete-dynamo-repository.js', () => ({
  AthleteDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/eventbridge-publisher.js', () => ({
  EventBridgePublisher: vi.fn(),
}));
vi.mock('../../../adapters/team-brand-profile-dynamo-repository.js', () => ({
  TeamBrandProfileDynamoRepository: vi.fn(),
}));
vi.mock('../../../application/strava-sync-service.js', () => ({
  StravaSyncService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: {} } }));
vi.mock('../../../lib/eventbridge.js', () => ({ putEvent: vi.fn(), eventBridgeClient: {} }));

const { default: stravaSyncRoutes } = await import('../routes.js');

const orgAdminHeaders = { 'x-user-role': 'OrgAdmin', 'x-organization-id': 'org-1' };
const teamManagerHeaders = { 'x-user-role': 'TeamManager', 'x-organization-id': 'org-1' };
const rideLeaderHeaders = { 'x-user-role': 'RideLeader', 'x-organization-id': 'org-1' };

describe('StravaSync routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(stravaSyncRoutes);
  });

  it('serves public zero-login connect info, OAuth completion, and Strava webhooks without auth', async () => {
    mockService.inspectConnectToken.mockResolvedValue({ athleteFirstName: 'Alex' });
    expect(
      (await app.inject({ method: 'GET', url: '/public/strava/connect-info?orgId=org-1&token=abc' }))
        .statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: 'GET', url: '/public/strava/connect-info' })).statusCode,
    ).toBe(200);

    mockService.completeOAuthConnect.mockResolvedValue({ connected: true, activitiesSynced: 2 });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/public/strava/connect-complete',
          payload: {
            organizationId: 'org-1',
            token: '1234567890.sig',
            code: 'oauth-code',
            guardianName: 'Pat Rider',
            guardianConfirmed: true,
          },
        })
      ).statusCode,
    ).toBe(200);

    mockService.verifyWebhookChallenge.mockResolvedValue({ 'hub.challenge': 'chal-1' });
    const whGet = await app.inject({
      method: 'GET',
      url: '/public/strava/webhook/org-1?hub.mode=subscribe&hub.verify_token=t&hub.challenge=chal-1',
    });
    expect(whGet.statusCode).toBe(200);
    expect(whGet.json()).toEqual({ 'hub.challenge': 'chal-1' });

    mockService.handleWebhookEvent.mockResolvedValue({ synced: true, activitiesUpserted: 1 });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/public/strava/webhook/org-1/t1',
          payload: { object_type: 'activity', object_id: 1, aspect_type: 'create', owner_id: 99 },
        })
      ).statusCode,
    ).toBe(200);
  });

  it('enforces RBAC on authenticated Strava config, connect links, sync, summary, revoke, and weekly brief', async () => {
    mockService.getPublicConfig.mockResolvedValue({ enabled: true });
    expect(
      (await app.inject({ method: 'GET', url: '/teams/t1/strava/config', headers: teamManagerHeaders }))
        .statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: 'GET', url: '/teams/t1/strava/config', headers: rideLeaderHeaders }))
        .statusCode,
    ).toBe(403);

    mockService.saveConfig.mockResolvedValue({ enabled: true });
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/teams/t1/strava/config',
          headers: orgAdminHeaders,
          payload: { enabled: true, clientId: '123' },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/teams/t1/strava/config',
          headers: teamManagerHeaders,
          payload: { enabled: true },
        })
      ).statusCode,
    ).toBe(403);

    mockService.generateConnectLink.mockResolvedValue({ connectUrl: 'https://app/connect/strava' });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/strava/connect-link',
          headers: teamManagerHeaders,
          payload: { athleteId: 'ath-1' },
        })
      ).statusCode,
    ).toBe(200);

    mockService.syncTeamActivities.mockResolvedValue({ syncedRiders: 1, activitiesUpserted: 3, errors: [] });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/strava/sync',
          headers: teamManagerHeaders,
          payload: { days: 365 },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({ method: 'POST', url: '/teams/t1/strava/sync', headers: teamManagerHeaders }))
        .statusCode,
    ).toBe(200);

    mockService.syncRiderHistory.mockResolvedValue({ athleteId: 'ath-1', activitiesUpserted: 10, days: 365 });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/strava/athletes/ath-1/sync',
          headers: teamManagerHeaders,
          payload: { days: 365 },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/strava/athletes/ath-1/sync',
          headers: teamManagerHeaders,
        })
      ).statusCode,
    ).toBe(200);

    mockService.getTeamVolumeSummary.mockResolvedValue({ teamId: 't1', riders: [] });
    expect(
      (await app.inject({ method: 'GET', url: '/teams/t1/strava/summary', headers: rideLeaderHeaders }))
        .statusCode,
    ).toBe(200);

    mockService.revokeRiderConnection.mockResolvedValue({ revoked: true, activitiesDeleted: 0 });
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: '/teams/t1/strava/athletes/ath-1',
          headers: orgAdminHeaders,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'DELETE',
          url: '/teams/t1/strava/athletes/ath-1',
          headers: teamManagerHeaders,
        })
      ).statusCode,
    ).toBe(403);

    mockService.publishWeeklyCoachesBrief.mockResolvedValue({ published: true });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/strava/weekly-brief',
          headers: teamManagerHeaders,
        })
      ).statusCode,
    ).toBe(200);
  });
});

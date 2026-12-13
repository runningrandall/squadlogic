import Fastify from 'fastify';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin, { RateLimitExceededError } from '../../../lib/errors.js';
import { trace } from '../../../test-utils/trace.js';

const mockService = {
  inspectConnectToken: vi.fn(),
  completeOAuthConnect: vi.fn(),
  verifyWebhookChallenge: vi.fn(),
  handleWebhookEvent: vi.fn(),
  getPublicConfig: vi.fn(),
  saveConfig: vi.fn(),
  generateConnectLink: vi.fn(),
  revokeConnectLink: vi.fn(),
  syncTeamActivities: vi.fn(),
  syncRiderHistory: vi.fn(),
  getTeamVolumeSummary: vi.fn(),
  revokeRiderConnection: vi.fn(),
  publishWeeklyCoachesBrief: vi.fn(),
};

const mockRateLimiter = {
  enforce: vi.fn(),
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
vi.mock('../../../adapters/team-member-dynamo-repository.js', () => ({
  TeamMemberDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/public-token-state-dynamo-repository.js', () => ({
  PublicTokenStateDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/dynamo-rate-limiter-adapter.js', () => ({
  DynamoRateLimiterAdapter: vi.fn(() => mockRateLimiter),
}));
vi.mock('../../../application/strava-sync-service.js', () => ({
  StravaSyncService: vi.fn(() => mockService),
}));
vi.mock('../../../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: {} } }));
vi.mock('../../../lib/eventbridge.js', () => ({ putEvent: vi.fn(), eventBridgeClient: {} }));

const { default: stravaSyncRoutes } = await import('../routes.js');

const orgAdminHeaders = { 'x-user-role': 'OrgAdmin', 'x-organization-id': 'org-1' };
const teamAdminHeaders = {
  'x-user-role': 'TeamAdmin',
  'x-organization-id': 'org-1',
  'x-team-id': 't1',
};
const teamManagerHeaders = {
  'x-user-role': 'TeamManager',
  'x-organization-id': 'org-1',
  'x-team-id': 't1',
};
const rideLeaderHeaders = {
  'x-user-role': 'RideLeader',
  'x-organization-id': 'org-1',
  'x-team-id': 't1',
};

describe('StravaSync routes', () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    vi.clearAllMocks();
    mockRateLimiter.enforce.mockResolvedValue(undefined);
    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(stravaSyncRoutes);
  });

  it('serves public zero-login Strava routes with no-store, no-referrer headers and dedicated rate limits', async () => {
    trace("FR-023-AC-5", "FR-023-AC-8");
    mockService.inspectConnectToken.mockResolvedValue({ athleteFirstName: 'Alex' });
    const infoRes = await app.inject({
      method: 'GET',
      url: '/public/strava/connect-info?orgId=org-1&token=abc',
    });
    expect(infoRes.statusCode).toBe(200);
    expect(infoRes.headers['cache-control']).toBe('no-store');
    expect(infoRes.headers['referrer-policy']).toBe('no-referrer');
    expect(mockRateLimiter.enforce).toHaveBeenCalledWith(
      expect.stringMatching(/^public:strava:connect-info:/),
      30,
      60,
    );

    expect(
      (await app.inject({ method: 'GET', url: '/public/strava/connect-info' })).statusCode,
    ).toBe(200);

    mockService.completeOAuthConnect.mockResolvedValue({ connected: true, activitiesSynced: 2 });
    const completeRes = await app.inject({
      method: 'POST',
      url: '/public/strava/connect-complete',
      payload: {
        organizationId: 'org-1',
        token: '1234567890.sig',
        code: 'oauth-code',
        guardianName: 'Pat Rider',
        guardianConfirmed: true,
      },
    });
    expect(completeRes.statusCode).toBe(200);
    expect(completeRes.headers['cache-control']).toBe('no-store');
    expect(completeRes.headers['referrer-policy']).toBe('no-referrer');
    expect(mockRateLimiter.enforce).toHaveBeenCalledWith(
      expect.stringMatching(/^public:strava:connect-complete:/),
      10,
      60,
    );

    mockService.verifyWebhookChallenge.mockResolvedValue({ 'hub.challenge': 'chal-1' });
    const whGet = await app.inject({
      method: 'GET',
      url: '/public/strava/webhook/org-1?hub.mode=subscribe&hub.verify_token=t&hub.challenge=chal-1',
    });
    expect(whGet.statusCode).toBe(200);
    expect(whGet.json()).toEqual({ 'hub.challenge': 'chal-1' });
    expect(whGet.headers['cache-control']).toBe('no-store');
    expect(whGet.headers['referrer-policy']).toBe('no-referrer');
    expect(mockRateLimiter.enforce).toHaveBeenCalledWith('public:strava:webhook:org-1', 120, 60);

    mockService.handleWebhookEvent.mockResolvedValue({ synced: true, activitiesUpserted: 1 });
    const whPost = await app.inject({
      method: 'POST',
      url: '/public/strava/webhook/org-1/t1',
      payload: {
        object_type: 'activity',
        object_id: 1,
        aspect_type: 'create',
        owner_id: 99,
        subscription_id: 42,
      },
    });
    expect(whPost.statusCode).toBe(200);
    expect(mockRateLimiter.enforce).toHaveBeenLastCalledWith('public:strava:webhook:org-1', 120, 60);

    // Rate limit exceeded -> 429 with numeric Retry-After header and anti-leakage headers
    mockRateLimiter.enforce.mockRejectedValueOnce(new RateLimitExceededError('Too many', 45));
    const limited = await app.inject({
      method: 'GET',
      url: '/public/strava/connect-info?orgId=org-1&token=abc',
    });
    expect(limited.statusCode).toBe(429);
    expect(limited.headers['retry-after']).toBe('45');
    expect(limited.headers['cache-control']).toBe('no-store');
    expect(limited.headers['referrer-policy']).toBe('no-referrer');
  });

  it('restricts PUT /teams/:teamId/strava/config to OrgAdmin/SuperAdmin and enforces requireTeamRole on team routes', async () => {
    trace("FR-017-AC-5");
    mockService.getPublicConfig.mockResolvedValue({ enabled: true });
    expect(
      (await app.inject({ method: 'GET', url: '/teams/t1/strava/config', headers: teamManagerHeaders }))
        .statusCode,
    ).toBe(200);
    // Cross-team blocked
    expect(
      (await app.inject({ method: 'GET', url: '/teams/t2/strava/config', headers: teamManagerHeaders }))
        .statusCode,
    ).toBe(403);
    expect(
      (await app.inject({ method: 'GET', url: '/teams/t1/strava/config', headers: rideLeaderHeaders }))
        .statusCode,
    ).toBe(403);

    // OrgAdmin can mutate org-level Strava credentials
    mockService.saveConfig.mockResolvedValue({ enabled: true });
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/teams/t1/strava/config',
          headers: orgAdminHeaders,
          payload: { enabled: true, clientId: '123', clientSecret: 'sec' },
        })
      ).statusCode,
    ).toBe(200);

    // TeamAdmin CANNOT mutate org-level Strava credentials -> 403 Forbidden (FR-017-AC-5)
    expect(
      (
        await app.inject({
          method: 'PUT',
          url: '/teams/t1/strava/config',
          headers: teamAdminHeaders,
          payload: { enabled: true, clientSecret: 'forged' },
        })
      ).statusCode,
    ).toBe(403);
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

    mockService.generateConnectLink.mockResolvedValue({ connectUrl: 'https://app/connect/strava', jti: 'j1' });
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

    // Coach revoke connect-link route
    mockService.revokeConnectLink.mockResolvedValue({ revoked: true, jti: 'j1' });
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/strava/connect-link/revoke',
          headers: teamManagerHeaders,
          payload: { jti: 'j1' },
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: 'POST',
          url: '/teams/t1/strava/connect-link/revoke',
          headers: rideLeaderHeaders,
          payload: { jti: 'j1' },
        })
      ).statusCode,
    ).toBe(403);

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
          headers: teamAdminHeaders,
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

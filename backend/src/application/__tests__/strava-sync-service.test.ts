import type { Athlete } from '../../domain/athlete.js';
import { signConnectToken, type StravaOrgConfig } from '../../domain/strava-sync.js';
import { NotFoundError, ValidationError } from '../../lib/errors.js';
import { StravaSyncService } from '../strava-sync-service.js';

const baseConfig: StravaOrgConfig = {
  enabled: true,
  clientId: '12345',
  clientSecret: 'strava-secret',
  webhookVerifyToken: 'verify-tok',
  signingSecret: 'hmac-signing-secret-1234',
  riderTokens: {},
};

function makeAthlete(overrides: Partial<Athlete> = {}): Athlete {
  return {
    athleteId: 'ath-1',
    organizationId: 'org-1',
    firstName: 'Alex',
    lastName: 'Rider',
    email: 'alex@example.com',
    phone: '',
    dateOfBirth: '2011-05-01', // 16 in 2027 (age >= 13)
    positions: [],
    jerseyNumber: null,
    status: 'active',
    emergencyContactName: null,
    emergencyContactPhone: null,
    notes: null,
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('StravaSyncService', () => {
  const orgSecrets = {
    getStravaConfig: vi.fn(),
    saveStravaConfig: vi.fn(),
  };
  const stravaGateway = {
    exchangeAuthorizationCode: vi.fn(),
    refreshAccessToken: vi.fn(),
    listRecentActivities: vi.fn(),
    deauthorize: vi.fn(),
  };
  const activityRepo = {
    upsert: vi.fn(),
    listByAthlete: vi.fn(),
    listByTeam: vi.fn(),
    deleteByAthlete: vi.fn(),
  };
  const athleteRepo = {
    create: vi.fn(),
    getById: vi.fn(),
    listByOrganization: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };
  const eventPublisher = {
    publish: vi.fn(),
  };

  let service: StravaSyncService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new StravaSyncService(
      orgSecrets,
      stravaGateway,
      activityRepo,
      athleteRepo,
      eventPublisher,
    );
  });

  it('returns default public config and masks secrets when configured', async () => {
    orgSecrets.getStravaConfig.mockResolvedValueOnce(null);
    expect(await service.getPublicConfig('org-1')).toEqual({
      enabled: false,
      hasClientSecret: false,
      hasWebhookVerifyToken: false,
      connectedRiderCount: 0,
    });

    orgSecrets.getStravaConfig.mockResolvedValueOnce({
      ...baseConfig,
      riderTokens: {
        'ath-1': {
          stravaAthleteId: '999',
          accessToken: 'a',
          refreshToken: 'r',
          expiresAt: 9999999999,
        },
      },
    });
    expect(await service.getPublicConfig('org-1')).toEqual({
      enabled: true,
      clientId: '12345',
      hasClientSecret: true,
      hasWebhookVerifyToken: true,
      connectedRiderCount: 1,
    });
  });

  it('saves config generating signingSecret on first save and preserving secrets when omitted', async () => {
    orgSecrets.getStravaConfig.mockResolvedValueOnce(null);
    const first = await service.saveConfig('org-1', {
      enabled: true,
      clientId: '12345',
      clientSecret: 'sec-1',
      webhookVerifyToken: 'wh-1',
    });
    expect(first.hasClientSecret).toBe(true);
    const savedArg = orgSecrets.saveStravaConfig.mock.calls[0][1] as StravaOrgConfig;
    expect(savedArg.signingSecret).toHaveLength(64);

    orgSecrets.getStravaConfig.mockResolvedValueOnce(savedArg);
    const second = await service.saveConfig('org-1', {
      enabled: true,
      clientId: '12345',
      clientSecret: '',
      webhookVerifyToken: '',
    });
    expect(second.hasClientSecret).toBe(true);
    expect(second.hasWebhookVerifyToken).toBe(true);
    const savedArg2 = orgSecrets.saveStravaConfig.mock.calls[1][1] as StravaOrgConfig;
    expect(savedArg2.clientSecret).toBe('sec-1');
    expect(savedArg2.signingSecret).toBe(savedArg.signingSecret);
  });

  it('generates signed connect link and enforces age >= 13 and athlete existence', async () => {
    orgSecrets.getStravaConfig.mockResolvedValueOnce(null);
    await expect(service.generateConnectLink('org-1', 't1', 'ath-1')).rejects.toThrow(
      ValidationError,
    );

    orgSecrets.getStravaConfig.mockResolvedValue(baseConfig);
    athleteRepo.getById.mockResolvedValueOnce(null);
    await expect(service.generateConnectLink('org-1', 't1', 'missing')).rejects.toThrow(
      NotFoundError,
    );

    // Rider under 13
    const youngYear = new Date().getUTCFullYear() - 10;
    athleteRepo.getById.mockResolvedValueOnce(makeAthlete({ dateOfBirth: `${youngYear}-01-01` }));
    await expect(service.generateConnectLink('org-1', 't1', 'ath-1')).rejects.toThrow(
      'at least 13 years old',
    );

    // Eligible rider
    athleteRepo.getById.mockResolvedValueOnce(makeAthlete({ dateOfBirth: '2010-01-01' }));
    const link = await service.generateConnectLink('org-1', 't1', 'ath-1', 'https://team.test/');
    expect(link.connectUrl).toContain('https://team.test/connect/strava?orgId=org-1&token=');
    expect(link.token).toContain('.');
  });

  it('inspects connect token and validates config, signature, org match, and athlete', async () => {
    orgSecrets.getStravaConfig.mockResolvedValueOnce(null);
    await expect(service.inspectConnectToken('org-1', 'tok')).rejects.toThrow(ValidationError);

    orgSecrets.getStravaConfig.mockResolvedValue(baseConfig);
    await expect(service.inspectConnectToken('org-1', 'bad.token')).rejects.toThrow(
      'Invalid or expired',
    );

    const validTok = signConnectToken(
      {
        organizationId: 'org-1',
        teamId: 't1',
        athleteId: 'ath-1',
        exp: Math.floor(Date.now() / 1000) + 3600,
      },
      baseConfig.signingSecret!,
    );

    athleteRepo.getById.mockResolvedValueOnce(null);
    await expect(service.inspectConnectToken('org-1', validTok)).rejects.toThrow(NotFoundError);

    athleteRepo.getById.mockResolvedValueOnce(makeAthlete({ stravaAthleteId: '555' }));
    const info = await service.inspectConnectToken('org-1', validTok);
    expect(info).toMatchObject({
      athleteFirstName: 'Alex',
      ageEligible: true,
      alreadyConnected: true,
      stravaClientId: '12345',
      teamBranding: null,
    });

    const brandProfileRepo = {
      getByTeam: vi.fn().mockResolvedValueOnce({
        organizationId: 'org-1',
        teamId: 't1',
        teamDisplayName: 'Lehi MTB',
        tagline: 'Ride Fast',
        logoUrl: 'https://cdn/lehi.png',
        primaryColor: '#1d4ed8',
        accentColor: '#0f172a',
        tertiaryColor: '#f8fafc',
        publicSlug: 'lehi-mtb',
        publicHubEnabled: true,
        websiteUrl: null,
        contactEmail: null,
        raceScheduleNote: null,
        createdAt: '',
        updatedAt: '',
      }),
    };
    const brandedService = new StravaSyncService(
      orgSecrets,
      stravaGateway,
      activityRepo,
      athleteRepo,
      eventPublisher,
      brandProfileRepo,
    );
    athleteRepo.getById.mockResolvedValueOnce(makeAthlete());
    const brandedInfo = await brandedService.inspectConnectToken('org-1', validTok);
    expect(brandedInfo.teamBranding).toEqual({
      teamDisplayName: 'Lehi MTB',
      logoUrl: 'https://cdn/lehi.png',
      primaryColor: '#1d4ed8',
      accentColor: '#0f172a',
    });
  });

  it('completes OAuth connect with guardian consent, saves token, and syncs initial activities', async () => {
    const validTok = signConnectToken(
      {
        organizationId: 'org-1',
        teamId: 't1',
        athleteId: 'ath-1',
        exp: Math.floor(Date.now() / 1000) + 3600,
      },
      baseConfig.signingSecret!,
    );

    orgSecrets.getStravaConfig.mockResolvedValueOnce(null);
    await expect(
      service.completeOAuthConnect({
        organizationId: 'org-1',
        token: validTok,
        code: 'c1',
        guardianName: 'Pat Rider',
        guardianConfirmed: true,
      }),
    ).rejects.toThrow(ValidationError);

    orgSecrets.getStravaConfig.mockResolvedValue(baseConfig);
    await expect(
      service.completeOAuthConnect({
        organizationId: 'org-1',
        token: 'bad.tok',
        code: 'c1',
        guardianName: 'Pat Rider',
        guardianConfirmed: true,
      }),
    ).rejects.toThrow('Invalid or expired');

    athleteRepo.getById.mockResolvedValueOnce(null);
    await expect(
      service.completeOAuthConnect({
        organizationId: 'org-1',
        token: validTok,
        code: 'c1',
        guardianName: 'Pat Rider',
        guardianConfirmed: true,
      }),
    ).rejects.toThrow(NotFoundError);

    const youngYear = new Date().getUTCFullYear() - 11;
    athleteRepo.getById.mockResolvedValueOnce(makeAthlete({ dateOfBirth: `${youngYear}-01-01` }));
    await expect(
      service.completeOAuthConnect({
        organizationId: 'org-1',
        token: validTok,
        code: 'c1',
        guardianName: 'Pat Rider',
        guardianConfirmed: true,
      }),
    ).rejects.toThrow('at least 13 years old');

    // Happy path
    athleteRepo.getById.mockResolvedValueOnce(makeAthlete({ dateOfBirth: '2010-01-01' }));
    stravaGateway.exchangeAuthorizationCode.mockResolvedValueOnce({
      stravaAthleteId: '777',
      accessToken: 'acc-1',
      refreshToken: 'ref-1',
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
    });
    stravaGateway.listRecentActivities.mockResolvedValueOnce([
      {
        externalId: 'act-1',
        activityDate: '2027-06-14',
        sportType: 'MountainBikeRide',
        distanceMeters: 16093,
        elevationGainMeters: 300,
        movingTimeSeconds: 3600,
      },
    ]);

    const res = await service.completeOAuthConnect({
      organizationId: 'org-1',
      token: validTok,
      code: 'oauth-code',
      guardianName: 'Pat Rider',
      guardianConfirmed: true,
    });

    expect(res).toEqual({ connected: true, athleteId: 'ath-1', activitiesSynced: 1 });
    expect(athleteRepo.update).toHaveBeenCalledWith(
      'org-1',
      'ath-1',
      expect.objectContaining({
        stravaAthleteId: '777',
        stravaConsentBy: 'Pat Rider',
      }),
    );
    expect(activityRepo.upsert).toHaveBeenCalledTimes(1);
  });

  it('syncs team activities, refreshes expired tokens, and isolates per-rider failures', async () => {
    orgSecrets.getStravaConfig.mockResolvedValueOnce(null);
    await expect(service.syncTeamActivities('org-1', 't1')).rejects.toThrow(ValidationError);

    orgSecrets.getStravaConfig.mockResolvedValueOnce({
      ...baseConfig,
      riderTokens: {
        'ath-1': {
          stravaAthleteId: '101',
          accessToken: 'old-acc',
          refreshToken: 'ref-1',
          expiresAt: 100, // expired -> triggers refresh
        },
        'ath-2': {
          stravaAthleteId: '102',
          accessToken: 'acc-2',
          refreshToken: 'ref-2',
          expiresAt: Math.floor(Date.now() / 1000) + 3600,
        },
      },
    });

    stravaGateway.refreshAccessToken.mockResolvedValueOnce({
      accessToken: 'new-acc',
      refreshToken: 'new-ref',
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
    });
    stravaGateway.listRecentActivities
      .mockResolvedValueOnce([
        {
          externalId: 'a1',
          activityDate: '2027-06-14',
          sportType: 'Ride',
          distanceMeters: 10000,
          elevationGainMeters: 200,
          movingTimeSeconds: 1800,
        },
      ])
      .mockRejectedValueOnce(new Error('Token revoked'));

    const res = await service.syncTeamActivities('org-1', 't1', 365);
    expect(res.syncedRiders).toBe(1);
    expect(res.activitiesUpserted).toBe(1);
    expect(res.errors).toEqual([{ athleteId: 'ath-2', message: 'Token revoked' }]);
    expect(stravaGateway.refreshAccessToken).toHaveBeenCalledWith(expect.any(Object), 'ref-1');
  });

  it('backfills single-rider history via syncRiderHistory and validates connection', async () => {
    orgSecrets.getStravaConfig.mockResolvedValueOnce(null);
    await expect(service.syncRiderHistory('org-1', 't1', 'ath-1', 365)).rejects.toThrow(
      ValidationError,
    );

    orgSecrets.getStravaConfig.mockResolvedValueOnce({ ...baseConfig, riderTokens: {} });
    await expect(service.syncRiderHistory('org-1', 't1', 'ath-1', 365)).rejects.toThrow(
      'active Strava connection',
    );

    orgSecrets.getStravaConfig.mockResolvedValueOnce({
      ...baseConfig,
      riderTokens: {
        'ath-1': {
          stravaAthleteId: '101',
          accessToken: 'acc-1',
          refreshToken: 'ref-1',
          expiresAt: Math.floor(Date.now() / 1000) + 3600,
        },
      },
    });
    stravaGateway.listRecentActivities.mockResolvedValueOnce([
      {
        externalId: 'a99',
        activityDate: '2027-06-14',
        sportType: 'MountainBikeRide',
        distanceMeters: 16000,
        elevationGainMeters: 300,
        movingTimeSeconds: 3600,
        elapsedTimeSeconds: 3800,
        averageHeartrate: 155,
        maxHeartrate: 180,
        averageWatts: 200,
        sufferScore: 60,
      },
    ]);

    const res = await service.syncRiderHistory('org-1', 't1', 'ath-1', 365);
    expect(res).toEqual({ athleteId: 'ath-1', activitiesUpserted: 1, days: 365 });
    expect(activityRepo.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        trainingLoad: 69,
        loadSource: 'suffer_score',
      }),
    );
  });

  it('revokes rider connection even if remote deauthorize fails, and purges stored activities', async () => {
    orgSecrets.getStravaConfig.mockResolvedValueOnce({
      ...baseConfig,
      riderTokens: {
        'ath-1': {
          stravaAthleteId: '101',
          accessToken: 'acc-1',
          refreshToken: 'ref-1',
          expiresAt: 9999999999,
        },
      },
    });
    stravaGateway.deauthorize.mockRejectedValueOnce(new Error('already revoked'));
    athleteRepo.getById.mockResolvedValueOnce(makeAthlete({ stravaAthleteId: '101' }));
    activityRepo.deleteByAthlete.mockResolvedValueOnce(5);

    const res = await service.revokeRiderConnection('org-1', 'ath-1');
    expect(res).toEqual({ revoked: true, activitiesDeleted: 5 });
    expect(orgSecrets.saveStravaConfig).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({ riderTokens: {} }),
    );
    expect(athleteRepo.update).toHaveBeenCalledWith('org-1', 'ath-1', {
      stravaAthleteId: '',
      stravaConsentAt: '',
      stravaConsentBy: '',
    });
  });

  it('computes team volume summary and publishes WeeklySummaryGenerated to EventBridge', async () => {
    const today = new Date().toISOString().slice(0, 10);
    athleteRepo.listByOrganization.mockResolvedValue({
      items: [
        makeAthlete({
          athleteId: 'ath-1',
          firstName: 'Alex',
          lastName: 'Zebra',
          stravaAthleteId: '101',
          stravaConsentBy: 'Pat',
          stravaConsentAt: '2027-06-01T00:00:00Z',
        }),
        makeAthlete({ athleteId: 'ath-2', firstName: 'Sam', lastName: 'Alpha' }),
        makeAthlete({ athleteId: 'ath-3', status: 'inactive' }),
      ],
    });
    activityRepo.listByTeam.mockResolvedValue({
      items: [
        {
          organizationId: 'org-1',
          athleteId: 'ath-1',
          teamId: 't1',
          externalId: 'e1',
          activityDate: today,
          sportType: 'MountainBikeRide',
          distanceMeters: 16093.44,
          elevationGainMeters: 304.8,
          movingTimeSeconds: 3600,
          createdAt: '',
          updatedAt: '',
        },
      ],
    });

    const brief = await service.publishWeeklyCoachesBrief('org-1', 't1');
    expect(brief.published).toBe(true);
    expect(brief.summary.connectedRiders).toBe(1);
    expect(brief.summary.totalMiles7d).toBe(10);
    expect(eventPublisher.publish).toHaveBeenCalledWith(
      'WeeklySummaryGenerated',
      expect.objectContaining({
        organizationId: 'org-1',
        teamId: 't1',
        connectedRiders: 1,
        totalMiles7d: 10,
      }),
    );
  });

  it('verifies webhook subscription challenge and handles webhook events', async () => {
    orgSecrets.getStravaConfig.mockResolvedValue(baseConfig);

    await expect(
      service.verifyWebhookChallenge('org-1', 'subscribe', 'wrong', 'chal'),
    ).rejects.toThrow(ValidationError);

    expect(await service.verifyWebhookChallenge('org-1', 'subscribe', 'verify-tok', 'chal-1')).toEqual(
      { 'hub.challenge': 'chal-1' },
    );

    // Non-activity ignored
    expect(
      await service.handleWebhookEvent('org-1', 't1', {
        object_type: 'athlete',
        object_id: 1,
        aspect_type: 'update',
        owner_id: 101,
      }),
    ).toEqual({ synced: false, activitiesUpserted: 0 });

    // Disabled config ignored
    orgSecrets.getStravaConfig.mockResolvedValueOnce(null);
    expect(
      await service.handleWebhookEvent('org-1', 't1', {
        object_type: 'activity',
        object_id: 1,
        aspect_type: 'create',
        owner_id: 101,
      }),
    ).toEqual({ synced: false, activitiesUpserted: 0 });

    // Unknown owner ignored
    orgSecrets.getStravaConfig.mockResolvedValueOnce(baseConfig);
    expect(
      await service.handleWebhookEvent('org-1', 't1', {
        object_type: 'activity',
        object_id: 1,
        aspect_type: 'create',
        owner_id: 999,
      }),
    ).toEqual({ synced: false, activitiesUpserted: 0 });

    // Matched owner syncs
    orgSecrets.getStravaConfig.mockResolvedValueOnce({
      ...baseConfig,
      riderTokens: {
        'ath-1': {
          stravaAthleteId: '101',
          accessToken: 'acc-1',
          refreshToken: 'ref-1',
          expiresAt: Math.floor(Date.now() / 1000) + 3600,
        },
      },
    });
    stravaGateway.listRecentActivities.mockResolvedValueOnce([]);
    expect(
      await service.handleWebhookEvent('org-1', 't1', {
        object_type: 'activity',
        object_id: 1,
        aspect_type: 'create',
        owner_id: 101,
      }),
    ).toEqual({ synced: true, activitiesUpserted: 0 });
  });
});

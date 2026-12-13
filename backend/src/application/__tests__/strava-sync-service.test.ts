import type { Athlete } from '../../domain/athlete.js';
import {
  signConnectToken,
  verifyConnectToken,
  type StravaOrgConfig,
} from '../../domain/strava-sync.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  UnprocessableEntityError,
  ValidationError,
} from '../../lib/errors.js';
import { trace } from '../../test-utils/trace.js';
import { StravaSyncService } from '../strava-sync-service.js';

const baseConfig: StravaOrgConfig = {
  enabled: true,
  clientId: '12345',
  clientSecret: 'strava-secret',
  webhookVerifyToken: 'verify-tok',
  webhookSubscriptionId: 4242,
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
  const teamMemberRepo = {
    listByTeam: vi.fn(),
    getByTeamAndMember: vi.fn(),
  };
  const tokenStateRepo = {
    getTokenState: vi.fn(),
    consumeOnce: vi.fn(),
    revokeJti: vi.fn(),
    revokeAthleteTokens: vi.fn(),
  };

  let service: StravaSyncService;

  beforeEach(() => {
    vi.clearAllMocks();
    teamMemberRepo.getByTeamAndMember.mockResolvedValue({
      organizationId: 'org-1',
      teamId: 't1',
      memberType: 'athlete',
      memberId: 'ath-1',
      status: 'active',
    });
    teamMemberRepo.listByTeam.mockResolvedValue({
      items: [
        { organizationId: 'org-1', teamId: 't1', memberType: 'athlete', memberId: 'ath-1', status: 'active' },
        { organizationId: 'org-1', teamId: 't1', memberType: 'athlete', memberId: 'ath-2', status: 'active' },
      ],
      cursor: undefined,
    });
    tokenStateRepo.getTokenState.mockResolvedValue({ jtiState: null, revokedBefore: null });
    tokenStateRepo.consumeOnce.mockResolvedValue(undefined);
    tokenStateRepo.revokeJti.mockResolvedValue(undefined);
    tokenStateRepo.revokeAthleteTokens.mockResolvedValue(undefined);

    service = new StravaSyncService(
      orgSecrets,
      stravaGateway,
      activityRepo,
      athleteRepo,
      eventPublisher,
      undefined,
      teamMemberRepo,
      tokenStateRepo,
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
      webhookSubscriptionId: 4242,
      connectedRiderCount: 1,
    });
  });

  it('saves config generating signingSecret on first save and preserving secrets and webhookSubscriptionId', async () => {
    orgSecrets.getStravaConfig.mockResolvedValueOnce(null);
    const first = await service.saveConfig('org-1', {
      enabled: true,
      clientId: '12345',
      clientSecret: 'sec-1',
      webhookVerifyToken: 'wh-1',
      webhookSubscriptionId: 777,
    });
    expect(first.hasClientSecret).toBe(true);
    expect(first.webhookSubscriptionId).toBe(777);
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
    expect(second.webhookSubscriptionId).toBe(777);
    const savedArg2 = orgSecrets.saveStravaConfig.mock.calls[1][1] as StravaOrgConfig;
    expect(savedArg2.clientSecret).toBe('sec-1');
    expect(savedArg2.signingSecret).toBe(savedArg.signingSecret);
  });

  it('fails closed with 422 when athlete DOB is null, empty, invalid, or age < 13', async () => {
    trace("FR-023-AC-1");
    const now = new Date('2027-06-15T12:00:00Z');
    orgSecrets.getStravaConfig.mockResolvedValue(baseConfig);

    // Null DOB
    athleteRepo.getById.mockResolvedValueOnce(makeAthlete({ dateOfBirth: null }));
    await expect(
      service.generateConnectLink('org-1', 't1', 'ath-1', 'https://team.test', now),
    ).rejects.toMatchObject({ statusCode: 422, code: 'DOB_REQUIRED_FOR_STRAVA' });

    // Empty DOB
    athleteRepo.getById.mockResolvedValueOnce(makeAthlete({ dateOfBirth: '' }));
    await expect(
      service.generateConnectLink('org-1', 't1', 'ath-1', 'https://team.test', now),
    ).rejects.toThrow(UnprocessableEntityError);

    // Invalid calendar DOB
    athleteRepo.getById.mockResolvedValueOnce(makeAthlete({ dateOfBirth: '2012-02-30' }));
    await expect(
      service.generateConnectLink('org-1', 't1', 'ath-1', 'https://team.test', now),
    ).rejects.toMatchObject({ statusCode: 422, code: 'DOB_REQUIRED_FOR_STRAVA' });

    // Age 12 (day before 13th birthday)
    athleteRepo.getById.mockResolvedValueOnce(makeAthlete({ dateOfBirth: '2014-06-16' }));
    await expect(
      service.generateConnectLink('org-1', 't1', 'ath-1', 'https://team.test', now),
    ).rejects.toMatchObject({ statusCode: 422, code: 'AGE_BELOW_MINIMUM' });

    // Also verify connect-info returns ageEligible: false when DOB missing or under 13
    const validTok = signConnectToken(
      {
        jti: 'jti-dob',
        iat: Math.floor(now.getTime() / 1000),
        exp: Math.floor(now.getTime() / 1000) + 172800,
        organizationId: 'org-1',
        teamId: 't1',
        athleteId: 'ath-1',
      },
      baseConfig.signingSecret!,
    );
    athleteRepo.getById.mockResolvedValueOnce(makeAthlete({ dateOfBirth: null }));
    const infoNullDob = await service.inspectConnectToken('org-1', validTok, now);
    expect(infoNullDob.ageEligible).toBe(false);

    // And completeOAuthConnect fails closed with 422 before calling Strava OAuth or persisting anything
    athleteRepo.getById.mockResolvedValueOnce(makeAthlete({ dateOfBirth: null }));
    await expect(
      service.completeOAuthConnect(
        {
          organizationId: 'org-1',
          token: validTok,
          code: 'oauth-code',
          guardianName: 'Pat Rider',
          guardianConfirmed: true,
        },
        now,
      ),
    ).rejects.toMatchObject({ statusCode: 422, code: 'DOB_REQUIRED_FOR_STRAVA' });

    athleteRepo.getById.mockResolvedValueOnce(makeAthlete({ dateOfBirth: '2014-06-16' }));
    await expect(
      service.completeOAuthConnect(
        {
          organizationId: 'org-1',
          token: validTok,
          code: 'oauth-code',
          guardianName: 'Pat Rider',
          guardianConfirmed: true,
        },
        now,
      ),
    ).rejects.toMatchObject({ statusCode: 422, code: 'AGE_BELOW_MINIMUM' });

    expect(stravaGateway.exchangeAuthorizationCode).not.toHaveBeenCalled();
    expect(orgSecrets.saveStravaConfig).not.toHaveBeenCalled();
    expect(athleteRepo.update).not.toHaveBeenCalled();
  });

  it('generates 48h signed connect link with jti/iat, enforces active team membership, and blocks replays/revocations with 409', async () => {
    trace("FR-023-AC-2");
    const now = new Date('2027-06-15T12:00:00Z');
    const nowSec = Math.floor(now.getTime() / 1000);

    orgSecrets.getStravaConfig.mockResolvedValueOnce(null);
    await expect(service.generateConnectLink('org-1', 't1', 'ath-1')).rejects.toThrow(
      ValidationError,
    );

    orgSecrets.getStravaConfig.mockResolvedValue(baseConfig);
    athleteRepo.getById.mockResolvedValueOnce(null);
    await expect(service.generateConnectLink('org-1', 't1', 'missing')).rejects.toThrow(
      NotFoundError,
    );

    // Not an active member of team t1
    athleteRepo.getById.mockResolvedValueOnce(makeAthlete({ dateOfBirth: '2014-06-15' }));
    teamMemberRepo.getByTeamAndMember.mockResolvedValueOnce(null);
    await expect(
      service.generateConnectLink('org-1', 't1', 'ath-1', 'https://team.test/', now),
    ).rejects.toThrow(NotFoundError);

    // Eligible 13-year-old enrolled in t1 -> exp - iat === 172800 (48h) and jti present
    athleteRepo.getById.mockResolvedValue(makeAthlete({ dateOfBirth: '2014-06-15' }));
    const link = await service.generateConnectLink('org-1', 't1', 'ath-1', 'https://team.test/', now);
    expect(link.connectUrl).toContain('https://team.test/connect/strava?orgId=org-1&token=');
    expect(link.jti).toHaveLength(32);

    const decoded = verifyConnectToken(link.token, baseConfig.signingSecret!, nowSec);
    expect(decoded).not.toBeNull();
    expect(decoded!.exp - decoded!.iat).toBe(172800);
    expect(decoded!.jti).toBe(link.jti);

    // First completeOAuthConnect succeeds and claims jti atomically
    stravaGateway.exchangeAuthorizationCode.mockResolvedValueOnce({
      stravaAthleteId: '777',
      accessToken: 'acc-1',
      refreshToken: 'ref-1',
      expiresAt: nowSec + 3600,
    });
    stravaGateway.listRecentActivities.mockResolvedValueOnce([]);
    const completed = await service.completeOAuthConnect(
      {
        organizationId: 'org-1',
        token: link.token,
        code: 'oauth-code',
        guardianName: 'Pat Rider',
        guardianConfirmed: true,
      },
      now,
    );
    expect(completed).toEqual({ connected: true, athleteId: 'ath-1', activitiesSynced: 0 });
    expect(tokenStateRepo.consumeOnce).toHaveBeenCalledWith({
      organizationId: 'org-1',
      tokenKind: 'strava_connect',
      jti: link.jti,
      athleteId: 'ath-1',
      ttl: decoded!.exp + 86400,
    });

    // Replay after consumption -> 409 Conflict (TOKEN_ALREADY_USED) on both info and complete
    tokenStateRepo.getTokenState.mockResolvedValueOnce({
      jtiState: { status: 'consumed' },
      revokedBefore: null,
    });
    await expect(service.inspectConnectToken('org-1', link.token, now)).rejects.toMatchObject({
      statusCode: 409,
      code: 'TOKEN_ALREADY_USED',
    });

    tokenStateRepo.getTokenState.mockResolvedValueOnce({
      jtiState: { status: 'consumed' },
      revokedBefore: null,
    });
    await expect(
      service.completeOAuthConnect(
        {
          organizationId: 'org-1',
          token: link.token,
          code: 'oauth-code-2',
          guardianName: 'Pat Rider',
          guardianConfirmed: true,
        },
        now,
      ),
    ).rejects.toMatchObject({ statusCode: 409, code: 'TOKEN_ALREADY_USED' });

    // Revoked JTI -> 409 Conflict (TOKEN_REVOKED)
    tokenStateRepo.getTokenState.mockResolvedValueOnce({
      jtiState: { status: 'revoked' },
      revokedBefore: null,
    });
    await expect(service.inspectConnectToken('org-1', link.token, now)).rejects.toMatchObject({
      statusCode: 409,
      code: 'TOKEN_REVOKED',
    });

    // Revoked via athlete revokedBefore watermark -> 409 Conflict (TOKEN_REVOKED)
    tokenStateRepo.getTokenState.mockResolvedValueOnce({
      jtiState: null,
      revokedBefore: nowSec + 10,
    });
    await expect(service.inspectConnectToken('org-1', link.token, now)).rejects.toMatchObject({
      statusCode: 409,
      code: 'TOKEN_REVOKED',
    });

    // Coach revoke endpoints: by jti and by athleteId
    const revokedByJti = await service.revokeConnectLink('org-1', 't1', { jti: link.jti }, now);
    expect(revokedByJti).toEqual({ revoked: true, jti: link.jti });
    expect(tokenStateRepo.revokeJti).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: 'org-1', tokenKind: 'strava_connect', jti: link.jti }),
    );

    const revokedByAthlete = await service.revokeConnectLink(
      'org-1',
      't1',
      { athleteId: 'ath-1' },
      now,
    );
    expect(revokedByAthlete).toEqual({ revoked: true, athleteId: 'ath-1', revokedBefore: nowSec });
    expect(tokenStateRepo.revokeAthleteTokens).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        tokenKind: 'strava_connect',
        athleteId: 'ath-1',
        revokedBefore: nowSec,
      }),
    );
  });

  it('rejects missing org, expired, or tampered Strava tokens with 401 Unauthorized', async () => {
    trace("FR-023-AC-4");
    await expect(service.inspectConnectToken('', '')).rejects.toThrow(UnauthorizedError);

    orgSecrets.getStravaConfig.mockResolvedValueOnce(null);
    await expect(service.inspectConnectToken('missing-org', 'tok.sig')).rejects.toThrow(
      UnauthorizedError,
    );

    orgSecrets.getStravaConfig.mockResolvedValueOnce(null);
    await expect(
      service.completeOAuthConnect({
        organizationId: 'missing-org',
        token: '1234567890.sig',
        code: 'c1',
        guardianName: 'Pat Rider',
        guardianConfirmed: true,
      }),
    ).rejects.toThrow(UnauthorizedError);

    orgSecrets.getStravaConfig.mockResolvedValue(baseConfig);
    await expect(service.inspectConnectToken('org-1', 'bad.token')).rejects.toThrow(
      UnauthorizedError,
    );

    await expect(
      service.completeOAuthConnect({
        organizationId: 'org-1',
        token: 'bad.token',
        code: 'c1',
        guardianName: 'Pat Rider',
        guardianConfirmed: true,
      }),
    ).rejects.toThrow(UnauthorizedError);

    const expiredTok = signConnectToken(
      {
        jti: 'j-exp',
        iat: 1000,
        exp: 2000,
        organizationId: 'org-1',
        teamId: 't1',
        athleteId: 'ath-1',
      },
      baseConfig.signingSecret!,
    );
    await expect(service.inspectConnectToken('org-1', expiredTok)).rejects.toThrow(
      UnauthorizedError,
    );

    // Valid token with missing athlete -> 404
    const validTok = signConnectToken(
      {
        jti: 'j-ok',
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 3600,
        organizationId: 'org-1',
        teamId: 't1',
        athleteId: 'ath-1',
      },
      baseConfig.signingSecret!,
    );
    athleteRepo.getById.mockResolvedValueOnce(null);
    await expect(service.inspectConnectToken('org-1', validTok)).rejects.toThrow(NotFoundError);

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
  });

  it('inspects valid connect token including optional teamBranding', async () => {
    orgSecrets.getStravaConfig.mockResolvedValue(baseConfig);
    const validTok = signConnectToken(
      {
        jti: 'j-brand',
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 3600,
        organizationId: 'org-1',
        teamId: 't1',
        athleteId: 'ath-1',
      },
      baseConfig.signingSecret!,
    );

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
      teamMemberRepo,
      tokenStateRepo,
    );
    athleteRepo.getById.mockResolvedValueOnce(makeAthlete({ stravaAthleteId: '555' }));
    const info = await brandedService.inspectConnectToken('org-1', validTok);
    expect(info).toMatchObject({
      athleteFirstName: 'Alex',
      ageEligible: true,
      alreadyConnected: true,
      stravaClientId: '12345',
      teamBranding: {
        teamDisplayName: 'Lehi MTB',
        logoUrl: 'https://cdn/lehi.png',
        primaryColor: '#1d4ed8',
        accentColor: '#0f172a',
      },
    });
  });

  it('intersects syncTeamActivities and getTeamVolumeSummary with active TeamMemberRepository.listByTeam', async () => {
    trace("FR-017-AC-4");
    orgSecrets.getStravaConfig.mockResolvedValueOnce(null);
    await expect(service.syncTeamActivities('org-1', 't1')).rejects.toThrow(ValidationError);

    // team-a has ath-1 and ath-2; ath-other belongs only to team-b
    teamMemberRepo.listByTeam
      .mockResolvedValueOnce({
        items: [
          { organizationId: 'org-1', teamId: 't1', memberType: 'athlete', memberId: 'ath-1', status: 'active' },
          { organizationId: 'org-1', teamId: 't1', memberType: 'coach', memberId: 'coach-1', status: 'active' },
        ],
        cursor: 'p2',
      })
      .mockResolvedValueOnce({
        items: [
          { organizationId: 'org-1', teamId: 't1', memberType: 'athlete', memberId: 'ath-2', status: 'active' },
        ],
        cursor: undefined,
      });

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
        'ath-team-b-only': {
          stravaAthleteId: '103',
          accessToken: 'acc-3',
          refreshToken: 'ref-3',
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
    // ath-team-b-only was never synced
    expect(stravaGateway.listRecentActivities).toHaveBeenCalledTimes(2);

    // Summary excludes team-b-only athletes
    const today = new Date().toISOString().slice(0, 10);
    athleteRepo.listByOrganization.mockResolvedValueOnce({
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
        makeAthlete({ athleteId: 'ath-team-b-only', firstName: 'Other', lastName: 'Team' }),
        makeAthlete({ athleteId: 'ath-3', status: 'inactive' }),
      ],
    });
    activityRepo.listByTeam.mockResolvedValueOnce({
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
    expect(brief.summary.riders.map((r) => r.athleteId)).toEqual(['ath-1', 'ath-2']);
    expect(brief.summary.connectedRiders).toBe(1);
    expect(brief.summary.totalMiles7d).toBe(10);
    expect(eventPublisher.publish).toHaveBeenCalledWith(
      'WeeklySummaryGenerated',
      expect.objectContaining({ organizationId: 'org-1', teamId: 't1' }),
    );
  });

  it('backfills single-rider history via syncRiderHistory and revokes rider connection', async () => {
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

    // Revoke rider connection even if remote deauthorize fails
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

    const revoked = await service.revokeRiderConnection('org-1', 'ath-1', 't1');
    expect(revoked).toEqual({ revoked: true, activitiesDeleted: 5 });
    expect(orgSecrets.saveStravaConfig).toHaveBeenCalledWith(
      'org-1',
      expect.objectContaining({ riderTokens: {} }),
    );
  });

  it('verifies webhook challenge via timingSafeEqual (403 on mismatch) and authenticates webhook subscription_id (401) + team membership', async () => {
    trace("FR-023-AC-7");
    orgSecrets.getStravaConfig.mockResolvedValue(baseConfig);

    // Mismatched verify_token -> 403 Forbidden
    await expect(
      service.verifyWebhookChallenge('org-1', 'subscribe', 'wrong-tok!', 'chal'),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.verifyWebhookChallenge('org-1', 'subscribe', 'verify-toX', 'chal'),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.verifyWebhookChallenge('org-1', 'unsubscribe', 'verify-tok', 'chal'),
    ).rejects.toThrow(ForbiddenError);

    expect(
      await service.verifyWebhookChallenge('org-1', 'subscribe', 'verify-tok', 'chal-1'),
    ).toEqual({ 'hub.challenge': 'chal-1' });

    // Unconfigured subscription or forged subscription_id -> 401 Unauthorized
    orgSecrets.getStravaConfig.mockResolvedValueOnce(null);
    await expect(
      service.handleWebhookEvent('org-1', 't1', {
        object_type: 'activity',
        object_id: 1,
        aspect_type: 'create',
        owner_id: 101,
        subscription_id: 4242,
      }),
    ).rejects.toThrow(UnauthorizedError);

    orgSecrets.getStravaConfig.mockResolvedValueOnce({ ...baseConfig, webhookSubscriptionId: 4242 });
    await expect(
      service.handleWebhookEvent('org-1', 't1', {
        object_type: 'activity',
        object_id: 1,
        aspect_type: 'create',
        owner_id: 101,
        subscription_id: 9999, // forged!
      }),
    ).rejects.toThrow(UnauthorizedError);

    // Non-activity with valid subscription ignored
    orgSecrets.getStravaConfig.mockResolvedValueOnce(baseConfig);
    expect(
      await service.handleWebhookEvent('org-1', 't1', {
        object_type: 'athlete',
        object_id: 1,
        aspect_type: 'update',
        owner_id: 101,
        subscription_id: 4242,
      }),
    ).toEqual({ synced: false, activitiesUpserted: 0 });

    // Disabled config with valid subscription ignored
    orgSecrets.getStravaConfig.mockResolvedValueOnce({ ...baseConfig, enabled: false });
    expect(
      await service.handleWebhookEvent('org-1', 't1', {
        object_type: 'activity',
        object_id: 1,
        aspect_type: 'create',
        owner_id: 101,
        subscription_id: 4242,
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
        subscription_id: 4242,
      }),
    ).toEqual({ synced: false, activitiesUpserted: 0 });

    // Athlete NOT enrolled in team t1 -> ignored with ZERO RiderActivity writes
    const connectedConfig: StravaOrgConfig = {
      ...baseConfig,
      riderTokens: {
        'ath-1': {
          stravaAthleteId: '101',
          accessToken: 'acc-1',
          refreshToken: 'ref-1',
          expiresAt: Math.floor(Date.now() / 1000) + 3600,
        },
      },
    };
    orgSecrets.getStravaConfig.mockResolvedValueOnce(connectedConfig);
    teamMemberRepo.getByTeamAndMember.mockResolvedValueOnce(null);
    expect(
      await service.handleWebhookEvent('org-1', 't1', {
        object_type: 'activity',
        object_id: 1,
        aspect_type: 'create',
        owner_id: 101,
        subscription_id: 4242,
      }),
    ).toEqual({ synced: false, activitiesUpserted: 0 });
    expect(activityRepo.upsert).not.toHaveBeenCalled();

    // Active member with valid subscription syncs
    orgSecrets.getStravaConfig.mockResolvedValueOnce(connectedConfig);
    stravaGateway.listRecentActivities.mockResolvedValueOnce([]);
    expect(
      await service.handleWebhookEvent('org-1', 't1', {
        object_type: 'activity',
        object_id: 1,
        aspect_type: 'create',
        owner_id: 101,
        subscription_id: 4242,
      }),
    ).toEqual({ synced: true, activitiesUpserted: 0 });
  });
});

import { randomBytes, timingSafeEqual } from 'node:crypto';
import {
  aggregateRiderVolume,
  computeAgeYears,
  signConnectToken,
  STRAVA_MINIMUM_AGE,
  verifyConnectToken,
  type CompleteStravaConnectDto,
  type PublicStravaOrgConfig,
  type RevokeConnectLinkDto,
  type RiderVolumeMetrics,
  type SaveStravaConfigDto,
  type StravaOrgConfig,
  type StravaWebhookEventDto,
} from '../domain/strava-sync.js';
import { computeActivityLoad } from '../domain/training-analytics.js';
import {
  toPublicTeamBrandSummary,
  type PublicTeamBrandSummary,
} from '../domain/team-brand-profile.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  UnprocessableEntityError,
  ValidationError,
} from '../lib/errors.js';
import type { AthleteRepository } from '../ports/athlete-repository.js';
import type { EventPublisher } from '../ports/event-publisher.js';
import type { OrgSecretsPort } from '../ports/org-secrets-port.js';
import type { PublicTokenStateRepository } from '../ports/public-token-state-repository.js';
import type { RiderActivityRepository } from '../ports/rider-activity-repository.js';
import type { StravaGatewayPort } from '../ports/strava-gateway-port.js';
import type { TeamBrandProfileRepository } from '../ports/team-brand-profile-repository.js';
import type { TeamMemberRepository } from '../ports/team-member-repository.js';

export interface ConnectLinkResult {
  token: string;
  connectUrl: string;
  expiresAt: string;
  jti: string;
}

export interface RevokeConnectLinkResult {
  revoked: boolean;
  jti?: string;
  athleteId?: string;
  revokedBefore?: number;
}

export interface PublicConnectInfo {
  organizationId: string;
  teamId: string;
  athleteId: string;
  athleteFirstName: string;
  ageEligible: boolean;
  minimumAge: number;
  stravaClientId: string;
  alreadyConnected: boolean;
  teamBranding: PublicTeamBrandSummary | null;
}

export interface RiderVolumeRow extends RiderVolumeMetrics {
  athleteId: string;
  firstName: string;
  lastName: string;
  connected: boolean;
  stravaConsentBy: string | null;
  stravaConsentAt: string | null;
}

export interface TeamStravaSummary {
  teamId: string;
  connectedRiders: number;
  totalMiles7d: number;
  totalElevationFeet7d: number;
  totalMiles30d: number;
  totalElevationFeet30d: number;
  riders: RiderVolumeRow[];
}

export interface TeamSyncResult {
  syncedRiders: number;
  activitiesUpserted: number;
  errors: { athleteId: string; message: string }[];
}

const CONNECT_LINK_TTL_SECONDS = 48 * 60 * 60;
const DAY_SECONDS = 24 * 60 * 60;

function toPublicConfig(config: StravaOrgConfig | null): PublicStravaOrgConfig {
  if (!config) {
    return {
      enabled: false,
      hasClientSecret: false,
      hasWebhookVerifyToken: false,
      connectedRiderCount: 0,
    };
  }
  return {
    enabled: config.enabled,
    clientId: config.clientId,
    hasClientSecret: Boolean(config.clientSecret),
    hasWebhookVerifyToken: Boolean(config.webhookVerifyToken),
    ...(config.webhookSubscriptionId !== undefined
      ? { webhookSubscriptionId: config.webhookSubscriptionId }
      : {}),
    connectedRiderCount: Object.keys(config.riderTokens ?? {}).length,
  };
}

function hasOAuthCredentials(config: StravaOrgConfig | null): config is StravaOrgConfig {
  return Boolean(config && config.enabled && config.clientId && config.clientSecret);
}

function assertDobEligible(dateOfBirth: string | null | undefined, now: Date = new Date()): void {
  const age = computeAgeYears(dateOfBirth, now);
  if (age === null) {
    throw new UnprocessableEntityError(
      'A valid athlete date of birth is required to connect Strava',
      'DOB_REQUIRED_FOR_STRAVA',
    );
  }
  if (age < STRAVA_MINIMUM_AGE) {
    throw new UnprocessableEntityError(
      `Rider must be at least ${STRAVA_MINIMUM_AGE} years old to connect Strava`,
      'AGE_BELOW_MINIMUM',
    );
  }
}

export class StravaSyncService {
  constructor(
    private readonly orgSecrets: Pick<OrgSecretsPort, 'getStravaConfig' | 'saveStravaConfig'>,
    private readonly stravaGateway: StravaGatewayPort,
    private readonly activityRepo: RiderActivityRepository,
    private readonly athleteRepo: AthleteRepository,
    private readonly eventPublisher: EventPublisher,
    private readonly brandProfileRepo?: Pick<TeamBrandProfileRepository, 'getByTeam'>,
    private readonly teamMemberRepo?: Pick<TeamMemberRepository, 'listByTeam' | 'getByTeamAndMember'>,
    private readonly tokenStateRepo?: Pick<
      PublicTokenStateRepository,
      'getTokenState' | 'consumeOnce' | 'revokeJti' | 'revokeAthleteTokens'
    >,
  ) {}

  private async listActiveTeamAthleteIds(
    organizationId: string,
    teamId: string,
  ): Promise<Set<string> | null> {
    if (!this.teamMemberRepo) return null;
    const ids = new Set<string>();
    let cursor: string | undefined;
    do {
      const page = await this.teamMemberRepo.listByTeam(organizationId, teamId, {
        limit: 200,
        cursor,
      });
      for (const m of page.items) {
        if (m.memberType === 'athlete' && m.status === 'active') {
          ids.add(m.memberId);
        }
      }
      cursor = page.cursor;
    } while (cursor);
    return ids;
  }

  private async assertActiveTeamAthlete(
    organizationId: string,
    teamId: string,
    athleteId: string,
  ): Promise<void> {
    if (!this.teamMemberRepo) return;
    const member = await this.teamMemberRepo.getByTeamAndMember(
      organizationId,
      teamId,
      'athlete',
      athleteId,
    );
    if (!member || member.status !== 'active') {
      throw new NotFoundError(`Athlete ${athleteId} is not an active member of team ${teamId}`);
    }
  }

  private async assertTokenNotUsedOrRevoked(
    organizationId: string,
    jti: string,
    athleteId: string,
    iat: number,
  ): Promise<void> {
    if (!this.tokenStateRepo) return;
    const { jtiState, revokedBefore } = await this.tokenStateRepo.getTokenState(
      organizationId,
      'strava_connect',
      jti,
      athleteId,
    );
    if (jtiState?.status === 'consumed') {
      throw new ConflictError('This Strava connect link has already been used', 'TOKEN_ALREADY_USED');
    }
    if (jtiState?.status === 'revoked') {
      throw new ConflictError('This Strava connect link has been revoked', 'TOKEN_REVOKED');
    }
    if (revokedBefore !== null && iat <= revokedBefore) {
      throw new ConflictError('This Strava connect link has been revoked', 'TOKEN_REVOKED');
    }
  }

  async getPublicConfig(organizationId: string): Promise<PublicStravaOrgConfig> {
    const config = await this.orgSecrets.getStravaConfig(organizationId);
    return toPublicConfig(config);
  }

  async saveConfig(
    organizationId: string,
    dto: SaveStravaConfigDto,
  ): Promise<PublicStravaOrgConfig> {
    const existing = await this.orgSecrets.getStravaConfig(organizationId);

    const merged: StravaOrgConfig = {
      enabled: dto.enabled,
      clientId: dto.clientId || undefined,
      clientSecret:
        dto.clientSecret && dto.clientSecret.length > 0
          ? dto.clientSecret
          : existing?.clientSecret,
      webhookVerifyToken:
        dto.webhookVerifyToken && dto.webhookVerifyToken.length > 0
          ? dto.webhookVerifyToken
          : existing?.webhookVerifyToken,
      webhookSubscriptionId:
        dto.webhookSubscriptionId !== undefined
          ? dto.webhookSubscriptionId
          : existing?.webhookSubscriptionId,
      signingSecret: existing?.signingSecret ?? randomBytes(32).toString('hex'),
      riderTokens: existing?.riderTokens ?? {},
    };

    await this.orgSecrets.saveStravaConfig(organizationId, merged);
    return toPublicConfig(merged);
  }

  async generateConnectLink(
    organizationId: string,
    teamId: string,
    athleteId: string,
    baseUrl = 'https://app.squadlogic.io',
    now: Date = new Date(),
  ): Promise<ConnectLinkResult> {
    const config = await this.orgSecrets.getStravaConfig(organizationId);
    if (!hasOAuthCredentials(config) || !config.signingSecret) {
      throw new ValidationError(
        'Strava integration must be enabled and configured with clientId and clientSecret first',
      );
    }

    const athlete = await this.athleteRepo.getById(organizationId, athleteId);
    if (!athlete) {
      throw new NotFoundError(`Athlete ${athleteId} not found`);
    }

    await this.assertActiveTeamAthlete(organizationId, teamId, athleteId);
    assertDobEligible(athlete.dateOfBirth, now);

    const jti = randomBytes(16).toString('hex');
    const iat = Math.floor(now.getTime() / 1000);
    const exp = iat + CONNECT_LINK_TTL_SECONDS;
    const token = signConnectToken(
      { jti, iat, exp, organizationId, teamId, athleteId },
      config.signingSecret,
    );
    const trimmedBase = baseUrl.replace(/\/+$/, '');
    const connectUrl = `${trimmedBase}/connect/strava?orgId=${encodeURIComponent(organizationId)}&token=${encodeURIComponent(token)}`;

    return {
      token,
      connectUrl,
      expiresAt: new Date(exp * 1000).toISOString(),
      jti,
    };
  }

  async revokeConnectLink(
    organizationId: string,
    teamId: string,
    dto: RevokeConnectLinkDto,
    now: Date = new Date(),
  ): Promise<RevokeConnectLinkResult> {
    if (dto.athleteId) {
      await this.assertActiveTeamAthlete(organizationId, teamId, dto.athleteId);
    }

    const nowEpoch = Math.floor(now.getTime() / 1000);
    const ttl = nowEpoch + CONNECT_LINK_TTL_SECONDS + DAY_SECONDS;

    if (dto.jti) {
      await this.tokenStateRepo?.revokeJti({
        organizationId,
        tokenKind: 'strava_connect',
        jti: dto.jti,
        athleteId: dto.athleteId,
        ttl,
      });
      return { revoked: true, jti: dto.jti };
    }

    await this.tokenStateRepo?.revokeAthleteTokens({
      organizationId,
      tokenKind: 'strava_connect',
      athleteId: dto.athleteId!,
      revokedBefore: nowEpoch,
      ttl,
    });
    return { revoked: true, athleteId: dto.athleteId!, revokedBefore: nowEpoch };
  }

  async inspectConnectToken(
    organizationId: string,
    token: string,
    now: Date = new Date(),
  ): Promise<PublicConnectInfo> {
    if (!organizationId || !token) {
      throw new UnauthorizedError('Invalid or expired Strava connect link');
    }

    const config = await this.orgSecrets.getStravaConfig(organizationId);
    if (!hasOAuthCredentials(config) || !config.signingSecret) {
      throw new UnauthorizedError('Invalid or expired Strava connect link');
    }

    const payload = verifyConnectToken(token, config.signingSecret, Math.floor(now.getTime() / 1000));
    if (!payload || payload.organizationId !== organizationId) {
      throw new UnauthorizedError('Invalid or expired Strava connect link');
    }

    await this.assertTokenNotUsedOrRevoked(
      organizationId,
      payload.jti,
      payload.athleteId,
      payload.iat,
    );

    const athlete = await this.athleteRepo.getById(organizationId, payload.athleteId);
    if (!athlete) {
      throw new NotFoundError('Athlete not found');
    }

    const age = computeAgeYears(athlete.dateOfBirth, now);
    const ageEligible = age !== null && age >= STRAVA_MINIMUM_AGE;
    const brandProfile =
      this.brandProfileRepo && payload.teamId
        ? await this.brandProfileRepo.getByTeam(organizationId, payload.teamId)
        : null;

    return {
      organizationId: payload.organizationId,
      teamId: payload.teamId,
      athleteId: athlete.athleteId,
      athleteFirstName: athlete.firstName,
      ageEligible,
      minimumAge: STRAVA_MINIMUM_AGE,
      stravaClientId: config.clientId!,
      alreadyConnected: Boolean(athlete.stravaAthleteId),
      teamBranding: toPublicTeamBrandSummary(brandProfile),
    };
  }

  async completeOAuthConnect(
    dto: CompleteStravaConnectDto,
    now: Date = new Date(),
  ): Promise<{ connected: boolean; athleteId: string; activitiesSynced: number }> {
    const config = await this.orgSecrets.getStravaConfig(dto.organizationId);
    if (!hasOAuthCredentials(config) || !config.signingSecret) {
      throw new UnauthorizedError('Invalid or expired Strava connect link');
    }

    const payload = verifyConnectToken(
      dto.token,
      config.signingSecret,
      Math.floor(now.getTime() / 1000),
    );
    if (!payload || payload.organizationId !== dto.organizationId) {
      throw new UnauthorizedError('Invalid or expired Strava connect link');
    }

    await this.assertTokenNotUsedOrRevoked(
      dto.organizationId,
      payload.jti,
      payload.athleteId,
      payload.iat,
    );

    const athlete = await this.athleteRepo.getById(dto.organizationId, payload.athleteId);
    if (!athlete) {
      throw new NotFoundError('Athlete not found');
    }

    assertDobEligible(athlete.dateOfBirth, now);

    const riderToken = await this.stravaGateway.exchangeAuthorizationCode(config, dto.code);

    await this.tokenStateRepo?.consumeOnce({
      organizationId: dto.organizationId,
      tokenKind: 'strava_connect',
      jti: payload.jti,
      athleteId: athlete.athleteId,
      ttl: payload.exp + DAY_SECONDS,
    });

    const updatedConfig: StravaOrgConfig = {
      ...config,
      riderTokens: {
        ...(config.riderTokens ?? {}),
        [athlete.athleteId]: riderToken,
      },
    };
    await this.orgSecrets.saveStravaConfig(dto.organizationId, updatedConfig);

    await this.athleteRepo.update(dto.organizationId, athlete.athleteId, {
      stravaAthleteId: riderToken.stravaAthleteId,
      stravaConsentAt: now.toISOString(),
      stravaConsentBy: dto.guardianName,
    });

    const activitiesSynced = await this.syncSingleRiderActivities(
      dto.organizationId,
      payload.teamId,
      athlete.athleteId,
      updatedConfig,
    );

    return { connected: true, athleteId: athlete.athleteId, activitiesSynced };
  }

  private async syncSingleRiderActivities(
    organizationId: string,
    teamId: string,
    athleteId: string,
    config: StravaOrgConfig,
    days = 30,
  ): Promise<number> {
    const tokens = config.riderTokens ?? {};
    const existing = tokens[athleteId];
    if (!existing) return 0;

    let accessToken = existing.accessToken;
    const nowSec = Math.floor(Date.now() / 1000);
    if (existing.expiresAt <= nowSec + 60) {
      const refreshed = await this.stravaGateway.refreshAccessToken(config, existing.refreshToken);
      accessToken = refreshed.accessToken;
      tokens[athleteId] = {
        ...existing,
        accessToken: refreshed.accessToken,
        refreshToken: refreshed.refreshToken,
        expiresAt: refreshed.expiresAt,
      };
      await this.orgSecrets.saveStravaConfig(organizationId, { ...config, riderTokens: tokens });
    }

    const afterSec = nowSec - days * DAY_SECONDS;
    const maxPages = days > 90 ? 4 : 2;
    const activities = await this.stravaGateway.listRecentActivities(accessToken, afterSec, maxPages);
    for (const act of activities) {
      const load = computeActivityLoad(act);
      await this.activityRepo.upsert({
        organizationId,
        athleteId,
        teamId,
        externalId: act.externalId,
        activityDate: act.activityDate,
        sportType: act.sportType,
        distanceMeters: act.distanceMeters,
        elevationGainMeters: act.elevationGainMeters,
        movingTimeSeconds: act.movingTimeSeconds,
        ...(act.elapsedTimeSeconds !== undefined && {
          elapsedTimeSeconds: act.elapsedTimeSeconds,
        }),
        ...(act.averageHeartrate !== undefined && { averageHeartrate: act.averageHeartrate }),
        ...(act.maxHeartrate !== undefined && { maxHeartrate: act.maxHeartrate }),
        ...(act.averageWatts !== undefined && { averageWatts: act.averageWatts }),
        ...(act.sufferScore !== undefined && { sufferScore: act.sufferScore }),
        trainingLoad: load.trainingLoad,
        loadSource: load.loadSource,
      });
    }
    return activities.length;
  }

  async syncRiderHistory(
    organizationId: string,
    teamId: string,
    athleteId: string,
    days = 365,
  ): Promise<{ athleteId: string; activitiesUpserted: number; days: number }> {
    await this.assertActiveTeamAthlete(organizationId, teamId, athleteId);

    const config = await this.orgSecrets.getStravaConfig(organizationId);
    if (!hasOAuthCredentials(config)) {
      throw new ValidationError('Strava integration is not enabled or configured');
    }
    if (!config.riderTokens?.[athleteId]) {
      throw new ValidationError('Athlete does not have an active Strava connection');
    }
    const activitiesUpserted = await this.syncSingleRiderActivities(
      organizationId,
      teamId,
      athleteId,
      config,
      days,
    );
    return { athleteId, activitiesUpserted, days };
  }

  async syncTeamActivities(
    organizationId: string,
    teamId: string,
    days = 30,
  ): Promise<TeamSyncResult> {
    const config = await this.orgSecrets.getStravaConfig(organizationId);
    if (!hasOAuthCredentials(config)) {
      throw new ValidationError('Strava integration is not enabled or configured');
    }

    const teamAthleteIds = await this.listActiveTeamAthleteIds(organizationId, teamId);
    const allTokenAthleteIds = Object.keys(config.riderTokens ?? {});
    const athleteIds = teamAthleteIds
      ? allTokenAthleteIds.filter((id) => teamAthleteIds.has(id))
      : allTokenAthleteIds;
    let syncedRiders = 0;
    let activitiesUpserted = 0;
    const errors: { athleteId: string; message: string }[] = [];

    for (const athleteId of athleteIds) {
      try {
        const count = await this.syncSingleRiderActivities(
          organizationId,
          teamId,
          athleteId,
          config,
          days,
        );
        syncedRiders++;
        activitiesUpserted += count;
      } catch (err) {
        errors.push({
          athleteId,
          message: err instanceof Error ? err.message : 'Unknown sync error',
        });
      }
    }

    return { syncedRiders, activitiesUpserted, errors };
  }

  async revokeRiderConnection(
    organizationId: string,
    athleteId: string,
    teamId?: string,
  ): Promise<{ revoked: boolean; activitiesDeleted: number }> {
    if (teamId) {
      await this.assertActiveTeamAthlete(organizationId, teamId, athleteId);
    }

    const config = await this.orgSecrets.getStravaConfig(organizationId);
    const token = config?.riderTokens?.[athleteId];

    if (config && token) {
      try {
        await this.stravaGateway.deauthorize(token.accessToken);
      } catch {
        // Proceed with local token revocation and data purge even if remote token already expired
      }
      const remaining = { ...(config.riderTokens ?? {}) };
      delete remaining[athleteId];
      await this.orgSecrets.saveStravaConfig(organizationId, {
        ...config,
        riderTokens: remaining,
      });
    }

    const athlete = await this.athleteRepo.getById(organizationId, athleteId);
    if (athlete) {
      await this.athleteRepo.update(organizationId, athleteId, {
        stravaAthleteId: '',
        stravaConsentAt: '',
        stravaConsentBy: '',
      });
    }

    const activitiesDeleted = await this.activityRepo.deleteByAthlete(organizationId, athleteId);
    return { revoked: true, activitiesDeleted };
  }

  async getTeamVolumeSummary(
    organizationId: string,
    teamId: string,
    now: Date = new Date(),
  ): Promise<TeamStravaSummary> {
    const [athletesPage, activitiesPage, teamAthleteIds] = await Promise.all([
      this.athleteRepo.listByOrganization(organizationId, { limit: 200 }),
      this.activityRepo.listByTeam(organizationId, teamId, { limit: 200 }),
      this.listActiveTeamAthleteIds(organizationId, teamId),
    ]);

    const byAthlete = new Map<string, typeof activitiesPage.items>();
    for (const act of activitiesPage.items) {
      const list = byAthlete.get(act.athleteId) ?? [];
      list.push(act);
      byAthlete.set(act.athleteId, list);
    }

    const activeAthletes = athletesPage.items.filter(
      (a) => a.status === 'active' && (!teamAthleteIds || teamAthleteIds.has(a.athleteId)),
    );
    const riders: RiderVolumeRow[] = activeAthletes
      .map((a) => {
        const metrics = aggregateRiderVolume(byAthlete.get(a.athleteId) ?? [], now);
        return {
          athleteId: a.athleteId,
          firstName: a.firstName,
          lastName: a.lastName,
          connected: Boolean(a.stravaAthleteId),
          stravaConsentBy: a.stravaConsentBy || null,
          stravaConsentAt: a.stravaConsentAt || null,
          ...metrics,
        };
      })
      .sort((a, b) => b.miles30d - a.miles30d || a.lastName.localeCompare(b.lastName));

    const connectedRiders = riders.filter((r) => r.connected).length;
    const totalMiles7d = Number(riders.reduce((s, r) => s + r.miles7d, 0).toFixed(1));
    const totalElevationFeet7d = riders.reduce((s, r) => s + r.elevationFeet7d, 0);
    const totalMiles30d = Number(riders.reduce((s, r) => s + r.miles30d, 0).toFixed(1));
    const totalElevationFeet30d = riders.reduce((s, r) => s + r.elevationFeet30d, 0);

    return {
      teamId,
      connectedRiders,
      totalMiles7d,
      totalElevationFeet7d,
      totalMiles30d,
      totalElevationFeet30d,
      riders,
    };
  }

  async verifyWebhookChallenge(
    organizationId: string,
    mode: string | undefined,
    verifyToken: string | undefined,
    challenge: string | undefined,
  ): Promise<{ 'hub.challenge': string }> {
    const config = await this.orgSecrets.getStravaConfig(organizationId);
    if (
      mode !== 'subscribe' ||
      !challenge ||
      !config?.webhookVerifyToken ||
      !verifyToken
    ) {
      throw new ForbiddenError('Invalid Strava webhook verification token');
    }

    const actualBuf = Buffer.from(verifyToken, 'utf8');
    const expectedBuf = Buffer.from(config.webhookVerifyToken, 'utf8');
    if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
      throw new ForbiddenError('Invalid Strava webhook verification token');
    }

    return { 'hub.challenge': challenge };
  }

  async handleWebhookEvent(
    organizationId: string,
    teamId: string,
    event: StravaWebhookEventDto,
  ): Promise<{ synced: boolean; activitiesUpserted: number }> {
    const config = await this.orgSecrets.getStravaConfig(organizationId);
    if (
      !config ||
      config.webhookSubscriptionId === undefined ||
      event.subscription_id !== config.webhookSubscriptionId
    ) {
      throw new UnauthorizedError('Invalid or unconfigured Strava webhook subscription');
    }

    if (event.object_type !== 'activity') {
      return { synced: false, activitiesUpserted: 0 };
    }

    if (!hasOAuthCredentials(config)) {
      return { synced: false, activitiesUpserted: 0 };
    }

    const ownerStr = String(event.owner_id);
    const matchedEntry = Object.entries(config.riderTokens ?? {}).find(
      ([, tok]) => tok.stravaAthleteId === ownerStr,
    );
    if (!matchedEntry) {
      return { synced: false, activitiesUpserted: 0 };
    }

    const [athleteId] = matchedEntry;
    if (this.teamMemberRepo) {
      const member = await this.teamMemberRepo.getByTeamAndMember(
        organizationId,
        teamId,
        'athlete',
        athleteId,
      );
      if (!member || member.status !== 'active') {
        return { synced: false, activitiesUpserted: 0 };
      }
    }

    const activitiesUpserted = await this.syncSingleRiderActivities(
      organizationId,
      teamId,
      athleteId,
      config,
    );
    return { synced: true, activitiesUpserted };
  }

  async publishWeeklyCoachesBrief(
    organizationId: string,
    teamId: string,
  ): Promise<{ published: boolean; summary: TeamStravaSummary }> {
    const summary = await this.getTeamVolumeSummary(organizationId, teamId);
    const topRiders = summary.riders
      .filter((r) => r.miles7d > 0)
      .slice(0, 5)
      .map((r) => `${r.firstName} ${r.lastName} (${r.miles7d} mi)`)
      .join(', ');

    await this.eventPublisher.publish('WeeklySummaryGenerated', {
      organizationId,
      teamId,
      connectedRiders: summary.connectedRiders,
      totalMiles7d: summary.totalMiles7d,
      totalElevationFeet7d: summary.totalElevationFeet7d,
      totalMiles30d: summary.totalMiles30d,
      topRiders: topRiders || 'No Strava rides logged in the last 7 days',
    });

    return { published: true, summary };
  }
}

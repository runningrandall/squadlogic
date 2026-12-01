import type { StravaOrgConfig, StravaRiderToken } from '../domain/strava-sync.js';
import type { SanitizedStravaActivity, StravaGatewayPort } from '../ports/strava-gateway-port.js';

const STRAVA_API_BASE = 'https://www.strava.com/api/v3';
const STRAVA_OAUTH_BASE = 'https://www.strava.com/oauth';

interface RawStravaActivity {
  id: number | string;
  start_date_local?: string;
  start_date?: string;
  sport_type?: string;
  type?: string;
  distance?: number;
  total_elevation_gain?: number;
  moving_time?: number;
  elapsed_time?: number;
  average_heartrate?: number;
  max_heartrate?: number;
  average_watts?: number;
  suffer_score?: number;
}

export class StravaApiAdapter implements StravaGatewayPort {
  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  async exchangeAuthorizationCode(
    config: StravaOrgConfig,
    code: string,
  ): Promise<StravaRiderToken> {
    if (!config.clientId || !config.clientSecret) {
      throw new Error('Strava clientId and clientSecret are required');
    }

    const res = await this.fetchImpl(`${STRAVA_OAUTH_BASE}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code,
        grant_type: 'authorization_code',
      }),
    });

    if (!res.ok) {
      throw new Error(`Strava OAuth token exchange failed (${res.status})`);
    }

    const json = (await res.json()) as {
      access_token: string;
      refresh_token: string;
      expires_at: number;
      athlete: { id: number | string };
    };

    return {
      accessToken: json.access_token,
      refreshToken: json.refresh_token,
      expiresAt: json.expires_at,
      stravaAthleteId: String(json.athlete.id),
    };
  }

  async refreshAccessToken(
    config: StravaOrgConfig,
    refreshToken: string,
  ): Promise<Omit<StravaRiderToken, 'stravaAthleteId'>> {
    if (!config.clientId || !config.clientSecret) {
      throw new Error('Strava clientId and clientSecret are required');
    }

    const res = await this.fetchImpl(`${STRAVA_OAUTH_BASE}/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        refresh_token: refreshToken,
        grant_type: 'refresh_token',
      }),
    });

    if (!res.ok) {
      throw new Error(`Strava OAuth token refresh failed (${res.status})`);
    }

    const json = (await res.json()) as {
      access_token: string;
      refresh_token: string;
      expires_at: number;
    };

    return {
      accessToken: json.access_token,
      refreshToken: json.refresh_token,
      expiresAt: json.expires_at,
    };
  }

  async listRecentActivities(
    accessToken: string,
    afterEpochSeconds: number,
    maxPages = 4,
  ): Promise<SanitizedStravaActivity[]> {
    const collected: SanitizedStravaActivity[] = [];
    const perPage = 100;

    for (let page = 1; page <= maxPages; page++) {
      const res = await this.fetchImpl(
        `${STRAVA_API_BASE}/athlete/activities?after=${Math.floor(afterEpochSeconds)}&per_page=${perPage}&page=${page}`,
        {
          headers: { Authorization: `Bearer ${accessToken}` },
        },
      );

      if (!res.ok) {
        throw new Error(`Strava list activities failed (${res.status})`);
      }

      const raw = (await res.json()) as RawStravaActivity[];

      // Privacy by design: strip ALL GPS polylines, lat/lng, locations, and titles.
      for (const item of raw) {
        collected.push({
          externalId: String(item.id),
          activityDate: (item.start_date_local ?? item.start_date ?? new Date().toISOString()).slice(
            0,
            10,
          ),
          sportType: item.sport_type ?? item.type ?? 'Ride',
          distanceMeters: Math.round(item.distance ?? 0),
          elevationGainMeters: Math.round(item.total_elevation_gain ?? 0),
          movingTimeSeconds: Math.round(item.moving_time ?? 0),
          ...(typeof item.elapsed_time === 'number' && {
            elapsedTimeSeconds: Math.round(item.elapsed_time),
          }),
          ...(typeof item.average_heartrate === 'number' && {
            averageHeartrate: Math.round(item.average_heartrate),
          }),
          ...(typeof item.max_heartrate === 'number' && {
            maxHeartrate: Math.round(item.max_heartrate),
          }),
          ...(typeof item.average_watts === 'number' && {
            averageWatts: Math.round(item.average_watts),
          }),
          ...(typeof item.suffer_score === 'number' && {
            sufferScore: Math.round(item.suffer_score),
          }),
        });
      }

      if (raw.length < perPage) break;
    }

    return collected;
  }

  async deauthorize(accessToken: string): Promise<void> {
    const res = await this.fetchImpl(`${STRAVA_OAUTH_BASE}/deauthorize`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      throw new Error(`Strava deauthorize failed (${res.status})`);
    }
  }
}

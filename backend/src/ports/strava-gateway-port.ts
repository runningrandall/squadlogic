import type { StravaOrgConfig, StravaRiderToken } from '../domain/strava-sync.js';

export interface SanitizedStravaActivity {
  externalId: string;
  activityDate: string;
  sportType: string;
  distanceMeters: number;
  elevationGainMeters: number;
  movingTimeSeconds: number;
}

export interface StravaGatewayPort {
  exchangeAuthorizationCode(config: StravaOrgConfig, code: string): Promise<StravaRiderToken>;
  refreshAccessToken(
    config: StravaOrgConfig,
    refreshToken: string,
  ): Promise<Omit<StravaRiderToken, 'stravaAthleteId'>>;
  listRecentActivities(
    accessToken: string,
    afterEpochSeconds: number,
  ): Promise<SanitizedStravaActivity[]>;
  deauthorize(accessToken: string): Promise<void>;
}

import type { StravaOrgConfig, StravaRiderToken } from '../domain/strava-sync.js';

export interface SanitizedStravaActivity {
  externalId: string;
  activityDate: string;
  sportType: string;
  distanceMeters: number;
  elevationGainMeters: number;
  movingTimeSeconds: number;
  elapsedTimeSeconds?: number;
  averageHeartrate?: number;
  maxHeartrate?: number;
  averageWatts?: number;
  sufferScore?: number;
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
    maxPages?: number,
  ): Promise<SanitizedStravaActivity[]>;
  deauthorize(accessToken: string): Promise<void>;
}

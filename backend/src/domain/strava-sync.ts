import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

export const STRAVA_MINIMUM_AGE = 13;

export interface StravaRiderToken {
  stravaAthleteId: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

export interface StravaOrgConfig {
  enabled: boolean;
  clientId?: string;
  clientSecret?: string;
  webhookVerifyToken?: string;
  webhookSubscriptionId?: number;
  signingSecret?: string;
  riderTokens?: Record<string, StravaRiderToken>;
}

export interface PublicStravaOrgConfig {
  enabled: boolean;
  clientId?: string;
  hasClientSecret: boolean;
  hasWebhookVerifyToken: boolean;
  webhookSubscriptionId?: number;
  connectedRiderCount: number;
}

export const SaveStravaConfigSchema = z.object({
  enabled: z.boolean().default(true),
  clientId: z.string().max(100).optional(),
  clientSecret: z.string().max(500).optional(),
  webhookVerifyToken: z.string().max(200).optional(),
  webhookSubscriptionId: z.number().int().positive().optional(),
});
export type SaveStravaConfigDto = z.output<typeof SaveStravaConfigSchema>;

export const CreateConnectLinkSchema = z.object({
  athleteId: z.string().min(1),
  baseUrl: z.string().url().optional(),
});
export type CreateConnectLinkDto = z.output<typeof CreateConnectLinkSchema>;

export const RevokeConnectLinkSchema = z
  .object({
    jti: z.string().min(1).max(128).optional(),
    athleteId: z.string().min(1).max(128).optional(),
  })
  .refine((data) => Boolean(data.jti || data.athleteId), {
    message: 'Either jti or athleteId is required',
  });
export type RevokeConnectLinkDto = z.output<typeof RevokeConnectLinkSchema>;

export const CompleteStravaConnectSchema = z.object({
  organizationId: z.string().min(1),
  token: z.string().min(10),
  code: z.string().min(1),
  guardianName: z.string().trim().min(2).max(120),
  guardianConfirmed: z.literal(true),
});
export type CompleteStravaConnectDto = z.output<typeof CompleteStravaConnectSchema>;

export const StravaWebhookEventSchema = z.object({
  object_type: z.string(),
  object_id: z.number(),
  aspect_type: z.string(),
  owner_id: z.number(),
  subscription_id: z.number().optional(),
  event_time: z.number().optional(),
});
export type StravaWebhookEventDto = z.output<typeof StravaWebhookEventSchema>;

export const SyncStravaActivitiesSchema = z.object({
  days: z.number().int().min(1).max(365).default(30),
});
export type SyncStravaActivitiesDto = z.output<typeof SyncStravaActivitiesSchema>;

export type TrainingLoadSource = 'suffer_score' | 'heart_rate' | 'duration_climbing';

/**
 * Privacy-by-design activity record: stores aggregate totals ONLY.
 * No GPS polylines, start/end coordinates, or route maps are persisted.
 */
export interface RiderActivity {
  organizationId: string;
  athleteId: string;
  teamId: string;
  externalId: string;
  activityDate: string; // YYYY-MM-DD
  sportType: string;
  distanceMeters: number;
  elevationGainMeters: number;
  movingTimeSeconds: number;
  elapsedTimeSeconds?: number;
  averageHeartrate?: number;
  maxHeartrate?: number;
  averageWatts?: number;
  sufferScore?: number;
  trainingLoad?: number;
  loadSource?: TrainingLoadSource;
  createdAt: string;
  updatedAt: string;
}

export interface StravaConnectTokenPayload {
  jti: string;
  iat: number; // epoch seconds
  exp: number; // epoch seconds
  organizationId: string;
  teamId: string;
  athleteId: string;
}

export interface RiderVolumeMetrics {
  miles7d: number;
  elevationFeet7d: number;
  rides7d: number;
  miles30d: number;
  elevationFeet30d: number;
  rides30d: number;
}

const METERS_PER_MILE = 1609.344;
const FEET_PER_METER = 3.28084;

export function computeAgeYears(
  dateOfBirth: string | null | undefined,
  now: Date = new Date(),
): number | null {
  if (!dateOfBirth) return null;
  const trimmed = dateOfBirth.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const parts = trimmed.split('-').map((n) => parseInt(n, 10));
  const [year, month, day] = parts;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  let age = now.getUTCFullYear() - year;
  const currentMonth = now.getUTCMonth() + 1;
  const currentDay = now.getUTCDate();
  if (currentMonth < month || (currentMonth === month && currentDay < day)) {
    age--;
  }
  return age;
}

export function signConnectToken(payload: StravaConnectTokenPayload, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyConnectToken(
  token: string,
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): StravaConnectTokenPayload | null {
  const dotIndex = token.indexOf('.');
  if (dotIndex <= 0) return null;

  const encoded = token.slice(0, dotIndex);
  const sig = token.slice(dotIndex + 1);
  const expectedSig = createHmac('sha256', secret).update(encoded).digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as StravaConnectTokenPayload;
    if (
      typeof parsed.jti !== 'string' ||
      parsed.jti.length === 0 ||
      typeof parsed.iat !== 'number' ||
      !Number.isFinite(parsed.iat) ||
      !parsed.organizationId ||
      !parsed.teamId ||
      !parsed.athleteId ||
      typeof parsed.exp !== 'number' ||
      !Number.isFinite(parsed.exp) ||
      parsed.exp < nowSeconds
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function aggregateRiderVolume(
  activities: Pick<RiderActivity, 'activityDate' | 'distanceMeters' | 'elevationGainMeters'>[],
  now: Date = new Date(),
): RiderVolumeMetrics {
  const cutoff7 = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const cutoff30 = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  let meters7 = 0;
  let elev7 = 0;
  let rides7 = 0;
  let meters30 = 0;
  let elev30 = 0;
  let rides30 = 0;

  for (const act of activities) {
    if (act.activityDate >= cutoff30) {
      meters30 += act.distanceMeters;
      elev30 += act.elevationGainMeters;
      rides30++;
    }
    if (act.activityDate >= cutoff7) {
      meters7 += act.distanceMeters;
      elev7 += act.elevationGainMeters;
      rides7++;
    }
  }

  return {
    miles7d: Number((meters7 / METERS_PER_MILE).toFixed(1)),
    elevationFeet7d: Math.round(elev7 * FEET_PER_METER),
    rides7d: rides7,
    miles30d: Number((meters30 / METERS_PER_MILE).toFixed(1)),
    elevationFeet30d: Math.round(elev30 * FEET_PER_METER),
    rides30d: rides30,
  };
}

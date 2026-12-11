import { z } from 'zod';
import type { PracticeEventType, WeatherStatus } from './practice-event.js';

export const DEFAULT_BRAND_PRIMARY_COLOR = '#2563eb';
export const DEFAULT_BRAND_ACCENT_COLOR = '#0f172a';
export const DEFAULT_BRAND_TERTIARY_COLOR = '#f8fafc';

export const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;
export const PUBLIC_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const ALLOWED_BRAND_LOGO_TYPES = ['image/png', 'image/jpeg', 'image/svg+xml'] as const;
export const MAX_BRAND_LOGO_SIZE_BYTES = 2 * 1024 * 1024; // 2 MB

export interface TeamBrandProfile {
  organizationId: string;
  teamId: string;
  teamDisplayName: string;
  tagline: string | null;
  logoUrl: string | null;
  primaryColor: string;
  accentColor: string;
  tertiaryColor: string;
  publicSlug: string | null;
  publicHubEnabled: boolean;
  websiteUrl: string | null;
  contactEmail: string | null;
  raceScheduleNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicTeamBrandSummary {
  teamDisplayName: string;
  logoUrl: string | null;
  primaryColor: string;
  accentColor: string;
}

export interface PublicHubBranding {
  teamDisplayName: string;
  tagline: string | null;
  logoUrl: string | null;
  primaryColor: string;
  accentColor: string;
  tertiaryColor: string;
  publicSlug: string;
  websiteUrl: string | null;
  contactEmail: string | null;
  raceScheduleNote: string | null;
}

export interface PublicHubEvent {
  eventId: string;
  title: string;
  eventType: PracticeEventType;
  startsAt: string;
  endsAt: string;
  location: string;
  weatherStatus: WeatherStatus;
  weatherNote: string | null;
}

export interface PublicTeamHubResponse {
  branding: PublicHubBranding;
  calendarFeedPath: string;
  upcomingEvents: PublicHubEvent[];
}

const optionalNullableString = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null));

const optionalNullableHttpUrl = z
  .string()
  .trim()
  .max(1000)
  .nullable()
  .optional()
  .transform((v) => (v && v.length > 0 ? v : null))
  .refine(
    (v) => v === null || /^https?:\/\/.+/.test(v),
    'Must be a valid http:// or https:// URL',
  );

const optionalNullableEmail = z
  .string()
  .trim()
  .max(255)
  .nullable()
  .optional()
  .transform((v) => (v && v.length > 0 ? v : null))
  .refine(
    (v) => v === null || z.string().email().safeParse(v).success,
    'Must be a valid email address',
  );

const optionalNullableSlug = z
  .string()
  .trim()
  .toLowerCase()
  .nullable()
  .optional()
  .transform((v) => (v && v.length > 0 ? v : null))
  .refine(
    (v) =>
      v === null ||
      (v.length >= 3 && v.length <= 48 && PUBLIC_SLUG_REGEX.test(v)),
    'Public slug must be 3–48 lowercase letters, numbers, and single hyphens',
  );

const hexColorField = (defaultValue: string) =>
  z
    .string()
    .trim()
    .regex(HEX_COLOR_REGEX, 'Must be a valid 6-digit hex color (e.g., #2563eb)')
    .default(defaultValue);

export const UpsertTeamBrandProfileSchema = z
  .object({
    teamDisplayName: z.string().trim().min(1, 'Team display name is required').max(120),
    tagline: optionalNullableString(200),
    logoUrl: optionalNullableHttpUrl,
    primaryColor: hexColorField(DEFAULT_BRAND_PRIMARY_COLOR),
    accentColor: hexColorField(DEFAULT_BRAND_ACCENT_COLOR),
    tertiaryColor: hexColorField(DEFAULT_BRAND_TERTIARY_COLOR),
    publicSlug: optionalNullableSlug,
    publicHubEnabled: z.boolean().default(false),
    websiteUrl: optionalNullableHttpUrl,
    contactEmail: optionalNullableEmail,
    raceScheduleNote: optionalNullableString(2000),
  })
  .superRefine((data, ctx) => {
    if (data.publicHubEnabled && !data.publicSlug) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['publicSlug'],
        message: 'A public slug is required when Public Team Hub is enabled',
      });
    }
  });

export type UpsertTeamBrandProfileDto = z.output<typeof UpsertTeamBrandProfileSchema>;

export const BrandLogoUploadUrlSchema = z.object({
  mimeType: z.string().min(1),
  sizeBytes: z.number().int().positive(),
  filename: z.string().trim().min(1).max(255),
});

export type BrandLogoUploadUrlDto = z.output<typeof BrandLogoUploadUrlSchema>;

export const BrandLogoDirectUploadSchema = z.object({
  mimeType: z.string().min(1),
  filename: z.string().trim().min(1).max(255),
  contentBase64: z.string().min(1),
});

export const BrandLogoConfirmSchema = z.object({
  logoUrl: z
    .string()
    .trim()
    .min(1)
    .max(1000)
    .refine((v) => /^https?:\/\/.+/.test(v), 'logoUrl must be a valid http:// or https:// URL'),
});

export function toPublicTeamBrandSummary(
  profile: TeamBrandProfile | null,
): PublicTeamBrandSummary | null {
  if (!profile) return null;
  return {
    teamDisplayName: profile.teamDisplayName,
    logoUrl: profile.logoUrl,
    primaryColor: profile.primaryColor,
    accentColor: profile.accentColor,
  };
}

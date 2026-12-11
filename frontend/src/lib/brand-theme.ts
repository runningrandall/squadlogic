import type { CSSProperties } from 'react';

export interface TeamBrandColors {
  primaryColor: string;
  accentColor: string;
  tertiaryColor: string;
}

export interface PublicTeamBrandSummary {
  teamDisplayName: string;
  logoUrl: string | null;
  primaryColor: string;
  accentColor: string;
}

export interface TeamBrandProfile {
  configured: boolean;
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
  createdAt?: string;
  updatedAt?: string;
}

export const DEFAULT_BRAND_COLORS: TeamBrandColors = {
  primaryColor: '#2563eb',
  accentColor: '#0f172a',
  tertiaryColor: '#f8fafc',
};

const HEX_6_REGEX = /^#[0-9a-fA-F]{6}$/;
const HEX_3_REGEX = /^#[0-9a-fA-F]{3}$/;
const PUBLIC_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function sanitizeHexColor(
  value: string | null | undefined,
  fallback: string = DEFAULT_BRAND_COLORS.primaryColor,
): string {
  if (!value || typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (HEX_6_REGEX.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  if (HEX_3_REGEX.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

export function sanitizeHttpUrl(value: string | null | undefined): string | null {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function hexToRgb(hex: string): [number, number, number] {
  const safe = sanitizeHexColor(hex, DEFAULT_BRAND_COLORS.primaryColor);
  const r = Number.parseInt(safe.slice(1, 3), 16);
  const g = Number.parseInt(safe.slice(3, 5), 16);
  const b = Number.parseInt(safe.slice(5, 7), 16);
  return [r, g, b];
}

function srgbChannelToLinear(channel: number): number {
  const normalized = channel / 255;
  return normalized <= 0.03928
    ? normalized / 12.92
    : Math.pow((normalized + 0.055) / 1.055, 2.4);
}

/**
 * Computes WCAG 2.1 relative luminance in [0, 1].
 */
export function getRelativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return (
    0.2126 * srgbChannelToLinear(r) +
    0.7152 * srgbChannelToLinear(g) +
    0.0722 * srgbChannelToLinear(b)
  );
}

/**
 * Computes WCAG contrast ratio between two hex colors (1 to 21).
 */
export function getContrastRatio(hexA: string, hexB: string): number {
  const lumA = getRelativeLuminance(hexA);
  const lumB = getRelativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

/**
 * Picks accessible foreground text color (#0f172a or #ffffff) against a dynamic hex background.
 */
export function getContrastTextColor(bgHex: string): '#0f172a' | '#ffffff' {
  const safeBg = sanitizeHexColor(bgHex, DEFAULT_BRAND_COLORS.primaryColor);
  const whiteContrast = getContrastRatio(safeBg, '#ffffff');
  const darkContrast = getContrastRatio(safeBg, '#0f172a');
  return whiteContrast >= darkContrast ? '#ffffff' : '#0f172a';
}

export function normalizePublicSlug(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
}

export function isValidPublicSlug(slug: string): boolean {
  const trimmed = slug.trim().toLowerCase();
  return trimmed.length >= 3 && trimmed.length <= 48 && PUBLIC_SLUG_REGEX.test(trimmed);
}

export function buildPublicHubPath(slug: string): string {
  const normalized = slug.trim().toLowerCase();
  return `/t/${encodeURIComponent(normalized)}`;
}

export function buildPublicHubUrl(slug: string, origin?: string): string {
  const path = buildPublicHubPath(slug);
  if (!origin) return path;
  return `${origin.replace(/\/+$/, '')}${path}`;
}

export function buildCalendarSubscribeUrls(
  calendarFeedPath: string,
  apiBase?: string,
): { httpsUrl: string; webcalUrl: string; downloadUrl: string } {
  const cleanPath = calendarFeedPath.startsWith('/')
    ? calendarFeedPath
    : `/${calendarFeedPath}`;
  const trimmedBase = (apiBase ?? '').replace(/\/+$/, '');
  const httpsUrl = trimmedBase ? `${trimmedBase}${cleanPath}` : cleanPath;
  const webcalUrl = httpsUrl.replace(/^https?:\/\//i, 'webcal://');
  return {
    httpsUrl,
    webcalUrl,
    downloadUrl: httpsUrl,
  };
}

export function buildBrandCssVariables(
  theme?: Partial<TeamBrandColors> | null,
): CSSProperties {
  const primary = sanitizeHexColor(theme?.primaryColor, DEFAULT_BRAND_COLORS.primaryColor);
  const accent = sanitizeHexColor(theme?.accentColor, DEFAULT_BRAND_COLORS.accentColor);
  const surface = sanitizeHexColor(theme?.tertiaryColor, DEFAULT_BRAND_COLORS.tertiaryColor);

  return {
    '--brand-primary': primary,
    '--brand-accent': accent,
    '--brand-surface': surface,
    '--brand-on-primary': getContrastTextColor(primary),
    '--brand-on-accent': getContrastTextColor(accent),
  } as CSSProperties;
}

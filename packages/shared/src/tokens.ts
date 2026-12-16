/**
 * Canonical SquadLogic "Uinta Pine & Sandstone" design tokens shared between
 * Next.js Web (`frontend/`) and Expo / React Native Mobile (`mobile/`).
 *
 * Mirrors docs/brand-and-design-guidelines.md and frontend/src/lib/theme.ts 1:1.
 */

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedColorScheme = 'light' | 'dark';

export interface SquadLogicColorPalette {
  readonly bg: string;
  readonly surface: string;
  readonly surfaceSubtle: string;
  readonly ink: string;
  readonly inkMuted: string;
  readonly border: string;
  readonly borderStrong: string;
  readonly pine: string;
  readonly pineHover: string;
  readonly onPine: string;
  readonly pineSoft: string;
  readonly sandstone: string;
  readonly sandstoneHover: string;
  readonly onSandstone: string;
  readonly sandstoneSoft: string;
  readonly success: string;
  readonly onSuccess: string;
  readonly warning: string;
  readonly onWarning: string;
  readonly danger: string;
  readonly onDanger: string;
}

export const SQUADLOGIC_TOKENS = {
  light: {
    bg: '#F6F5F1',
    surface: '#FFFFFF',
    surfaceSubtle: '#ECEAE2',
    ink: '#181A1B',
    inkMuted: '#525855',
    border: '#D5D2C8',
    borderStrong: '#767A75',
    pine: '#1B5E3F',
    pineHover: '#144730',
    onPine: '#FFFFFF',
    pineSoft: '#E6F2EC',
    sandstone: '#B5401F',
    sandstoneHover: '#993518',
    onSandstone: '#FFFFFF',
    sandstoneSoft: '#FDF1EC',
    success: '#1F6E4A',
    onSuccess: '#FFFFFF',
    warning: '#A14A07',
    onWarning: '#FFFFFF',
    danger: '#B91C1C',
    onDanger: '#FFFFFF',
  },
  dark: {
    bg: '#131615',
    surface: '#1C201E',
    surfaceSubtle: '#262B28',
    ink: '#F4F3EE',
    inkMuted: '#B1B7B3',
    border: '#353C38',
    borderStrong: '#6E7772',
    pine: '#34A874',
    pineHover: '#47BC88',
    onPine: '#0A1F15',
    pineSoft: '#153325',
    sandstone: '#EF7B56',
    sandstoneHover: '#F49373',
    onSandstone: '#1B0B06',
    sandstoneSoft: '#3B1E14',
    success: '#34D399',
    onSuccess: '#0A1F15',
    warning: '#FBBF24',
    onWarning: '#1B1404',
    danger: '#F87171',
    onDanger: '#1F0909',
  },
} as const satisfies Record<ResolvedColorScheme, SquadLogicColorPalette>;

/** Alias matching `frontend/src/lib/theme.ts` `SQUADLOGIC_PALETTE` 1:1. */
export const SQUADLOGIC_PALETTE = SQUADLOGIC_TOKENS;

export const SQUADLOGIC_TYPOGRAPHY = {
  families: {
    display: 'Barlow',
    body: 'Inter',
    mono: 'JetBrains Mono',
  },
  weights: {
    display: [600, 700, 800] as const,
    body: [400, 500, 600, 700] as const,
    mono: [500, 600] as const,
  },
  sizes: {
    xs: 12,
    sm: 14,
    base: 16,
    lg: 18,
    xl: 20,
    '2xl': 24,
    '3xl': 30,
  },
  tabularVariant: 'tabular-nums',
} as const;

export const SQUADLOGIC_SPACING = {
  minTouchTarget: 44,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  '2xl': 32,
  radius: {
    sm: 6,
    md: 10,
    lg: 14,
    pill: 9999,
  },
} as const;

export const SQUADLOGIC_BRAND_META = {
  name: 'SquadLogic',
  direction: 'Uinta Pine & Sandstone',
  bundleId: 'io.squadlogic.app',
  androidPackage: 'io.squadlogic.app',
  scheme: 'squadlogic',
  webOrigin: 'https://squadlogic.io',
  privacyUrl: 'https://squadlogic.io/privacy',
  termsUrl: 'https://squadlogic.io/terms',
} as const;

export function getColorTokens(scheme: ResolvedColorScheme): SquadLogicColorPalette {
  return SQUADLOGIC_TOKENS[scheme];
}

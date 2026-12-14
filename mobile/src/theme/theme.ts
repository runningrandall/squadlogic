/**
 * Mobile theme resolver consuming the canonical SquadLogic "Uinta Pine & Sandstone"
 * design tokens from `@squadlogic/shared`.
 *
 * Enforces >= 44pt minimum touch targets across standard controls and >= 56pt
 * primary targets for gloved Trailhead Check-In and Race Day Lap Tapper actions.
 */

import {
  SQUADLOGIC_SPACING,
  SQUADLOGIC_TOKENS,
  SQUADLOGIC_TYPOGRAPHY,
  type ResolvedColorScheme,
  type SquadLogicColorPalette,
  type ThemePreference,
} from '@squadlogic/shared';

export interface MobileTouchTargets {
  readonly minimum: number;
  readonly standard: number;
  readonly glovedAction: number;
}

export const MOBILE_TOUCH_TARGETS: MobileTouchTargets = {
  minimum: SQUADLOGIC_SPACING.minTouchTarget,
  standard: 48,
  glovedAction: 56,
} as const;

export interface MobileTheme {
  readonly scheme: ResolvedColorScheme;
  readonly isDark: boolean;
  readonly colors: SquadLogicColorPalette;
  readonly typography: typeof SQUADLOGIC_TYPOGRAPHY;
  readonly spacing: typeof SQUADLOGIC_SPACING;
  readonly touchTargets: MobileTouchTargets;
}

export function resolveMobileTheme(
  colorScheme: ThemePreference,
  systemScheme: ResolvedColorScheme = 'light',
): MobileTheme {
  const resolved: ResolvedColorScheme =
    colorScheme === 'system' ? systemScheme : colorScheme;

  return {
    scheme: resolved,
    isDark: resolved === 'dark',
    colors: SQUADLOGIC_TOKENS[resolved],
    typography: SQUADLOGIC_TYPOGRAPHY,
    spacing: SQUADLOGIC_SPACING,
    touchTargets: MOBILE_TOUCH_TARGETS,
  };
}

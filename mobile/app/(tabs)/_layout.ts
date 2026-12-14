/**
 * Expo Router role-aware tab layout manifest (`mobile/app/(tabs)/_layout.ts`).
 *
 * Wires the visible bottom tabs directly to `getVisibleTabs(effectiveRole)` so
 * `Trailhead` and `Lap Tapper` are strictly hidden for non-field-ops roles
 * (`Parent`, `Athlete`, `TeamUser`, `OrgUser`).
 */

import type { ResolvedColorScheme, ThemePreference, UserRole } from '@squadlogic/shared';
import {
  getVisibleTabs,
  type MobileTabDefinition,
} from '../../src/navigation/tabs.js';
import { resolveMobileTheme, type MobileTheme } from '../../src/theme/theme.js';

export interface TabsLayoutConfig {
  readonly initialTab: 'chat';
  readonly tabs: MobileTabDefinition[];
  readonly theme: MobileTheme;
}

export function createTabsLayoutConfig(
  effectiveRole: UserRole | undefined | null,
  options?: {
    themePreference?: ThemePreference;
    systemScheme?: ResolvedColorScheme;
  },
): TabsLayoutConfig {
  return {
    initialTab: 'chat',
    tabs: getVisibleTabs(effectiveRole),
    theme: resolveMobileTheme(
      options?.themePreference ?? 'system',
      options?.systemScheme ?? 'light',
    ),
  };
}

export const tabsLayoutManifest = {
  name: '(tabs)/_layout',
  createConfig: createTabsLayoutConfig,
  getVisibleTabs,
} as const;

export default tabsLayoutManifest;

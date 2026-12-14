/**
 * Role-aware tab navigation and deep-link authorization for `@squadlogic/mobile`
 * (`FR-030`, `FR-030-AC-4`).
 *
 * - Always exposes **Chat**, **Schedule**, and **Account** to every authenticated role.
 * - Strictly gates **Trailhead** (attendance + biometric medical cards) and
 *   **Lap Tapper** (offline race-day timing + haptics) to `RideLeader`+ field-ops
 *   roles via `isFieldOpsRole` from `@squadlogic/shared`.
 * - Downgrades unauthorized deep links safely to `schedule` (preserving `teamId`).
 */

import {
  isFieldOpsRole,
  parsePushDeepLink,
  type MobileDeepLinkScreen,
  type MobileDeepLinkTarget,
  type UserRole,
} from '@squadlogic/shared';

export type MobileTabId =
  | 'chat'
  | 'schedule'
  | 'trailhead'
  | 'lap-tapper'
  | 'account';

export interface MobileTabDefinition {
  readonly id: MobileTabId;
  readonly label: string;
  readonly iconName: string;
  readonly route: string;
  readonly requiresFieldOps: boolean;
}

export const ALL_MOBILE_TABS: readonly MobileTabDefinition[] = [
  {
    id: 'chat',
    label: 'Chat',
    iconName: 'chatbubbles',
    route: '/(tabs)/chat',
    requiresFieldOps: false,
  },
  {
    id: 'schedule',
    label: 'Schedule',
    iconName: 'calendar',
    route: '/(tabs)/schedule',
    requiresFieldOps: false,
  },
  {
    id: 'trailhead',
    label: 'Trailhead',
    iconName: 'trail-sign',
    route: '/(tabs)/trailhead',
    requiresFieldOps: true,
  },
  {
    id: 'lap-tapper',
    label: 'Lap Tapper',
    iconName: 'stopwatch',
    route: '/(tabs)/lap-tapper',
    requiresFieldOps: true,
  },
  {
    id: 'account',
    label: 'Account',
    iconName: 'person-circle',
    route: '/(tabs)/account',
    requiresFieldOps: false,
  },
] as const;

export class ForbiddenScreenError extends Error {
  readonly screen: MobileDeepLinkScreen;
  readonly role: UserRole | undefined | null;

  constructor(
    screen: MobileDeepLinkScreen,
    role: UserRole | undefined | null,
    message?: string,
  ) {
    super(
      message ??
        `Role "${role ?? 'none'}" is not authorized to access the "${screen}" screen.`,
    );
    this.name = 'ForbiddenScreenError';
    this.screen = screen;
    this.role = role;
  }
}

export function getVisibleTabs(
  effectiveRole: UserRole | undefined | null,
): MobileTabDefinition[] {
  const allowFieldOps = isFieldOpsRole(effectiveRole);
  return ALL_MOBILE_TABS.filter(
    (tab) => !tab.requiresFieldOps || allowFieldOps,
  ).map((tab) => ({ ...tab }));
}

export function canAccessMobileScreen(
  screen: MobileDeepLinkScreen,
  effectiveRole: UserRole | undefined | null,
): boolean {
  if (screen === 'trailhead' || screen === 'lap-tapper') {
    return isFieldOpsRole(effectiveRole);
  }
  return true;
}

export function assertFieldOpsScreenAccess(
  screen: 'trailhead' | 'lap-tapper',
  effectiveRole: UserRole | undefined | null,
): void {
  if (!isFieldOpsRole(effectiveRole)) {
    throw new ForbiddenScreenError(screen, effectiveRole);
  }
}

export function resolveAuthorizedDeepLink(
  payload: Record<string, unknown> | string | null | undefined,
  effectiveRole: UserRole | undefined | null,
): MobileDeepLinkTarget {
  const target = parsePushDeepLink(payload);
  if (!canAccessMobileScreen(target.screen, effectiveRole)) {
    return {
      screen: 'schedule',
      params: target.params.teamId ? { teamId: target.params.teamId } : {},
    };
  }
  return target;
}

export function getRouteForMobileScreen(screen: MobileDeepLinkScreen): string {
  switch (screen) {
    case 'chat':
      return '/(tabs)/chat';
    case 'schedule':
      return '/(tabs)/schedule';
    case 'trailhead':
      return '/(tabs)/trailhead';
    case 'lap-tapper':
      return '/(tabs)/lap-tapper';
    case 'account':
      return '/(tabs)/account';
    case 'onboarding':
      return '/login';
  }
}

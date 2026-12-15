/**
 * Pure Expo Router route manifests and deep-link wiring helpers for
 * `@squadlogic/mobile` (`FR-030`, `FR-030-AC-4`).
 *
 * Kept separate from React Native `.tsx` screen components so Node/Vitest tests
 * can verify layout configuration, role-aware tabs, touch-target invariants,
 * and authorized push deep-link routing without requiring a React Native runtime.
 */

import type {
  MobileDeepLinkTarget,
  ResolvedColorScheme,
  ThemePreference,
  UserRole,
} from '@squadlogic/shared';
import type {
  MobilePushClient,
  NotificationSubscription,
  NotificationTapPayload,
} from '../adapters/mobile-push-client.js';
import {
  AccountScreenController,
  type AccountScreenControllerDeps,
} from '../screens/account-screen.js';
import {
  AuthScreenController,
  MOBILE_LEGAL_LINKS,
  type AuthScreenControllerDeps,
} from '../screens/auth-screen.js';
import {
  ChatScreenController,
  type ChatScreenControllerDeps,
} from '../screens/chat-screen.js';
import {
  LapTapperScreenController,
  type LapTapperScreenControllerDeps,
} from '../screens/lap-tapper-screen.js';
import {
  ScheduleScreenController,
  type ScheduleScreenControllerDeps,
} from '../screens/schedule-screen.js';
import {
  TrailheadScreenController,
  type TrailheadScreenControllerDeps,
} from '../screens/trailhead-screen.js';
import {
  MOBILE_TOUCH_TARGETS,
  resolveMobileTheme,
  type MobileTheme,
} from '../theme/theme.js';
import {
  getRouteForMobileScreen,
  getVisibleTabs,
  resolveAuthorizedDeepLink,
  type MobileTabDefinition,
} from './tabs.js';

export interface RootLayoutOptions {
  themePreference?: ThemePreference;
  systemScheme?: ResolvedColorScheme;
}

export interface RootLayoutRouteConfig {
  readonly initialRouteName: '(tabs)' | 'login';
  readonly scheme: 'squadlogic';
  readonly theme: MobileTheme;
  readonly legalLinks: typeof MOBILE_LEGAL_LINKS;
  readonly routes: readonly ['login', '(tabs)'];
}

export function createRootLayoutConfig(
  isAuthenticated: boolean,
  options: RootLayoutOptions = {},
): RootLayoutRouteConfig {
  return {
    initialRouteName: isAuthenticated ? '(tabs)' : 'login',
    scheme: 'squadlogic',
    theme: resolveMobileTheme(
      options.themePreference ?? 'system',
      options.systemScheme ?? 'light',
    ),
    legalLinks: MOBILE_LEGAL_LINKS,
    routes: ['login', '(tabs)'],
  };
}

export function createRootAuthController(
  deps: AuthScreenControllerDeps,
): AuthScreenController {
  return new AuthScreenController(deps);
}

export interface AuthorizedDeepLinkResolution {
  readonly target: MobileDeepLinkTarget;
  readonly routePath: string;
}

export function resolveRootDeepLink(
  payload: Record<string, unknown> | string | null | undefined,
  effectiveRole: UserRole | undefined | null,
): AuthorizedDeepLinkResolution {
  const target = resolveAuthorizedDeepLink(payload, effectiveRole);
  return {
    target,
    routePath: getRouteForMobileScreen(target.screen),
  };
}

export function attachAuthorizedDeepLinkListener(
  pushClient: Pick<MobilePushClient, 'subscribeToNotificationTaps'>,
  getEffectiveRole: () => UserRole | undefined | null,
  onNavigate: (resolution: AuthorizedDeepLinkResolution) => void,
): NotificationSubscription {
  return pushClient.subscribeToNotificationTaps((rawTarget) => {
    const payload: Record<string, unknown> = {
      route: `/${rawTarget.screen === 'onboarding' ? 'onboarding' : rawTarget.screen}`,
      ...rawTarget.params,
    };
    const authorized = resolveAuthorizedDeepLink(
      rawTarget.params.teamId
        ? {
            route: `/teams/${rawTarget.params.teamId}/${rawTarget.screen}`,
            ...rawTarget.params,
          }
        : payload,
      getEffectiveRole(),
    );
    onNavigate({
      target: authorized,
      routePath: getRouteForMobileScreen(authorized.screen),
    });
  });
}

export function handleIncomingNotificationTap(
  pushClient: Pick<MobilePushClient, 'resolveNotificationTap'>,
  payload: NotificationTapPayload,
  effectiveRole: UserRole | undefined | null,
): AuthorizedDeepLinkResolution {
  const parsed = pushClient.resolveNotificationTap(payload);
  const authorized = resolveAuthorizedDeepLink(
    parsed.params.teamId
      ? {
          route: `/teams/${parsed.params.teamId}/${parsed.screen}`,
          ...parsed.params,
        }
      : {
          route: `/${parsed.screen}`,
          ...parsed.params,
        },
    effectiveRole,
  );
  return {
    target: authorized,
    routePath: getRouteForMobileScreen(authorized.screen),
  };
}

export const rootLayoutManifest = {
  name: '_layout',
  createConfig: createRootLayoutConfig,
  createAuthController: createRootAuthController,
  resolveDeepLink: resolveRootDeepLink,
  attachDeepLinkListener: attachAuthorizedDeepLinkListener,
  handleNotificationTap: handleIncomingNotificationTap,
} as const;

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

export const loginRoute = {
  name: 'login',
  path: '/login',
  title: 'Sign in to SquadLogic',
  providers: ['SignInWithApple', 'Google'] as const,
  legalLinks: MOBILE_LEGAL_LINKS,
  createController(deps: AuthScreenControllerDeps): AuthScreenController {
    return new AuthScreenController(deps);
  },
} as const;

export const chatTabRoute = {
  id: 'chat' as const,
  route: '/(tabs)/chat' as const,
  title: 'Chat',
  requiresFieldOps: false,
  createController(deps: ChatScreenControllerDeps): ChatScreenController {
    return new ChatScreenController(deps);
  },
} as const;

export const scheduleTabRoute = {
  id: 'schedule' as const,
  route: '/(tabs)/schedule' as const,
  title: 'Schedule',
  requiresFieldOps: false,
  createController(
    deps: ScheduleScreenControllerDeps,
  ): ScheduleScreenController {
    return new ScheduleScreenController(deps);
  },
} as const;

export const trailheadTabRoute = {
  id: 'trailhead' as const,
  route: '/(tabs)/trailhead' as const,
  title: 'Trailhead',
  requiresFieldOps: true,
  minTouchTargetPt: MOBILE_TOUCH_TARGETS.glovedAction,
  createController(
    deps: TrailheadScreenControllerDeps,
  ): TrailheadScreenController {
    return new TrailheadScreenController(deps);
  },
} as const;

export const lapTapperTabRoute = {
  id: 'lap-tapper' as const,
  route: '/(tabs)/lap-tapper' as const,
  title: 'Lap Tapper',
  requiresFieldOps: true,
  minTouchTargetPt: MOBILE_TOUCH_TARGETS.glovedAction,
  createController(
    deps: LapTapperScreenControllerDeps,
  ): LapTapperScreenController {
    return new LapTapperScreenController(deps);
  },
} as const;

export const accountTabRoute = {
  id: 'account' as const,
  route: '/(tabs)/account' as const,
  title: 'Account',
  requiresFieldOps: false,
  legalLinks: MOBILE_LEGAL_LINKS,
  createController(deps: AccountScreenControllerDeps): AccountScreenController {
    return new AccountScreenController(deps);
  },
} as const;

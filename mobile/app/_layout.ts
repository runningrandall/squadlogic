/**
 * Expo Router root layout manifest for `@squadlogic/mobile` (`FR-030`).
 *
 * Binds theme resolution (`resolveMobileTheme`), authentication bootstrap
 * (`AuthScreenController`), and role-authorized push/URL deep-link routing
 * (`resolveAuthorizedDeepLink` + `MobilePushClient.subscribeToNotificationTaps`).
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
} from '../src/adapters/mobile-push-client.js';
import {
  getRouteForMobileScreen,
  resolveAuthorizedDeepLink,
} from '../src/navigation/tabs.js';
import {
  AuthScreenController,
  MOBILE_LEGAL_LINKS,
  type AuthScreenControllerDeps,
} from '../src/screens/auth-screen.js';
import { resolveMobileTheme, type MobileTheme } from '../src/theme/theme.js';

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

export default rootLayoutManifest;

import { describe, expect, it, vi } from 'vitest';
import {
  InMemoryKeyValueStorage,
  SQUADLOGIC_TOKENS,
  type DeviceToken,
  type RegisterDeviceInput,
} from '@squadlogic/shared';
import { buildExpoConfig, FACE_ID_USAGE_DESCRIPTION } from '../../app.config.js';
import {
  BiometricMedicalGate,
  MOBILE_LOGOUT_URI,
  MOBILE_REDIRECT_URI,
  MOBILE_SESSION_STORAGE_KEY,
  MobileAuthClient,
  MobileAuthError,
  MobilePushClient,
  MobileSqliteStorageAdapter,
  createMobileOfflineStore,
  type BiometricProvider,
  type MobileAuthSession,
  type NotificationTapPayload,
  type PushDeviceApi,
  type PushNotificationProvider,
  type SecureTokenStorage,
  type SqliteKeyValueBackend,
  type SqliteParam,
  type SystemBrowserProvider,
  type SystemBrowserResult,
} from '../adapters/index.js';
import { resolveMobileTheme } from '../theme/theme.js';
import { trace } from '../test-utils/trace.js';

function createInMemorySqliteBackend(): SqliteKeyValueBackend & {
  ddlStatements: string[];
  rows: Map<string, string>;
} {
  const ddlStatements: string[] = [];
  const rows = new Map<string, string>();

  return {
    ddlStatements,
    rows,
    async execAsync(sql: string): Promise<void> {
      ddlStatements.push(sql);
    },
    async runAsync(
      sql: string,
      params: readonly SqliteParam[] = [],
    ): Promise<unknown> {
      if (sql.startsWith('INSERT OR REPLACE')) {
        rows.set(String(params[0]), String(params[1]));
      } else if (sql.startsWith('DELETE FROM')) {
        rows.delete(String(params[0]));
      }
      return { changes: 1 };
    },
    async getFirstAsync<T>(
      sql: string,
      params: readonly SqliteParam[] = [],
    ): Promise<T | null> {
      if (sql.startsWith('SELECT value')) {
        const value = rows.get(String(params[0]));
        return value !== undefined ? ({ value } as T) : null;
      }
      return null;
    },
    async getAllAsync<T>(sql: string): Promise<T[]> {
      if (sql.startsWith('SELECT key')) {
        return Array.from(rows.keys()).map((key) => ({ key }) as T);
      }
      return [];
    },
  };
}

function createInMemorySecureStorage(): SecureTokenStorage & {
  backing: Map<string, string>;
} {
  const backing = new Map<string, string>();
  return {
    backing,
    async getItemAsync(key: string): Promise<string | null> {
      return backing.get(key) ?? null;
    },
    async setItemAsync(key: string, value: string): Promise<void> {
      backing.set(key, value);
    },
    async deleteItemAsync(key: string): Promise<void> {
      backing.delete(key);
    },
  };
}

describe('MobilePushClient', () => {
  it('requests permission, registers Expo push token via POST /me/devices, unregisters via DELETE /me/devices/:deviceId, and resolves push notification taps via parsePushDeepLink', async () => {
    trace("FR-030-AC-4");

    let activeListener: ((response: NotificationTapPayload) => void) | null = null;
    const removeSubscription = vi.fn();

    const provider: PushNotificationProvider = {
      getPermissionsAsync: vi.fn().mockResolvedValue({ status: 'undetermined' }),
      requestPermissionsAsync: vi.fn().mockResolvedValue({ status: 'granted' }),
      getExpoPushTokenAsync: vi
        .fn()
        .mockResolvedValue({ data: 'ExponentPushToken[abc123xyz]' }),
      addNotificationResponseListener: vi.fn((listener) => {
        activeListener = listener;
        return { remove: removeSubscription };
      }),
    };

    const storage = new InMemoryKeyValueStorage();
    const pushClient = new MobilePushClient(provider, storage, {
      projectId: 'eas-proj-1',
      generateDeviceId: () => 'dev-uuid-1',
    });

    const registeredRecords: RegisterDeviceInput[] = [];
    const deletedIds: string[] = [];
    const apiClient: PushDeviceApi = {
      registerDevice: vi.fn(async (dto: RegisterDeviceInput): Promise<DeviceToken> => {
        registeredRecords.push(dto);
        return {
          organizationId: 'org-1',
          userId: 'user-1',
          deviceId: dto.deviceId,
          platform: dto.platform,
          provider: dto.provider,
          pushToken: dto.pushToken,
          enabled: true,
          createdAt: '2026-12-14T00:00:00Z',
          updatedAt: '2026-12-14T00:00:00Z',
        };
      }),
      deleteDevice: vi.fn(async (deviceId: string) => {
        deletedIds.push(deviceId);
      }),
    };

    // Unregistering before any registration is a safe no-op.
    expect(await pushClient.unregisterDevice(apiClient)).toBe(false);
    expect(deletedIds).toHaveLength(0);

    // Register device requests OS permission and posts to /me/devices.
    const registered = await pushClient.registerDevice(apiClient, 'ios', 'Coach iPhone');
    expect(registered).not.toBeNull();
    expect(provider.requestPermissionsAsync).toHaveBeenCalledTimes(1);
    expect(provider.getExpoPushTokenAsync).toHaveBeenCalledWith({
      projectId: 'eas-proj-1',
    });
    expect(registeredRecords).toEqual([
      {
        deviceId: 'ios-coach-iphone-dev-uuid-1',
        platform: 'ios',
        provider: 'expo',
        pushToken: 'ExponentPushToken[abc123xyz]',
      },
    ]);
    expect(await pushClient.getRegisteredDeviceId()).toBe(
      'ios-coach-iphone-dev-uuid-1',
    );

    // Notification taps route via parsePushDeepLink for both nested Expo responses and direct payloads.
    const onNavigate = vi.fn();
    const sub = pushClient.subscribeToNotificationTaps(onNavigate);
    activeListener?.({
      notification: {
        request: {
          content: {
            data: {
              teamId: 'team-wasatch',
              route: '/teams/team-wasatch/chat?channelId=general',
              messageId: 'msg-99',
            },
          },
        },
      },
    });
    expect(onNavigate).toHaveBeenCalledWith({
      screen: 'chat',
      params: {
        teamId: 'team-wasatch',
        channelId: 'general',
        messageId: 'msg-99',
      },
    });

    // Malicious push route fails safely to schedule fallback.
    const fallbackTarget = pushClient.resolveNotificationTap({
      route: 'https://evil.example.com/teams/team-wasatch/chat',
    });
    expect(fallbackTarget).toEqual({ screen: 'schedule', params: {} });

    sub.remove();
    expect(removeSubscription).toHaveBeenCalledTimes(1);

    // Sign-out unregisters the device via DELETE /me/devices/:deviceId and clears local storage.
    expect(await pushClient.unregisterDevice(apiClient)).toBe(true);
    expect(deletedIds).toEqual(['ios-coach-iphone-dev-uuid-1']);
    expect(await pushClient.getRegisteredDeviceId()).toBeNull();
  });

  it('returns null without calling API when OS notification permission is denied', async () => {
    trace("FR-030-AC-4");

    const provider: PushNotificationProvider = {
      getPermissionsAsync: vi.fn().mockResolvedValue({ status: 'denied' }),
      requestPermissionsAsync: vi.fn().mockResolvedValue({ status: 'denied' }),
      getExpoPushTokenAsync: vi.fn(),
      addNotificationResponseListener: vi.fn(() => ({ remove: vi.fn() })),
    };

    const apiClient: PushDeviceApi = {
      registerDevice: vi.fn(),
      deleteDevice: vi.fn(),
    };

    const pushClient = new MobilePushClient(provider, new InMemoryKeyValueStorage());
    const result = await pushClient.registerDevice(apiClient, 'android');
    expect(result).toBeNull();
    expect(provider.getExpoPushTokenAsync).not.toHaveBeenCalled();
    expect(apiClient.registerDevice).not.toHaveBeenCalled();
  });
});

describe('MobileAuthClient', () => {
  const config = {
    cognitoDomain: 'auth.squadlogic.io',
    cognitoClientId: 'mobile-client-123',
  };

  it('builds Sign in with Apple & Google OAuth PKCE URLs, validates callback state, persists session in SecureStore, and wipes all state on signOut', async () => {
    trace("FR-030-AC-4");

    const secureStorage = createInMemorySecureStorage();
    const browserCalls: Array<{ url: string; redirectUrl: string }> = [];

    const browser: SystemBrowserProvider = {
      openAuthSessionAsync: vi.fn(
        async (url: string, redirectUrl: string): Promise<SystemBrowserResult> => {
          browserCalls.push({ url, redirectUrl });
          const parsed = new URL(url);
          const state = parsed.searchParams.get('state') ?? '';
          return {
            type: 'success',
            url: `${MOBILE_REDIRECT_URI}?code=auth-code-42&state=${encodeURIComponent(state)}`,
          };
        },
      ),
    };

    let now = 1_700_000_000_000;
    const authClient = new MobileAuthClient(secureStorage, browser, {
      ...config,
      now: () => now,
    });

    // Verify Apple & Google authorize URLs use squadlogic://auth/callback and PKCE S256.
    const appleUrl = new URL(
      authClient.buildAuthorizeUrl('SignInWithApple', {
        codeChallenge: 'challenge-apple',
        state: 'state-apple',
      }),
    );
    expect(appleUrl.origin).toBe('https://auth.squadlogic.io');
    expect(appleUrl.pathname).toBe('/oauth2/authorize');
    expect(appleUrl.searchParams.get('identity_provider')).toBe('SignInWithApple');
    expect(appleUrl.searchParams.get('redirect_uri')).toBe(MOBILE_REDIRECT_URI);
    expect(appleUrl.searchParams.get('code_challenge_method')).toBe('S256');
    expect(appleUrl.searchParams.get('client_id')).toBe('mobile-client-123');

    const googleUrl = new URL(
      authClient.buildAuthorizeUrl('Google', {
        codeChallenge: 'challenge-google',
        state: 'state-google',
      }),
    );
    expect(googleUrl.searchParams.get('identity_provider')).toBe('Google');
    expect(googleUrl.searchParams.get('redirect_uri')).toBe(MOBILE_REDIRECT_URI);

    // Full signInWithProvider round-trip via system browser.
    const signInResult = await authClient.signInWithProvider('SignInWithApple');
    expect(signInResult.status).toBe('success');
    if (signInResult.status === 'success') {
      expect(signInResult.code).toBe('auth-code-42');
      expect(signInResult.codeVerifier.length).toBeGreaterThan(20);
      expect(signInResult.redirectUri).toBe(MOBILE_REDIRECT_URI);
    }
    expect(browserCalls[0]?.redirectUrl).toBe(MOBILE_REDIRECT_URI);

    // SecureStore session persistence & expiry handling.
    const session: MobileAuthSession = {
      accessToken: 'access-tok-1',
      idToken: 'id-tok-1',
      refreshToken: 'refresh-tok-1',
      expiresAt: now + 3_600_000,
      userId: 'user-1',
    };
    await authClient.saveSession(session);
    expect(secureStorage.backing.has(MOBILE_SESSION_STORAGE_KEY)).toBe(true);
    expect(await authClient.getSession()).toEqual(session);
    expect(await authClient.getValidAccessToken()).toBe('access-tok-1');

    // Full signOut unregisters push device, wipes OfflineStoreEngine, locks biometric gate, and clears SecureStore.
    const sqliteBackend = createInMemorySqliteBackend();
    const offlineStore = createMobileOfflineStore(
      new MobileSqliteStorageAdapter(sqliteBackend),
    );
    const scope = {
      userId: 'user-1',
      organizationId: 'org-1',
      teamId: 'team-wasatch',
    };
    await offlineStore.savePack(scope, 'trailhead', 'evt-1', { riders: ['r1'] });

    const biometricProvider: BiometricProvider = {
      hasHardwareAsync: vi.fn().mockResolvedValue(true),
      isEnrolledAsync: vi.fn().mockResolvedValue(true),
      authenticateAsync: vi.fn().mockResolvedValue({ success: true }),
    };
    const biometricGate = new BiometricMedicalGate(biometricProvider);
    expect(
      await biometricGate.unlock({ userId: 'user-1', teamId: 'team-wasatch' }),
    ).toBe(true);

    const unregisterDevice = vi.fn().mockResolvedValue(true);
    const apiClient: PushDeviceApi = {
      registerDevice: vi.fn(),
      deleteDevice: vi.fn(),
    };

    const signOutResult = await authClient.signOut({
      apiClient,
      pushClient: { unregisterDevice },
      offlineStore,
      biometricGate,
    });

    expect(unregisterDevice).toHaveBeenCalledWith(apiClient);
    expect(signOutResult.deviceUnregistered).toBe(true);
    expect(signOutResult.offlineItemsWiped).toBe(1);
    expect(
      await offlineStore.getPack(scope, 'trailhead', 'evt-1'),
    ).toBeNull();
    expect(
      biometricGate.isUnlocked({ userId: 'user-1', teamId: 'team-wasatch' }),
    ).toBe(false);
    expect(await authClient.getSession()).toBeNull();
    expect(secureStorage.backing.has(MOBILE_SESSION_STORAGE_KEY)).toBe(false);

    const logoutUrl = new URL(signOutResult.logoutUrl);
    expect(logoutUrl.origin).toBe('https://auth.squadlogic.io');
    expect(logoutUrl.pathname).toBe('/logout');
    expect(logoutUrl.searchParams.get('logout_uri')).toBe(MOBILE_LOGOUT_URI);

    // Expired access token is rejected.
    await authClient.saveSession({ ...session, expiresAt: now + 10_000 });
    now += 10_000;
    expect(await authClient.getValidAccessToken()).toBeNull();
  });

  it('rejects OAuth callback with mismatched state and handles browser cancellation', async () => {
    trace("FR-030-AC-4");

    const secureStorage = createInMemorySecureStorage();

    const mismatchBrowser: SystemBrowserProvider = {
      openAuthSessionAsync: vi.fn().mockResolvedValue({
        type: 'success',
        url: `${MOBILE_REDIRECT_URI}?code=abc&state=tampered-state`,
      }),
    };
    const mismatchClient = new MobileAuthClient(
      secureStorage,
      mismatchBrowser,
      config,
    );
    await expect(mismatchClient.signInWithProvider('Google')).rejects.toThrowError(
      MobileAuthError,
    );

    const cancelBrowser: SystemBrowserProvider = {
      openAuthSessionAsync: vi.fn().mockResolvedValue({ type: 'cancel' }),
    };
    const cancelClient = new MobileAuthClient(secureStorage, cancelBrowser, config);
    expect(await cancelClient.signInWithProvider('Google')).toEqual({
      status: 'cancelled',
      provider: 'Google',
    });
  });
});

describe('MobileSqliteStorageAdapter & Expo Config & Mobile Theme', () => {
  it('round-trips offline packs and outbox mutations through MobileSqliteStorageAdapter + OfflineStoreEngine', async () => {
    trace("FR-030-AC-4");

    const backend = createInMemorySqliteBackend();
    const adapter = new MobileSqliteStorageAdapter(backend);
    const store = createMobileOfflineStore(adapter);

    const scope = {
      userId: 'coach-1',
      organizationId: 'org-1',
      teamId: 'team-wasatch',
    };

    await store.savePack(scope, 'trailhead', 'evt-10', {
      riders: [{ athleteId: 'ath-1', allergies: 'Bee stings' }],
    });
    await store.enqueueMutation(scope, {
      id: 'mut-1',
      kind: 'attendance_check_in',
      payload: { athleteId: 'ath-1', abcdePassed: true },
    });

    // DDL table creation runs once lazily.
    expect(backend.ddlStatements).toHaveLength(1);
    expect(backend.ddlStatements[0]).toContain('CREATE TABLE IF NOT EXISTS squadlogic_kv');

    const loadedPack = await store.getPack<{ riders: Array<{ athleteId: string }> }>(
      scope,
      'trailhead',
      'evt-10',
    );
    expect(loadedPack?.data.riders[0]?.athleteId).toBe('ath-1');

    const pending = await store.listPendingMutations(scope);
    expect(pending).toHaveLength(1);
    expect(pending[0]?.id).toBe('mut-1');

    expect(await store.wipeAll()).toBe(2);
    expect(await adapter.getAllKeys()).toEqual([]);
  });

  it('builds valid SquadLogic Expo config and resolves Uinta Pine & Sandstone mobile themes', () => {
    trace("FR-030-AC-4");

    const config = buildExpoConfig({
      EXPO_PUBLIC_API_URL: 'https://api.squadlogic.io',
      EXPO_PUBLIC_COGNITO_USER_POOL_ID: 'us-west-2_prod123',
      EXPO_PUBLIC_COGNITO_CLIENT_ID: 'client-prod-123',
      EXPO_PUBLIC_COGNITO_DOMAIN: 'auth.squadlogic.io',
      EAS_PROJECT_ID: 'eas-prod-uuid',
    });

    expect(config.name).toBe('SquadLogic');
    expect(config.slug).toBe('squadlogic');
    expect(config.scheme).toBe('squadlogic');
    expect(config.ios.bundleIdentifier).toBe('io.squadlogic.app');
    expect(config.ios.usesAppleSignIn).toBe(true);
    expect(config.ios.associatedDomains).toEqual([
      'applinks:squadlogic.io',
      'applinks:dev.squadlogic.io',
    ]);
    expect(config.ios.infoPlist.NSFaceIDUsageDescription).toBe(
      FACE_ID_USAGE_DESCRIPTION,
    );
    expect(config.android.package).toBe('io.squadlogic.app');
    expect(config.android.adaptiveIcon.backgroundColor).toBe('#1B5E3F');
    expect(config.android.intentFilters[0]?.autoVerify).toBe(true);
    expect(config.extra.apiUrl).toBe('https://api.squadlogic.io');
    expect(config.extra.eas.projectId).toBe('eas-prod-uuid');

    const lightTheme = resolveMobileTheme('system', 'light');
    expect(lightTheme.isDark).toBe(false);
    expect(lightTheme.colors.pine).toBe(SQUADLOGIC_TOKENS.light.pine);
    expect(lightTheme.touchTargets.minimum).toBeGreaterThanOrEqual(44);
    expect(lightTheme.touchTargets.glovedAction).toBeGreaterThanOrEqual(56);

    const darkTheme = resolveMobileTheme('dark', 'light');
    expect(darkTheme.isDark).toBe(true);
    expect(darkTheme.colors.bg).toBe(SQUADLOGIC_TOKENS.dark.bg);
  });
});

/**
 * Mobile system-browser OAuth PKCE & SecureStore session adapter (`FR-029`, `FR-030`).
 *
 * - Persists Cognito session tokens in OS Keychain / Keystore via `SecureTokenStorage`
 *   (`expo-secure-store`) under `squadlogic_mobile_session_v1`.
 * - Builds Cognito Hosted UI OAuth 2.0 PKCE authorize URLs for `'SignInWithApple'`
 *   and `'Google'` using `squadlogic://auth/callback` and `squadlogic://login`.
 * - Uses system-browser authentication (`ASWebAuthenticationSession` / Chrome Custom Tabs)
 *   and validates callback `state` strictly to prevent CSRF/session fixation.
 * - Executes full sign-out cleanup: unregisters push device, wipes offline SQLite
 *   caches/outbox, locks the biometric medical gate, clears SecureStore, and returns
 *   the Hosted UI logout URL.
 */

import type { OfflineStoreEngine } from '@squadlogic/shared';
import type {
  ExpoSecureStoreModule,
  ExpoWebBrowserModule,
} from '../types/expo-modules.js';
import type { BiometricMedicalGate } from './biometric-medical-gate.js';
import { loadExpoModule } from './expo-module-loader.js';
import type { MobilePushClient, PushDeviceApi } from './mobile-push-client.js';

export const MOBILE_SESSION_STORAGE_KEY = 'squadlogic_mobile_session_v1';
export const MOBILE_REDIRECT_URI = 'squadlogic://auth/callback';
export const MOBILE_LOGOUT_URI = 'squadlogic://login';

export type MobileOAuthProvider = 'SignInWithApple' | 'Google';

export interface SecureTokenStorage {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export type SystemBrowserResult =
  | { type: 'success'; url: string }
  | { type: 'cancel' | 'dismiss' | 'locked' };

export interface SystemBrowserProvider {
  openAuthSessionAsync(
    url: string,
    redirectUrl: string,
  ): Promise<SystemBrowserResult>;
}

export interface MobileAuthSession {
  accessToken: string;
  idToken: string;
  refreshToken: string;
  expiresAt: number;
  userId: string;
}

export interface MobileAuthClientConfig {
  cognitoDomain: string;
  cognitoClientId: string;
  redirectUri?: string;
  logoutUri?: string;
  scopes?: readonly string[];
  now?: () => number;
}

export interface MobileOAuthAuthorizeParams {
  codeChallenge: string;
  state: string;
}

export type MobileOAuthSignInResult =
  | {
      status: 'success';
      provider: MobileOAuthProvider;
      code: string;
      codeVerifier: string;
      state: string;
      redirectUri: string;
    }
  | {
      status: 'cancelled';
      provider: MobileOAuthProvider;
    };

export interface MobileSignOutDeps {
  apiClient?: PushDeviceApi;
  pushClient?: Pick<MobilePushClient, 'unregisterDevice'>;
  offlineStore?: Pick<OfflineStoreEngine, 'wipeAll'>;
  biometricGate?: Pick<BiometricMedicalGate, 'lock'>;
}

export interface MobileSignOutResult {
  logoutUrl: string;
  deviceUnregistered: boolean;
  offlineItemsWiped: number;
}

export type MobileAuthErrorCode =
  | 'INVALID_CALLBACK_URL'
  | 'OAUTH_ERROR'
  | 'STATE_MISMATCH'
  | 'MISSING_AUTH_CODE';

export class MobileAuthError extends Error {
  readonly code: MobileAuthErrorCode;

  constructor(code: MobileAuthErrorCode, message: string) {
    super(message);
    this.name = 'MobileAuthError';
    this.code = code;
  }
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function generateRandomBase64Url(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLength; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return toBase64Url(bytes);
}

async function computePkceCodeChallenge(codeVerifier: string): Promise<string> {
  const encoded = new TextEncoder().encode(codeVerifier);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', encoded);
  return toBase64Url(new Uint8Array(digest));
}

function normalizeCognitoOrigin(domain: string): string {
  const trimmed = domain.trim().replace(/\/+$/, '');
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

function isValidSession(candidate: unknown): candidate is MobileAuthSession {
  if (typeof candidate !== 'object' || candidate === null) {
    return false;
  }
  const record = candidate as Record<string, unknown>;
  return (
    typeof record.accessToken === 'string' &&
    record.accessToken.length > 0 &&
    typeof record.idToken === 'string' &&
    typeof record.refreshToken === 'string' &&
    typeof record.expiresAt === 'number' &&
    Number.isFinite(record.expiresAt) &&
    typeof record.userId === 'string' &&
    record.userId.length > 0
  );
}

export function createExpoSecureTokenStorage(): SecureTokenStorage {
  let cachedModule: ExpoSecureStoreModule | null = null;

  async function getModule(): Promise<ExpoSecureStoreModule> {
    if (!cachedModule) {
      cachedModule =
        await loadExpoModule<ExpoSecureStoreModule>('expo-secure-store');
    }
    return cachedModule;
  }

  return {
    async getItemAsync(key: string): Promise<string | null> {
      const mod = await getModule();
      return mod.getItemAsync(key);
    },
    async setItemAsync(key: string, value: string): Promise<void> {
      const mod = await getModule();
      await mod.setItemAsync(key, value);
    },
    async deleteItemAsync(key: string): Promise<void> {
      const mod = await getModule();
      await mod.deleteItemAsync(key);
    },
  };
}

export function createExpoSystemBrowserProvider(): SystemBrowserProvider {
  let cachedModule: ExpoWebBrowserModule | null = null;

  async function getModule(): Promise<ExpoWebBrowserModule> {
    if (!cachedModule) {
      cachedModule =
        await loadExpoModule<ExpoWebBrowserModule>('expo-web-browser');
    }
    return cachedModule;
  }

  return {
    async openAuthSessionAsync(
      url: string,
      redirectUrl: string,
    ): Promise<SystemBrowserResult> {
      const mod = await getModule();
      return mod.openAuthSessionAsync(url, redirectUrl);
    },
  };
}

export class MobileAuthClient {
  private readonly storage: SecureTokenStorage;
  private readonly browser: SystemBrowserProvider;
  private readonly cognitoOrigin: string;
  private readonly cognitoClientId: string;
  private readonly redirectUri: string;
  private readonly logoutUri: string;
  private readonly scopes: readonly string[];
  private readonly now: () => number;

  constructor(
    storage: SecureTokenStorage,
    browser: SystemBrowserProvider,
    config: MobileAuthClientConfig,
  ) {
    this.storage = storage;
    this.browser = browser;
    this.cognitoOrigin = normalizeCognitoOrigin(config.cognitoDomain);
    this.cognitoClientId = config.cognitoClientId.trim();
    this.redirectUri = config.redirectUri ?? MOBILE_REDIRECT_URI;
    this.logoutUri = config.logoutUri ?? MOBILE_LOGOUT_URI;
    this.scopes = config.scopes ?? ['openid', 'email', 'profile'];
    this.now = config.now ?? (() => Date.now());
  }

  async getSession(): Promise<MobileAuthSession | null> {
    const raw = await this.storage.getItemAsync(MOBILE_SESSION_STORAGE_KEY);
    if (!raw) {
      return null;
    }

    try {
      const parsed: unknown = JSON.parse(raw);
      if (!isValidSession(parsed)) {
        await this.clearSession();
        return null;
      }
      return parsed;
    } catch {
      await this.clearSession();
      return null;
    }
  }

  async saveSession(session: MobileAuthSession): Promise<void> {
    await this.storage.setItemAsync(
      MOBILE_SESSION_STORAGE_KEY,
      JSON.stringify(session),
    );
  }

  async clearSession(): Promise<void> {
    await this.storage.deleteItemAsync(MOBILE_SESSION_STORAGE_KEY);
  }

  async getValidAccessToken(skewMs = 30_000): Promise<string | null> {
    const session = await this.getSession();
    if (!session) {
      return null;
    }
    if (this.now() + skewMs >= session.expiresAt) {
      return null;
    }
    return session.accessToken;
  }

  buildAuthorizeUrl(
    provider: MobileOAuthProvider,
    pkce: MobileOAuthAuthorizeParams,
  ): string {
    const url = new URL('/oauth2/authorize', this.cognitoOrigin);
    url.searchParams.set('identity_provider', provider);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('client_id', this.cognitoClientId);
    url.searchParams.set('redirect_uri', this.redirectUri);
    url.searchParams.set('scope', this.scopes.join(' '));
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('code_challenge', pkce.codeChallenge);
    url.searchParams.set('state', pkce.state);
    return url.toString();
  }

  buildLogoutUrl(): string {
    const url = new URL('/logout', this.cognitoOrigin);
    url.searchParams.set('client_id', this.cognitoClientId);
    url.searchParams.set('logout_uri', this.logoutUri);
    return url.toString();
  }

  async signInWithProvider(
    provider: MobileOAuthProvider,
  ): Promise<MobileOAuthSignInResult> {
    const codeVerifier = generateRandomBase64Url(32);
    const codeChallenge = await computePkceCodeChallenge(codeVerifier);
    const state = generateRandomBase64Url(24);
    const authorizeUrl = this.buildAuthorizeUrl(provider, {
      codeChallenge,
      state,
    });

    const result = await this.browser.openAuthSessionAsync(
      authorizeUrl,
      this.redirectUri,
    );

    if (result.type !== 'success') {
      return {
        status: 'cancelled',
        provider,
      };
    }

    let callbackUrl: URL;
    try {
      callbackUrl = new URL(result.url);
    } catch {
      throw new MobileAuthError(
        'INVALID_CALLBACK_URL',
        'OAuth callback URL could not be parsed.',
      );
    }

    const oauthError = callbackUrl.searchParams.get('error');
    if (oauthError) {
      const description =
        callbackUrl.searchParams.get('error_description') ?? oauthError;
      throw new MobileAuthError('OAUTH_ERROR', description);
    }

    const returnedState = callbackUrl.searchParams.get('state');
    if (!returnedState || returnedState !== state) {
      throw new MobileAuthError(
        'STATE_MISMATCH',
        'OAuth callback state did not match the initiated auth request.',
      );
    }

    const code = callbackUrl.searchParams.get('code');
    if (!code) {
      throw new MobileAuthError(
        'MISSING_AUTH_CODE',
        'OAuth callback did not include an authorization code.',
      );
    }

    return {
      status: 'success',
      provider,
      code,
      codeVerifier,
      state,
      redirectUri: this.redirectUri,
    };
  }

  async signOut(deps: MobileSignOutDeps = {}): Promise<MobileSignOutResult> {
    let deviceUnregistered = false;
    if (deps.pushClient && deps.apiClient) {
      try {
        deviceUnregistered = await deps.pushClient.unregisterDevice(
          deps.apiClient,
        );
      } catch {
        // Sign-out must always wipe local data even if device unregistration fails offline.
      }
    }

    let offlineItemsWiped = 0;
    if (deps.offlineStore) {
      offlineItemsWiped = await deps.offlineStore.wipeAll();
    }

    deps.biometricGate?.lock();
    await this.clearSession();

    return {
      logoutUrl: this.buildLogoutUrl(),
      deviceUnregistered,
      offlineItemsWiped,
    };
  }
}

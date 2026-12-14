/**
 * Mobile Account screen controller (`FR-029`, `FR-030`, `FR-030-AC-4`,
 * Apple Guideline 5.1.1(v) In-App Account Deletion).
 *
 * - Loads and updates notification preferences (`/me/notification-preferences`)
 * - Toggles push device registration via `MobilePushClient`
 * - Manages appearance preference (`light` | `dark` | `system`) via `resolveMobileTheme`
 * - Exposes unauthenticated legal links (`/privacy`, `/terms`)
 * - Implements permanent in-app account deletion (`DELETE /me/account`) requiring exact
 *   `'DELETE'` confirmation, best-effort push device unregistration, full local offline
 *   wipe (`offlineStore.wipeAll()`), and SecureStore token cleanup — while preserving
 *   session/tokens if the backend rejects with `409` (last OrgAdmin protection).
 */

import {
  ApiClientError,
  type DeleteAccountResult,
  type DevicePlatform,
  type DeviceToken,
  type NotificationPreferences,
  type OfflineStoreEngine,
  type ResolvedColorScheme,
  type SquadLogicApiClient,
  type ThemePreference,
  type UpdateNotificationPreferencesInput,
} from '@squadlogic/shared';
import type { BiometricMedicalGate } from '../adapters/biometric-medical-gate.js';
import type {
  MobileAuthClient,
  MobileSignOutResult,
} from '../adapters/mobile-auth-client.js';
import type { MobilePushClient } from '../adapters/mobile-push-client.js';
import { resolveMobileTheme, type MobileTheme } from '../theme/theme.js';
import { MOBILE_LEGAL_LINKS, type MobileLegalLinks } from './auth-screen.js';

export const ACCOUNT_DELETION_CONFIRMATION = 'DELETE' as const;

export type AccountDeletionErrorCode =
  | 'CONFIRMATION_REQUIRED'
  | 'LAST_ORG_ADMIN'
  | 'DELETION_FAILED';

export class AccountDeletionError extends Error {
  readonly code: AccountDeletionErrorCode;
  readonly status: number;

  constructor(code: AccountDeletionErrorCode, status: number, message: string) {
    super(message);
    this.name = 'AccountDeletionError';
    this.code = code;
    this.status = status;
  }
}

export type AccountScreenApiClient = Pick<
  SquadLogicApiClient,
  | 'getNotificationPreferences'
  | 'updateNotificationPreferences'
  | 'registerDevice'
  | 'deleteDevice'
  | 'deleteOwnAccount'
>;

export interface AccountScreenControllerDeps {
  apiClient: AccountScreenApiClient;
  mobileAuthClient: Pick<MobileAuthClient, 'clearSession' | 'signOut'>;
  mobilePushClient: Pick<
    MobilePushClient,
    'registerDevice' | 'unregisterDevice' | 'getRegisteredDeviceId'
  >;
  offlineStore: Pick<OfflineStoreEngine, 'wipeAll'>;
  biometricGate?: Pick<BiometricMedicalGate, 'lock'>;
  initialThemePreference?: ThemePreference;
  systemScheme?: ResolvedColorScheme;
}

export interface PushToggleResult {
  readonly enabled: boolean;
  readonly device: DeviceToken | null;
  readonly unregistered: boolean;
}

export interface AccountDeleteOutcome extends DeleteAccountResult {
  readonly deviceUnregistered: boolean;
  readonly offlineItemsWiped: number;
}

export class AccountScreenController {
  readonly legalLinks: MobileLegalLinks = MOBILE_LEGAL_LINKS;

  private readonly apiClient: AccountScreenApiClient;
  private readonly mobileAuthClient: AccountScreenControllerDeps['mobileAuthClient'];
  private readonly mobilePushClient: AccountScreenControllerDeps['mobilePushClient'];
  private readonly offlineStore: AccountScreenControllerDeps['offlineStore'];
  private readonly biometricGate?: AccountScreenControllerDeps['biometricGate'];

  private themePreference: ThemePreference;
  private systemScheme: ResolvedColorScheme;

  constructor(deps: AccountScreenControllerDeps) {
    this.apiClient = deps.apiClient;
    this.mobileAuthClient = deps.mobileAuthClient;
    this.mobilePushClient = deps.mobilePushClient;
    this.offlineStore = deps.offlineStore;
    this.biometricGate = deps.biometricGate;
    this.themePreference = deps.initialThemePreference ?? 'system';
    this.systemScheme = deps.systemScheme ?? 'light';
  }

  getLegalLinks(): MobileLegalLinks {
    return this.legalLinks;
  }

  getThemePreference(): ThemePreference {
    return this.themePreference;
  }

  getResolvedTheme(): MobileTheme {
    return resolveMobileTheme(this.themePreference, this.systemScheme);
  }

  setThemePreference(
    preference: ThemePreference,
    systemScheme?: ResolvedColorScheme,
  ): MobileTheme {
    this.themePreference = preference;
    if (systemScheme) {
      this.systemScheme = systemScheme;
    }
    return this.getResolvedTheme();
  }

  loadNotificationPreferences(): Promise<NotificationPreferences> {
    return this.apiClient.getNotificationPreferences();
  }

  updateNotificationPreferences(
    patch: UpdateNotificationPreferencesInput,
  ): Promise<NotificationPreferences> {
    return this.apiClient.updateNotificationPreferences(patch);
  }

  async getPushRegistrationStatus(): Promise<{
    registered: boolean;
    deviceId: string | null;
  }> {
    const deviceId = await this.mobilePushClient.getRegisteredDeviceId();
    return {
      registered: deviceId !== null,
      deviceId,
    };
  }

  async setPushRegistrationEnabled(
    enabled: boolean,
    platform: DevicePlatform,
    deviceName?: string,
  ): Promise<PushToggleResult> {
    if (enabled) {
      const device = await this.mobilePushClient.registerDevice(
        this.apiClient,
        platform,
        deviceName,
      );
      return {
        enabled: device !== null,
        device,
        unregistered: false,
      };
    }

    const unregistered = await this.mobilePushClient.unregisterDevice(
      this.apiClient,
    );
    return {
      enabled: false,
      device: null,
      unregistered,
    };
  }

  signOut(): Promise<MobileSignOutResult> {
    return this.mobileAuthClient.signOut({
      apiClient: this.apiClient,
      pushClient: this.mobilePushClient,
      offlineStore: this.offlineStore,
      biometricGate: this.biometricGate,
    });
  }

  async deleteMyAccount(
    confirmationText: string,
  ): Promise<AccountDeleteOutcome> {
    if (confirmationText !== ACCOUNT_DELETION_CONFIRMATION) {
      throw new AccountDeletionError(
        'CONFIRMATION_REQUIRED',
        400,
        `You must type "${ACCOUNT_DELETION_CONFIRMATION}" to permanently delete your SquadLogic account.`,
      );
    }

    let result: DeleteAccountResult;
    try {
      result = await this.apiClient.deleteOwnAccount();
    } catch (error: unknown) {
      if (error instanceof ApiClientError && error.status === 409) {
        // Last OrgAdmin protection: surface clear error WITHOUT wiping local data or logging out.
        throw new AccountDeletionError(
          'LAST_ORG_ADMIN',
          409,
          error.message ||
            'Cannot delete the last OrgAdmin for an organization. Promote another OrgAdmin first.',
        );
      }
      if (error instanceof ApiClientError) {
        throw new AccountDeletionError(
          'DELETION_FAILED',
          error.status,
          error.message,
        );
      }
      throw error;
    }

    let deviceUnregistered = false;
    try {
      deviceUnregistered = await this.mobilePushClient.unregisterDevice(
        this.apiClient,
      );
    } catch {
      // Best-effort: device tokens are also cascade-deleted server-side on account removal.
    }

    const offlineItemsWiped = await this.offlineStore.wipeAll();
    this.biometricGate?.lock();
    await this.mobileAuthClient.clearSession();

    return {
      deleted: result.deleted,
      deviceUnregistered,
      offlineItemsWiped,
    };
  }
}

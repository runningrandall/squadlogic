/**
 * Expo Push Notifications hexagonal adapter (`FR-030`, `FR-030-AC-4`).
 *
 * - Requests OS notification permission and acquires the Expo Push Token
 * - Registers the device with `POST /me/devices` (`SquadLogicApiClient.registerDevice`)
 * - Unregisters the device on sign-out via `DELETE /me/devices/:deviceId` (`deleteDevice`)
 * - Routes notification taps safely through `@squadlogic/shared`'s `parsePushDeepLink`
 */

import {
  parsePushDeepLink,
  type DevicePlatform,
  type DeviceToken,
  type KeyValueStorageAdapter,
  type MobileDeepLinkTarget,
  type RegisterDeviceInput,
} from '@squadlogic/shared';
import type { ExpoNotificationsModule } from '../types/expo-modules.js';
import { loadExpoModule } from './expo-module-loader.js';

export const PUSH_DEVICE_ID_STORAGE_KEY = 'squadlogic:mobile:push-device-id:v1';

export type NotificationPermissionStatus = 'granted' | 'denied' | 'undetermined';

export interface NotificationSubscription {
  remove(): void;
}

export interface ExpoNotificationResponseShape {
  notification?: {
    request?: {
      content?: {
        data?: Record<string, unknown>;
      };
    };
  };
  data?: Record<string, unknown>;
}

export type NotificationTapPayload =
  | ExpoNotificationResponseShape
  | Record<string, unknown>
  | string
  | null
  | undefined;

export interface PushNotificationProvider {
  getPermissionsAsync(): Promise<{ status: NotificationPermissionStatus }>;
  requestPermissionsAsync(): Promise<{ status: NotificationPermissionStatus }>;
  getExpoPushTokenAsync(options?: { projectId?: string }): Promise<{ data: string }>;
  addNotificationResponseListener(
    listener: (response: NotificationTapPayload) => void,
  ): NotificationSubscription;
}

export interface PushDeviceApi {
  registerDevice(dto: RegisterDeviceInput): Promise<DeviceToken>;
  deleteDevice(deviceId: string): Promise<void>;
}

export interface MobilePushClientOptions {
  projectId?: string;
  storageKey?: string;
  generateDeviceId?: () => string;
}

function defaultGenerateDeviceId(): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return `mobile-${globalThis.crypto.randomUUID()}`;
  }
  return `mobile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function sanitizeDeviceIdSegment(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function extractRawDeepLinkPayload(
  payload: NotificationTapPayload,
): Record<string, unknown> | string | null | undefined {
  if (payload === null || payload === undefined || typeof payload === 'string') {
    return payload;
  }

  if (typeof payload === 'object') {
    const maybeExpo = payload as ExpoNotificationResponseShape;
    const nestedData = maybeExpo.notification?.request?.content?.data;
    if (nestedData && typeof nestedData === 'object') {
      return nestedData;
    }
    if (maybeExpo.data && typeof maybeExpo.data === 'object') {
      return maybeExpo.data;
    }
    return payload as Record<string, unknown>;
  }

  return undefined;
}

function isNotFoundError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const status = (error as { status?: unknown }).status;
  return status === 404;
}

export function createExpoPushNotificationProvider(): PushNotificationProvider {
  let cachedModule: ExpoNotificationsModule | null = null;

  async function getModule(): Promise<ExpoNotificationsModule> {
    if (!cachedModule) {
      cachedModule =
        await loadExpoModule<ExpoNotificationsModule>('expo-notifications');
    }
    return cachedModule;
  }

  return {
    async getPermissionsAsync() {
      const mod = await getModule();
      return mod.getPermissionsAsync();
    },
    async requestPermissionsAsync() {
      const mod = await getModule();
      return mod.requestPermissionsAsync();
    },
    async getExpoPushTokenAsync(options?: { projectId?: string }) {
      const mod = await getModule();
      return mod.getExpoPushTokenAsync(options);
    },
    addNotificationResponseListener(
      listener: (response: NotificationTapPayload) => void,
    ): NotificationSubscription {
      let innerSubscription: NotificationSubscription | null = null;
      let removed = false;

      void getModule().then((mod) => {
        if (removed) {
          return;
        }
        innerSubscription = mod.addNotificationResponseReceivedListener(
          (response) => listener(response),
        );
      });

      return {
        remove(): void {
          removed = true;
          innerSubscription?.remove();
          innerSubscription = null;
        },
      };
    },
  };
}

export class MobilePushClient {
  private readonly provider: PushNotificationProvider;
  private readonly storage: KeyValueStorageAdapter;
  private readonly projectId?: string;
  private readonly storageKey: string;
  private readonly generateDeviceId: () => string;

  constructor(
    provider: PushNotificationProvider,
    storage: KeyValueStorageAdapter,
    options: MobilePushClientOptions = {},
  ) {
    this.provider = provider;
    this.storage = storage;
    this.projectId = options.projectId;
    this.storageKey = options.storageKey ?? PUSH_DEVICE_ID_STORAGE_KEY;
    this.generateDeviceId = options.generateDeviceId ?? defaultGenerateDeviceId;
  }

  async getRegisteredDeviceId(): Promise<string | null> {
    const stored = await this.storage.getItem(this.storageKey);
    return stored && stored.trim().length > 0 ? stored.trim() : null;
  }

  async registerDevice(
    apiClient: PushDeviceApi,
    platform: DevicePlatform,
    deviceName?: string,
  ): Promise<DeviceToken | null> {
    let permission = await this.provider.getPermissionsAsync();
    if (permission.status !== 'granted') {
      permission = await this.provider.requestPermissionsAsync();
    }
    if (permission.status !== 'granted') {
      return null;
    }

    const tokenResult = await this.provider.getExpoPushTokenAsync(
      this.projectId ? { projectId: this.projectId } : undefined,
    );
    const pushToken = tokenResult.data.trim();
    if (!pushToken) {
      return null;
    }

    let deviceId = await this.getRegisteredDeviceId();
    if (!deviceId) {
      const generated = this.generateDeviceId();
      const namePrefix = deviceName ? sanitizeDeviceIdSegment(deviceName) : '';
      deviceId = namePrefix ? `${platform}-${namePrefix}-${generated}` : generated;
    }

    const registered = await apiClient.registerDevice({
      deviceId,
      platform,
      provider: 'expo',
      pushToken,
    });

    await this.storage.setItem(this.storageKey, registered.deviceId);
    return registered;
  }

  async unregisterDevice(apiClient: PushDeviceApi): Promise<boolean> {
    const deviceId = await this.getRegisteredDeviceId();
    if (!deviceId) {
      return false;
    }

    try {
      await apiClient.deleteDevice(deviceId);
    } catch (error: unknown) {
      if (!isNotFoundError(error)) {
        throw error;
      }
    } finally {
      await this.storage.removeItem(this.storageKey);
    }

    return true;
  }

  resolveNotificationTap(
    payload: NotificationTapPayload,
    onNavigate?: (target: MobileDeepLinkTarget) => void,
  ): MobileDeepLinkTarget {
    const extracted = extractRawDeepLinkPayload(payload);
    const target = parsePushDeepLink(extracted);
    onNavigate?.(target);
    return target;
  }

  subscribeToNotificationTaps(
    onNavigate: (target: MobileDeepLinkTarget) => void,
  ): NotificationSubscription {
    return this.provider.addNotificationResponseListener((response) => {
      this.resolveNotificationTap(response, onNavigate);
    });
  }
}

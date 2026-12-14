import type {
  DevicePlatform,
  DeviceToken,
  NotificationPreferences,
  PushProvider,
  UpdateNotificationPreferencesDto,
} from '../domain/push-notification.js';

export interface UpsertDeviceTokenInput {
  organizationId: string;
  userId: string;
  deviceId: string;
  platform: DevicePlatform;
  provider: PushProvider;
  pushToken: string;
  enabled?: boolean;
}

export interface DeviceTokenRepository {
  upsertDevice(input: UpsertDeviceTokenInput): Promise<DeviceToken>;
  listUserDevices(organizationId: string, userId: string): Promise<DeviceToken[]>;
  deleteDevice(organizationId: string, userId: string, deviceId: string): Promise<void>;
  disableDevice(
    organizationId: string,
    userId: string,
    deviceId: string,
    reason: string,
  ): Promise<DeviceToken | null>;
  getPreferences(
    organizationId: string,
    userId: string,
  ): Promise<NotificationPreferences>;
  upsertPreferences(
    organizationId: string,
    userId: string,
    prefs: UpdateNotificationPreferencesDto,
  ): Promise<NotificationPreferences>;
}

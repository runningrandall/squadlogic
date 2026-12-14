import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type DeviceToken,
  type NotificationPreferences,
  type UpdateNotificationPreferencesDto,
} from '../domain/push-notification.js';
import { DeviceTokenEntity } from '../entities/device-token.js';
import { NotificationPreferenceEntity } from '../entities/notification-preference.js';
import type {
  DeviceTokenRepository,
  UpsertDeviceTokenInput,
} from '../ports/device-token-repository.js';

export class DeviceTokenDynamoRepository implements DeviceTokenRepository {
  async upsertDevice(input: UpsertDeviceTokenInput): Promise<DeviceToken> {
    const result = await DeviceTokenEntity.put({
      organizationId: input.organizationId,
      userId: input.userId,
      deviceId: input.deviceId,
      platform: input.platform,
      provider: input.provider,
      pushToken: input.pushToken,
      enabled: input.enabled ?? true,
    }).go();

    return result.data as unknown as DeviceToken;
  }

  async listUserDevices(
    organizationId: string,
    userId: string,
  ): Promise<DeviceToken[]> {
    const result = await DeviceTokenEntity.query
      .primary({ organizationId, userId })
      .go({ pages: 'all' });

    return result.data as unknown as DeviceToken[];
  }

  async deleteDevice(
    organizationId: string,
    userId: string,
    deviceId: string,
  ): Promise<void> {
    await DeviceTokenEntity.delete({
      organizationId,
      userId,
      deviceId,
    }).go();
  }

  async disableDevice(
    organizationId: string,
    userId: string,
    deviceId: string,
    reason: string,
  ): Promise<DeviceToken | null> {
    const existing = await DeviceTokenEntity.get({
      organizationId,
      userId,
      deviceId,
    }).go();
    if (!existing.data) {
      return null;
    }

    const result = await DeviceTokenEntity.patch({
      organizationId,
      userId,
      deviceId,
    })
      .set({
        enabled: false,
        disabledReason: reason,
      })
      .go({ response: 'all_new' });

    return (result.data as unknown as DeviceToken) ?? null;
  }

  async getPreferences(
    organizationId: string,
    userId: string,
  ): Promise<NotificationPreferences> {
    const result = await NotificationPreferenceEntity.get({
      organizationId,
      userId,
    }).go();

    if (!result.data) {
      return { ...DEFAULT_NOTIFICATION_PREFERENCES };
    }

    const data = result.data as unknown as NotificationPreferences;
    return {
      weatherAlerts: data.weatherAlerts,
      practiceChanges: data.practiceChanges,
      urgentAnnouncements: data.urgentAnnouncements,
      chatMessages: data.chatMessages,
      ...(data.updatedAt ? { updatedAt: data.updatedAt } : {}),
    };
  }

  async upsertPreferences(
    organizationId: string,
    userId: string,
    prefs: UpdateNotificationPreferencesDto,
  ): Promise<NotificationPreferences> {
    const current = await this.getPreferences(organizationId, userId);

    const next = {
      weatherAlerts: prefs.weatherAlerts ?? current.weatherAlerts,
      practiceChanges: prefs.practiceChanges ?? current.practiceChanges,
      urgentAnnouncements: prefs.urgentAnnouncements ?? current.urgentAnnouncements,
      chatMessages: prefs.chatMessages ?? current.chatMessages,
    };

    const result = await NotificationPreferenceEntity.put({
      organizationId,
      userId,
      ...next,
    }).go();

    const saved = result.data as unknown as NotificationPreferences;
    return {
      weatherAlerts: saved.weatherAlerts,
      practiceChanges: saved.practiceChanges,
      urgentAnnouncements: saved.urgentAnnouncements,
      chatMessages: saved.chatMessages,
      ...(saved.updatedAt ? { updatedAt: saved.updatedAt } : {}),
    };
  }
}

import { z } from 'zod';

export const DEVICE_PLATFORMS = ['ios', 'android', 'web'] as const;
export type DevicePlatform = (typeof DEVICE_PLATFORMS)[number];

export const PUSH_PROVIDERS = ['expo', 'apns', 'fcm'] as const;
export type PushProvider = (typeof PUSH_PROVIDERS)[number];

export const NOTIFICATION_CATEGORIES = [
  'weatherAlerts',
  'practiceChanges',
  'urgentAnnouncements',
  'chatMessages',
] as const;
export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

export interface NotificationPreferences {
  weatherAlerts: boolean;
  practiceChanges: boolean;
  urgentAnnouncements: boolean;
  chatMessages: boolean;
  updatedAt?: string;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: Readonly<
  Omit<NotificationPreferences, 'updatedAt'>
> = {
  weatherAlerts: true,
  practiceChanges: true,
  urgentAnnouncements: true,
  chatMessages: true,
};

export interface DeviceToken {
  organizationId: string;
  userId: string;
  deviceId: string;
  platform: DevicePlatform;
  provider: PushProvider;
  pushToken: string;
  enabled: boolean;
  disabledReason?: string;
  createdAt: string;
  updatedAt: string;
}

export const RegisterDeviceSchema = z.object({
  deviceId: z.string().trim().min(1).max(128),
  platform: z.enum(DEVICE_PLATFORMS),
  provider: z.enum(PUSH_PROVIDERS),
  pushToken: z.string().trim().min(1).max(512),
});
export type RegisterDeviceDto = z.infer<typeof RegisterDeviceSchema>;

export const UpdateNotificationPreferencesSchema = z
  .object({
    weatherAlerts: z.boolean().optional(),
    practiceChanges: z.boolean().optional(),
    urgentAnnouncements: z.boolean().optional(),
    chatMessages: z.boolean().optional(),
  })
  .refine(
    (value) =>
      value.weatherAlerts !== undefined ||
      value.practiceChanges !== undefined ||
      value.urgentAnnouncements !== undefined ||
      value.chatMessages !== undefined,
    { message: 'At least one notification preference must be provided' },
  );
export type UpdateNotificationPreferencesDto = z.infer<
  typeof UpdateNotificationPreferencesSchema
>;

export interface TeamPushDispatchEvent {
  organizationId: string;
  teamId: string;
  category: NotificationCategory;
  title: string;
  body: string;
  route: string;
  authorUserId?: string;
  channelId?: string;
  messageId?: string;
  participantUserIds?: string[];
}

export interface PushDispatchResult {
  targetedUsers: number;
  sentCount: number;
  disabledCount: number;
}

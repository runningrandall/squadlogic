import type {
  DeviceToken,
  NotificationPreferences,
  PushDispatchResult,
  RegisterDeviceDto,
  TeamPushDispatchEvent,
  UpdateNotificationPreferencesDto,
} from '../domain/push-notification.js';
import type { DeviceTokenRepository } from '../ports/device-token-repository.js';
import type { PushDispatchPort, PushMessage } from '../ports/push-dispatch-port.js';
import type { UserTeamAccessRepository } from '../ports/user-team-access-repository.js';

export type MuteBlockChecker = (
  organizationId: string,
  userId: string,
  channelId?: string,
  authorUserId?: string,
) => Promise<{ muted: boolean; blocked: boolean }>;

interface PlannedDelivery {
  userId: string;
  deviceId: string;
  message: PushMessage;
}

export class PushNotificationService {
  constructor(
    private readonly deviceRepo: DeviceTokenRepository,
    private readonly userTeamAccessRepo: Pick<UserTeamAccessRepository, 'listByTeam'>,
    private readonly pushDispatchPort: PushDispatchPort,
    private readonly muteBlockChecker?: MuteBlockChecker,
  ) {}

  async registerDevice(
    organizationId: string,
    userId: string,
    dto: RegisterDeviceDto,
  ): Promise<DeviceToken> {
    return this.deviceRepo.upsertDevice({
      organizationId,
      userId,
      deviceId: dto.deviceId,
      platform: dto.platform,
      provider: dto.provider,
      pushToken: dto.pushToken,
      enabled: true,
    });
  }

  async listDevices(organizationId: string, userId: string): Promise<DeviceToken[]> {
    return this.deviceRepo.listUserDevices(organizationId, userId);
  }

  async deleteDevice(
    organizationId: string,
    userId: string,
    deviceId: string,
  ): Promise<void> {
    await this.deviceRepo.deleteDevice(organizationId, userId, deviceId);
  }

  async getPreferences(
    organizationId: string,
    userId: string,
  ): Promise<NotificationPreferences> {
    return this.deviceRepo.getPreferences(organizationId, userId);
  }

  async updatePreferences(
    organizationId: string,
    userId: string,
    dto: UpdateNotificationPreferencesDto,
  ): Promise<NotificationPreferences> {
    return this.deviceRepo.upsertPreferences(organizationId, userId, dto);
  }

  async dispatchTeamEvent(
    event: TeamPushDispatchEvent,
  ): Promise<PushDispatchResult> {
    const candidateUserIds = await this.resolveCandidateUserIds(event);
    const deliveries: PlannedDelivery[] = [];
    let targetedUsers = 0;

    for (const userId of candidateUserIds) {
      if (event.authorUserId && userId === event.authorUserId) {
        continue;
      }

      if (this.muteBlockChecker) {
        const { muted, blocked } = await this.muteBlockChecker(
          event.organizationId,
          userId,
          event.channelId,
          event.authorUserId,
        );
        if (muted || blocked) {
          continue;
        }
      }

      const prefs = await this.deviceRepo.getPreferences(event.organizationId, userId);
      if (!prefs[event.category]) {
        continue;
      }

      const devices = await this.deviceRepo.listUserDevices(event.organizationId, userId);
      const enabledDevices = devices.filter((device) => device.enabled);
      if (enabledDevices.length === 0) {
        continue;
      }

      targetedUsers += 1;
      for (const device of enabledDevices) {
        deliveries.push({
          userId,
          deviceId: device.deviceId,
          message: {
            to: device.pushToken,
            title: event.title,
            body: event.body,
            sound: 'default',
            data: {
              teamId: event.teamId,
              route: event.route,
              ...(event.channelId ? { channelId: event.channelId } : {}),
              ...(event.messageId ? { messageId: event.messageId } : {}),
            },
          },
        });
      }
    }

    if (deliveries.length === 0) {
      return { targetedUsers: 0, sentCount: 0, disabledCount: 0 };
    }

    const tickets = await this.pushDispatchPort.sendBatch(
      deliveries.map((delivery) => delivery.message),
    );

    let sentCount = 0;
    let disabledCount = 0;

    for (let i = 0; i < tickets.length; i++) {
      const ticket = tickets[i];
      if (ticket.ok) {
        sentCount += 1;
      } else if (ticket.errorCode === 'DeviceNotRegistered') {
        const delivery = deliveries[i];
        if (delivery) {
          await this.deviceRepo.disableDevice(
            event.organizationId,
            delivery.userId,
            delivery.deviceId,
            'DeviceNotRegistered',
          );
          disabledCount += 1;
        }
      }
    }

    return { targetedUsers, sentCount, disabledCount };
  }

  private async resolveCandidateUserIds(
    event: TeamPushDispatchEvent,
  ): Promise<string[]> {
    if (event.participantUserIds && event.participantUserIds.length > 0) {
      return [
        ...new Set(
          event.participantUserIds
            .map((id) => id.trim())
            .filter((id) => id.length > 0),
        ),
      ];
    }

    const memberships = await this.userTeamAccessRepo.listByTeam(
      event.organizationId,
      event.teamId,
    );
    return [
      ...new Set(
        memberships
          .filter((membership) => membership.status === 'active')
          .map((membership) => membership.userId),
      ),
    ];
  }
}

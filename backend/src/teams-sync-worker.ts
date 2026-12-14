import type { SQSBatchResponse, SQSEvent, SQSRecord } from 'aws-lambda';
import { AthleteDynamoRepository } from './adapters/athlete-dynamo-repository.js';
import { CoachDynamoRepository } from './adapters/coach-dynamo-repository.js';
import { DeviceTokenDynamoRepository } from './adapters/device-token-dynamo-repository.js';
import { ExpoPushAdapter } from './adapters/expo-push-adapter.js';
import { GroupDynamoRepository } from './adapters/group-dynamo-repository.js';
import { GroupMemberDynamoRepository } from './adapters/group-member-dynamo-repository.js';
import { MsTeamsGraphAdapter } from './adapters/ms-teams-graph-adapter.js';
import { SecretsManagerOrgSecretsAdapter } from './adapters/secrets-manager-org-secrets-adapter.js';
import { SesEmailAdapter } from './adapters/ses-email-adapter.js';
import { SlackGatewayAdapter } from './adapters/slack-gateway-adapter.js';
import { TeamMemberDynamoRepository } from './adapters/team-member-dynamo-repository.js';
import { TeamsSyncLogDynamoRepository } from './adapters/teams-sync-log-dynamo-repository.js';
import { UserTeamAccessDynamoRepository } from './adapters/user-team-access-dynamo-repository.js';
import { IntegrationsHubService } from './application/integrations-hub-service.js';
import { PushNotificationService } from './application/push-notification-service.js';
import { TeamsSyncService } from './application/teams-sync-service.js';
import {
  INTEGRATION_CHANNELS,
  type DispatchAnnouncementDto,
  type IntegrationChannel,
} from './domain/integrations.js';
import type {
  NotificationCategory,
  TeamPushDispatchEvent,
} from './domain/push-notification.js';
import { ValidationError } from './lib/errors.js';
import { logger } from './lib/logger.js';

interface EventBridgeEnvelope {
  'detail-type'?: string;
  detail?: Record<string, unknown>;
}

const MULTI_CHANNEL_ANNOUNCEMENT_EVENTS = new Set([
  'WeatherAlertIssued',
  'PracticeWeatherChanged',
  'PracticeCancelled',
  'UrgentAnnouncement',
]);

const PUSH_DISPATCH_EVENT_CATEGORIES: Record<string, NotificationCategory> = {
  WeatherAlertIssued: 'weatherAlerts',
  PracticeWeatherChanged: 'weatherAlerts',
  PracticeCancelled: 'practiceChanges',
  UrgentAnnouncement: 'urgentAnnouncements',
  ChatMessagePosted: 'chatMessages',
};

function resolveChannel(raw: unknown): IntegrationChannel {
  if (typeof raw === 'string' && INTEGRATION_CHANNELS.includes(raw as IntegrationChannel)) {
    return raw as IntegrationChannel;
  }
  return 'announcements';
}

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseFacts(raw: unknown): Array<{ title: string; value: string }> {
  if (!Array.isArray(raw)) return [];
  const facts: Array<{ title: string; value: string }> = [];
  for (const entry of raw) {
    if (entry && typeof entry === 'object') {
      const title = nonEmptyString((entry as Record<string, unknown>).title);
      const value = nonEmptyString((entry as Record<string, unknown>).value);
      if (title && value) {
        facts.push({ title, value });
      }
    }
  }
  return facts;
}

export function buildAnnouncementDto(
  detailType: string,
  detail: Record<string, unknown>,
): DispatchAnnouncementDto {
  const channel = resolveChannel(detail.channel);
  const urgentEmail = detail.urgentEmail !== undefined ? Boolean(detail.urgentEmail) : true;
  const brandColor = nonEmptyString(detail.brandColor);
  const explicitFacts = parseFacts(detail.facts);

  if (detailType === 'WeatherAlertIssued') {
    const status = (nonEmptyString(detail.weatherStatus) ?? 'alert').toUpperCase();
    const note = nonEmptyString(detail.weatherNote) ?? 'Check team schedule for updates.';
    const rawTitle = nonEmptyString(detail.title) ?? 'Practice';
    const message = nonEmptyString(detail.message) ?? `${status} — ${note}`;
    return {
      channel,
      title: `Weather Alert: ${rawTitle}`,
      message,
      urgentEmail,
      brandColor,
      facts: explicitFacts.length > 0 ? explicitFacts : [{ title: 'Status', value: status }],
    };
  }

  const defaultTitle =
    detailType === 'PracticeCancelled'
      ? 'Practice Cancelled'
      : detailType === 'PracticeWeatherChanged'
        ? 'Practice Weather Update'
        : 'Urgent Team Announcement';
  const title = nonEmptyString(detail.title) ?? defaultTitle;
  const message =
    nonEmptyString(detail.message) ??
    nonEmptyString(detail.weatherNote) ??
    defaultTitle;

  return {
    channel,
    title,
    message,
    urgentEmail,
    brandColor,
    facts: explicitFacts,
  };
}

export function buildPushDispatchEvent(
  detailType: string,
  detail: Record<string, unknown>,
): TeamPushDispatchEvent | null {
  const category = PUSH_DISPATCH_EVENT_CATEGORIES[detailType];
  if (!category) {
    return null;
  }

  const organizationId = nonEmptyString(detail.organizationId);
  const teamId = nonEmptyString(detail.teamId);
  if (!organizationId || !teamId) {
    return null;
  }

  if (detailType === 'ChatMessagePosted') {
    const channelId = nonEmptyString(detail.channelId);
    const messageId = nonEmptyString(detail.messageId);
    const authorUserId = nonEmptyString(detail.authorUserId);
    const channelName = nonEmptyString(detail.channelName);
    const authorName = nonEmptyString(detail.authorName);
    const title =
      nonEmptyString(detail.title) ??
      (authorName && channelName
        ? `${authorName} in #${channelName}`
        : channelName
          ? `New message in #${channelName}`
          : authorName ?? 'New Team Chat Message');
    const body =
      nonEmptyString(detail.body) ??
      nonEmptyString(detail.preview) ??
      nonEmptyString(detail.message) ??
      'You have a new message.';
    const route =
      nonEmptyString(detail.route) ??
      (channelId ? `/teams/${teamId}/chat?channelId=${channelId}` : `/teams/${teamId}/chat`);
    const participantUserIds = Array.isArray(detail.participantUserIds)
      ? detail.participantUserIds
          .filter((entry): entry is string => typeof entry === 'string')
          .map((entry) => entry.trim())
          .filter((entry) => entry.length > 0)
      : undefined;

    return {
      organizationId,
      teamId,
      category,
      title,
      body,
      route,
      ...(authorUserId ? { authorUserId } : {}),
      ...(channelId ? { channelId } : {}),
      ...(messageId ? { messageId } : {}),
      ...(participantUserIds && participantUserIds.length > 0
        ? { participantUserIds }
        : {}),
    };
  }

  const announcement = buildAnnouncementDto(detailType, detail);
  const defaultRoute =
    detailType === 'UrgentAnnouncement'
      ? `/teams/${teamId}/announcements`
      : `/teams/${teamId}/practices`;
  const authorUserId = nonEmptyString(detail.authorUserId);

  return {
    organizationId,
    teamId,
    category,
    title: announcement.title,
    body: announcement.message,
    route: nonEmptyString(detail.route) ?? defaultRoute,
    ...(authorUserId ? { authorUserId } : {}),
  };
}

export function createDefaultPushNotificationService(): PushNotificationService {
  return new PushNotificationService(
    new DeviceTokenDynamoRepository(),
    new UserTeamAccessDynamoRepository(),
    new ExpoPushAdapter(),
  );
}

export function createDefaultTeamsSyncService(): TeamsSyncService {
  return new TeamsSyncService(
    new SecretsManagerOrgSecretsAdapter(),
    new MsTeamsGraphAdapter(),
    new TeamsSyncLogDynamoRepository(),
    new AthleteDynamoRepository(),
    new GroupDynamoRepository(),
    new GroupMemberDynamoRepository(),
    new TeamMemberDynamoRepository(),
  );
}

export function createDefaultIntegrationsHubService(): IntegrationsHubService {
  return new IntegrationsHubService(
    new SecretsManagerOrgSecretsAdapter(),
    new MsTeamsGraphAdapter(),
    new SlackGatewayAdapter(),
    new SesEmailAdapter(),
    new TeamsSyncLogDynamoRepository(),
    new TeamMemberDynamoRepository(),
    new AthleteDynamoRepository(),
    new CoachDynamoRepository(),
    new GroupDynamoRepository(),
    new GroupMemberDynamoRepository(),
  );
}

async function dispatchPushSafely(
  pushService: Pick<PushNotificationService, 'dispatchTeamEvent'>,
  detailType: string,
  detail: Record<string, unknown>,
): Promise<void> {
  const pushEvent = buildPushDispatchEvent(detailType, detail);
  if (!pushEvent) {
    return;
  }

  try {
    await pushService.dispatchTeamEvent(pushEvent);
  } catch (error) {
    logger.error('Failed to dispatch push notification for event', {
      detailType,
      organizationId: pushEvent.organizationId,
      teamId: pushEvent.teamId,
      error,
    });
  }
}

export async function processSqsRecords(
  records: SQSRecord[],
  service: Pick<TeamsSyncService, 'handleDomainEvent'>,
  integrationsHub?: Pick<IntegrationsHubService, 'dispatchAnnouncement'>,
  pushService?: Pick<PushNotificationService, 'dispatchTeamEvent'>,
): Promise<SQSBatchResponse> {
  const batchItemFailures: { itemIdentifier: string }[] = [];

  for (const record of records) {
    try {
      const payload = JSON.parse(record.body) as EventBridgeEnvelope;
      const detailType = payload['detail-type'];
      const detail = payload.detail;

      if (!detailType || !detail || typeof detail !== 'object') {
        continue;
      }

      if (detailType === 'ChatMessagePosted') {
        if (pushService) {
          await dispatchPushSafely(pushService, detailType, detail);
        }
        continue;
      }

      if (integrationsHub && MULTI_CHANNEL_ANNOUNCEMENT_EVENTS.has(detailType)) {
        const organizationId = nonEmptyString(detail.organizationId);
        const teamId = nonEmptyString(detail.teamId);
        if (!organizationId || !teamId) {
          continue;
        }
        try {
          await integrationsHub.dispatchAnnouncement(
            organizationId,
            teamId,
            buildAnnouncementDto(detailType, detail),
          );
        } catch (err) {
          if (err instanceof ValidationError) {
            logger.info('Skipping async multi-channel dispatch with no configured channels', {
              detailType,
              organizationId,
              teamId,
              reason: err.message,
            });
          } else {
            throw err;
          }
        }
        if (pushService) {
          await dispatchPushSafely(pushService, detailType, detail);
        }
        continue;
      }

      await service.handleDomainEvent(detailType, detail);
      if (pushService && PUSH_DISPATCH_EVENT_CATEGORIES[detailType]) {
        await dispatchPushSafely(pushService, detailType, detail);
      }
    } catch (error) {
      logger.error('Failed to process Teams sync SQS record', {
        messageId: record.messageId,
        error,
      });
      batchItemFailures.push({ itemIdentifier: record.messageId });
    }
  }

  return { batchItemFailures };
}

export async function handler(event: SQSEvent): Promise<SQSBatchResponse> {
  const service = createDefaultTeamsSyncService();
  const integrationsHub = createDefaultIntegrationsHubService();
  const pushService = createDefaultPushNotificationService();
  return processSqsRecords(event.Records, service, integrationsHub, pushService);
}

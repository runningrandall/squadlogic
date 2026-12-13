import type { SQSBatchResponse, SQSEvent, SQSRecord } from 'aws-lambda';
import { AthleteDynamoRepository } from './adapters/athlete-dynamo-repository.js';
import { CoachDynamoRepository } from './adapters/coach-dynamo-repository.js';
import { GroupDynamoRepository } from './adapters/group-dynamo-repository.js';
import { GroupMemberDynamoRepository } from './adapters/group-member-dynamo-repository.js';
import { MsTeamsGraphAdapter } from './adapters/ms-teams-graph-adapter.js';
import { SecretsManagerOrgSecretsAdapter } from './adapters/secrets-manager-org-secrets-adapter.js';
import { SesEmailAdapter } from './adapters/ses-email-adapter.js';
import { SlackGatewayAdapter } from './adapters/slack-gateway-adapter.js';
import { TeamMemberDynamoRepository } from './adapters/team-member-dynamo-repository.js';
import { TeamsSyncLogDynamoRepository } from './adapters/teams-sync-log-dynamo-repository.js';
import { IntegrationsHubService } from './application/integrations-hub-service.js';
import { TeamsSyncService } from './application/teams-sync-service.js';
import {
  INTEGRATION_CHANNELS,
  type DispatchAnnouncementDto,
  type IntegrationChannel,
} from './domain/integrations.js';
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

export async function processSqsRecords(
  records: SQSRecord[],
  service: Pick<TeamsSyncService, 'handleDomainEvent'>,
  integrationsHub?: Pick<IntegrationsHubService, 'dispatchAnnouncement'>,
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
            continue;
          }
          throw err;
        }
        continue;
      }

      await service.handleDomainEvent(detailType, detail);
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
  return processSqsRecords(event.Records, service, integrationsHub);
}

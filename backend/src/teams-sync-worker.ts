import type { SQSBatchResponse, SQSEvent, SQSRecord } from 'aws-lambda';
import { AthleteDynamoRepository } from './adapters/athlete-dynamo-repository.js';
import { GroupDynamoRepository } from './adapters/group-dynamo-repository.js';
import { GroupMemberDynamoRepository } from './adapters/group-member-dynamo-repository.js';
import { MsTeamsGraphAdapter } from './adapters/ms-teams-graph-adapter.js';
import { SecretsManagerOrgSecretsAdapter } from './adapters/secrets-manager-org-secrets-adapter.js';
import { TeamsSyncLogDynamoRepository } from './adapters/teams-sync-log-dynamo-repository.js';
import { TeamsSyncService } from './application/teams-sync-service.js';
import { logger } from './lib/logger.js';

interface EventBridgeEnvelope {
  'detail-type'?: string;
  detail?: Record<string, unknown>;
}

export function createDefaultTeamsSyncService(): TeamsSyncService {
  return new TeamsSyncService(
    new SecretsManagerOrgSecretsAdapter(),
    new MsTeamsGraphAdapter(),
    new TeamsSyncLogDynamoRepository(),
    new AthleteDynamoRepository(),
    new GroupDynamoRepository(),
    new GroupMemberDynamoRepository(),
  );
}

export async function processSqsRecords(
  records: SQSRecord[],
  service: Pick<TeamsSyncService, 'handleDomainEvent'>,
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
  return processSqsRecords(event.Records, service);
}

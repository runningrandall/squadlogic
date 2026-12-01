import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';
import type { SQSEvent, SQSRecord } from 'aws-lambda';

const mockDocClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

vi.mock('../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: mockDocClient } }));
vi.mock('../lib/logger.js', () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));

const { createDefaultTeamsSyncService, handler, processSqsRecords } = await import(
  '../teams-sync-worker.js'
);

function makeRecord(messageId: string, body: string): SQSRecord {
  return {
    messageId,
    receiptHandle: 'rh',
    body,
    attributes: {
      ApproximateReceiveCount: '1',
      SentTimestamp: '0',
      SenderId: 'sender',
      ApproximateFirstReceiveTimestamp: '0',
    },
    messageAttributes: {},
    md5OfBody: 'md5',
    eventSource: 'aws:sqs',
    eventSourceARN: 'arn:aws:sqs:us-east-1:123:q',
    awsRegion: 'us-east-1',
  };
}

describe('teams-sync-worker', () => {
  it('processes valid EventBridge records, skips malformed envelopes, and reports partial batch failures', async () => {
    const handleDomainEvent = vi
      .fn()
      .mockResolvedValueOnce({ handled: true, action: 'webhook_post' })
      .mockRejectedValueOnce(new Error('Transient Graph 429'));

    const records = [
      makeRecord(
        'msg-ok',
        JSON.stringify({
          'detail-type': 'PracticePublished',
          detail: { organizationId: 'org-1', teamId: 't1' },
        }),
      ),
      makeRecord('msg-skip', JSON.stringify({ unrelated: true })),
      makeRecord('msg-bad-json', '{not-json'),
      makeRecord(
        'msg-fail',
        JSON.stringify({
          'detail-type': 'WeatherAlertIssued',
          detail: { organizationId: 'org-1', teamId: 't1' },
        }),
      ),
    ];

    const response = await processSqsRecords(records, { handleDomainEvent });
    expect(handleDomainEvent).toHaveBeenCalledTimes(2);
    expect(response.batchItemFailures).toEqual([
      { itemIdentifier: 'msg-bad-json' },
      { itemIdentifier: 'msg-fail' },
    ]);
  });

  it('constructs default service and handles empty SQSEvent via Lambda handler', async () => {
    expect(createDefaultTeamsSyncService()).toBeDefined();
    const res = await handler({ Records: [] } as SQSEvent);
    expect(res).toEqual({ batchItemFailures: [] });
  });
});

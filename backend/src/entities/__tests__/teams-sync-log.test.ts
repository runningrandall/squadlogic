import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

const mockDocClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: {
    table: 'TestTable',
    client: mockDocClient,
  },
}));

const { TeamsSyncLogEntity } = await import('../teams-sync-log.js');

describe('TeamsSyncLogEntity', () => {
  it('defines expected model and indexes', () => {
    expect(TeamsSyncLogEntity.schema.model).toEqual({
      entity: 'teamsSyncLog',
      version: '1',
      service: 'squadlogic',
    });
    expect(TeamsSyncLogEntity.schema.indexes.primary.pk.composite).toEqual([
      'organizationId',
      'syncId',
    ]);
    expect(TeamsSyncLogEntity.schema.indexes.byTeam.pk.composite).toEqual([
      'organizationId',
      'teamId',
    ]);
    expect(TeamsSyncLogEntity.schema.indexes.allTeamsSyncLogs.pk.composite).toEqual([]);
  });

  it('returns ISO timestamps from createdAt default and set', () => {
    const createdAt = TeamsSyncLogEntity.schema.attributes.createdAt as {
      default: () => string;
      set: () => string;
    };
    const val = createdAt.default();
    expect(new Date(val).toISOString()).toBe(val);
    const setVal = createdAt.set();
    expect(new Date(setVal).toISOString()).toBe(setVal);
  });
});

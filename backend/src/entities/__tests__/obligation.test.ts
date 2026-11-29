import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

const mockDocClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: {
    table: 'TestTable',
    client: mockDocClient,
  },
}));

const { ObligationEntity } = await import('../obligation.js');

describe('ObligationEntity', () => {
  it('has correct model metadata and indexes', () => {
    const model = ObligationEntity.schema.model;
    expect(model.entity).toBe('obligation');
    expect(model.service).toBe('squadlogic');
    expect(model.version).toBe('1');

    const indexes = ObligationEntity.schema.indexes;
    expect(indexes.primary.pk.composite).toEqual(['organizationId', 'seasonYear']);
    expect(indexes.primary.sk.composite).toEqual(['athleteId']);
    expect(indexes.byAthlete.pk.composite).toEqual(['organizationId', 'athleteId']);
    expect(indexes.allObligations.pk.composite).toEqual([]);
  });

  it('timestamp defaults and setters return ISO strings', () => {
    const createdAt = ObligationEntity.schema.attributes.createdAt as any;
    const updatedAt = ObligationEntity.schema.attributes.updatedAt as any;
    const val = createdAt.default();
    expect(new Date(val).toISOString()).toBe(val);
    expect(typeof createdAt.set()).toBe('string');
    expect(typeof updatedAt.default()).toBe('string');
    expect(typeof updatedAt.set()).toBe('string');
  });
});

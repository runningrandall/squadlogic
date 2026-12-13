import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

const mockDocClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: mockDocClient },
}));

const { RaceSessionEntity } = await import('../race-session.js');

describe('RaceSessionEntity', () => {
  it('is defined', () => {
    expect(RaceSessionEntity).toBeDefined();
  });

  it('has correct model metadata', () => {
    const model = RaceSessionEntity.schema.model;
    expect(model.entity).toBe('raceSession');
    expect(model.service).toBe('squadlogic');
    expect(model.version).toBe('1');
  });

  it('has required attributes including organizationId, teamId, eventId, data, and ttl', () => {
    const attrs = RaceSessionEntity.schema.attributes;
    for (const a of ['organizationId', 'teamId', 'eventId', 'data', 'ttl', 'createdAt', 'updatedAt']) {
      expect(attrs).toHaveProperty(a);
    }
  });

  it('has primary index partitioned by organizationId, teamId, and eventId', () => {
    const pk = RaceSessionEntity.schema.indexes.primary.pk.composite;
    expect(pk).toEqual(['organizationId', 'teamId', 'eventId']);
    expect(RaceSessionEntity.schema.indexes.primary.sk.composite).toEqual([]);
  });

  it('has createdAt and updatedAt default/set functions returning ISO strings', () => {
    const cDef = RaceSessionEntity.schema.attributes.createdAt.default as () => string;
    const cSet = RaceSessionEntity.schema.attributes.createdAt.set as () => string;
    const uDef = RaceSessionEntity.schema.attributes.updatedAt.default as () => string;
    const uSet = RaceSessionEntity.schema.attributes.updatedAt.set as () => string;
    expect(cDef()).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(cSet()).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(uDef()).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(uSet()).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });
});

import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

const mockDocClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: {
    table: 'TestTable',
    client: mockDocClient,
  },
}));

const { RaceResultEntity } = await import('../race-result.js');

describe('RaceResultEntity', () => {
  it('defines expected model, attributes, and indexes', () => {
    expect(RaceResultEntity.schema.model).toEqual({
      entity: 'raceResult',
      version: '1',
      service: 'squadlogic',
    });
    expect(RaceResultEntity.schema.indexes.primary.pk.composite).toEqual([
      'organizationId',
      'raceId',
    ]);
    expect(RaceResultEntity.schema.indexes.primary.sk.composite).toEqual(['athleteId']);
    expect(RaceResultEntity.schema.indexes.byTeam.pk.composite).toEqual([
      'organizationId',
      'teamId',
    ]);
    expect(RaceResultEntity.schema.indexes.byTeam.sk.composite).toEqual([
      'raceDate',
      'raceId',
      'athleteId',
    ]);
    expect(RaceResultEntity.schema.indexes.byAthlete.pk.composite).toEqual([
      'organizationId',
      'athleteId',
    ]);
    expect(RaceResultEntity.schema.indexes.byAthlete.sk.composite).toEqual([
      'raceDate',
      'raceId',
    ]);
  });

  it('returns ISO timestamps from createdAt and updatedAt defaults/setters', () => {
    const createdAt = RaceResultEntity.schema.attributes.createdAt as {
      default: () => string;
      set: () => string;
    };
    const updatedAt = RaceResultEntity.schema.attributes.updatedAt as {
      default: () => string;
      set: () => string;
    };
    const c = createdAt.default();
    expect(new Date(c).toISOString()).toBe(c);
    expect(typeof createdAt.set()).toBe('string');
    const u = updatedAt.default();
    expect(new Date(u).toISOString()).toBe(u);
    expect(typeof updatedAt.set()).toBe('string');
  });
});

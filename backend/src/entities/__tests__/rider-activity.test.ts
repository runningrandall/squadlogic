import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

const mockDocClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: {
    table: 'TestTable',
    client: mockDocClient,
  },
}));

const { RiderActivityEntity } = await import('../rider-activity.js');

describe('RiderActivityEntity', () => {
  it('defines expected model and indexes without GPS attributes', () => {
    expect(RiderActivityEntity.schema.model).toEqual({
      entity: 'riderActivity',
      version: '1',
      service: 'squadlogic',
    });
    expect(RiderActivityEntity.schema.indexes.primary.pk.composite).toEqual([
      'organizationId',
      'athleteId',
    ]);
    expect(RiderActivityEntity.schema.indexes.primary.sk.composite).toEqual([
      'activityDate',
      'externalId',
    ]);
    expect(RiderActivityEntity.schema.indexes.byTeam.pk.composite).toEqual([
      'organizationId',
      'teamId',
    ]);
    expect(RiderActivityEntity.schema.indexes.allRiderActivities.pk.composite).toEqual([]);
    expect('polyline' in RiderActivityEntity.schema.attributes).toBe(false);
  });

  it('returns ISO timestamps from createdAt and updatedAt defaults/setters', () => {
    const createdAt = RiderActivityEntity.schema.attributes.createdAt as {
      default: () => string;
      set: () => string;
    };
    const updatedAt = RiderActivityEntity.schema.attributes.updatedAt as {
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

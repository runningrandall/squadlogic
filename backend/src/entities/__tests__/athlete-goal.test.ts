import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

const mockDocClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: mockDocClient },
}));

const { AthleteGoalEntity } = await import('../athlete-goal.js');

describe('AthleteGoalEntity', () => {
  it('defines expected model and indexes', () => {
    expect(AthleteGoalEntity.schema.model).toEqual({
      entity: 'athleteGoal',
      version: '1',
      service: 'squadlogic',
    });
    expect(AthleteGoalEntity.schema.indexes.primary.pk.composite).toEqual([
      'organizationId',
      'seasonYear',
    ]);
    expect(AthleteGoalEntity.schema.indexes.primary.sk.composite).toEqual(['athleteId']);
    expect(AthleteGoalEntity.schema.indexes.byAthlete.pk.composite).toEqual([
      'organizationId',
      'athleteId',
    ]);
  });

  it('returns ISO timestamps from createdAt and updatedAt defaults/setters', () => {
    const createdAt = AthleteGoalEntity.schema.attributes.createdAt as {
      default: () => string;
      set: () => string;
    };
    const updatedAt = AthleteGoalEntity.schema.attributes.updatedAt as {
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

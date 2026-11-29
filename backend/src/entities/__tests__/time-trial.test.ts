import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

const mockDocClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: mockDocClient },
}));

const { TimeTrialEntity } = await import('../time-trial.js');
const { TimeTrialResultEntity } = await import('../time-trial-result.js');

describe('TimeTrial and TimeTrialResult entities', () => {
  it('defines TimeTrialEntity metadata, indexes, and ISO timestamps', () => {
    expect(TimeTrialEntity.schema.model.entity).toBe('timeTrial');
    expect(TimeTrialEntity.schema.indexes.byTeam.pk.composite).toEqual(['organizationId', 'teamId']);
    const c = TimeTrialEntity.schema.attributes.createdAt as any;
    const u = TimeTrialEntity.schema.attributes.updatedAt as any;
    expect(typeof c.default()).toBe('string');
    expect(typeof c.set()).toBe('string');
    expect(typeof u.default()).toBe('string');
    expect(typeof u.set()).toBe('string');
  });

  it('defines TimeTrialResultEntity metadata, indexes, and ISO timestamps', () => {
    expect(TimeTrialResultEntity.schema.model.entity).toBe('timeTrialResult');
    expect(TimeTrialResultEntity.schema.indexes.byAthlete.pk.composite).toEqual([
      'organizationId',
      'athleteId',
    ]);
    const c = TimeTrialResultEntity.schema.attributes.createdAt as any;
    const u = TimeTrialResultEntity.schema.attributes.updatedAt as any;
    expect(typeof c.default()).toBe('string');
    expect(typeof c.set()).toBe('string');
    expect(typeof u.default()).toBe('string');
    expect(typeof u.set()).toBe('string');
  });
});

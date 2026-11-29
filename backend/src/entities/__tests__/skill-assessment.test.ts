import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

const mockDocClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: mockDocClient },
}));

const { SkillAssessmentEntity } = await import('../skill-assessment.js');

describe('SkillAssessmentEntity', () => {
  it('defines model metadata, indexes, and ISO timestamps', () => {
    expect(SkillAssessmentEntity.schema.model.entity).toBe('skillAssessment');
    expect(SkillAssessmentEntity.schema.indexes.primary.pk.composite).toEqual([
      'organizationId',
      'athleteId',
    ]);
    expect(SkillAssessmentEntity.schema.indexes.byTeam.pk.composite).toEqual([
      'organizationId',
      'teamId',
    ]);
    const c = SkillAssessmentEntity.schema.attributes.createdAt as any;
    const u = SkillAssessmentEntity.schema.attributes.updatedAt as any;
    expect(typeof c.default()).toBe('string');
    expect(typeof c.set()).toBe('string');
    expect(typeof u.default()).toBe('string');
    expect(typeof u.set()).toBe('string');
  });
});

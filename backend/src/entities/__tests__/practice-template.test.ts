import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

const mockDocClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: mockDocClient },
}));

const { PracticeTemplateEntity } = await import('../practice-template.js');

describe('PracticeTemplateEntity', () => {
  it('defines model, composite keys, GSI1 byOrganization, and attribute defaults/setters', () => {
    expect(PracticeTemplateEntity.schema.model).toEqual({
      entity: 'practiceTemplate',
      version: '1',
      service: 'squadlogic',
    });

    expect(PracticeTemplateEntity.schema.indexes.primary.pk.composite).toEqual([
      'organizationId',
      'templateId',
    ]);
    expect(PracticeTemplateEntity.schema.indexes.primary.sk.composite).toEqual([]);
    expect(PracticeTemplateEntity.schema.indexes.byOrganization.pk.composite).toEqual([
      'organizationId',
    ]);
    expect(PracticeTemplateEntity.schema.indexes.byOrganization.sk.composite).toEqual([
      'category',
      'templateId',
    ]);

    const equipmentNeeded = PracticeTemplateEntity.schema.attributes.equipmentNeeded as {
      default: () => string[];
    };
    expect(equipmentNeeded.default()).toEqual([]);

    const createdAt = PracticeTemplateEntity.schema.attributes.createdAt as {
      default: () => string;
      set: () => string;
    };
    const updatedAt = PracticeTemplateEntity.schema.attributes.updatedAt as {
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

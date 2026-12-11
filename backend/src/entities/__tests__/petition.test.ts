import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

const mockDocClient = DynamoDBDocumentClient.from(new DynamoDBClient({}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: mockDocClient },
}));

const { PetitionEntity } = await import('../petition.js');

describe('PetitionEntity', () => {
  it('defines model metadata, tenant-isolated indexes, and ISO timestamps', () => {
    expect(PetitionEntity.schema.model.entity).toBe('petition');
    expect(PetitionEntity.schema.indexes.primary.pk.composite).toEqual([
      'organizationId',
      'petitionId',
    ]);
    expect(PetitionEntity.schema.indexes.primary.sk.composite).toEqual([]);
    expect(PetitionEntity.schema.indexes.byTeam.pk.composite).toEqual([
      'organizationId',
      'teamId',
    ]);
    expect(PetitionEntity.schema.indexes.byTeam.sk.composite).toEqual([
      'createdAt',
      'petitionId',
    ]);
    expect(PetitionEntity.schema.indexes.byAthlete.pk.composite).toEqual([
      'organizationId',
      'athleteId',
    ]);
    expect(PetitionEntity.schema.indexes.byAthlete.sk.composite).toEqual([
      'createdAt',
      'petitionId',
    ]);

    const createdAtAttr = PetitionEntity.schema.attributes.createdAt as {
      default: () => string;
      set: () => string;
    };
    const updatedAtAttr = PetitionEntity.schema.attributes.updatedAt as {
      default: () => string;
      set: () => string;
    };
    expect(typeof createdAtAttr.default()).toBe('string');
    expect(typeof createdAtAttr.set()).toBe('string');
    expect(typeof updatedAtAttr.default()).toBe('string');
    expect(typeof updatedAtAttr.set()).toBe('string');
  });
});

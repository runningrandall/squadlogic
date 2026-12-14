import { trace } from '../../test-utils/trace.js';

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: { send: vi.fn() } },
}));

const { GuardianLinkEntity } = await import('../guardian-link.js');

describe('GuardianLinkEntity', () => {
  it('defines expected model, attributes, and primary + byAthlete indexes', () => {
    trace("FR-026-AC-1");
    expect(GuardianLinkEntity.schema.model.entity).toBe('guardianLink');
    expect(GuardianLinkEntity.schema.model.service).toBe('squadlogic');
    expect(GuardianLinkEntity.schema.model.version).toBe('1');

    const attrs = GuardianLinkEntity.schema.attributes;
    for (const key of [
      'organizationId',
      'parentUserId',
      'athleteId',
      'relationship',
      'status',
      'createdAt',
      'updatedAt',
    ]) {
      expect(attrs).toHaveProperty(key);
    }

    const indexes = GuardianLinkEntity.schema.indexes;
    expect(indexes.primary.pk.composite).toEqual(['organizationId', 'parentUserId']);
    expect(indexes.primary.sk.composite).toEqual(['athleteId']);
    expect(indexes.byAthlete.index).toBe('gsi1pk-gsi1sk-index');
    expect(indexes.byAthlete.pk.composite).toEqual(['organizationId', 'athleteId']);
    expect(indexes.byAthlete.sk.composite).toEqual(['parentUserId']);
  });

  it('executes default and set timestamp callbacks', () => {
    const createdDefault = GuardianLinkEntity.schema.attributes.createdAt.default;
    const createdSet = GuardianLinkEntity.schema.attributes.createdAt.set;
    const updatedDefault = GuardianLinkEntity.schema.attributes.updatedAt.default;
    const updatedSet = GuardianLinkEntity.schema.attributes.updatedAt.set;

    expect(typeof (createdDefault as () => string)()).toBe('string');
    expect(typeof (createdSet as () => string)()).toBe('string');
    expect(typeof (updatedDefault as () => string)()).toBe('string');
    expect(typeof (updatedSet as () => string)()).toBe('string');
  });
});

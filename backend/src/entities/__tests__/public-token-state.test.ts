vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: { send: vi.fn() } },
}));

const { PublicTokenStateEntity } = await import('../public-token-state.js');

describe('PublicTokenStateEntity', () => {
  it('defines expected model, attributes, TTL, and single-table primary index', () => {
    expect(PublicTokenStateEntity.schema.model.entity).toBe('publicTokenState');
    expect(PublicTokenStateEntity.schema.model.service).toBe('squadlogic');
    expect(PublicTokenStateEntity.schema.model.version).toBe('1');

    const attrs = PublicTokenStateEntity.schema.attributes;
    for (const key of [
      'organizationId',
      'stateKey',
      'tokenKind',
      'status',
      'athleteId',
      'revokedBefore',
      'ttl',
      'createdAt',
      'updatedAt',
    ]) {
      expect(attrs).toHaveProperty(key);
    }

    const indexes = PublicTokenStateEntity.schema.indexes;
    expect(indexes.primary.pk.composite).toEqual(['organizationId']);
    expect(indexes.primary.sk.composite).toEqual(['stateKey']);
  });

  it('executes default and set timestamp callbacks', () => {
    const createdDefault = PublicTokenStateEntity.schema.attributes.createdAt.default;
    const createdSet = PublicTokenStateEntity.schema.attributes.createdAt.set;
    const updatedDefault = PublicTokenStateEntity.schema.attributes.updatedAt.default;
    const updatedSet = PublicTokenStateEntity.schema.attributes.updatedAt.set;

    expect(typeof (createdDefault as () => string)()).toBe('string');
    expect(typeof (createdSet as () => string)()).toBe('string');
    expect(typeof (updatedDefault as () => string)()).toBe('string');
    expect(typeof (updatedSet as () => string)()).toBe('string');
  });
});

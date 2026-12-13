vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: { send: vi.fn() } },
}));

const { InvitationReceiptEntity } = await import('../invitation-receipt.js');

describe('InvitationReceiptEntity', () => {
  it('defines expected model and primary composite index', () => {
    expect(InvitationReceiptEntity.schema.model.entity).toBe('invitationReceipt');
    expect(InvitationReceiptEntity.schema.model.service).toBe('squadlogic');
    expect(InvitationReceiptEntity.schema.indexes).toHaveProperty('primary');
    expect(InvitationReceiptEntity.schema.indexes.primary.pk.composite).toEqual([
      'organizationId',
      'invitationId',
    ]);
    expect(InvitationReceiptEntity.schema.indexes.primary.sk.composite).toEqual([
      'userId',
    ]);
  });

  it('executes default timestamp callbacks', () => {
    const acceptedDefault = InvitationReceiptEntity.schema.attributes.acceptedAt.default;
    const createdDefault = InvitationReceiptEntity.schema.attributes.createdAt.default;
    const createdSet = InvitationReceiptEntity.schema.attributes.createdAt.set;
    const updatedDefault = InvitationReceiptEntity.schema.attributes.updatedAt.default;
    const updatedSet = InvitationReceiptEntity.schema.attributes.updatedAt.set;

    expect(typeof (acceptedDefault as () => string)()).toBe('string');
    expect(typeof (createdDefault as () => string)()).toBe('string');
    expect(typeof (createdSet as () => string)()).toBe('string');
    expect(typeof (updatedDefault as () => string)()).toBe('string');
    expect(typeof (updatedSet as () => string)()).toBe('string');
  });
});

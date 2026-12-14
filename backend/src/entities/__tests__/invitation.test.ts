vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: { send: vi.fn() } },
}));

const { InvitationEntity } = await import('../invitation.js');

describe('InvitationEntity', () => {
  it('defines expected model, multi-team attributes, and indexes', () => {
    expect(InvitationEntity.schema.model.entity).toBe('invitation');
    expect(InvitationEntity.schema.model.service).toBe('squadlogic');
    expect(InvitationEntity.schema.attributes).toHaveProperty('orgRole');
    expect(InvitationEntity.schema.attributes).toHaveProperty('teamAssignments');
    expect(InvitationEntity.schema.attributes).toHaveProperty('familyRole');
    expect(InvitationEntity.schema.attributes).toHaveProperty('linkedAthleteIds');
    expect(InvitationEntity.schema.attributes.role.type).toContain('Parent');
    expect(InvitationEntity.schema.attributes.role.type).toContain('Athlete');
    expect(InvitationEntity.schema.indexes).toHaveProperty('primary');
    expect(InvitationEntity.schema.indexes).toHaveProperty('byCode');
    expect(InvitationEntity.schema.indexes).toHaveProperty('byEmail');
  });

  it('executes default timestamp callbacks', () => {
    const createdDefault = InvitationEntity.schema.attributes.createdAt.default;
    const createdSet = InvitationEntity.schema.attributes.createdAt.set;
    const updatedDefault = InvitationEntity.schema.attributes.updatedAt.default;
    const updatedSet = InvitationEntity.schema.attributes.updatedAt.set;

    expect(typeof (createdDefault as () => string)()).toBe('string');
    expect(typeof (createdSet as () => string)()).toBe('string');
    expect(typeof (updatedDefault as () => string)()).toBe('string');
    expect(typeof (updatedSet as () => string)()).toBe('string');
  });
});

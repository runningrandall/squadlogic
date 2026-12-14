vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: { send: vi.fn() } },
}));

const { UserTeamAccessEntity } = await import('../user-team-access.js');

describe('UserTeamAccessEntity', () => {
  it('defines expected model, attributes, and single-table indexes', () => {
    expect(UserTeamAccessEntity.schema.model.entity).toBe('userTeamAccess');
    expect(UserTeamAccessEntity.schema.model.service).toBe('squadlogic');
    expect(UserTeamAccessEntity.schema.model.version).toBe('1');

    const attrs = UserTeamAccessEntity.schema.attributes;
    for (const key of [
      'organizationId',
      'userId',
      'teamId',
      'role',
      'status',
      'linkedCoachId',
      'revokedAt',
      'revokedByUserId',
      'createdAt',
      'updatedAt',
    ]) {
      expect(attrs).toHaveProperty(key);
    }

    const indexes = UserTeamAccessEntity.schema.indexes;
    expect(indexes.primary.pk.composite).toEqual(['organizationId']);
    expect(indexes.primary.sk.composite).toEqual(['userId', 'teamId']);
    expect(indexes.byTeam.pk.composite).toEqual(['organizationId', 'teamId']);
    expect(indexes.byTeam.sk.composite).toEqual(['userId']);

    expect(attrs.role.type).toEqual([
      'TeamAdmin',
      'TeamManager',
      'RideLeader',
      'TeamUser',
      'Parent',
      'Athlete',
    ]);
  });

  it('executes default and set timestamp callbacks', () => {
    const createdDefault = UserTeamAccessEntity.schema.attributes.createdAt.default;
    const createdSet = UserTeamAccessEntity.schema.attributes.createdAt.set;
    const updatedDefault = UserTeamAccessEntity.schema.attributes.updatedAt.default;
    const updatedSet = UserTeamAccessEntity.schema.attributes.updatedAt.set;

    expect(typeof (createdDefault as () => string)()).toBe('string');
    expect(typeof (createdSet as () => string)()).toBe('string');
    expect(typeof (updatedDefault as () => string)()).toBe('string');
    expect(typeof (updatedSet as () => string)()).toBe('string');
  });
});

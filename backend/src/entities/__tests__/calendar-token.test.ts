vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: { send: vi.fn() } },
}));

const { CalendarTokenEntity } = await import('../calendar-token.js');

describe('CalendarTokenEntity', () => {
  it('defines expected model, attributes, and scan-free O(1) primary + GSI1 indexes', () => {
    expect(CalendarTokenEntity.schema.model.entity).toBe('calendarToken');
    expect(CalendarTokenEntity.schema.model.service).toBe('squadlogic');
    expect(CalendarTokenEntity.schema.model.version).toBe('1');

    const attrs = CalendarTokenEntity.schema.attributes;
    for (const key of ['calendarToken', 'organizationId', 'teamId', 'createdAt']) {
      expect(attrs).toHaveProperty(key);
    }

    const indexes = CalendarTokenEntity.schema.indexes;
    expect(indexes.primary.pk.composite).toEqual(['calendarToken']);
    expect(indexes.primary.sk.composite).toEqual([]);
    expect(indexes.byTeam.pk.composite).toEqual(['organizationId', 'teamId']);
    expect(indexes.byTeam.sk.composite).toEqual([]);
  });

  it('executes default and set timestamp callbacks', () => {
    const createdDefault = CalendarTokenEntity.schema.attributes.createdAt.default;
    const createdSet = CalendarTokenEntity.schema.attributes.createdAt.set;

    expect(typeof (createdDefault as () => string)()).toBe('string');
    expect(typeof (createdSet as () => string)()).toBe('string');
  });
});

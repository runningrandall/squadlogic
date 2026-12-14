import { trace } from '../../test-utils/trace.js';

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: { send: vi.fn() } },
}));

const { DeviceTokenEntity } = await import('../device-token.js');
const { NotificationPreferenceEntity } = await import('../notification-preference.js');

describe('Push notification entities (FR-028)', () => {
  it('DeviceTokenEntity defines expected model, attributes, and primary index', () => {
    trace("FR-028-AC-1");
    expect(DeviceTokenEntity.schema.model.entity).toBe('deviceToken');
    expect(DeviceTokenEntity.schema.model.service).toBe('squadlogic');
    expect(DeviceTokenEntity.schema.model.version).toBe('1');

    const attrs = DeviceTokenEntity.schema.attributes;
    for (const key of [
      'organizationId',
      'userId',
      'deviceId',
      'platform',
      'provider',
      'pushToken',
      'enabled',
      'disabledReason',
      'createdAt',
      'updatedAt',
    ]) {
      expect(attrs).toHaveProperty(key);
    }

    expect(attrs.enabled.default).toBe(true);
    expect(DeviceTokenEntity.schema.indexes.primary.pk.composite).toEqual([
      'organizationId',
      'userId',
    ]);
    expect(DeviceTokenEntity.schema.indexes.primary.sk.composite).toEqual(['deviceId']);

    expect(typeof (attrs.createdAt.default as () => string)()).toBe('string');
    expect(typeof (attrs.createdAt.set as () => string)()).toBe('string');
    expect(typeof (attrs.updatedAt.default as () => string)()).toBe('string');
    expect(typeof (attrs.updatedAt.set as () => string)()).toBe('string');
  });

  it('NotificationPreferenceEntity defines expected model, attributes, and primary index', () => {
    trace("FR-028-AC-1");
    expect(NotificationPreferenceEntity.schema.model.entity).toBe(
      'notificationPreference',
    );
    expect(NotificationPreferenceEntity.schema.model.service).toBe('squadlogic');
    expect(NotificationPreferenceEntity.schema.model.version).toBe('1');

    const attrs = NotificationPreferenceEntity.schema.attributes;
    for (const key of [
      'organizationId',
      'userId',
      'weatherAlerts',
      'practiceChanges',
      'urgentAnnouncements',
      'chatMessages',
      'updatedAt',
    ]) {
      expect(attrs).toHaveProperty(key);
    }

    expect(attrs.weatherAlerts.default).toBe(true);
    expect(attrs.practiceChanges.default).toBe(true);
    expect(attrs.urgentAnnouncements.default).toBe(true);
    expect(attrs.chatMessages.default).toBe(true);
    expect(NotificationPreferenceEntity.schema.indexes.primary.pk.composite).toEqual([
      'organizationId',
      'userId',
    ]);
    expect(NotificationPreferenceEntity.schema.indexes.primary.sk.composite).toEqual([]);

    expect(typeof (attrs.updatedAt.default as () => string)()).toBe('string');
    expect(typeof (attrs.updatedAt.set as () => string)()).toBe('string');
  });
});

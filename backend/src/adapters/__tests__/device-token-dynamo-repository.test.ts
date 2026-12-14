import { trace } from '../../test-utils/trace.js';

const mockDeviceGo = vi.fn();
const mockDeviceSet = vi.fn(() => ({ go: mockDeviceGo }));
const mockDevicePrimaryQuery = vi.fn(() => ({ go: mockDeviceGo }));
const mockDeviceScan = vi.fn();

const mockPrefGo = vi.fn();

vi.mock('../../entities/device-token.js', () => ({
  DeviceTokenEntity: {
    query: {
      primary: mockDevicePrimaryQuery,
    },
    scan: mockDeviceScan,
    get: vi.fn(() => ({ go: mockDeviceGo })),
    put: vi.fn(() => ({ go: mockDeviceGo })),
    patch: vi.fn(() => ({ set: mockDeviceSet })),
    delete: vi.fn(() => ({ go: mockDeviceGo })),
  },
}));

vi.mock('../../entities/notification-preference.js', () => ({
  NotificationPreferenceEntity: {
    get: vi.fn(() => ({ go: mockPrefGo })),
    put: vi.fn(() => ({ go: mockPrefGo })),
  },
}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));

const { DeviceTokenDynamoRepository } = await import(
  '../device-token-dynamo-repository.js'
);
const { DeviceTokenEntity } = await import('../../entities/device-token.js');
const { NotificationPreferenceEntity } = await import(
  '../../entities/notification-preference.js'
);

const sampleDevice = {
  organizationId: 'org-1',
  userId: 'user-1',
  deviceId: 'iphone-15',
  platform: 'ios' as const,
  provider: 'expo' as const,
  pushToken: 'ExponentPushToken[abc123]',
  enabled: true,
  createdAt: '2026-12-14T00:00:00.000Z',
  updatedAt: '2026-12-14T00:00:00.000Z',
};

describe('DeviceTokenDynamoRepository (FR-028)', () => {
  let repo: InstanceType<typeof DeviceTokenDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new DeviceTokenDynamoRepository();
  });

  it('upsertDevice writes device token idempotently with default enabled=true or explicit enabled=false', async () => {
    trace("FR-028-AC-1");
    mockDeviceGo.mockResolvedValueOnce({ data: sampleDevice });

    const created = await repo.upsertDevice({
      organizationId: 'org-1',
      userId: 'user-1',
      deviceId: 'iphone-15',
      platform: 'ios',
      provider: 'expo',
      pushToken: 'ExponentPushToken[abc123]',
    });

    expect(created).toEqual(sampleDevice);
    expect(DeviceTokenEntity.put).toHaveBeenCalledWith({
      organizationId: 'org-1',
      userId: 'user-1',
      deviceId: 'iphone-15',
      platform: 'ios',
      provider: 'expo',
      pushToken: 'ExponentPushToken[abc123]',
      enabled: true,
    });

    const disabledDevice = { ...sampleDevice, enabled: false };
    mockDeviceGo.mockResolvedValueOnce({ data: disabledDevice });
    const savedDisabled = await repo.upsertDevice({
      organizationId: 'org-1',
      userId: 'user-1',
      deviceId: 'iphone-15',
      platform: 'ios',
      provider: 'expo',
      pushToken: 'ExponentPushToken[abc123]',
      enabled: false,
    });
    expect(savedDisabled.enabled).toBe(false);
    expect(DeviceTokenEntity.put).toHaveBeenLastCalledWith(
      expect.objectContaining({ enabled: false }),
    );
  });

  it('listUserDevices executes primary Query on (organizationId, userId) with zero Scans', async () => {
    trace("FR-028-AC-1");
    mockDeviceGo.mockResolvedValueOnce({ data: [sampleDevice] });

    const items = await repo.listUserDevices('org-1', 'user-1');

    expect(items).toEqual([sampleDevice]);
    expect(mockDevicePrimaryQuery).toHaveBeenCalledWith({
      organizationId: 'org-1',
      userId: 'user-1',
    });
    expect(mockDeviceGo).toHaveBeenCalledWith({ pages: 'all' });
    expect(mockDeviceScan).not.toHaveBeenCalled();
  });

  it('deleteDevice deletes by (organizationId, userId, deviceId)', async () => {
    trace("FR-028-AC-1");
    mockDeviceGo.mockResolvedValueOnce({ data: null });

    await repo.deleteDevice('org-1', 'user-1', 'iphone-15');

    expect(DeviceTokenEntity.delete).toHaveBeenCalledWith({
      organizationId: 'org-1',
      userId: 'user-1',
      deviceId: 'iphone-15',
    });
  });

  it('disableDevice patches existing device and returns null when missing or empty patch response', async () => {
    trace("FR-028-AC-2");
    const disabled = {
      ...sampleDevice,
      enabled: false,
      disabledReason: 'DeviceNotRegistered',
    };
    mockDeviceGo
      .mockResolvedValueOnce({ data: sampleDevice })
      .mockResolvedValueOnce({ data: disabled });

    const result = await repo.disableDevice(
      'org-1',
      'user-1',
      'iphone-15',
      'DeviceNotRegistered',
    );
    expect(result).toEqual(disabled);
    expect(DeviceTokenEntity.patch).toHaveBeenCalledWith({
      organizationId: 'org-1',
      userId: 'user-1',
      deviceId: 'iphone-15',
    });
    expect(mockDeviceSet).toHaveBeenCalledWith({
      enabled: false,
      disabledReason: 'DeviceNotRegistered',
    });

    mockDeviceGo.mockResolvedValueOnce({ data: null });
    expect(
      await repo.disableDevice('org-1', 'user-1', 'missing', 'DeviceNotRegistered'),
    ).toBeNull();

    mockDeviceGo
      .mockResolvedValueOnce({ data: sampleDevice })
      .mockResolvedValueOnce({ data: null });
    expect(
      await repo.disableDevice('org-1', 'user-1', 'iphone-15', 'DeviceNotRegistered'),
    ).toBeNull();
  });

  it('getPreferences returns all-true defaults when absent and stored values when present', async () => {
    trace("FR-028-AC-1");
    mockPrefGo.mockResolvedValueOnce({ data: null });
    expect(await repo.getPreferences('org-1', 'user-1')).toEqual({
      weatherAlerts: true,
      practiceChanges: true,
      urgentAnnouncements: true,
      chatMessages: true,
    });

    mockPrefGo.mockResolvedValueOnce({
      data: {
        organizationId: 'org-1',
        userId: 'user-1',
        weatherAlerts: true,
        practiceChanges: false,
        urgentAnnouncements: true,
        chatMessages: false,
        updatedAt: '2026-12-14T01:00:00.000Z',
      },
    });
    expect(await repo.getPreferences('org-1', 'user-1')).toEqual({
      weatherAlerts: true,
      practiceChanges: false,
      urgentAnnouncements: true,
      chatMessages: false,
      updatedAt: '2026-12-14T01:00:00.000Z',
    });

    mockPrefGo.mockResolvedValueOnce({
      data: {
        organizationId: 'org-1',
        userId: 'user-1',
        weatherAlerts: false,
        practiceChanges: false,
        urgentAnnouncements: false,
        chatMessages: false,
      },
    });
    expect(await repo.getPreferences('org-1', 'user-1')).toEqual({
      weatherAlerts: false,
      practiceChanges: false,
      urgentAnnouncements: false,
      chatMessages: false,
    });
  });

  it('upsertPreferences merges partial updates with current preferences and persists', async () => {
    trace("FR-028-AC-1");
    mockPrefGo
      .mockResolvedValueOnce({ data: null })
      .mockResolvedValueOnce({
        data: {
          organizationId: 'org-1',
          userId: 'user-1',
          weatherAlerts: true,
          practiceChanges: false,
          urgentAnnouncements: true,
          chatMessages: true,
          updatedAt: '2026-12-14T02:00:00.000Z',
        },
      });

    const updated = await repo.upsertPreferences('org-1', 'user-1', {
      practiceChanges: false,
    });

    expect(NotificationPreferenceEntity.put).toHaveBeenCalledWith({
      organizationId: 'org-1',
      userId: 'user-1',
      weatherAlerts: true,
      practiceChanges: false,
      urgentAnnouncements: true,
      chatMessages: true,
    });
    expect(updated).toEqual({
      weatherAlerts: true,
      practiceChanges: false,
      urgentAnnouncements: true,
      chatMessages: true,
      updatedAt: '2026-12-14T02:00:00.000Z',
    });

    mockPrefGo
      .mockResolvedValueOnce({ data: null })
      .mockResolvedValueOnce({
        data: {
          organizationId: 'org-1',
          userId: 'user-1',
          weatherAlerts: false,
          practiceChanges: false,
          urgentAnnouncements: false,
          chatMessages: false,
        },
      });

    const allOff = await repo.upsertPreferences('org-1', 'user-1', {
      weatherAlerts: false,
      practiceChanges: false,
      urgentAnnouncements: false,
      chatMessages: false,
    });
    expect(allOff).toEqual({
      weatherAlerts: false,
      practiceChanges: false,
      urgentAnnouncements: false,
      chatMessages: false,
    });
  });
});

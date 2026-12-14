import Fastify from 'fastify';
import type { PushNotificationService } from '../../../application/push-notification-service.js';
import authPlugin from '../../../lib/auth.js';
import errorHandlerPlugin from '../../../lib/errors.js';
import { trace } from '../../../test-utils/trace.js';

vi.mock('../../../adapters/device-token-dynamo-repository.js', () => ({
  DeviceTokenDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/user-team-access-dynamo-repository.js', () => ({
  UserTeamAccessDynamoRepository: vi.fn(),
}));
vi.mock('../../../adapters/expo-push-adapter.js', () => ({
  ExpoPushAdapter: vi.fn(),
}));
vi.mock('../../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));

const { default: deviceRoutes } = await import('../routes.js');

describe('Device & notification preferences routes (FR-028)', () => {
  let mockService: {
    registerDevice: ReturnType<typeof vi.fn>;
    listDevices: ReturnType<typeof vi.fn>;
    deleteDevice: ReturnType<typeof vi.fn>;
    getPreferences: ReturnType<typeof vi.fn>;
    updatePreferences: ReturnType<typeof vi.fn>;
  };
  let app: ReturnType<typeof Fastify>;

  const sampleDevice = {
    organizationId: 'org-1',
    userId: 'parent-1',
    deviceId: 'iphone-15',
    platform: 'ios',
    provider: 'expo',
    pushToken: 'ExponentPushToken[abc]',
    enabled: true,
    createdAt: '2026-12-14T00:00:00.000Z',
    updatedAt: '2026-12-14T00:00:00.000Z',
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    mockService = {
      registerDevice: vi.fn().mockResolvedValue(sampleDevice),
      listDevices: vi.fn().mockResolvedValue([sampleDevice]),
      deleteDevice: vi.fn().mockResolvedValue(undefined),
      getPreferences: vi.fn().mockResolvedValue({
        weatherAlerts: true,
        practiceChanges: true,
        urgentAnnouncements: true,
        chatMessages: true,
      }),
      updatePreferences: vi.fn().mockResolvedValue({
        weatherAlerts: true,
        practiceChanges: false,
        urgentAnnouncements: true,
        chatMessages: false,
      }),
    };

    app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin);
    await app.register(deviceRoutes, {
      service: mockService as unknown as PushNotificationService,
    });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it('GET/POST/DELETE /me/devices and GET/PUT /me/notification-preferences work for Parent and Athlete callers scoped to their own org & userId', async () => {
    trace("FR-028-AC-1");

    const parentHeaders = {
      'x-organization-id': 'org-1',
      'x-user-id': 'parent-1',
      'x-user-role': 'Parent',
    };

    const postRes = await app.inject({
      method: 'POST',
      url: '/me/devices',
      headers: parentHeaders,
      payload: {
        deviceId: 'iphone-15',
        platform: 'ios',
        provider: 'expo',
        pushToken: 'ExponentPushToken[abc]',
      },
    });
    expect(postRes.statusCode).toBe(201);
    expect(postRes.json()).toEqual(sampleDevice);
    expect(mockService.registerDevice).toHaveBeenCalledWith('org-1', 'parent-1', {
      deviceId: 'iphone-15',
      platform: 'ios',
      provider: 'expo',
      pushToken: 'ExponentPushToken[abc]',
    });

    const listRes = await app.inject({
      method: 'GET',
      url: '/me/devices',
      headers: parentHeaders,
    });
    expect(listRes.statusCode).toBe(200);
    expect(listRes.json()).toEqual({ items: [sampleDevice] });
    expect(mockService.listDevices).toHaveBeenCalledWith('org-1', 'parent-1');

    const delRes = await app.inject({
      method: 'DELETE',
      url: '/me/devices/iphone-15',
      headers: parentHeaders,
    });
    expect(delRes.statusCode).toBe(204);
    expect(mockService.deleteDevice).toHaveBeenCalledWith(
      'org-1',
      'parent-1',
      'iphone-15',
    );

    const athleteHeaders = {
      'x-organization-id': 'org-1',
      'x-user-id': 'athlete-13',
      'x-user-role': 'Athlete',
    };

    const getPrefsRes = await app.inject({
      method: 'GET',
      url: '/me/notification-preferences',
      headers: athleteHeaders,
    });
    expect(getPrefsRes.statusCode).toBe(200);
    expect(getPrefsRes.json()).toEqual({
      weatherAlerts: true,
      practiceChanges: true,
      urgentAnnouncements: true,
      chatMessages: true,
    });
    expect(mockService.getPreferences).toHaveBeenCalledWith('org-1', 'athlete-13');

    const putPrefsRes = await app.inject({
      method: 'PUT',
      url: '/me/notification-preferences',
      headers: athleteHeaders,
      payload: {
        practiceChanges: false,
        chatMessages: false,
      },
    });
    expect(putPrefsRes.statusCode).toBe(200);
    expect(putPrefsRes.json()).toEqual({
      weatherAlerts: true,
      practiceChanges: false,
      urgentAnnouncements: true,
      chatMessages: false,
    });
    expect(mockService.updatePreferences).toHaveBeenCalledWith('org-1', 'athlete-13', {
      practiceChanges: false,
      chatMessages: false,
    });
  });

  it('rejects missing org context (403) and invalid payloads (400)', async () => {
    trace("FR-028-AC-1");

    const noOrgRes = await app.inject({
      method: 'GET',
      url: '/me/devices',
      headers: {
        'x-user-id': 'user-1',
        'x-user-role': 'Parent',
      },
    });
    expect(noOrgRes.statusCode).toBe(403);

    const badDeviceRes = await app.inject({
      method: 'POST',
      url: '/me/devices',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'user-1',
        'x-user-role': 'Parent',
      },
      payload: {
        deviceId: '',
        platform: 'blackberry',
        provider: 'expo',
        pushToken: '',
      },
    });
    expect(badDeviceRes.statusCode).toBe(400);

    const blankDeviceIdRes = await app.inject({
      method: 'DELETE',
      url: '/me/devices/%20',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'user-1',
        'x-user-role': 'Parent',
      },
    });
    expect(blankDeviceIdRes.statusCode).toBe(400);

    const emptyPrefsRes = await app.inject({
      method: 'PUT',
      url: '/me/notification-preferences',
      headers: {
        'x-organization-id': 'org-1',
        'x-user-id': 'user-1',
        'x-user-role': 'Parent',
      },
      payload: {},
    });
    expect(emptyPrefsRes.statusCode).toBe(400);
  });

  it('registers with default service factory when no service option is passed', async () => {
    const defaultApp = Fastify();
    await defaultApp.register(errorHandlerPlugin);
    await defaultApp.register(authPlugin);
    await defaultApp.register(deviceRoutes);
    await defaultApp.ready();
    await defaultApp.close();
  });
});

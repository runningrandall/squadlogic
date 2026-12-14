import { PushNotificationService } from '../push-notification-service.js';
import type { DeviceTokenRepository } from '../../ports/device-token-repository.js';
import type { PushDispatchPort } from '../../ports/push-dispatch-port.js';
import type { UserTeamAccessRepository } from '../../ports/user-team-access-repository.js';
import { trace } from '../../test-utils/trace.js';

function createMocks() {
  const deviceRepo: DeviceTokenRepository = {
    upsertDevice: vi.fn(),
    listUserDevices: vi.fn(),
    deleteDevice: vi.fn(),
    disableDevice: vi.fn(),
    getPreferences: vi.fn(),
    upsertPreferences: vi.fn(),
  };
  const userTeamAccessRepo: Pick<UserTeamAccessRepository, 'listByTeam'> = {
    listByTeam: vi.fn(),
  };
  const pushDispatchPort: PushDispatchPort = {
    sendBatch: vi.fn(),
  };
  return { deviceRepo, userTeamAccessRepo, pushDispatchPort };
}

describe('PushNotificationService (FR-028)', () => {
  it('registers, lists, deletes devices and gets/updates notification preferences', async () => {
    trace("FR-028-AC-1");
    const { deviceRepo, userTeamAccessRepo, pushDispatchPort } = createMocks();
    const service = new PushNotificationService(
      deviceRepo,
      userTeamAccessRepo,
      pushDispatchPort,
    );

    const savedDevice = {
      organizationId: 'org-1',
      userId: 'user-1',
      deviceId: 'dev-1',
      platform: 'ios' as const,
      provider: 'expo' as const,
      pushToken: 'ExponentPushToken[xyz]',
      enabled: true,
      createdAt: '2026-12-14T00:00:00.000Z',
      updatedAt: '2026-12-14T00:00:00.000Z',
    };
    vi.mocked(deviceRepo.upsertDevice).mockResolvedValueOnce(savedDevice);
    vi.mocked(deviceRepo.listUserDevices).mockResolvedValueOnce([savedDevice]);
    vi.mocked(deviceRepo.deleteDevice).mockResolvedValueOnce(undefined);
    vi.mocked(deviceRepo.getPreferences).mockResolvedValueOnce({
      weatherAlerts: true,
      practiceChanges: true,
      urgentAnnouncements: true,
      chatMessages: true,
    });
    vi.mocked(deviceRepo.upsertPreferences).mockResolvedValueOnce({
      weatherAlerts: true,
      practiceChanges: false,
      urgentAnnouncements: true,
      chatMessages: true,
    });

    expect(
      await service.registerDevice('org-1', 'user-1', {
        deviceId: 'dev-1',
        platform: 'ios',
        provider: 'expo',
        pushToken: 'ExponentPushToken[xyz]',
      }),
    ).toEqual(savedDevice);
    expect(deviceRepo.upsertDevice).toHaveBeenCalledWith({
      organizationId: 'org-1',
      userId: 'user-1',
      deviceId: 'dev-1',
      platform: 'ios',
      provider: 'expo',
      pushToken: 'ExponentPushToken[xyz]',
      enabled: true,
    });

    expect(await service.listDevices('org-1', 'user-1')).toEqual([savedDevice]);
    await service.deleteDevice('org-1', 'user-1', 'dev-1');
    expect(deviceRepo.deleteDevice).toHaveBeenCalledWith('org-1', 'user-1', 'dev-1');

    expect(await service.getPreferences('org-1', 'user-1')).toEqual({
      weatherAlerts: true,
      practiceChanges: true,
      urgentAnnouncements: true,
      chatMessages: true,
    });
    expect(
      await service.updatePreferences('org-1', 'user-1', { practiceChanges: false }),
    ).toEqual({
      weatherAlerts: true,
      practiceChanges: false,
      urgentAnnouncements: true,
      chatMessages: true,
    });
  });

  it('dispatches to active team members only, excludes author/muted/blocked/opted-out/disabled devices, and auto-disables DeviceNotRegistered tokens', async () => {
    trace("FR-028-AC-2");
    const { deviceRepo, userTeamAccessRepo, pushDispatchPort } = createMocks();
    const muteBlockChecker = vi.fn(
      async (_orgId: string, userId: string) => ({
        muted: userId === 'u-muted',
        blocked: userId === 'u-blocked',
      }),
    );

    const service = new PushNotificationService(
      deviceRepo,
      userTeamAccessRepo,
      pushDispatchPort,
      muteBlockChecker,
    );

    vi.mocked(userTeamAccessRepo.listByTeam).mockResolvedValueOnce([
      { organizationId: 'org-1', userId: 'u-author', teamId: 't-1', role: 'RideLeader', status: 'active', createdAt: '', updatedAt: '' },
      { organizationId: 'org-1', userId: 'u-revoked', teamId: 't-1', role: 'Parent', status: 'revoked', createdAt: '', updatedAt: '' },
      { organizationId: 'org-1', userId: 'u-muted', teamId: 't-1', role: 'Parent', status: 'active', createdAt: '', updatedAt: '' },
      { organizationId: 'org-1', userId: 'u-blocked', teamId: 't-1', role: 'Parent', status: 'active', createdAt: '', updatedAt: '' },
      { organizationId: 'org-1', userId: 'u-opted-out', teamId: 't-1', role: 'Athlete', status: 'active', createdAt: '', updatedAt: '' },
      { organizationId: 'org-1', userId: 'u-no-devices', teamId: 't-1', role: 'Parent', status: 'active', createdAt: '', updatedAt: '' },
      { organizationId: 'org-1', userId: 'u-eligible', teamId: 't-1', role: 'Parent', status: 'active', createdAt: '', updatedAt: '' },
      // Duplicate membership row should be deduplicated
      { organizationId: 'org-1', userId: 'u-eligible', teamId: 't-1', role: 'Parent', status: 'active', createdAt: '', updatedAt: '' },
    ]);

    vi.mocked(deviceRepo.getPreferences).mockImplementation(async (_org, userId) => ({
      weatherAlerts: true,
      practiceChanges: true,
      urgentAnnouncements: true,
      chatMessages: userId !== 'u-opted-out',
    }));

    vi.mocked(deviceRepo.listUserDevices).mockImplementation(async (_org, userId) => {
      if (userId === 'u-no-devices') {
        return [
          {
            organizationId: 'org-1',
            userId: 'u-no-devices',
            deviceId: 'old-phone',
            platform: 'ios',
            provider: 'expo',
            pushToken: 'ExponentPushToken[old]',
            enabled: false,
            disabledReason: 'DeviceNotRegistered',
            createdAt: '',
            updatedAt: '',
          },
        ];
      }
      return [
        {
          organizationId: 'org-1',
          userId: 'u-eligible',
          deviceId: 'phone-ok',
          platform: 'ios',
          provider: 'expo',
          pushToken: 'ExponentPushToken[ok]',
          enabled: true,
          createdAt: '',
          updatedAt: '',
        },
        {
          organizationId: 'org-1',
          userId: 'u-eligible',
          deviceId: 'phone-stale',
          platform: 'android',
          provider: 'expo',
          pushToken: 'ExponentPushToken[stale]',
          enabled: true,
          createdAt: '',
          updatedAt: '',
        },
        {
          organizationId: 'org-1',
          userId: 'u-eligible',
          deviceId: 'phone-rate-limited',
          platform: 'ios',
          provider: 'expo',
          pushToken: 'ExponentPushToken[rate]',
          enabled: true,
          createdAt: '',
          updatedAt: '',
        },
      ];
    });

    vi.mocked(pushDispatchPort.sendBatch).mockResolvedValueOnce([
      { to: 'ExponentPushToken[ok]', ok: true, id: 'tkt-1' },
      {
        to: 'ExponentPushToken[stale]',
        ok: false,
        errorCode: 'DeviceNotRegistered',
        errorMessage: 'Not registered',
      },
      {
        to: 'ExponentPushToken[rate]',
        ok: false,
        errorCode: 'MessageRateExceeded',
        errorMessage: 'Slow down',
      },
    ]);

    const result = await service.dispatchTeamEvent({
      organizationId: 'org-1',
      teamId: 't-1',
      category: 'chatMessages',
      title: 'Coach in #general',
      body: 'Meet at 5pm!',
      route: '/teams/t-1/chat?channelId=ch-1',
      authorUserId: 'u-author',
      channelId: 'ch-1',
      messageId: 'msg-9',
    });

    expect(result).toEqual({
      targetedUsers: 1,
      sentCount: 1,
      disabledCount: 1,
    });

    expect(pushDispatchPort.sendBatch).toHaveBeenCalledWith([
      expect.objectContaining({
        to: 'ExponentPushToken[ok]',
        title: 'Coach in #general',
        body: 'Meet at 5pm!',
        sound: 'default',
        data: {
          teamId: 't-1',
          route: '/teams/t-1/chat?channelId=ch-1',
          channelId: 'ch-1',
          messageId: 'msg-9',
        },
      }),
      expect.objectContaining({ to: 'ExponentPushToken[stale]' }),
      expect.objectContaining({ to: 'ExponentPushToken[rate]' }),
    ]);

    expect(deviceRepo.disableDevice).toHaveBeenCalledTimes(1);
    expect(deviceRepo.disableDevice).toHaveBeenCalledWith(
      'org-1',
      'u-eligible',
      'phone-stale',
      'DeviceNotRegistered',
    );
  });

  it('targets ONLY participantUserIds for supervised threads without querying full team membership', async () => {
    trace("FR-028-AC-2");
    const { deviceRepo, userTeamAccessRepo, pushDispatchPort } = createMocks();
    const service = new PushNotificationService(
      deviceRepo,
      userTeamAccessRepo,
      pushDispatchPort,
    );

    vi.mocked(deviceRepo.getPreferences).mockResolvedValue({
      weatherAlerts: true,
      practiceChanges: true,
      urgentAnnouncements: true,
      chatMessages: true,
    });
    vi.mocked(deviceRepo.listUserDevices).mockImplementation(async (_org, userId) => [
      {
        organizationId: 'org-1',
        userId,
        deviceId: `dev-${userId}`,
        platform: 'ios',
        provider: 'expo',
        pushToken: `ExponentPushToken[${userId}]`,
        enabled: true,
        createdAt: '',
        updatedAt: '',
      },
    ]);
    vi.mocked(pushDispatchPort.sendBatch).mockResolvedValueOnce([
      { to: 'ExponentPushToken[parent-1]', ok: true, id: 't1' },
      { to: 'ExponentPushToken[athlete-1]', ok: true, id: 't2' },
    ]);

    const result = await service.dispatchTeamEvent({
      organizationId: 'org-1',
      teamId: 't-1',
      category: 'chatMessages',
      title: 'Supervised Thread',
      body: 'Checking in about Saturday race.',
      route: '/teams/t-1/chat?channelId=sup-1',
      authorUserId: 'coach-1',
      channelId: 'sup-1',
      participantUserIds: ['coach-1', 'parent-1', 'athlete-1', '  ', 'parent-1'],
    });

    expect(userTeamAccessRepo.listByTeam).not.toHaveBeenCalled();
    expect(result).toEqual({
      targetedUsers: 2,
      sentCount: 2,
      disabledCount: 0,
    });
    expect(pushDispatchPort.sendBatch).toHaveBeenCalledWith([
      expect.objectContaining({
        to: 'ExponentPushToken[parent-1]',
        data: {
          teamId: 't-1',
          route: '/teams/t-1/chat?channelId=sup-1',
          channelId: 'sup-1',
        },
      }),
      expect.objectContaining({
        to: 'ExponentPushToken[athlete-1]',
      }),
    ]);
  });

  it('returns zero counts without calling pushDispatchPort when no eligible devices exist', async () => {
    trace("FR-028-AC-2");
    const { deviceRepo, userTeamAccessRepo, pushDispatchPort } = createMocks();
    const service = new PushNotificationService(
      deviceRepo,
      userTeamAccessRepo,
      pushDispatchPort,
    );

    vi.mocked(userTeamAccessRepo.listByTeam).mockResolvedValueOnce([]);

    const result = await service.dispatchTeamEvent({
      organizationId: 'org-1',
      teamId: 't-1',
      category: 'weatherAlerts',
      title: 'Weather Alert',
      body: 'Lightning delay',
      route: '/teams/t-1/practices',
    });

    expect(result).toEqual({
      targetedUsers: 0,
      sentCount: 0,
      disabledCount: 0,
    });
    expect(pushDispatchPort.sendBatch).not.toHaveBeenCalled();
  });
});

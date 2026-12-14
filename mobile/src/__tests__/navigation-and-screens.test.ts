import { describe, expect, it, vi } from 'vitest';
import {
  ApiClientError,
  InMemoryKeyValueStorage,
  OfflineStoreEngine,
  type ChatChannel,
  type ChatChannelSummary,
  type ChatMuteBlock,
  type ChatReadCursor,
  type ChatReport,
  type DeviceToken,
  type NotificationPreferences,
  type OnboardingStatus,
  type PracticeEvent,
  type PublicChatMessage,
  type TeamRaceSeasonOverview,
  type TrailheadPack,
  type UserRole,
} from '@squadlogic/shared';
import {
  BiometricLockError,
  BiometricMedicalGate,
  LapHaptics,
  MobileAuthClient,
  MobilePushClient,
  type BiometricAuthResult,
  type BiometricProvider,
  type HapticsProvider,
  type MobileAuthSession,
  type NotificationTapPayload,
  type PushNotificationProvider,
  type SecureTokenStorage,
  type SystemBrowserProvider,
  type SystemBrowserResult,
} from '../adapters/index.js';
import {
  canAccessMobileScreen,
  ForbiddenScreenError,
  getVisibleTabs,
  resolveAuthorizedDeepLink,
} from '../navigation/index.js';
import {
  AccountDeletionError,
  AccountScreenController,
  AuthScreenController,
  ChatScreenController,
  LapTapperScreenController,
  MOBILE_LEGAL_LINKS,
  SafeSportSupervisionError,
  ScheduleScreenController,
  TrailheadScreenController,
  type AccountScreenApiClient,
  type AuthScreenApiClient,
  type ChatScreenApiClient,
  type LapTapperRaceMetadata,
  type LapTapperScreenApiClient,
  type ScheduleScreenApiClient,
  type TrailheadScreenApiClient,
} from '../screens/index.js';
import rootLayoutManifest, {
  attachAuthorizedDeepLinkListener,
  createRootLayoutConfig,
  handleIncomingNotificationTap,
} from '../../app/_layout.js';
import tabsLayoutManifest, {
  createTabsLayoutConfig,
} from '../../app/(tabs)/_layout.js';
import accountTabRoute from '../../app/(tabs)/account.js';
import chatTabRoute from '../../app/(tabs)/chat.js';
import lapTapperTabRoute from '../../app/(tabs)/lap-tapper.js';
import scheduleTabRoute from '../../app/(tabs)/schedule.js';
import trailheadTabRoute from '../../app/(tabs)/trailhead.js';
import loginRoute from '../../app/login.js';
import { trace } from '../test-utils/trace.js';

function createSampleTrailheadPack(eventId = 'evt-1'): TrailheadPack {
  return {
    generatedAt: '2026-09-12T14:00:00.000Z',
    event: {
      eventId,
      organizationId: 'org-1',
      teamId: 'team-1',
      type: 'practice',
      title: 'Corner Canyon Practice',
      startsAt: '2026-09-12T22:00:00.000Z',
      endsAt: '2026-09-13T00:00:00.000Z',
      locationName: 'Equestrian Trailhead',
      trailheadUrl: 'https://maps.example/corner-canyon',
      trailSyncBooked: true,
      weatherStatus: 'scheduled',
      createdAt: '2026-09-01T00:00:00.000Z',
      updatedAt: '2026-09-01T00:00:00.000Z',
    },
    groups: [{ groupId: 'grp-a', name: 'Varsity Pines' }],
    riders: [
      {
        athleteId: 'ath-1',
        firstName: 'Maya',
        lastName: 'Lin',
        grade: 10,
        groupId: 'grp-a',
        groupName: 'Varsity Pines',
        emergencyContactName: 'Jordan Lin',
        emergencyContactPhone: '801-555-0142',
        allergies: 'Bee stings (EpiPen in pack)',
        medicalConditions: 'Mild asthma',
        medications: 'Albuterol inhaler',
        dietaryNotes: null,
      },
    ],
    attendance: [],
  };
}

function createSampleRaceMeta(): LapTapperRaceMetadata {
  return {
    raceId: 'race-1',
    raceName: 'Region 2 Soldier Hollow',
    raceDate: '2026-09-19',
    seasonYear: 2026,
    seriesStage: 'region_2',
  };
}

function createSampleRaceOverview(): TeamRaceSeasonOverview {
  return {
    teamId: 'team-1',
    seasonYear: 2026,
    raceId: 'race-1',
    availableSeasons: [2026],
    teamSeasonPoints: 1450,
    races: [
      {
        raceId: 'race-past',
        raceName: 'Region 1 Eagle Mountain',
        raceDate: '2026-08-29',
        seasonYear: 2026,
        seriesStage: 'region_1',
        totalEntries: 20,
        starters: 19,
        finishers: 19,
        dnsCount: 1,
        dnfCount: 0,
        totalTeamPoints: 700,
        podiums: 3,
      },
      {
        raceId: 'race-1',
        raceName: 'Region 2 Soldier Hollow',
        raceDate: '2026-09-19',
        seasonYear: 2026,
        seriesStage: 'region_2',
        totalEntries: 22,
        starters: 22,
        finishers: 22,
        dnsCount: 0,
        dnfCount: 0,
        totalTeamPoints: 750,
        podiums: 4,
      },
    ],
    results: [],
  };
}

function createMockBiometricProvider(authSuccess = true): BiometricProvider {
  return {
    hasHardwareAsync: vi.fn<() => Promise<boolean>>().mockResolvedValue(true),
    isEnrolledAsync: vi.fn<() => Promise<boolean>>().mockResolvedValue(true),
    authenticateAsync: vi
      .fn<() => Promise<BiometricAuthResult>>()
      .mockResolvedValue(
        authSuccess ? { success: true } : { success: false, error: 'user_cancel' },
      ),
  };
}

function createMockHapticsProvider() {
  const impactAsync = vi.fn<HapticsProvider['impactAsync']>().mockResolvedValue();
  const notificationAsync = vi
    .fn<HapticsProvider['notificationAsync']>()
    .mockResolvedValue();
  return {
    provider: { impactAsync, notificationAsync } satisfies HapticsProvider,
    impactAsync,
    notificationAsync,
  };
}

function createMemorySecureStorage(initialSession?: MobileAuthSession) {
  const map = new Map<string, string>();
  if (initialSession) {
    map.set('squadlogic_mobile_session_v1', JSON.stringify(initialSession));
  }
  const storage: SecureTokenStorage = {
    getItemAsync: vi.fn(async (key: string) => map.get(key) ?? null),
    setItemAsync: vi.fn(async (key: string, value: string) => {
      map.set(key, value);
    }),
    deleteItemAsync: vi.fn(async (key: string) => {
      map.delete(key);
    }),
  };
  return { storage, map };
}

function createMockPushProvider() {
  let listener: ((payload: NotificationTapPayload) => void) | null = null;
  const provider: PushNotificationProvider = {
    getPermissionsAsync: vi.fn(async () => ({ status: 'granted' as const })),
    requestPermissionsAsync: vi.fn(async () => ({ status: 'granted' as const })),
    getExpoPushTokenAsync: vi.fn(async () => ({
      data: 'ExponentPushToken[test-token-123]',
    })),
    addNotificationResponseListener: vi.fn((cb) => {
      listener = cb;
      return {
        remove: () => {
          listener = null;
        },
      };
    }),
  };

  return {
    provider,
    emitTap: (payload: NotificationTapPayload) => {
      listener?.(payload);
    },
  };
}

describe('Role-aware mobile navigation & deep-link authorization (FR-030-AC-4)', () => {
  it('gates Trailhead and Lap Tapper strictly to RideLeader+ while exposing Chat, Schedule, and Account to all roles', () => {
    trace("FR-030-AC-4");

    const nonFieldOpsRoles: Array<UserRole | undefined | null> = [
      'Parent',
      'Athlete',
      'TeamUser',
      'OrgUser',
      undefined,
      null,
    ];

    for (const role of nonFieldOpsRoles) {
      const tabs = getVisibleTabs(role);
      expect(tabs.map((t) => t.id)).toEqual(['chat', 'schedule', 'account']);
      expect(canAccessMobileScreen('trailhead', role)).toBe(false);
      expect(canAccessMobileScreen('lap-tapper', role)).toBe(false);
      expect(canAccessMobileScreen('chat', role)).toBe(true);
      expect(canAccessMobileScreen('schedule', role)).toBe(true);
      expect(canAccessMobileScreen('account', role)).toBe(true);
      expect(canAccessMobileScreen('onboarding', role)).toBe(true);
    }

    const fieldOpsRoles: UserRole[] = [
      'RideLeader',
      'TeamManager',
      'TeamAdmin',
      'OrgManager',
      'OrgAdmin',
      'SuperAdmin',
    ];

    for (const role of fieldOpsRoles) {
      const tabs = getVisibleTabs(role);
      expect(tabs.map((t) => t.id)).toEqual([
        'chat',
        'schedule',
        'trailhead',
        'lap-tapper',
        'account',
      ]);
      expect(canAccessMobileScreen('trailhead', role)).toBe(true);
      expect(canAccessMobileScreen('lap-tapper', role)).toBe(true);
    }
  });

  it('downgrades unauthorized Trailhead and Lap Tapper deep links safely to schedule while preserving teamId', () => {
    trace("FR-030-AC-4");

    expect(
      resolveAuthorizedDeepLink(
        { route: '/teams/team-42/trailhead/evt-9', teamId: 'team-42' },
        'Parent',
      ),
    ).toEqual({
      screen: 'schedule',
      params: { teamId: 'team-42' },
    });

    expect(
      resolveAuthorizedDeepLink(
        'squadlogic://teams/team-42/lap-tapper?eventId=race-3',
        'Athlete',
      ),
    ).toEqual({
      screen: 'schedule',
      params: { teamId: 'team-42' },
    });

    expect(
      resolveAuthorizedDeepLink(
        'squadlogic://teams/team-42/trailhead/evt-9',
        'RideLeader',
      ),
    ).toEqual({
      screen: 'trailhead',
      params: { teamId: 'team-42', eventId: 'evt-9' },
    });

    expect(
      resolveAuthorizedDeepLink(
        {
          route: '/teams/team-42/chat',
          channelId: 'chan-general',
          messageId: 'msg-5',
        },
        'Parent',
      ),
    ).toEqual({
      screen: 'chat',
      params: {
        teamId: 'team-42',
        channelId: 'chan-general',
        messageId: 'msg-5',
      },
    });
  });

  it('rejects constructing TrailheadScreenController or LapTapperScreenController for non-field-ops roles', () => {
    trace("FR-030-AC-4");

    const offlineStore = new OfflineStoreEngine(new InMemoryKeyValueStorage());
    const biometricGate = new BiometricMedicalGate(createMockBiometricProvider());
    const { provider: hapticsProvider } = createMockHapticsProvider();
    const lapHaptics = new LapHaptics(hapticsProvider);
    const scope = {
      userId: 'user-parent',
      organizationId: 'org-1',
      teamId: 'team-1',
    };

    const trailheadApi: TrailheadScreenApiClient = {
      getTrailheadPack: vi.fn(),
      submitAttendance: vi.fn(),
    };
    const lapApi: LapTapperScreenApiClient = {
      listRaceEvents: vi.fn(),
      submitRaceLap: vi.fn(),
    };

    for (const role of ['Parent', 'Athlete', 'TeamUser', 'OrgUser', undefined] as const) {
      expect(
        () =>
          new TrailheadScreenController({
            scope,
            effectiveRole: role,
            apiClient: trailheadApi,
            offlineStore,
            biometricGate,
          }),
      ).toThrowError(ForbiddenScreenError);

      expect(
        () =>
          new LapTapperScreenController({
            scope,
            effectiveRole: role,
            apiClient: lapApi,
            offlineStore,
            lapHaptics,
          }),
      ).toThrowError(ForbiddenScreenError);
    }
  });
});

describe('Trailhead Face ID medical cards & Lap Tapper offline haptics (FR-030-AC-3)', () => {
  it('caches trailhead pack offline, gates medical cards behind Face ID, auto-relocks on background/team switch, and exposes quarantined mutations', async () => {
    trace("FR-030-AC-3");

    let currentTime = Date.parse('2026-09-12T15:00:00.000Z');
    const storage = new InMemoryKeyValueStorage();
    const offlineStore = new OfflineStoreEngine(storage, {
      now: () => currentTime,
    });
    const biometricProvider = createMockBiometricProvider(true);
    const biometricGate = new BiometricMedicalGate(biometricProvider, {
      now: () => currentTime,
    });
    const pack = createSampleTrailheadPack('evt-1');

    const submitAttendance = vi
      .fn<TrailheadScreenApiClient['submitAttendance']>()
      .mockResolvedValueOnce({ synced: 1, skipped: 0, items: [] })
      .mockRejectedValueOnce(new ApiClientError('Forbidden team', 403));

    const apiClient: TrailheadScreenApiClient = {
      getTrailheadPack: vi
        .fn<TrailheadScreenApiClient['getTrailheadPack']>()
        .mockResolvedValueOnce(pack)
        .mockRejectedValueOnce(new Error('Network offline')),
      submitAttendance,
    };

    const controller = new TrailheadScreenController({
      scope: { userId: 'coach-1', organizationId: 'org-1', teamId: 'team-1' },
      effectiveRole: 'RideLeader',
      apiClient,
      offlineStore,
      biometricGate,
      now: () => currentTime,
    });

    expect(controller.minTouchTargetPt).toBe(56);

    // 1. Loads pack from network & caches offline
    const loaded = await controller.loadPack('evt-1');
    expect(loaded.source).toBe('network');
    expect(loaded.pack.riders).toHaveLength(1);

    // 2. Falls back to cached pack when offline in the canyon
    const cachedLoad = await controller.loadPack('evt-1');
    expect(cachedLoad.source).toBe('cache');
    expect(cachedLoad.pack.event.eventId).toBe('evt-1');

    // 3. Refuses medical card read before Face ID unlock
    await expect(controller.revealAthleteMedicalCard('ath-1')).rejects.toThrow(
      BiometricLockError,
    );

    // 4. Unlocks with Face ID and reads medical card
    expect(await controller.unlockMedicalCards()).toBe(true);
    const card = await controller.revealAthleteMedicalCard('ath-1');
    expect(card.allergies).toBe('Bee stings (EpiPen in pack)');
    expect(card.emergencyContactPhone).toBe('801-555-0142');

    // 5. Auto-relocks when backgrounded
    controller.onBackground();
    expect(controller.isMedicalCardsUnlocked()).toBe(false);
    await expect(controller.revealAthleteMedicalCard('ath-1')).rejects.toThrow(
      BiometricLockError,
    );

    // 6. Auto-relocks on team switch
    expect(await controller.unlockMedicalCards()).toBe(true);
    controller.onTeamSwitch('team-2');
    expect(controller.isMedicalCardsUnlocked()).toBe(false);
    await expect(controller.revealAthleteMedicalCard('ath-1')).rejects.toThrow(
      BiometricLockError,
    );

    // 7. Offline attendance check-in/check-out & outbox replay with 403 quarantine banner
    await controller.checkInAthlete('evt-1', {
      athleteId: 'ath-1',
      abcdePassed: true,
      clientMutationId: 'mut-checkin',
    });
    currentTime += 60_000;
    await controller.checkOutAthlete('evt-1', {
      athleteId: 'ath-1',
      clientMutationId: 'mut-checkout-403',
    });

    const replay = await controller.replayOutbox();
    expect(replay.result.succeeded).toBe(1);
    expect(replay.result.quarantined).toBe(1);
    expect(replay.quarantinedBanner.hasBanner).toBe(true);
    expect(replay.quarantinedBanner.count).toBe(1);
    expect(controller.getQuarantinedCount()).toBe(1);
    expect(replay.quarantinedBanner.items[0]?.statusCode).toBe(403);

    // 8. Dismissing quarantined banner removes it cleanly
    expect(await controller.dismissQuarantined('mut-checkout-403')).toBe(true);
    expect(controller.getQuarantinedCount()).toBe(0);
  });

  it('records Lap Tapper splits offline with 56pt touch targets, triggers haptics on tap/undo/sync/quarantine', async () => {
    trace("FR-030-AC-3");

    const storage = new InMemoryKeyValueStorage();
    const offlineStore = new OfflineStoreEngine(storage);
    const { provider: hapticsProvider, impactAsync, notificationAsync } =
      createMockHapticsProvider();
    const lapHaptics = new LapHaptics(hapticsProvider);
    const race = createSampleRaceMeta();

    const submitRaceLap = vi
      .fn<LapTapperScreenApiClient['submitRaceLap']>()
      .mockResolvedValueOnce({
        raceId: race.raceId,
        synced: 1,
        skipped: 0,
        results: [],
      })
      .mockResolvedValueOnce({
        raceId: race.raceId,
        synced: 1,
        skipped: 0,
        results: [],
      })
      .mockRejectedValueOnce(new ApiClientError('Race closed', 404));

    const apiClient: LapTapperScreenApiClient = {
      listRaceEvents: vi
        .fn<LapTapperScreenApiClient['listRaceEvents']>()
        .mockResolvedValueOnce(createSampleRaceOverview())
        .mockRejectedValueOnce(new Error('Offline at venue')),
      submitRaceLap,
    };

    const controller = new LapTapperScreenController({
      scope: { userId: 'coach-1', organizationId: 'org-1', teamId: 'team-1' },
      effectiveRole: 'TeamManager',
      apiClient,
      offlineStore,
      lapHaptics,
    });

    expect(controller.minTouchTargetPt).toBe(56);

    // Cache race pack online, then load offline
    const onlinePack = await controller.loadRacePack(race);
    expect(onlinePack.source).toBe('network');
    const offlinePack = await controller.loadRacePack(race);
    expect(offlinePack.source).toBe('cache');

    // Tap lap 1 & lap 2 -> heavy haptic each tap
    const lap1 = await controller.recordLapTap({
      race,
      athleteId: 'ath-1',
      athleteName: 'Maya Lin',
      lapSplitSeconds: 842,
    });
    expect(lap1.lapNumber).toBe(1);
    expect(lap1.minTouchTargetPt).toBe(56);
    expect(impactAsync).toHaveBeenLastCalledWith('heavy');

    const lap2 = await controller.recordLapTap({
      race,
      athleteId: 'ath-1',
      lapSplitSeconds: 865,
    });
    expect(lap2.lapSplitsSeconds).toEqual([842, 865]);
    expect(lap2.totalTimeSeconds).toBe(1707);

    // Undo last lap -> light haptic
    const undone = await controller.undoLastLap(race, 'ath-1');
    expect(undone.undoneSplitSeconds).toBe(865);
    expect(undone.lapSplitsSeconds).toEqual([842]);
    expect(impactAsync).toHaveBeenLastCalledWith('light');

    // Replay when online: 2 succeed, 3rd returns 404 -> quarantine warning haptic!
    const replayWithQuarantine = await controller.replayOutbox();
    expect(replayWithQuarantine.result.succeeded).toBe(2);
    expect(replayWithQuarantine.result.quarantined).toBe(1);
    expect(replayWithQuarantine.quarantinedBanner.count).toBe(1);
    expect(notificationAsync).toHaveBeenLastCalledWith('warning');

    // Clean replay triggers success haptic
    submitRaceLap.mockResolvedValueOnce({
      raceId: race.raceId,
      synced: 1,
      skipped: 0,
      results: [],
    });
    await controller.recordLapTap({
      race,
      athleteId: 'ath-1',
      lapSplitSeconds: 850,
    });
    const cleanReplay = await controller.replayOutbox();
    expect(cleanReplay.result.succeeded).toBe(1);
    expect(cleanReplay.result.quarantined).toBe(0);
    expect(notificationAsync).toHaveBeenLastCalledWith('success');
  });
});

describe('Auth, Chat (SafeSport + Apple 1.2), Schedule, Account (Apple 5.1.1(v)), and Expo Router manifest (FR-030-AC-4)', () => {
  it('AuthScreenController handles Apple/Google OAuth, invite join, legal links, and post-login bootstrap', async () => {
    trace("FR-030-AC-4");

    const session: MobileAuthSession = {
      accessToken: 'access-123',
      idToken: 'id-123',
      refreshToken: 'refresh-123',
      expiresAt: Date.now() + 3600_000,
      userId: 'user-1',
    };
    const { storage: secureStorage } = createMemorySecureStorage(session);

    const browser: SystemBrowserProvider = {
      openAuthSessionAsync: vi.fn(
        async (url: string): Promise<SystemBrowserResult> => {
          const parsed = new URL(url);
          const state = parsed.searchParams.get('state') ?? '';
          return {
            type: 'success',
            url: `squadlogic://auth/callback?code=auth-code-1&state=${encodeURIComponent(state)}`,
          };
        },
      ),
    };

    const mobileAuthClient = new MobileAuthClient(secureStorage, browser, {
      cognitoDomain: 'auth.squadlogic.io',
      cognitoClientId: 'mobile-client-id',
    });

    const kv = new InMemoryKeyValueStorage();
    const offlineStore = new OfflineStoreEngine(kv);
    await offlineStore.savePack(
      { userId: 'user-1', organizationId: 'org-1', teamId: 'team-stale' },
      'trailhead',
      'evt-old',
      { stale: true },
    );
    await offlineStore.savePack(
      { userId: 'user-1', organizationId: 'org-1', teamId: 'team-active' },
      'trailhead',
      'evt-keep',
      { active: true },
    );

    const { provider: pushProvider } = createMockPushProvider();
    const mobilePushClient = new MobilePushClient(pushProvider, kv, {
      generateDeviceId: () => 'dev-1',
    });

    const onboardingStatus: OnboardingStatus = {
      hasOrganization: true,
      organizationId: 'org-1',
      organizationName: 'Wasatch Cycling',
      teamId: 'team-active',
      role: 'RideLeader',
      teamMemberships: [
        { teamId: 'team-active', teamName: 'Wasatch Devo', role: 'RideLeader' },
      ],
      email: 'coach@wasatch.org',
      pendingInvitations: [],
    };

    const apiClient: AuthScreenApiClient = {
      getOnboardingStatus: vi.fn(async () => onboardingStatus),
      joinInvitation: vi.fn(async ({ code }) => ({
        organizationId: 'org-1',
        organizationName: 'Wasatch Cycling',
        teamId: 'team-active',
        teamName: 'Wasatch Devo',
        role: 'Parent',
        teamAssignments: [],
        ...(code ? {} : {}),
      })),
      registerDevice: vi.fn(async (dto): Promise<DeviceToken> => ({
        organizationId: 'org-1',
        userId: 'user-1',
        deviceId: dto.deviceId,
        platform: dto.platform,
        provider: dto.provider,
        pushToken: dto.pushToken,
        enabled: true,
        createdAt: '2026-09-10T00:00:00.000Z',
        updatedAt: '2026-09-10T00:00:00.000Z',
      })),
      deleteDevice: vi.fn(async () => undefined),
    };

    const controller = new AuthScreenController({
      mobileAuthClient,
      apiClient,
      mobilePushClient,
      offlineStore,
    });

    expect(controller.getLegalLinks()).toEqual({
      privacyPolicyUrl: 'https://squadlogic.io/privacy',
      termsOfServiceUrl: 'https://squadlogic.io/terms',
    });

    const appleResult = await controller.signInWithApple();
    expect(appleResult.status).toBe('success');
    if (appleResult.status === 'success') {
      expect(appleResult.provider).toBe('SignInWithApple');
      expect(appleResult.code).toBe('auth-code-1');
    }

    const googleResult = await controller.signInWithGoogle();
    expect(googleResult.status).toBe('success');
    if (googleResult.status === 'success') {
      expect(googleResult.provider).toBe('Google');
    }

    const joined = await controller.joinWithInviteCode('  INVITE-777  ');
    expect(apiClient.joinInvitation).toHaveBeenCalledWith({ code: 'INVITE-777' });
    expect(joined.organizationId).toBe('org-1');

    const boot = await controller.bootstrapSession({ platform: 'ios' });
    expect(boot.effectiveRole).toBe('RideLeader');
    expect(boot.visibleTabs.map((t) => t.id)).toContain('trailhead');
    expect(boot.registeredDevice?.deviceId).toBe('dev-1');
    expect(boot.purgedOfflineItems).toBe(1);
    expect(
      await offlineStore.getPack(
        { userId: 'user-1', organizationId: 'org-1', teamId: 'team-stale' },
        'trailhead',
        'evt-old',
      ),
    ).toBeNull();
    expect(
      await offlineStore.getPack(
        { userId: 'user-1', organizationId: 'org-1', teamId: 'team-active' },
        'trailhead',
        'evt-keep',
      ),
    ).not.toBeNull();
  });

  it('ChatScreenController supports SafeSport supervised threads (422), Apple 1.2 report/mute/block immediate hiding, replies, and read cursors', async () => {
    trace("FR-030-AC-4");

    const channel: ChatChannelSummary = {
      organizationId: 'org-1',
      teamId: 'team-1',
      channelId: 'chan-gen',
      type: 'general',
      name: 'General',
      createdByUserId: 'coach-1',
      createdAt: '2026-09-01T00:00:00.000Z',
      updatedAt: '2026-09-01T00:00:00.000Z',
      unreadCount: 2,
      isMuted: false,
    };

    const msgGood: PublicChatMessage = {
      organizationId: 'org-1',
      teamId: 'team-1',
      channelId: 'chan-gen',
      messageId: 'msg-1',
      authorUserId: 'coach-1',
      authorName: 'Coach Sam',
      authorRole: 'RideLeader',
      body: 'Helmet check at 5:15pm',
      replyCount: 0,
      reportedCount: 0,
      isDeleted: false,
      createdAt: '2026-09-10T10:00:00.000Z',
    };

    const msgAbusive: PublicChatMessage = {
      ...msgGood,
      messageId: 'msg-2',
      authorUserId: 'bad-user',
      authorName: 'Spammer',
      body: 'Inappropriate content',
    };

    const apiClient: ChatScreenApiClient = {
      listChatChannels: vi.fn(async () => ({ items: [channel] })),
      listChatMessages: vi.fn(async () => ({
        items: [msgGood, msgAbusive],
        latestMessageId: 'msg-2',
      })),
      listChatReplies: vi.fn(async () => ({
        parent: msgGood,
        items: [
          {
            ...msgAbusive,
            messageId: 'reply-1',
            parentMessageId: 'msg-1',
          },
        ],
      })),
      postChatMessage: vi.fn(async (_t, _c, payload) => ({
        ...msgGood,
        messageId: payload.parentMessageId ? 'reply-2' : 'msg-3',
        parentMessageId: payload.parentMessageId,
        body: payload.body,
      })),
      deleteChatMessage: vi.fn(async () => ({
        ...msgGood,
        isDeleted: true,
        body: '[deleted]',
      })),
      createSupervisedThread: vi
        .fn<ChatScreenApiClient['createSupervisedThread']>()
        .mockRejectedValueOnce(
          new ApiClientError(
            'Minor athlete requires a linked Parent account',
            422,
            'SAFESPORT_SUPERVISION_REQUIRED',
          ),
        )
        .mockResolvedValueOnce({
          organizationId: 'org-1',
          teamId: 'team-1',
          channelId: 'chan-sup-1',
          type: 'supervised',
          name: 'Maya Lin Check-in',
          athleteId: 'ath-1',
          participantUserIds: ['coach-1', 'parent-1', 'ath-user-1'],
          createdByUserId: 'coach-1',
          createdAt: '2026-09-10T12:00:00.000Z',
          updatedAt: '2026-09-10T12:00:00.000Z',
        } satisfies ChatChannel),
      reportChatMessage: vi.fn(
        async (_t, cId, mId, reason): Promise<ChatReport> => ({
          organizationId: 'org-1',
          teamId: 'team-1',
          reportId: 'rep-1',
          channelId: cId,
          messageId: mId,
          reporterUserId: 'user-1',
          reason,
          status: 'open',
          createdAt: '2026-09-10T12:00:00.000Z',
          updatedAt: '2026-09-10T12:00:00.000Z',
        }),
      ),
      markChatChannelRead: vi.fn(
        async (_t, cId, lastReadMessageId): Promise<ChatReadCursor> => ({
          organizationId: 'org-1',
          userId: 'user-1',
          channelId: cId,
          lastReadAt: '2026-09-10T12:01:00.000Z',
          lastReadMessageId,
        }),
      ),
      muteChatChannel: vi.fn(
        async (targetId): Promise<ChatMuteBlock> => ({
          organizationId: 'org-1',
          userId: 'user-1',
          kind: 'mute_channel',
          targetId,
          createdAt: '2026-09-10T12:01:00.000Z',
        }),
      ),
      unmuteChatChannel: vi.fn(async () => undefined),
      blockChatUser: vi.fn(
        async (targetId): Promise<ChatMuteBlock> => ({
          organizationId: 'org-1',
          userId: 'user-1',
          kind: 'block_user',
          targetId,
          createdAt: '2026-09-10T12:01:00.000Z',
        }),
      ),
      unblockChatUser: vi.fn(async () => undefined),
    };

    const controller = new ChatScreenController({ teamId: 'team-1', apiClient });

    await controller.loadChannels();
    const messages = await controller.loadMessages('chan-gen');
    expect(messages.items).toHaveLength(2);
    await controller.loadReplies('chan-gen', 'msg-1');
    expect(controller.getVisibleReplies('msg-1')).toHaveLength(1);

    // SafeSport 422 error surfaces clearly when minor has no linked Parent
    await expect(
      controller.createSupervisedThread({ athleteId: 'ath-orphan' }),
    ).rejects.toThrow(SafeSportSupervisionError);

    // Succeeds when minor has linked Parent
    const supervised = await controller.createSupervisedThread({
      athleteId: 'ath-1',
    });
    expect(supervised.type).toBe('supervised');

    // Apple Guideline 1.2: report message, block user -> hides immediately locally
    const report = await controller.reportMessage(
      'chan-gen',
      'msg-2',
      'Harassment',
    );
    expect(report.status).toBe('open');

    await controller.muteOrBlockUser({
      kind: 'block_user',
      targetUserId: 'bad-user',
    });
    expect(controller.getVisibleMessages('chan-gen').map((m) => m.messageId)).toEqual([
      'msg-1',
    ]);
    expect(controller.getVisibleReplies('msg-1')).toEqual([]);

    // Mute channel & mark read
    await controller.muteOrBlockUser({
      kind: 'mute_channel',
      channelId: 'chan-gen',
    });
    await controller.markChannelRead('chan-gen', 'msg-1');
    const updatedGeneral = controller
      .getChannels()
      .find((c) => c.channelId === 'chan-gen');
    expect(updatedGeneral?.isMuted).toBe(true);
    expect(updatedGeneral?.unreadCount).toBe(0);

    // Post reply & soft delete
    const reply = await controller.postMessage('chan-gen', 'See you there', 'msg-1');
    expect(reply.parentMessageId).toBe('msg-1');
    const deleted = await controller.deleteMessage('chan-gen', 'msg-1');
    expect(deleted.isDeleted).toBe(true);
  });

  it('ScheduleScreenController splits upcoming vs. past events/races and gates field-ops quick targets', async () => {
    trace("FR-030-AC-4");

    const nowMs = Date.parse('2026-09-10T12:00:00.000Z');
    const pastEvent: PracticeEvent = {
      eventId: 'evt-past',
      organizationId: 'org-1',
      teamId: 'team-1',
      type: 'practice',
      title: 'Past Practice',
      startsAt: '2026-09-05T17:00:00.000Z',
      endsAt: '2026-09-05T19:00:00.000Z',
      locationName: 'Round Valley',
      trailSyncBooked: false,
      weatherStatus: 'scheduled',
      createdAt: '2026-09-01T00:00:00.000Z',
      updatedAt: '2026-09-01T00:00:00.000Z',
    };
    const upcomingEvent: PracticeEvent = {
      ...pastEvent,
      eventId: 'evt-upcoming',
      title: 'Upcoming Practice',
      startsAt: '2026-09-12T17:00:00.000Z',
      endsAt: '2026-09-12T19:00:00.000Z',
    };

    const apiClient: ScheduleScreenApiClient = {
      listTeamEvents: vi.fn(async () => ({ items: [upcomingEvent, pastEvent] })),
      listRaceEvents: vi.fn(async () => createSampleRaceOverview()),
    };

    const parentSchedule = new ScheduleScreenController({
      teamId: 'team-1',
      effectiveRole: 'Parent',
      apiClient,
      now: () => nowMs,
    });
    const parentSnap = await parentSchedule.loadSchedule();
    expect(parentSnap.canOpenFieldOps).toBe(false);
    expect(parentSnap.upcomingEvents.map((i) => i.event.eventId)).toEqual([
      'evt-upcoming',
    ]);
    expect(parentSnap.pastEvents.map((i) => i.event.eventId)).toEqual([
      'evt-past',
    ]);
    expect(parentSnap.upcomingEvents[0]?.trailheadTarget).toBeNull();
    expect(parentSnap.upcomingRaces.map((r) => r.race.raceId)).toEqual(['race-1']);
    expect(parentSnap.pastRaces.map((r) => r.race.raceId)).toEqual(['race-past']);
    expect(parentSnap.upcomingRaces[0]?.lapTapperTarget).toBeNull();

    const coachSchedule = new ScheduleScreenController({
      teamId: 'team-1',
      effectiveRole: 'RideLeader',
      apiClient,
      now: () => nowMs,
    });
    const coachSnap = await coachSchedule.loadSchedule();
    expect(coachSnap.canOpenFieldOps).toBe(true);
    expect(coachSnap.upcomingEvents[0]?.trailheadTarget).toEqual({
      screen: 'trailhead',
      params: { teamId: 'team-1', eventId: 'evt-upcoming' },
    });
    expect(coachSnap.upcomingRaces[0]?.lapTapperTarget).toEqual({
      screen: 'lap-tapper',
      params: { teamId: 'team-1', eventId: 'race-1' },
    });
  });

  it('AccountScreenController manages preferences, theme, push toggle, and Apple 5.1.1(v) DELETE /me/account with 409 last-OrgAdmin preservation', async () => {
    trace("FR-030-AC-4");

    const session: MobileAuthSession = {
      accessToken: 'tok-abc',
      idToken: 'id-abc',
      refreshToken: 'ref-abc',
      expiresAt: Date.now() + 3600_000,
      userId: 'admin-1',
    };
    const { storage: secureStorage, map: secureMap } =
      createMemorySecureStorage(session);
    const mobileAuthClient = new MobileAuthClient(
      secureStorage,
      {
        openAuthSessionAsync: vi.fn(async () => ({ type: 'cancel' as const })),
      },
      { cognitoDomain: 'auth.squadlogic.io', cognitoClientId: 'cid' },
    );

    const kv = new InMemoryKeyValueStorage();
    const offlineStore = new OfflineStoreEngine(kv);
    await offlineStore.savePack(
      { userId: 'admin-1', organizationId: 'org-1', teamId: 'team-1' },
      'trailhead',
      'evt-1',
      { cached: true },
    );

    const { provider: pushProvider } = createMockPushProvider();
    const mobilePushClient = new MobilePushClient(pushProvider, kv, {
      generateDeviceId: () => 'dev-acct',
    });

    const prefs: NotificationPreferences = {
      weatherAlerts: true,
      practiceChanges: true,
      urgentAnnouncements: true,
      chatMessages: true,
    };

    const deleteOwnAccount = vi
      .fn<AccountScreenApiClient['deleteOwnAccount']>()
      .mockRejectedValueOnce(
        new ApiClientError(
          'Cannot delete the last OrgAdmin for an organization',
          409,
        ),
      )
      .mockResolvedValueOnce({ deleted: true });

    const apiClient: AccountScreenApiClient = {
      getNotificationPreferences: vi.fn(async () => prefs),
      updateNotificationPreferences: vi.fn(async (patch) => ({
        ...prefs,
        ...patch,
      })),
      registerDevice: vi.fn(async (dto): Promise<DeviceToken> => ({
        organizationId: 'org-1',
        userId: 'admin-1',
        deviceId: dto.deviceId,
        platform: dto.platform,
        provider: dto.provider,
        pushToken: dto.pushToken,
        enabled: true,
        createdAt: '2026-09-10T00:00:00.000Z',
        updatedAt: '2026-09-10T00:00:00.000Z',
      })),
      deleteDevice: vi.fn(async () => undefined),
      deleteOwnAccount,
    };

    const biometricGate = new BiometricMedicalGate(createMockBiometricProvider());
    await biometricGate.unlock({ userId: 'admin-1', teamId: 'team-1' });

    const controller = new AccountScreenController({
      apiClient,
      mobileAuthClient,
      mobilePushClient,
      offlineStore,
      biometricGate,
    });

    expect(controller.getLegalLinks()).toEqual(MOBILE_LEGAL_LINKS);
    expect((await controller.loadNotificationPreferences()).weatherAlerts).toBe(
      true,
    );
    const updatedPrefs = await controller.updateNotificationPreferences({
      chatMessages: false,
    });
    expect(updatedPrefs.chatMessages).toBe(false);

    // Appearance preference
    const darkTheme = controller.setThemePreference('dark');
    expect(darkTheme.isDark).toBe(true);
    const systemLight = controller.setThemePreference('system', 'light');
    expect(systemLight.isDark).toBe(false);

    // Push device toggle on
    const reg = await controller.setPushRegistrationEnabled(true, 'ios');
    expect(reg.enabled).toBe(true);
    expect((await controller.getPushRegistrationStatus()).registered).toBe(true);

    // Wrong confirmation rejected without touching API or storage
    await expect(controller.deleteMyAccount('delete')).rejects.toMatchObject({
      code: 'CONFIRMATION_REQUIRED',
      status: 400,
    });
    expect(deleteOwnAccount).not.toHaveBeenCalled();

    // 409 Last OrgAdmin error preserves SecureStore tokens & offline store!
    await expect(controller.deleteMyAccount('DELETE')).rejects.toThrow(
      AccountDeletionError,
    );
    expect(secureMap.has('squadlogic_mobile_session_v1')).toBe(true);
    expect(
      await offlineStore.getPack(
        { userId: 'admin-1', organizationId: 'org-1', teamId: 'team-1' },
        'trailhead',
        'evt-1',
      ),
    ).not.toBeNull();
    expect(biometricGate.isUnlocked({ userId: 'admin-1', teamId: 'team-1' })).toBe(
      true,
    );

    // Successful DELETE /me/account wipes offline store, unregisters device, locks biometrics, and clears SecureStore
    const outcome = await controller.deleteMyAccount('DELETE');
    expect(outcome.deleted).toBe(true);
    expect(outcome.deviceUnregistered).toBe(true);
    expect(outcome.offlineItemsWiped).toBe(1);
    expect(secureMap.has('squadlogic_mobile_session_v1')).toBe(false);
    expect(biometricGate.isUnlocked({ userId: 'admin-1', teamId: 'team-1' })).toBe(
      false,
    );
    expect(
      await offlineStore.getPack(
        { userId: 'admin-1', organizationId: 'org-1', teamId: 'team-1' },
        'trailhead',
        'evt-1',
      ),
    ).toBeNull();
  });

  it('Expo Router app manifests wire root layout, role-aware tabs, and push deep-link listener cleanly', () => {
    trace("FR-030-AC-4");

    const rootConfig = createRootLayoutConfig(true, {
      themePreference: 'dark',
    });
    expect(rootConfig.initialRouteName).toBe('(tabs)');
    expect(rootConfig.scheme).toBe('squadlogic');
    expect(rootConfig.theme.isDark).toBe(true);
    expect(rootLayoutManifest.name).toBe('_layout');

    expect(loginRoute.providers).toEqual(['SignInWithApple', 'Google']);
    expect(loginRoute.legalLinks).toEqual(MOBILE_LEGAL_LINKS);

    const parentTabs = createTabsLayoutConfig('Parent');
    expect(parentTabs.tabs.map((t) => t.id)).toEqual([
      'chat',
      'schedule',
      'account',
    ]);
    const staffTabs = createTabsLayoutConfig('OrgAdmin');
    expect(staffTabs.tabs.map((t) => t.id)).toEqual([
      'chat',
      'schedule',
      'trailhead',
      'lap-tapper',
      'account',
    ]);
    expect(tabsLayoutManifest.name).toBe('(tabs)/_layout');

    expect(chatTabRoute.route).toBe('/(tabs)/chat');
    expect(scheduleTabRoute.route).toBe('/(tabs)/schedule');
    expect(trailheadTabRoute.minTouchTargetPt).toBe(56);
    expect(lapTapperTabRoute.minTouchTargetPt).toBe(56);
    expect(accountTabRoute.legalLinks).toEqual(MOBILE_LEGAL_LINKS);

    const { provider: pushProvider, emitTap } = createMockPushProvider();
    const pushClient = new MobilePushClient(
      pushProvider,
      new InMemoryKeyValueStorage(),
    );

    const navigated: string[] = [];
    const sub = attachAuthorizedDeepLinkListener(
      pushClient,
      () => 'Parent',
      (res) => navigated.push(`${res.routePath}:${res.target.params.teamId ?? ''}`),
    );

    emitTap({
      data: { route: '/teams/team-9/trailhead/evt-1', teamId: 'team-9' },
    });
    expect(navigated).toEqual(['/(tabs)/schedule:team-9']);
    sub.remove();

    const tapRes = handleIncomingNotificationTap(
      pushClient,
      { data: { route: '/teams/team-9/trailhead/evt-1' } },
      'RideLeader',
    );
    expect(tapRes.routePath).toBe('/(tabs)/trailhead');
    expect(tapRes.target.params).toEqual({ teamId: 'team-9', eventId: 'evt-1' });
  });
});

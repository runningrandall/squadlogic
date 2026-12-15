/**
 * Interactive Mobile App State & Demo Mode Context (`mobile/src/state/mobile-app-context.tsx`).
 *
 * Connects the React Native UI directly to SquadLogic's real hexagonal adapters:
 * - `resolveMobileTheme` (Uinta Pine & Sandstone Light/Dark)
 * - `BiometricMedicalGate` + `createExpoBiometricProvider` + `AppState` auto-relock
 * - `LapHaptics` + `createExpoHapticsProvider`
 * - `OfflineStoreEngine` (SQLite on native with in-memory fallback on web) + interactive
 *   Simulate Offline / Airplane Mode toggle & Outbox replay
 * - Interactive Demo Mode state for Chat (SafeSport + Apple 1.2 moderation), Schedule,
 *   Trailhead Check-In, Race Day Lap Tapper, Role Switching, and Account Deletion (Apple 5.1.1(v))
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, Platform, useColorScheme, type AppStateStatus } from 'react-native';
import {
  InMemoryKeyValueStorage,
  OfflineStoreEngine,
  isFieldOpsRole,
  type OfflineScope,
  type ResolvedColorScheme,
  type ThemePreference,
  type UserRole,
} from '@squadlogic/shared';
import {
  BiometricMedicalGate,
  LapHaptics,
  MobileSqliteStorageAdapter,
  createExpoBiometricProvider,
  createExpoHapticsProvider,
  createExpoSqliteBackend,
  createMobileOfflineStore,
  type BiometricProvider,
} from '../adapters/index.js';
import { resolveMobileTheme, type MobileTheme } from '../theme/theme.js';
import {
  DEMO_TEAM,
  addChannelMember,
  buildSupervisedParticipants,
  createInitialDemoChannels,
  createInitialDemoDirectory,
  createInitialDemoMessages,
  createInitialDemoRiders,
  createInitialDemoSchedule,
  createInitialNotificationPreferences,
  formatClockLabel,
  normalizeChannelSlug,
  removeChannelMember,
  type DemoChatChannel,
  type DemoChatMessage,
  type DemoLapSplit,
  type DemoNotificationPreferences,
  type DemoRiderMedicalCard,
  type DemoScheduleEvent,
  type DemoTeamMember,
  type DemoYouthRider,
  type TrailheadAttendanceStatus,
} from './demo-data.js';

export type SessionMode = 'signed_out' | 'demo' | 'live';

export interface MobileSessionState {
  readonly mode: SessionMode;
  readonly role: UserRole;
  readonly userId: string;
  readonly userName: string;
  readonly email: string;
  readonly teamName: string;
  readonly teamId: string;
  readonly organizationId: string;
}

export interface SyncOutboxSummary {
  readonly syncedCount: number;
  readonly remainingCount: number;
  readonly message: string;
}

export interface MobileAppContextValue {
  // Session & Identity
  readonly session: MobileSessionState;
  readonly isFieldOps: boolean;
  enterDemoMode: (preset: 'coach' | 'parent') => void;
  signInLivePreview: (provider: 'Apple' | 'Google' | 'Invite', detail?: string) => void;
  switchDemoRole: (nextRole: UserRole) => void;
  signOut: () => Promise<void>;
  deleteDemoAccount: (confirmation: string) => Promise<{ ok: boolean; error?: string }>;

  // Theme & Appearance
  readonly themePreference: ThemePreference;
  readonly theme: MobileTheme;
  setThemePreference: (next: ThemePreference) => void;

  // Offline Store & Airplane Mode Simulation
  readonly isOfflineSimulated: boolean;
  readonly pendingOutboxCount: number;
  readonly lastSyncBanner: string | null;
  setOfflineSimulated: (offline: boolean) => void;
  syncOutbox: () => Promise<SyncOutboxSummary>;

  // Biometric Medical Card Gate (FR-030-AC-3)
  readonly isMedicalUnlocked: boolean;
  readonly biometricNotice: string | null;
  unlockMedicalCards: (options?: { allowSimulatedFallback?: boolean }) => Promise<boolean>;
  lockMedicalCards: () => void;
  readRiderMedicalCard: (athleteId: string) => Promise<DemoRiderMedicalCard | null>;

  // Chat (SafeSport + Apple Guideline 1.2 + Slack Workspace Membership)
  readonly teamDirectory: readonly DemoTeamMember[];
  readonly channels: readonly DemoChatChannel[];
  readonly messages: readonly DemoChatMessage[];
  readonly blockedUserIds: readonly string[];
  readonly reportedMessageIds: readonly string[];
  sendChatMessage: (channelId: string, body: string) => void;
  sendChatReply: (messageId: string, body: string) => void;
  markChannelRead: (channelId: string) => void;
  createChannel: (input: {
    name: string;
    description?: string;
    memberUserIds: string[];
  }) => DemoChatChannel | null;
  addMemberToChannel: (
    channelId: string,
    userId: string,
  ) => { ok: boolean; error?: string };
  removeMemberFromChannel: (
    channelId: string,
    userId: string,
  ) => { ok: boolean; error?: string };
  createSupervisedThread: (athleteId: string, topic: string) => DemoChatChannel | null;
  reportMessage: (messageId: string, reason: string) => void;
  toggleMuteChannel: (channelId: string) => void;
  blockUser: (userId: string) => void;

  // Schedule
  readonly scheduleEvents: readonly DemoScheduleEvent[];

  // Trailhead Check-In
  readonly riders: readonly DemoYouthRider[];
  updateRiderAttendance: (
    athleteId: string,
    nextStatus: TrailheadAttendanceStatus,
  ) => Promise<void>;

  // Race Day Lap Tapper + Stopwatch + Haptics
  readonly stopwatchMs: number;
  readonly stopwatchRunning: boolean;
  readonly lapSplits: readonly DemoLapSplit[];
  startStopwatch: () => void;
  pauseStopwatch: () => void;
  resetStopwatch: () => void;
  recordLapTap: (athleteId: string) => Promise<DemoLapSplit | null>;
  undoLastLap: () => Promise<DemoLapSplit | null>;

  // Notification Preferences
  readonly notificationPreferences: DemoNotificationPreferences;
  updateNotificationPreference: (
    key: keyof DemoNotificationPreferences,
    value: boolean,
  ) => void;
}

const SIGNED_OUT_SESSION: MobileSessionState = {
  mode: 'signed_out',
  role: 'RideLeader',
  userId: 'guest',
  userName: 'Guest',
  email: 'guest@squadlogic.io',
  teamName: DEMO_TEAM.teamName,
  teamId: DEMO_TEAM.teamId,
  organizationId: DEMO_TEAM.organizationId,
};

function profileForRole(role: UserRole): Pick<MobileSessionState, 'userId' | 'userName' | 'email'> {
  switch (role) {
    case 'Parent':
      return {
        userId: 'parent-sarah',
        userName: 'Sarah Chen',
        email: 'sarah.chen@wasatchtrail.demo',
      };
    case 'Athlete':
      return {
        userId: 'ath-maya-user',
        userName: 'Maya Chen',
        email: 'maya.chen@wasatchtrail.demo',
      };
    case 'TeamAdmin':
      return {
        userId: 'admin-jordan',
        userName: 'Jordan Hale',
        email: 'jordan.hale@wasatchtrail.demo',
      };
    default:
      return {
        userId: 'coach-alex',
        userName: 'Coach Alex Rivera',
        email: 'coach.alex@wasatchtrail.demo',
      };
  }
}

const MobileAppContext = createContext<MobileAppContextValue | null>(null);

export function MobileAppProvider({ children }: { children: React.ReactNode }) {
  const rnScheme = useColorScheme();
  const systemScheme: ResolvedColorScheme = rnScheme === 'dark' ? 'dark' : 'light';

  const [session, setSession] = useState<MobileSessionState>(SIGNED_OUT_SESSION);
  const [themePreference, setThemePreference] = useState<ThemePreference>('system');
  const [isOfflineSimulated, setOfflineSimulated] = useState(false);
  const [pendingOutboxCount, setPendingOutboxCount] = useState(0);
  const [lastSyncBanner, setLastSyncBanner] = useState<string | null>(null);

  const [isMedicalUnlocked, setIsMedicalUnlocked] = useState(false);
  const [biometricNotice, setBiometricNotice] = useState<string | null>(null);

  const [teamDirectory] = useState<DemoTeamMember[]>(createInitialDemoDirectory);
  const [channels, setChannels] = useState<DemoChatChannel[]>(createInitialDemoChannels);
  const [messages, setMessages] = useState<DemoChatMessage[]>(createInitialDemoMessages);
  const [blockedUserIds, setBlockedUserIds] = useState<string[]>([]);
  const [reportedMessageIds, setReportedMessageIds] = useState<string[]>([]);
  const [scheduleEvents] = useState<DemoScheduleEvent[]>(createInitialDemoSchedule);
  const [riders, setRiders] = useState<DemoYouthRider[]>(createInitialDemoRiders);
  const [lapSplits, setLapSplits] = useState<DemoLapSplit[]>([]);
  const [notificationPreferences, setNotificationPreferences] =
    useState<DemoNotificationPreferences>(createInitialNotificationPreferences);

  // Stopwatch state
  const [stopwatchMs, setStopwatchMs] = useState(0);
  const [stopwatchRunning, setStopwatchRunning] = useState(false);
  const stopwatchStartedAtRef = useRef<number | null>(null);
  const stopwatchAccumulatedRef = useRef<number>(0);

  // OfflineStoreEngine (starts in-memory immediately, upgrades to SQLite on native)
  const offlineStoreRef = useRef<OfflineStoreEngine>(
    new OfflineStoreEngine(new InMemoryKeyValueStorage()),
  );

  useEffect(() => {
    if (Platform.OS === 'web') {
      return;
    }
    let cancelled = false;
    void createExpoSqliteBackend()
      .then((backend) => {
        if (!cancelled) {
          offlineStoreRef.current = createMobileOfflineStore(
            new MobileSqliteStorageAdapter(backend),
          );
        }
      })
      .catch(() => {
        // Gracefully remain on in-memory OfflineStoreEngine if SQLite is unavailable
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Live LapHaptics instance wired to Expo Haptics
  const lapHaptics = useMemo(
    () => new LapHaptics(createExpoHapticsProvider()),
    [],
  );

  // Live BiometricMedicalGate instance wired to Expo Local Authentication
  // with opt-in simulator/web demo fallback routed through the exact same gate.
  const allowSimulatedBiometricRef = useRef(false);
  const biometricGate = useMemo(() => {
    const nativeProvider = createExpoBiometricProvider();
    const provider: BiometricProvider = {
      async hasHardwareAsync() {
        if (allowSimulatedBiometricRef.current) {
          return true;
        }
        if (Platform.OS === 'web') {
          return false;
        }
        try {
          return await nativeProvider.hasHardwareAsync();
        } catch {
          return false;
        }
      },
      async isEnrolledAsync() {
        if (allowSimulatedBiometricRef.current) {
          return true;
        }
        if (Platform.OS === 'web') {
          return false;
        }
        try {
          return await nativeProvider.isEnrolledAsync();
        } catch {
          return false;
        }
      },
      async authenticateAsync(options) {
        if (allowSimulatedBiometricRef.current) {
          allowSimulatedBiometricRef.current = false;
          return { success: true };
        }
        return nativeProvider.authenticateAsync(options);
      },
    };
    return new BiometricMedicalGate(provider);
  }, []);

  const currentScope = useMemo<OfflineScope>(
    () => ({
      userId: session.userId,
      organizationId: session.organizationId,
      teamId: session.teamId,
    }),
    [session.organizationId, session.teamId, session.userId],
  );

  const refreshPendingOutboxCount = useCallback(async () => {
    try {
      const pending = await offlineStoreRef.current.listPendingMutations(currentScope);
      setPendingOutboxCount(pending.length);
    } catch {
      setPendingOutboxCount(0);
    }
  }, [currentScope]);

  useEffect(() => {
    if (session.mode !== 'signed_out') {
      void refreshPendingOutboxCount();
    } else {
      setPendingOutboxCount(0);
    }
  }, [refreshPendingOutboxCount, session.mode]);

  // Auto-relock BiometricMedicalGate whenever app moves to background or inactive
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (nextState === 'background' || nextState === 'inactive') {
        biometricGate.onAppStateChange(nextState);
        setIsMedicalUnlocked(false);
        setBiometricNotice('Medical cards auto-locked when SquadLogic moved to background.');
      }
    });
    return () => {
      sub.remove();
    };
  }, [biometricGate]);

  // Stopwatch ticker (100ms resolution for crisp tenths-of-a-second display)
  useEffect(() => {
    if (!stopwatchRunning) {
      return;
    }
    const interval = setInterval(() => {
      if (stopwatchStartedAtRef.current !== null) {
        setStopwatchMs(
          stopwatchAccumulatedRef.current + (Date.now() - stopwatchStartedAtRef.current),
        );
      }
    }, 100);
    return () => clearInterval(interval);
  }, [stopwatchRunning]);

  const theme = useMemo(
    () => resolveMobileTheme(themePreference, systemScheme),
    [themePreference, systemScheme],
  );

  const isFieldOps = useMemo(() => isFieldOpsRole(session.role), [session.role]);

  const enterDemoMode = useCallback(
    (preset: 'coach' | 'parent') => {
      const role: UserRole = preset === 'coach' ? 'RideLeader' : 'Parent';
      const profile = profileForRole(role);
      biometricGate.lock();
      setIsMedicalUnlocked(false);
      setBiometricNotice(null);
      setLastSyncBanner(null);
      setSession({
        mode: 'demo',
        role,
        ...profile,
        teamName: DEMO_TEAM.teamName,
        teamId: DEMO_TEAM.teamId,
        organizationId: DEMO_TEAM.organizationId,
      });
    },
    [biometricGate],
  );

  const signInLivePreview = useCallback(
    (provider: 'Apple' | 'Google' | 'Invite', detail?: string) => {
      const role: UserRole = provider === 'Invite' ? 'Parent' : 'RideLeader';
      const profile = profileForRole(role);
      biometricGate.lock();
      setIsMedicalUnlocked(false);
      setBiometricNotice(null);
      setLastSyncBanner(
        provider === 'Invite' && detail
          ? `Redeemed invite code ${detail.trim().toUpperCase()} in Demo Preview.`
          : `Signed in via ${provider} preview session.`,
      );
      setSession({
        mode: 'demo',
        role,
        ...profile,
        teamName: DEMO_TEAM.teamName,
        teamId: DEMO_TEAM.teamId,
        organizationId: DEMO_TEAM.organizationId,
      });
    },
    [biometricGate],
  );

  const switchDemoRole = useCallback(
    (nextRole: UserRole) => {
      const profile = profileForRole(nextRole);
      biometricGate.onTeamSwitch(`${session.teamId}:${nextRole}`);
      setIsMedicalUnlocked(false);
      setBiometricNotice('Medical cards re-locked after switching active role.');
      setSession((prev) => ({
        ...prev,
        role: nextRole,
        ...profile,
      }));
    },
    [biometricGate, session.teamId],
  );

  const resetLocalState = useCallback(async () => {
    biometricGate.lock();
    setIsMedicalUnlocked(false);
    setBiometricNotice(null);
    await offlineStoreRef.current.wipeAll();
    setPendingOutboxCount(0);
    setOfflineSimulated(false);
    setLastSyncBanner(null);
    setStopwatchRunning(false);
    stopwatchStartedAtRef.current = null;
    stopwatchAccumulatedRef.current = 0;
    setStopwatchMs(0);
    setLapSplits([]);
    setChannels(createInitialDemoChannels());
    setMessages(createInitialDemoMessages());
    setBlockedUserIds([]);
    setReportedMessageIds([]);
    setRiders(createInitialDemoRiders());
    setNotificationPreferences(createInitialNotificationPreferences());
    setSession(SIGNED_OUT_SESSION);
  }, [biometricGate]);

  const signOut = useCallback(async () => {
    await resetLocalState();
  }, [resetLocalState]);

  const deleteDemoAccount = useCallback(
    async (confirmation: string): Promise<{ ok: boolean; error?: string }> => {
      if (confirmation.trim() !== 'DELETE') {
        return {
          ok: false,
          error: 'Please type DELETE in all caps to permanently delete your account.',
        };
      }
      await resetLocalState();
      return { ok: true };
    },
    [resetLocalState],
  );

  const unlockMedicalCards = useCallback(
    async (options?: { allowSimulatedFallback?: boolean }): Promise<boolean> => {
      const gateScope = { userId: session.userId, teamId: session.teamId };

      if (options?.allowSimulatedFallback) {
        allowSimulatedBiometricRef.current = true;
        const ok = await biometricGate.unlock(gateScope);
        allowSimulatedBiometricRef.current = false;
        setIsMedicalUnlocked(ok);
        setBiometricNotice(
          ok
            ? 'Medical cards unlocked via Simulated Face ID (auto-relocks on background or role switch).'
            : 'Unable to unlock medical cards.',
        );
        return ok;
      }

      const unlocked = await biometricGate.unlock(gateScope);
      setIsMedicalUnlocked(unlocked);
      if (unlocked) {
        setBiometricNotice('Medical cards unlocked via Face ID / device biometrics.');
        return true;
      }

      setBiometricNotice(
        Platform.OS === 'web'
          ? 'Browser preview does not expose Face ID hardware — tap "Simulate Face ID Unlock" to test.'
          : 'Face ID is not enrolled or was cancelled — enroll Face ID in iOS Simulator Features > Face ID, or use "Simulate Face ID Unlock".',
      );
      return false;
    },
    [biometricGate, session.teamId, session.userId],
  );

  const lockMedicalCards = useCallback(() => {
    biometricGate.lock();
    setIsMedicalUnlocked(false);
    setBiometricNotice('Medical cards locked.');
  }, [biometricGate]);

  const readRiderMedicalCard = useCallback(
    async (athleteId: string): Promise<DemoRiderMedicalCard | null> => {
      const gateScope = { userId: session.userId, teamId: session.teamId };
      if (!biometricGate.isUnlocked(gateScope)) {
        setIsMedicalUnlocked(false);
        return null;
      }
      const rider = riders.find((r) => r.athleteId === athleteId);
      if (!rider) {
        return null;
      }
      return biometricGate.readProtectedMedicalCard(gateScope, () => rider.medicalCard);
    },
    [biometricGate, riders, session.teamId, session.userId],
  );

  // Sync offline outbox mutations
  const syncOutbox = useCallback(async (): Promise<SyncOutboxSummary> => {
    if (isOfflineSimulated) {
      setLastSyncBanner('Turn off Simulate Offline Mode to sync queued items.');
      return {
        syncedCount: 0,
        remainingCount: pendingOutboxCount,
        message: 'Still offline — disable Simulate Offline Mode first.',
      };
    }

    const result = await offlineStoreRef.current.replayPendingMutations(
      currentScope,
      async () => {
        // In Demo Mode, replay succeeds deterministically and marks lap splits synced.
      },
    );

    if (result.succeeded > 0) {
      setLapSplits((prev) =>
        prev.map((split) =>
          split.queuedOffline ? { ...split, queuedOffline: false } : split,
        ),
      );
      await lapHaptics.onSyncSuccess();
    }

    await refreshPendingOutboxCount();
    const message =
      result.succeeded > 0
        ? `Synced ${result.succeeded} offline ${result.succeeded === 1 ? 'record' : 'records'} to Wasatch Trail MTB Squad.`
        : 'All Trailhead & Lap Tapper records are already up to date.';
    setLastSyncBanner(message);

    return {
      syncedCount: result.succeeded,
      remainingCount: result.remaining,
      message,
    };
  }, [
    currentScope,
    isOfflineSimulated,
    lapHaptics,
    pendingOutboxCount,
    refreshPendingOutboxCount,
  ]);

  // Chat actions
  const sendChatMessage = useCallback(
    (channelId: string, body: string) => {
      const trimmed = body.trim();
      if (!trimmed) {
        return;
      }
      const newMsg: DemoChatMessage = {
        messageId: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        channelId,
        authorUserId: session.userId,
        authorName: session.userName,
        authorRole: session.role,
        body: trimmed,
        timestampLabel: `Just now · ${formatClockLabel()}`,
        replies: [],
      };
      setMessages((prev) => [...prev, newMsg]);
      setChannels((prev) =>
        prev.map((c) => (c.channelId === channelId ? { ...c, unreadCount: 0 } : c)),
      );
    },
    [session.role, session.userId, session.userName],
  );

  const sendChatReply = useCallback(
    (messageId: string, body: string) => {
      const trimmed = body.trim();
      if (!trimmed) {
        return;
      }
      setMessages((prev) =>
        prev.map((msg) =>
          msg.messageId === messageId
            ? {
                ...msg,
                replies: [
                  ...msg.replies,
                  {
                    replyId: `rep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    authorUserId: session.userId,
                    authorName: session.userName,
                    authorRole: session.role,
                    body: trimmed,
                    timestampLabel: `Just now · ${formatClockLabel()}`,
                  },
                ],
              }
            : msg,
        ),
      );
    },
    [session.role, session.userId, session.userName],
  );

  const markChannelRead = useCallback((channelId: string) => {
    setChannels((prev) => {
      const target = prev.find((c) => c.channelId === channelId);
      if (!target || target.unreadCount === 0) {
        return prev;
      }
      return prev.map((c) =>
        c.channelId === channelId ? { ...c, unreadCount: 0 } : c,
      );
    });
  }, []);

  const createChannel = useCallback(
    (input: {
      name: string;
      description?: string;
      memberUserIds: string[];
    }): DemoChatChannel | null => {
      const normalizedName = normalizeChannelSlug(input.name);
      if (!normalizedName) {
        return null;
      }
      const uniqueMembers = Array.from(
        new Set([session.userId, ...input.memberUserIds]),
      );
      const channelId = `chan-group-${normalizedName.slice(1)}-${Date.now().toString(36)}`;
      const cleanDescription =
        input.description?.trim() ||
        `Scoped team channel for ${normalizedName}`;

      const channel: DemoChatChannel = {
        channelId,
        name: normalizedName,
        type: 'group',
        description: cleanDescription,
        unreadCount: 0,
        isMuted: false,
        isTeamWide: false,
        memberUserIds: uniqueMembers,
      };

      setChannels((prev) => [...prev, channel]);
      setMessages((prev) => [
        ...prev,
        {
          messageId: `msg-sys-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          channelId,
          authorUserId: session.userId,
          authorName: session.userName,
          authorRole: session.role,
          body: `${session.userName} created ${normalizedName} with ${uniqueMembers.length} ${uniqueMembers.length === 1 ? 'member' : 'members'}.`,
          timestampLabel: `Just now · ${formatClockLabel()}`,
          replies: [],
          isSystemEvent: true,
        },
      ]);
      return channel;
    },
    [session.role, session.userId, session.userName],
  );

  const resolveMemberDisplayName = useCallback(
    (userId: string): string => {
      const fromDir = teamDirectory.find((m) => m.userId === userId);
      if (fromDir) {
        return fromDir.name;
      }
      const fromRider = riders.find(
        (r) => `${r.athleteId}-user` === userId || r.linkedParentUserId === userId,
      );
      if (fromRider) {
        return fromRider.linkedParentUserId === userId
          ? fromRider.linkedParentName
          : `${fromRider.fullName} (${fromRider.age})`;
      }
      return userId;
    },
    [riders, teamDirectory],
  );

  const addMemberToChannel = useCallback(
    (channelId: string, userId: string): { ok: boolean; error?: string } => {
      const target = channels.find((c) => c.channelId === channelId);
      if (!target) {
        return { ok: false, error: 'Channel not found.' };
      }

      const result = addChannelMember(target, userId, teamDirectory, riders);
      if (!result.ok) {
        return { ok: false, error: result.error };
      }

      if (result.changed) {
        setChannels((prev) =>
          prev.map((c) => (c.channelId === channelId ? result.channel : c)),
        );
        const memberName = resolveMemberDisplayName(userId);
        setMessages((prev) => [
          ...prev,
          {
            messageId: `msg-sys-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            channelId,
            authorUserId: session.userId,
            authorName: session.userName,
            authorRole: session.role,
            body: `${session.userName} added ${memberName} to ${target.name}`,
            timestampLabel: `Just now · ${formatClockLabel()}`,
            replies: [],
            isSystemEvent: true,
          },
        ]);
      }

      return { ok: true };
    },
    [
      channels,
      resolveMemberDisplayName,
      riders,
      session.role,
      session.userId,
      session.userName,
      teamDirectory,
    ],
  );

  const removeMemberFromChannel = useCallback(
    (channelId: string, userId: string): { ok: boolean; error?: string } => {
      const target = channels.find((c) => c.channelId === channelId);
      if (!target) {
        return { ok: false, error: 'Channel not found.' };
      }

      const result = removeChannelMember(target, userId, teamDirectory, riders);
      if (!result.ok) {
        return { ok: false, error: result.error };
      }

      if (result.changed) {
        setChannels((prev) =>
          prev.map((c) => (c.channelId === channelId ? result.channel : c)),
        );
        const memberName = resolveMemberDisplayName(userId);
        setMessages((prev) => [
          ...prev,
          {
            messageId: `msg-sys-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            channelId,
            authorUserId: session.userId,
            authorName: session.userName,
            authorRole: session.role,
            body: `${session.userName} removed ${memberName} from ${target.name}`,
            timestampLabel: `Just now · ${formatClockLabel()}`,
            replies: [],
            isSystemEvent: true,
          },
        ]);
      }

      return { ok: true };
    },
    [
      channels,
      resolveMemberDisplayName,
      riders,
      session.role,
      session.userId,
      session.userName,
      teamDirectory,
    ],
  );

  const createSupervisedThread = useCallback(
    (athleteId: string, topic: string): DemoChatChannel | null => {
      const rider = riders.find((r) => r.athleteId === athleteId);
      if (!rider) {
        return null;
      }
      const channelId = `chan-supervised-${rider.athleteId}-${Date.now().toString(36)}`;
      const cleanTopic = topic.trim() || 'Rider Check-In';
      const athleteUserId = `${rider.athleteId}-user`;
      const memberUserIds = Array.from(
        new Set([session.userId, athleteUserId, rider.linkedParentUserId]),
      );
      const supervisedParticipants = buildSupervisedParticipants(
        {
          athleteId: rider.athleteId,
          memberUserIds,
          supervisedParticipants: [
            {
              userId: session.userId,
              name: session.userName,
              roleLabel: session.role,
            },
            {
              userId: athleteUserId,
              name: `${rider.fullName} (${rider.age})`,
              roleLabel: 'Athlete',
            },
            {
              userId: rider.linkedParentUserId,
              name: rider.linkedParentName,
              roleLabel: 'Linked Parent',
            },
          ],
        },
        teamDirectory,
        riders,
      );

      const channel: DemoChatChannel = {
        channelId,
        name: `${rider.fullName} — Supervised Thread`,
        type: 'supervised',
        description: `SafeSport supervised thread · ${cleanTopic}`,
        unreadCount: 0,
        isMuted: false,
        isTeamWide: false,
        athleteId: rider.athleteId,
        memberUserIds,
        supervisedParticipants,
      };

      setChannels((prev) => [...prev, channel]);
      setMessages((prev) => [
        ...prev,
        {
          messageId: `msg-init-${Date.now()}`,
          channelId,
          authorUserId: session.userId,
          authorName: session.userName,
          authorRole: session.role,
          body: `${session.userName} started SafeSport supervised thread (${cleanTopic}). ${rider.linkedParentName} is automatically included on all messages.`,
          timestampLabel: `Just now · ${formatClockLabel()}`,
          replies: [],
          isSystemEvent: true,
        },
      ]);
      return channel;
    },
    [riders, session.role, session.userId, session.userName, teamDirectory],
  );

  const reportMessage = useCallback((messageId: string, _reason: string) => {
    setReportedMessageIds((prev) =>
      prev.includes(messageId) ? prev : [...prev, messageId],
    );
  }, []);

  const toggleMuteChannel = useCallback((channelId: string) => {
    setChannels((prev) =>
      prev.map((c) => (c.channelId === channelId ? { ...c, isMuted: !c.isMuted } : c)),
    );
  }, []);

  const blockUser = useCallback((userId: string) => {
    setBlockedUserIds((prev) => (prev.includes(userId) ? prev : [...prev, userId]));
  }, []);

  // Trailhead attendance
  const updateRiderAttendance = useCallback(
    async (athleteId: string, nextStatus: TrailheadAttendanceStatus) => {
      const clock = formatClockLabel();
      setRiders((prev) =>
        prev.map((rider) =>
          rider.athleteId === athleteId
            ? {
                ...rider,
                attendance: nextStatus,
                abcdeChecked: nextStatus === 'checked_in' ? true : rider.abcdeChecked,
                lastCheckLabel:
                  nextStatus === 'checked_in'
                    ? `${clock} · ABCDE Pass`
                    : nextStatus === 'checked_out'
                      ? `${clock} · Checked Out`
                      : `${clock} · Marked Not Here`,
              }
            : rider,
        ),
      );

      if (isOfflineSimulated) {
        await offlineStoreRef.current.enqueueMutation(currentScope, {
          kind: 'attendance_update',
          payload: {
            eventId: DEMO_TEAM.activePracticeEventId,
            athleteId,
            status: nextStatus,
            recordedAt: new Date().toISOString(),
          },
        });
        await refreshPendingOutboxCount();
      }
    },
    [currentScope, isOfflineSimulated, refreshPendingOutboxCount],
  );

  // Stopwatch controls
  const startStopwatch = useCallback(() => {
    if (stopwatchRunning) {
      return;
    }
    stopwatchStartedAtRef.current = Date.now();
    setStopwatchRunning(true);
  }, [stopwatchRunning]);

  const pauseStopwatch = useCallback(() => {
    if (!stopwatchRunning) {
      return;
    }
    if (stopwatchStartedAtRef.current !== null) {
      stopwatchAccumulatedRef.current += Date.now() - stopwatchStartedAtRef.current;
      stopwatchStartedAtRef.current = null;
      setStopwatchMs(stopwatchAccumulatedRef.current);
    }
    setStopwatchRunning(false);
  }, [stopwatchRunning]);

  const resetStopwatch = useCallback(() => {
    setStopwatchRunning(false);
    stopwatchStartedAtRef.current = null;
    stopwatchAccumulatedRef.current = 0;
    setStopwatchMs(0);
  }, []);

  // Lap Tapper split capture + haptics + offline outbox
  const recordLapTap = useCallback(
    async (athleteId: string): Promise<DemoLapSplit | null> => {
      const rider = riders.find((r) => r.athleteId === athleteId);
      if (!rider) {
        return null;
      }

      // Auto-start stopwatch on first lap tap if coach taps straight away
      let elapsedNow = stopwatchAccumulatedRef.current;
      if (stopwatchRunning && stopwatchStartedAtRef.current !== null) {
        elapsedNow += Date.now() - stopwatchStartedAtRef.current;
      } else if (!stopwatchRunning) {
        stopwatchStartedAtRef.current = Date.now();
        setStopwatchRunning(true);
      }

      // If stopwatch was at 0, give a realistic non-zero minimum split preview or exact elapsed
      const riderPriorSplits = lapSplits.filter((s) => s.athleteId === athleteId);
      const priorCumulative =
        riderPriorSplits.length > 0
          ? riderPriorSplits[0]!.cumulativeMs
          : 0;
      const cumulativeMs = Math.max(elapsedNow, priorCumulative + 1200);
      const splitMs = Math.max(100, cumulativeMs - priorCumulative);
      const lapNumber = riderPriorSplits.length + 1;

      const split: DemoLapSplit = {
        splitId: `split-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        athleteId: rider.athleteId,
        athleteName: rider.fullName,
        bibNumber: rider.bibNumber,
        lapNumber,
        splitMs,
        cumulativeMs,
        recordedAtLabel: formatClockLabel(),
        queuedOffline: isOfflineSimulated,
      };

      setLapSplits((prev) => [split, ...prev]);
      await lapHaptics.onLapTap();

      if (isOfflineSimulated) {
        await offlineStoreRef.current.enqueueMutation(currentScope, {
          kind: 'race_lap_split',
          payload: {
            raceId: DEMO_TEAM.activeRaceEventId,
            athleteId: rider.athleteId,
            bibNumber: rider.bibNumber,
            lapNumber,
            splitMs,
            cumulativeMs,
          },
        });
        await refreshPendingOutboxCount();
      }

      return split;
    },
    [
      currentScope,
      isOfflineSimulated,
      lapHaptics,
      lapSplits,
      refreshPendingOutboxCount,
      riders,
      stopwatchRunning,
    ],
  );

  const undoLastLap = useCallback(async (): Promise<DemoLapSplit | null> => {
    if (lapSplits.length === 0) {
      return null;
    }
    const [removed, ...rest] = lapSplits;
    setLapSplits(rest);
    await lapHaptics.onLapUndo();

    if (isOfflineSimulated && removed) {
      await offlineStoreRef.current.enqueueMutation(currentScope, {
        kind: 'race_lap_undo',
        payload: {
          raceId: DEMO_TEAM.activeRaceEventId,
          splitId: removed.splitId,
          athleteId: removed.athleteId,
          lapNumber: removed.lapNumber,
        },
      });
      await refreshPendingOutboxCount();
    }

    return removed ?? null;
  }, [
    currentScope,
    isOfflineSimulated,
    lapHaptics,
    lapSplits,
    refreshPendingOutboxCount,
  ]);

  const updateNotificationPreference = useCallback(
    (key: keyof DemoNotificationPreferences, value: boolean) => {
      setNotificationPreferences((prev) => ({
        ...prev,
        [key]: value,
      }));
    },
    [],
  );

  const value = useMemo<MobileAppContextValue>(
    () => ({
      session,
      isFieldOps,
      enterDemoMode,
      signInLivePreview,
      switchDemoRole,
      signOut,
      deleteDemoAccount,
      themePreference,
      theme,
      setThemePreference,
      isOfflineSimulated,
      pendingOutboxCount,
      lastSyncBanner,
      setOfflineSimulated,
      syncOutbox,
      isMedicalUnlocked,
      biometricNotice,
      unlockMedicalCards,
      lockMedicalCards,
      readRiderMedicalCard,
      teamDirectory,
      channels,
      messages,
      blockedUserIds,
      reportedMessageIds,
      sendChatMessage,
      sendChatReply,
      markChannelRead,
      createChannel,
      addMemberToChannel,
      removeMemberFromChannel,
      createSupervisedThread,
      reportMessage,
      toggleMuteChannel,
      blockUser,
      scheduleEvents,
      riders,
      updateRiderAttendance,
      stopwatchMs,
      stopwatchRunning,
      lapSplits,
      startStopwatch,
      pauseStopwatch,
      resetStopwatch,
      recordLapTap,
      undoLastLap,
      notificationPreferences,
      updateNotificationPreference,
    }),
    [
      session,
      isFieldOps,
      enterDemoMode,
      signInLivePreview,
      switchDemoRole,
      signOut,
      deleteDemoAccount,
      themePreference,
      theme,
      isOfflineSimulated,
      pendingOutboxCount,
      lastSyncBanner,
      syncOutbox,
      isMedicalUnlocked,
      biometricNotice,
      unlockMedicalCards,
      lockMedicalCards,
      readRiderMedicalCard,
      teamDirectory,
      channels,
      messages,
      blockedUserIds,
      reportedMessageIds,
      sendChatMessage,
      sendChatReply,
      markChannelRead,
      createChannel,
      addMemberToChannel,
      removeMemberFromChannel,
      createSupervisedThread,
      reportMessage,
      toggleMuteChannel,
      blockUser,
      scheduleEvents,
      riders,
      updateRiderAttendance,
      stopwatchMs,
      stopwatchRunning,
      lapSplits,
      startStopwatch,
      pauseStopwatch,
      resetStopwatch,
      recordLapTap,
      undoLastLap,
      notificationPreferences,
      updateNotificationPreference,
    ],
  );

  return (
    <MobileAppContext.Provider value={value}>{children}</MobileAppContext.Provider>
  );
}

export function useMobileApp(): MobileAppContextValue {
  const ctx = useContext(MobileAppContext);
  if (!ctx) {
    throw new Error('useMobileApp must be used inside <MobileAppProvider>.');
  }
  return ctx;
}

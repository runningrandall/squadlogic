'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useNav } from '@/lib/nav-context';
import {
  computeLapSplitFromClock,
  dismissQuarantinedLapTapperMutations,
  enqueueLapTapperMutation,
  flushLapTapperOutbox,
  formatRaceClock,
  generateLapMutationId,
  listLapTapperSessions,
  listPendingLapTapperMutations,
  listQuarantinedLapTapperMutations,
  makeLapTapperSessionId,
  purgeExpiredLapTapperSessions,
  saveLapTapperSession,
  type LapTapperCachedRider,
  type LapTapperRiderProgress,
  type LapTapperScope,
  type LapTapperSession,
  type QuarantinedLapTapperMutation,
  type RiderTapperStatus,
  type SeriesStage,
  type SyncableRaceStatus,
} from '@/lib/lap-tapper-offline-db';

interface TeamMemberItem {
  teamMemberId: string;
  memberId: string;
  memberType: 'athlete' | 'coach';
}

interface AthleteItem {
  athleteId: string;
  firstName: string;
  lastName: string;
  grade?: number | null;
  jerseyNumber?: string | null;
  positions?: string[];
  status: string;
}

const STAGE_LABELS: Record<SeriesStage, string> = {
  region_1: 'Region 1',
  region_2: 'Region 2',
  region_3: 'Region 3',
  region_4: 'Region 4',
  state: 'State Champs',
  other: 'Other Race',
};

function slugifyRaceId(raceDate: string, stage: SeriesStage, raceName: string): string {
  const cleanName = raceName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${raceDate}-${stage}${cleanName ? `-${cleanName}` : ''}`;
}

function defaultCategoryFromAthlete(athlete: AthleteItem): string {
  if (athlete.positions && athlete.positions.length > 0 && athlete.positions[0]) {
    return athlete.positions[0];
  }
  if (athlete.grade === 6) return '6th Grade';
  if (athlete.grade === 7) return '7th Grade';
  if (athlete.grade === 8) return '8th Grade';
  if (athlete.grade === 9) return 'Freshman';
  if (athlete.grade === 10) return 'Sophomore';
  if (athlete.grade === 11) return 'JV';
  if (athlete.grade === 12) return 'Varsity';
  return 'General';
}

function emptyRiderProgress(): LapTapperRiderProgress {
  return {
    status: 'racing',
    tapTimestampsMs: [],
    lapSplitsSeconds: [],
  };
}

export default function TeamLapTapperPage() {
  const params = useParams<{ teamId: string | string[] }>();
  const teamId = Array.isArray(params?.teamId) ? params.teamId[0] : params?.teamId ?? '';
  const { user, organizationId } = useAuth();
  const { teams } = useNav();
  const effectiveOrgId = organizationId ?? user?.organizationId ?? '';
  const teamDisplayName = teams.find((t) => t.teamId === teamId)?.name ?? null;

  const offlineScope: LapTapperScope | null = useMemo(
    () =>
      user?.userId && effectiveOrgId && teamId
        ? { userId: user.userId, organizationId: effectiveOrgId, teamId }
        : null,
    [user?.userId, effectiveOrgId, teamId],
  );

  const todayIso = new Date().toISOString().slice(0, 10);

  const [isOnline, setIsOnline] = useState(true);
  const [cachedSessions, setCachedSessions] = useState<LapTapperSession[]>([]);
  const [session, setSession] = useState<LapTapperSession | null>(null);

  // Setup form state
  const [raceName, setRaceName] = useState('Region 1 Race');
  const [raceDate, setRaceDate] = useState(todayIso);
  const [seriesStage, setSeriesStage] = useState<SeriesStage>('region_1');
  const [showSetup, setShowSetup] = useState(true);

  // Filters & live clock
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | RiderTapperStatus>('ALL');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [lastTappedAthleteId, setLastTappedAthleteId] = useState<string | null>(null);

  // Sync & loading status
  const [pendingCount, setPendingCount] = useState(0);
  const [quarantinedItems, setQuarantinedItems] = useState<QuarantinedLapTapperMutation[]>([]);
  const [isLoadingRoster, setIsLoadingRoster] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [statusTone, setStatusTone] = useState<'info' | 'warning'>('info');
  const syncingRef = useRef(false);
  const activeTeamRef = useRef(teamId);
  activeTeamRef.current = teamId;

  // Clear all in-memory session and filter state whenever params.teamId changes (FR-017-AC-6)
  useEffect(() => {
    setCachedSessions([]);
    setSession(null);
    setShowSetup(true);
    setSearchQuery('');
    setCategoryFilter('ALL');
    setStatusFilter('ALL');
    setLastTappedAthleteId(null);
    setPendingCount(0);
    setQuarantinedItems([]);
    setStatusMsg(null);
  }, [teamId]);

  const refreshQueueState = useCallback(async () => {
    if (!offlineScope) {
      setPendingCount(0);
      setQuarantinedItems([]);
      return;
    }
    const [pending, quarantined] = await Promise.all([
      listPendingLapTapperMutations(offlineScope).catch(() => []),
      listQuarantinedLapTapperMutations(offlineScope).catch(() => []),
    ]);
    if (activeTeamRef.current !== offlineScope.teamId) return;
    setPendingCount(pending.length);
    setQuarantinedItems(quarantined);
  }, [offlineScope]);

  const refreshCachedSessions = useCallback(async () => {
    if (!offlineScope) {
      setCachedSessions([]);
      return [];
    }
    const sessions = await listLapTapperSessions(offlineScope).catch(() => []);
    if (activeTeamRef.current !== offlineScope.teamId) return [];
    setCachedSessions(sessions);
    return sessions;
  }, [offlineScope]);

  const syncOutbox = useCallback(async () => {
    if (!offlineScope || syncingRef.current) return;
    syncingRef.current = true;
    setIsSyncing(true);
    try {
      const result = await flushLapTapperOutbox(offlineScope, async (targetTeamId, batch) => {
        await api.post(`/teams/${targetTeamId}/race-results/lap-tapper/sync`, batch);
      });
      if (activeTeamRef.current !== offlineScope.teamId) return;
      setPendingCount(result.remainingCount);
      const allQuarantined = await listQuarantinedLapTapperMutations(offlineScope).catch(() => []);
      if (activeTeamRef.current !== offlineScope.teamId) return;
      setQuarantinedItems(allQuarantined);

      if (result.quarantinedCount > 0) {
        setStatusTone('warning');
        setStatusMsg(
          `${result.quarantinedCount} lap update(s) were rejected by the server (authorization or missing record) and quarantined.`,
        );
      } else if (result.syncedCount > 0 && result.failedCount === 0) {
        setStatusTone('info');
        setStatusMsg(`Synced ${result.syncedCount} lap update(s) to SquadLogic.`);
      } else if (result.failedCount > 0) {
        setStatusTone('warning');
        setStatusMsg(
          result.syncedCount > 0
            ? `Synced ${result.syncedCount} update(s); ${result.remainingCount} queued safely on device.`
            : `Offline or unreachable — ${result.remainingCount} update(s) saved safely in IndexedDB.`,
        );
      }
    } finally {
      syncingRef.current = false;
      setIsSyncing(false);
    }
  }, [offlineScope]);

  // Online/offline listeners & initial team-scoped session hydrate
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onlineNow = navigator.onLine;
    setIsOnline(onlineNow);

    void purgeExpiredLapTapperSessions().catch(() => 0);

    const onOnline = () => {
      setIsOnline(true);
      void syncOutbox();
    };
    const onOffline = () => setIsOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    void refreshCachedSessions().then((sessions) => {
      if (activeTeamRef.current !== teamId) return;
      if (sessions.length > 0) {
        setSession(sessions[0]);
        setRaceName(sessions[0].raceName);
        setRaceDate(sessions[0].raceDate);
        setSeriesStage(sessions[0].seriesStage);
        setShowSetup(false);
      }
    });

    if (onlineNow) {
      void syncOutbox();
    } else {
      void refreshQueueState();
    }

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [teamId, syncOutbox, refreshQueueState, refreshCachedSessions]);

  // 250ms live race clock tick when running
  useEffect(() => {
    if (!session?.clockStartedAtMs) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 250);
    return () => window.clearInterval(timer);
  }, [session?.clockStartedAtMs]);

  async function handleLoadRosterAndStartSession() {
    if (!teamId || !offlineScope) {
      setStatusTone('warning');
      setStatusMsg('Active team and user session are required before loading the start list.');
      return;
    }
    if (!raceName.trim()) {
      setStatusTone('warning');
      setStatusMsg('Enter a race name first.');
      return;
    }

    setIsLoadingRoster(true);
    setStatusMsg(null);
    try {
      const [membersRes, athletesRes] = await Promise.all([
        api.get<{ items: TeamMemberItem[] }>(`/teams/${teamId}/members?limit=200`),
        api.get<{ items: AthleteItem[] }>(
          `/athletes?teamId=${encodeURIComponent(teamId)}&limit=200`,
        ),
      ]);

      const teamAthleteIds = new Set(
        membersRes.items
          .filter((m) => m.memberType === 'athlete')
          .map((m) => m.memberId),
      );

      const matchedAthletes = athletesRes.items.filter(
        (a) =>
          a.status === 'active' &&
          (teamAthleteIds.size === 0 || teamAthleteIds.has(a.athleteId)),
      );

      const riders: LapTapperCachedRider[] = matchedAthletes
        .map((a) => ({
          athleteId: a.athleteId,
          athleteName: `${a.firstName} ${a.lastName}`.trim(),
          category: defaultCategoryFromAthlete(a),
          bibNumber: a.jerseyNumber ?? null,
          grade: a.grade ?? null,
        }))
        .sort((a, b) => a.athleteName.localeCompare(b.athleteName));

      const raceId = slugifyRaceId(raceDate, seriesStage, raceName);
      const seasonYear = parseInt(raceDate.slice(0, 4), 10) || new Date().getUTCFullYear();
      const sessionId = makeLapTapperSessionId(offlineScope, raceId);

      const existing = cachedSessions.find((s) => s.sessionId === sessionId);
      const now = Date.now();
      const nextSession: LapTapperSession = {
        sessionId,
        userId: offlineScope.userId,
        organizationId: offlineScope.organizationId,
        teamId: offlineScope.teamId,
        raceId,
        raceName: raceName.trim(),
        raceDate,
        seasonYear,
        seriesStage,
        clockStartedAtMs: existing?.clockStartedAtMs ?? null,
        riders,
        riderState: existing?.riderState ?? {},
        cachedAt: now,
        updatedAt: now,
      };

      await saveLapTapperSession(nextSession);
      if (activeTeamRef.current !== teamId) return;
      setSession(nextSession);
      await refreshCachedSessions();
      setShowSetup(false);
      setStatusTone('info');
      setStatusMsg(
        `Cached ${riders.length} rider(s) offline for ${nextSession.raceName}. Safe for airplane mode (auto-expires after 24h).`,
      );
    } catch (err) {
      setStatusTone('warning');
      setStatusMsg(
        err instanceof Error
          ? err.message
          : 'Could not load roster. You can still resume a cached offline session below.',
      );
    } finally {
      setIsLoadingRoster(false);
    }
  }

  async function persistSessionAndQueue(
    updatedSession: LapTapperSession,
    rider: LapTapperCachedRider,
    progress: LapTapperRiderProgress,
    syncStatus: SyncableRaceStatus,
  ) {
    if (!offlineScope) return;
    const mutationId = generateLapMutationId();
    const withMutation: LapTapperSession = {
      ...updatedSession,
      userId: offlineScope.userId,
      organizationId: offlineScope.organizationId,
      teamId: offlineScope.teamId,
      riderState: {
        ...updatedSession.riderState,
        [rider.athleteId]: {
          ...progress,
          lastMutationId: mutationId,
        },
      },
      cachedAt: updatedSession.cachedAt ?? updatedSession.updatedAt,
      updatedAt: Date.now(),
    };

    setSession(withMutation);
    await saveLapTapperSession(withMutation);

    await enqueueLapTapperMutation({
      mutationId,
      userId: offlineScope.userId,
      organizationId: offlineScope.organizationId,
      teamId: offlineScope.teamId,
      raceId: withMutation.raceId,
      raceName: withMutation.raceName,
      raceDate: withMutation.raceDate,
      seasonYear: withMutation.seasonYear,
      seriesStage: withMutation.seriesStage,
      queuedAt: Date.now(),
      payload: {
        athleteId: rider.athleteId,
        athleteName: rider.athleteName,
        category: rider.category,
        status: syncStatus,
        lapSplitsSeconds: progress.lapSplitsSeconds,
        totalTimeSeconds: progress.totalTimeSeconds,
        clientMutationId: mutationId,
        notes: progress.notes,
      },
    });

    await refreshQueueState();

    if (typeof navigator !== 'undefined' && navigator.onLine) {
      void syncOutbox();
    }
  }

  async function handleStartClock() {
    if (!session) return;
    const started = Date.now();
    const updated: LapTapperSession = {
      ...session,
      clockStartedAtMs: started,
      updatedAt: started,
    };
    setNowMs(started);
    setSession(updated);
    await saveLapTapperSession(updated);
    setStatusTone('info');
    setStatusMsg('Race clock started! Tap any rider card as they cross the feed zone.');
  }

  async function handleResetClock() {
    if (!session) return;
    const updated: LapTapperSession = {
      ...session,
      clockStartedAtMs: null,
      updatedAt: Date.now(),
    };
    setSession(updated);
    await saveLapTapperSession(updated);
  }

  async function handleTapLap(rider: LapTapperCachedRider) {
    if (!session) return;
    const tapMs = Date.now();
    const startMs = session.clockStartedAtMs ?? tapMs;
    const baseSession: LapTapperSession =
      session.clockStartedAtMs === null
        ? { ...session, clockStartedAtMs: startMs }
        : session;

    const current = baseSession.riderState[rider.athleteId] ?? emptyRiderProgress();
    const { splitSeconds, totalSeconds } = computeLapSplitFromClock(
      startMs,
      current.tapTimestampsMs,
      tapMs,
    );

    const nextProgress: LapTapperRiderProgress = {
      ...current,
      status: current.status === 'dns' ? 'racing' : current.status,
      tapTimestampsMs: [...current.tapTimestampsMs, tapMs],
      lapSplitsSeconds: [...current.lapSplitsSeconds, splitSeconds],
      totalTimeSeconds: totalSeconds,
    };

    setNowMs(tapMs);
    setLastTappedAthleteId(rider.athleteId);
    window.setTimeout(() => {
      setLastTappedAthleteId((prev) => (prev === rider.athleteId ? null : prev));
    }, 900);

    const syncStatus: SyncableRaceStatus =
      nextProgress.status === 'dnf' ? 'dnf' : 'finished';
    await persistSessionAndQueue(baseSession, rider, nextProgress, syncStatus);
  }

  async function handleUndoLastLap(rider: LapTapperCachedRider) {
    if (!session) return;
    const current = session.riderState[rider.athleteId];
    if (!current || current.lapSplitsSeconds.length === 0) return;

    const nextTaps = current.tapTimestampsMs.slice(0, -1);
    const nextSplits = current.lapSplitsSeconds.slice(0, -1);
    const nextTotal =
      nextSplits.length > 0
        ? Math.round(nextSplits.reduce((a, b) => a + b, 0) * 100) / 100
        : undefined;

    const nextProgress: LapTapperRiderProgress = {
      ...current,
      tapTimestampsMs: nextTaps,
      lapSplitsSeconds: nextSplits,
      totalTimeSeconds: nextTotal,
    };

    const syncStatus: SyncableRaceStatus =
      nextProgress.status === 'dnf'
        ? 'dnf'
        : nextProgress.status === 'dns'
          ? 'dns'
          : 'finished';

    await persistSessionAndQueue(session, rider, nextProgress, syncStatus);
  }

  async function handleSetStatus(
    rider: LapTapperCachedRider,
    nextStatus: RiderTapperStatus,
  ) {
    if (!session) return;
    const current = session.riderState[rider.athleteId] ?? emptyRiderProgress();
    const nextProgress: LapTapperRiderProgress =
      nextStatus === 'dns'
        ? {
            ...current,
            status: 'dns',
            tapTimestampsMs: [],
            lapSplitsSeconds: [],
            totalTimeSeconds: undefined,
          }
        : {
            ...current,
            status: nextStatus,
          };

    const syncStatus: SyncableRaceStatus =
      nextStatus === 'dnf' ? 'dnf' : nextStatus === 'dns' ? 'dns' : 'finished';

    await persistSessionAndQueue(session, rider, nextProgress, syncStatus);
  }

  async function handleDismissQuarantined() {
    if (quarantinedItems.length === 0) return;
    await dismissQuarantinedLapTapperMutations(quarantinedItems.map((q) => q.mutationId));
    setQuarantinedItems([]);
  }

  const categories = useMemo(() => {
    if (!session) return [];
    return Array.from(new Set(session.riders.map((r) => r.category))).sort();
  }, [session]);

  const filteredRiders = useMemo(() => {
    if (!session) return [];
    const q = searchQuery.trim().toLowerCase();
    return session.riders.filter((rider) => {
      if (categoryFilter !== 'ALL' && rider.category !== categoryFilter) return false;
      const st = session.riderState[rider.athleteId]?.status ?? 'racing';
      if (statusFilter !== 'ALL' && st !== statusFilter) return false;
      if (q) {
        const nameMatch = rider.athleteName.toLowerCase().includes(q);
        const bibMatch = (rider.bibNumber ?? '').toLowerCase().includes(q);
        const catMatch = rider.category.toLowerCase().includes(q);
        if (!nameMatch && !bibMatch && !catMatch) return false;
      }
      return true;
    });
  }, [session, searchQuery, categoryFilter, statusFilter]);

  const stats = useMemo(() => {
    if (!session) return { laps: 0, finished: 0, dnf: 0, dns: 0 };
    let laps = 0;
    let finished = 0;
    let dnf = 0;
    let dns = 0;
    for (const p of Object.values(session.riderState)) {
      laps += p.lapSplitsSeconds.length;
      if (p.status === 'finished') finished++;
      else if (p.status === 'dnf') dnf++;
      else if (p.status === 'dns') dns++;
    }
    return { laps, finished, dnf, dns };
  }, [session]);

  const elapsedSeconds = session?.clockStartedAtMs
    ? Math.max(0, (nowMs - session.clockStartedAtMs) / 1000)
    : 0;

  return (
    <div className="max-w-4xl mx-auto space-y-4 pb-12 pb-safe">
      {/* Top Navigation & Connectivity Status */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3 text-sm">
          <Link
            href={`/teams/${teamId}/race-day`}
            className="text-[var(--sl-pine)] font-semibold hover:underline"
          >
            &larr; Race Day
          </Link>
          <Link
            href={`/teams/${teamId}/race-day/results`}
            className="text-[var(--sl-ink-muted)] font-medium hover:text-[var(--sl-ink)] hover:underline"
          >
            Season Results
          </Link>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
              isOnline
                ? 'bg-[var(--sl-pine-soft)] text-[var(--sl-pine)] border border-[var(--sl-pine)]/30'
                : 'bg-[var(--sl-sandstone-soft)] text-[var(--sl-sandstone)] border border-[var(--sl-sandstone)]/40'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                isOnline ? 'bg-[var(--sl-pine)]' : 'bg-[var(--sl-sandstone)]'
              }`}
            />
            {isOnline ? 'Online' : 'Offline Mode (Safe)'}
          </span>

          <button
            type="button"
            disabled={isSyncing || pendingCount === 0}
            onClick={() => void syncOutbox()}
            className={`min-h-[44px] rounded-lg px-3.5 py-2 text-xs font-bold transition ${
              pendingCount > 0
                ? 'bg-[var(--sl-sandstone)] text-[var(--sl-on-sandstone)] hover:bg-[var(--sl-sandstone-hover)]'
                : 'bg-[var(--sl-surface-subtle)] text-[var(--sl-ink-muted)]'
            } disabled:opacity-60`}
          >
            {isSyncing
              ? 'Syncing...'
              : pendingCount > 0
                ? `Sync Laps Now (${pendingCount} pending)`
                : 'All Laps Synced'}
          </button>
        </div>
      </div>

      {/* High-Contrast Header & Race Clock */}
      <div className="rounded-2xl bg-[#131615] text-[#F4F3EE] border border-[#262B28] p-4 sm:p-5 shadow-lg space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#EF7B56]">
              Feed-Zone / Lap Tapper PWA
            </p>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-[#F4F3EE]">
              {session ? session.raceName : 'Setup Race Session'}
            </h1>
            {session && (
              <p className="text-xs text-[#B1B7B3] mt-0.5 tabular-nums-data">
                {STAGE_LABELS[session.seriesStage]} · {session.raceDate} · {session.riders.length}{' '}
                cached riders
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowSetup((v) => !v)}
            className="min-h-[44px] rounded-lg border border-[#353C38] bg-[#1C201E] px-3.5 py-2 text-xs font-semibold text-[#F4F3EE] hover:bg-[#262B28]"
          >
            {showSetup ? 'Hide Setup' : 'Race Setup / Switch'}
          </button>
        </div>

        {session && (
          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#262B28] pt-4">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-[#B1B7B3] font-semibold">
                Wave Elapsed Clock
              </div>
              <div className="font-mono text-4xl sm:text-5xl font-black tracking-tight tabular-nums tabular-nums-data text-[#34A874]">
                {formatRaceClock(elapsedSeconds)}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!session.clockStartedAtMs ? (
                <button
                  type="button"
                  onClick={() => void handleStartClock()}
                  className="min-h-[52px] rounded-xl bg-[#34A874] px-5 py-3 text-base font-extrabold text-[#0A1F15] hover:bg-[#47BC88] active:scale-[0.99]"
                >
                  Start Wave Timer
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleResetClock()}
                  className="min-h-[48px] rounded-xl border border-[#353C38] bg-[#1C201E] px-4 py-2.5 text-sm font-bold text-[#F4F3EE] hover:bg-[#262B28]"
                >
                  Reset Clock
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-3 text-xs font-semibold tabular-nums-data">
              <span className="rounded-lg bg-[#1C201E] border border-[#353C38] px-2.5 py-1.5 text-[#D5D2C8]">
                Laps: <strong className="text-white">{stats.laps}</strong>
              </span>
              <span className="rounded-lg bg-[#153325] border border-[#34A874]/40 px-2.5 py-1.5 text-[#34D399]">
                Fin: <strong>{stats.finished}</strong>
              </span>
              <span className="rounded-lg bg-[#3B1E14] border border-[#EF7B56]/40 px-2.5 py-1.5 text-[#EF7B56]">
                DNF: <strong>{stats.dnf}</strong>
              </span>
              <span className="rounded-lg bg-[#1C201E] border border-[#353C38] px-2.5 py-1.5 text-[#B1B7B3]">
                DNS: <strong>{stats.dns}</strong>
              </span>
            </div>
          </div>
        )}
      </div>

      {quarantinedItems.length > 0 && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 p-4 text-xs text-red-800 dark:text-red-200 space-y-2"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-bold">
                {quarantinedItems.length} lap sync update(s) were rejected due to an authorization or
                missing-record error and quarantined.
              </p>
              <ul className="mt-1 list-disc pl-4 space-y-0.5 text-red-800 dark:text-red-200">
                {quarantinedItems.slice(0, 3).map((item) => (
                  <li key={item.mutationId}>
                    [{item.statusCode}] {item.raceName}: {item.reason}
                  </li>
                ))}
              </ul>
            </div>
            <button
              type="button"
              onClick={() => void handleDismissQuarantined()}
              className="shrink-0 rounded border border-red-200 dark:border-red-800 bg-sl-surface px-2.5 py-1 font-semibold text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-950/70"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {statusMsg && (
        <div
          role={statusTone === 'warning' ? 'alert' : 'status'}
          className={`rounded-xl border p-3.5 text-sm font-medium ${
            statusTone === 'warning'
              ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
              : 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
          }`}
        >
          {statusMsg}
        </div>
      )}

      {/* Race Session Setup & Offline Roster Cache */}
      {showSetup && (
        <div className="rounded-2xl bg-sl-surface border-2 border-sl-border p-5 space-y-4 shadow-sm">
          <h2 className="text-lg font-bold text-sl-ink">
            1. Configure Race &amp; Cache Start List for Offline Use
          </h2>
          <p className="text-xs text-sl-ink-muted">
            Load your team roster while you have signal before heading to the feed zone. Every tap
            stores locally in IndexedDB and syncs automatically once back online.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-bold text-sl-ink mb-1">Race Name</label>
              <input
                type="text"
                value={raceName}
                onChange={(e) => setRaceName(e.target.value)}
                placeholder="Region 1 — Soldier Hollow"
                className="w-full min-h-[44px] rounded-lg border border-sl-border-strong px-3 py-2 text-sm text-sl-ink bg-sl-surface"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-sl-ink mb-1">Race Date</label>
              <input
                type="date"
                value={raceDate}
                onChange={(e) => setRaceDate(e.target.value)}
                className="w-full min-h-[44px] rounded-lg border border-sl-border-strong px-3 py-2 text-sm text-sl-ink bg-sl-surface"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-sl-ink mb-1">Series Stage</label>
              <select
                value={seriesStage}
                onChange={(e) => setSeriesStage(e.target.value as SeriesStage)}
                className="w-full min-h-[44px] rounded-lg border border-sl-border-strong px-3 py-2 text-sm text-sl-ink bg-sl-surface"
              >
                {(Object.keys(STAGE_LABELS) as SeriesStage[]).map((stage) => (
                  <option key={stage} value={stage}>
                    {STAGE_LABELS[stage]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={!user || !teamId || isLoadingRoster || !isOnline}
              onClick={() => void handleLoadRosterAndStartSession()}
              className="min-h-[48px] rounded-xl bg-[var(--sl-pine)] px-5 py-2.5 text-sm font-bold text-[var(--sl-on-pine)] hover:bg-[var(--sl-pine-hover)] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isLoadingRoster
                ? 'Caching Team Roster...'
                : `Cache ${teamDisplayName ?? 'Team'} Roster Offline`}
            </button>
            {!isOnline && (
              <span className="text-xs font-medium text-amber-900 dark:text-amber-200">
                You are offline — resume a cached session below.
              </span>
            )}
          </div>

          {cachedSessions.length > 0 && (
            <div className="border-t border-sl-border pt-4 space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-sl-ink-muted">
                Cached Offline Sessions on This Device
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {cachedSessions.map((s) => (
                  <button
                    key={s.sessionId}
                    type="button"
                    onClick={() => {
                      setSession(s);
                      setRaceName(s.raceName);
                      setRaceDate(s.raceDate);
                      setSeriesStage(s.seriesStage);
                      setShowSetup(false);
                    }}
                    className={`min-h-[48px] text-left rounded-xl border p-3 transition ${
                      session?.sessionId === s.sessionId
                        ? 'border-sl-pine bg-sl-pine-soft'
                        : 'border-sl-border hover:bg-sl-surface-subtle'
                    }`}
                  >
                    <div className="text-sm font-bold text-sl-ink">{s.raceName}</div>
                    <div className="text-xs text-sl-ink-muted">
                      {STAGE_LABELS[s.seriesStage]} · {s.raceDate} · {s.riders.length} riders
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Active Tapper Filter Bar & Rider Tap Cards */}
      {session && (
        <div className="space-y-3">
          <div className="rounded-2xl bg-sl-surface border border-sl-border p-3.5 space-y-3 shadow-sm">
            <div className="flex flex-wrap gap-2">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search rider name, bib #, or category..."
                aria-label="Filter riders"
                className="flex-1 min-w-[200px] min-h-[44px] rounded-lg border border-sl-border-strong px-3 py-2 text-sm text-sl-ink bg-sl-surface"
              />
              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | RiderTapperStatus)}
                className="min-h-[44px] rounded-lg border border-sl-border-strong px-3 py-2 text-sm font-medium text-sl-ink bg-sl-surface"
              >
                <option value="ALL">All Statuses</option>
                <option value="racing">On Course</option>
                <option value="finished">Finished</option>
                <option value="dnf">DNF</option>
                <option value="dns">DNS</option>
              </select>
            </div>

            {categories.length > 1 && (
              <div
                className="flex items-center gap-2 overflow-x-auto pb-1"
                role="tablist"
                aria-label="Category filter"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={categoryFilter === 'ALL'}
                  onClick={() => setCategoryFilter('ALL')}
                  className={`flex-none min-h-[44px] rounded-full px-3.5 py-1.5 text-xs font-bold border ${
                    categoryFilter === 'ALL'
                      ? 'bg-[var(--sl-pine)] text-[var(--sl-on-pine)] border-[var(--sl-pine)]'
                      : 'bg-[var(--sl-surface-subtle)] text-[var(--sl-ink)] border-[var(--sl-border)]'
                  }`}
                >
                  All Categories ({session.riders.length})
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    role="tab"
                    aria-selected={categoryFilter === cat}
                    onClick={() => setCategoryFilter(cat)}
                    className={`flex-none min-h-[44px] rounded-full px-3.5 py-1.5 text-xs font-bold border ${
                      categoryFilter === cat
                        ? 'bg-[var(--sl-pine)] text-[var(--sl-on-pine)] border-[var(--sl-pine)]'
                        : 'bg-[var(--sl-surface-subtle)] text-[var(--sl-ink)] border-[var(--sl-border)]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}
          </div>

          {filteredRiders.length === 0 ? (
            <div className="rounded-2xl bg-sl-surface border border-sl-border p-8 text-center text-sm text-sl-ink-muted">
              No riders match the current filter.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredRiders.map((rider) => {
                const progress = session.riderState[rider.athleteId] ?? emptyRiderProgress();
                const lapCount = progress.lapSplitsSeconds.length;
                const lastSplit =
                  lapCount > 0 ? progress.lapSplitsSeconds[lapCount - 1] : undefined;
                const justTapped = lastTappedAthleteId === rider.athleteId;

                return (
                  <div
                    key={rider.athleteId}
                    className={`rounded-2xl border-2 p-4 space-y-3 transition ${
                      justTapped
                        ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50'
                        : progress.status === 'finished'
                          ? 'border-emerald-200 dark:border-emerald-800 bg-sl-surface'
                          : progress.status === 'dnf'
                            ? 'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50'
                            : progress.status === 'dns'
                              ? 'border-sl-border-strong bg-sl-surface-subtle'
                              : 'border-sl-border bg-sl-surface'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          {rider.bibNumber && (
                            <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-xs font-bold text-white">
                              #{rider.bibNumber}
                            </span>
                          )}
                          <span className="text-base font-extrabold text-sl-ink">
                            {rider.athleteName}
                          </span>
                        </div>
                        <div className="text-xs font-medium text-sl-ink-muted mt-0.5">
                          {rider.category}
                          {progress.totalTimeSeconds !== undefined && (
                            <span className="ml-2 font-mono font-bold text-sl-ink">
                              Total {formatRaceClock(progress.totalTimeSeconds)}
                            </span>
                          )}
                        </div>
                      </div>

                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold uppercase ${
                          progress.status === 'finished'
                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
                            : progress.status === 'dnf'
                              ? 'bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-200'
                              : progress.status === 'dns'
                                ? 'bg-sl-surface-subtle text-sl-ink'
                                : 'bg-sky-100 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200'
                        }`}
                      >
                        {progress.status === 'racing' ? 'On Course' : progress.status}
                      </span>
                    </div>

                    {/* Primary >= 56px Outdoor-Readable Lap Tap Button */}
                    <button
                      type="button"
                      disabled={progress.status === 'dns' || progress.status === 'dnf'}
                      onClick={() => void handleTapLap(rider)}
                      className="w-full min-h-[60px] rounded-xl bg-[#1B5E3F] px-4 py-3 text-left text-white shadow hover:bg-[#144730] active:scale-[0.99] disabled:bg-sl-surface-subtle disabled:text-sl-ink-muted flex items-center justify-between"
                    >
                      <span className="font-display text-lg font-black tracking-tight">
                        {justTapped ? `RECORDED LAP ${lapCount}!` : `TAP LAP ${lapCount + 1}`}
                      </span>
                      <span className="font-mono text-sm font-bold text-[#F4F3EE] tabular-nums-data">
                        {lastSplit !== undefined
                          ? `Last ${formatRaceClock(lastSplit)}`
                          : 'Ready'}
                      </span>
                    </button>

                    {/* Lap Splits Strip */}
                    {lapCount > 0 && (
                      <div className="flex flex-wrap gap-1.5 tabular-nums-data">
                        {progress.lapSplitsSeconds.map((split, idx) => (
                          <span
                            key={`${rider.athleteId}-lap-${idx}`}
                            className="rounded-md bg-[var(--sl-surface-subtle)] border border-[var(--sl-border)] px-2 py-0.5 font-mono text-xs font-semibold text-[var(--sl-ink)]"
                          >
                            L{idx + 1}: {formatRaceClock(split)}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Secondary Controls: Undo + Status Toggles */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-sl-border">
                      <button
                        type="button"
                        disabled={lapCount === 0}
                        onClick={() => void handleUndoLastLap(rider)}
                        className="min-h-[44px] rounded-lg border border-sl-border-strong px-3 py-1.5 text-xs font-bold text-sl-ink hover:bg-sl-surface-subtle disabled:opacity-40"
                      >
                        Undo Lap
                      </button>

                      <div className="flex items-center gap-1.5">
                        {(['finished', 'dnf', 'dns'] as const).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() =>
                              void handleSetStatus(
                                rider,
                                progress.status === st ? 'racing' : st,
                              )
                            }
                            className={`min-h-[44px] rounded-lg px-3 py-1.5 text-xs font-bold uppercase border ${
                              progress.status === st
                                ? st === 'finished'
                                  ? 'bg-emerald-700 text-white border-emerald-700'
                                  : st === 'dnf'
                                    ? 'bg-red-700 text-white border-red-700'
                                    : 'bg-slate-700 text-white border-slate-700'
                                : 'bg-sl-surface text-sl-ink border-sl-border-strong hover:bg-sl-surface-subtle'
                            }`}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

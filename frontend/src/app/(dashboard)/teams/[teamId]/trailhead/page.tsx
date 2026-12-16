'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useNav } from '@/lib/nav-context';
import { Modal } from '@/components/ui/modal';
import {
  PACK_TTL_MS,
  dismissQuarantinedMutations,
  enqueueMutation,
  flushPendingMutations,
  listCachedTrailheadPacks,
  listPendingMutations,
  listQuarantinedMutations,
  loadTrailheadPack,
  purgeExpiredTrailheadPacks,
  saveTrailheadPack,
  type CachedAttendance,
  type CachedTrailheadMedicalCard,
  type CachedTrailheadPack,
  type OfflineScope,
  type QuarantinedTrailheadMutation,
  type SaveTrailheadPackInput,
} from '@/lib/trailhead-offline-db';

interface PracticeSummary {
  eventId: string;
  title: string;
  startsAt: string;
  locationName: string;
}

type TrailheadPackApiResponse = Omit<
  SaveTrailheadPackInput,
  'userId' | 'organizationId' | 'teamId'
>;

function makeMutationId(): string {
  return typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `mut-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function buildAttendanceMapWithPending(
  baseAttendance: CachedAttendance[],
  pendingMutations: Awaited<ReturnType<typeof listPendingMutations>>,
  eventId: string,
): Map<string, CachedAttendance> {
  const map = new Map(baseAttendance.map((a) => [a.athleteId, a]));
  for (const mut of pendingMutations) {
    if (mut.kind === 'attendance' && mut.eventId === eventId) {
      map.set(mut.payload.athleteId, mut.payload);
    }
  }
  return map;
}

function TeamTrailheadInner() {
  const params = useParams<{ teamId: string | string[] }>();
  const teamId = Array.isArray(params?.teamId) ? params.teamId[0] : params?.teamId ?? '';
  const searchParams = useSearchParams();
  const initialEventId = searchParams.get('eventId') ?? '';
  const { user, organizationId } = useAuth();
  const { teams } = useNav();
  const effectiveOrgId = organizationId ?? user?.organizationId ?? '';
  const teamDisplayName = teams.find((t) => t.teamId === teamId)?.name ?? null;

  const offlineScope: OfflineScope | null = useMemo(
    () =>
      user?.userId && effectiveOrgId && teamId
        ? { userId: user.userId, organizationId: effectiveOrgId, teamId }
        : null,
    [user?.userId, effectiveOrgId, teamId],
  );

  const [isOnline, setIsOnline] = useState(true);
  const [events, setEvents] = useState<PracticeSummary[]>([]);
  const [selectedEventId, setSelectedEventId] = useState(initialEventId);
  const [pack, setPack] = useState<CachedTrailheadPack | null>(null);
  const [attendanceMap, setAttendanceMap] = useState<Map<string, CachedAttendance>>(new Map());
  const [selectedGroupId, setSelectedGroupId] = useState<string>('ALL');
  const [pendingCount, setPendingCount] = useState(0);
  const [quarantinedItems, setQuarantinedItems] = useState<QuarantinedTrailheadMutation[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusTone, setStatusTone] = useState<'info' | 'warning'>('info');

  const [medicalRider, setMedicalRider] = useState<CachedTrailheadMedicalCard | null>(null);
  const [incidentRider, setIncidentRider] = useState<CachedTrailheadMedicalCard | null>(null);
  const [severity, setSeverity] = useState<'minor' | 'moderate' | 'severe'>('minor');
  const [incidentDesc, setIncidentDesc] = useState('');
  const [incidentAction, setIncidentAction] = useState('');

  const syncingRef = useRef(false);
  const activeTeamRef = useRef(teamId);
  activeTeamRef.current = teamId;

  // Clear all in-memory event, pack, and medical-card state whenever params.teamId changes (FR-017-AC-6)
  useEffect(() => {
    setEvents([]);
    setSelectedEventId(initialEventId);
    setPack(null);
    setAttendanceMap(new Map());
    setSelectedGroupId('ALL');
    setMedicalRider(null);
    setIncidentRider(null);
    setIncidentDesc('');
    setIncidentAction('');
    setPendingCount(0);
    setQuarantinedItems([]);
    setStatusMessage(null);
  }, [teamId, initialEventId]);

  const refreshQueueState = useCallback(async () => {
    if (!offlineScope) {
      setPendingCount(0);
      setQuarantinedItems([]);
      return;
    }
    const [pending, quarantined] = await Promise.all([
      listPendingMutations(offlineScope).catch(() => []),
      listQuarantinedMutations(offlineScope).catch(() => []),
    ]);
    if (activeTeamRef.current !== offlineScope.teamId) return;
    setPendingCount(pending.length);
    setQuarantinedItems(quarantined);
  }, [offlineScope]);

  const syncOutbox = useCallback(async () => {
    if (!offlineScope || syncingRef.current) return;
    syncingRef.current = true;
    setIsSyncing(true);
    try {
      const result = await flushPendingMutations(offlineScope, {
        syncAttendanceBatch: async (eventId, records) => {
          await api.post(`/events/${eventId}/attendance/batch`, { records });
        },
        submitIncident: async (mutTeamId, payload) => {
          await api.post(`/teams/${mutTeamId}/incidents`, payload);
        },
      });

      if (activeTeamRef.current !== offlineScope.teamId) return;
      setPendingCount(result.remainingCount);
      const allQuarantined = await listQuarantinedMutations(offlineScope).catch(() => []);
      if (activeTeamRef.current !== offlineScope.teamId) return;
      setQuarantinedItems(allQuarantined);

      if (result.quarantinedCount > 0) {
        setStatusTone('warning');
        setStatusMessage(
          `${result.quarantinedCount} offline update(s) were rejected by the server (authorization or missing record) and quarantined to stop infinite retries.`,
        );
      } else if (result.syncedCount > 0 && result.failedCount === 0) {
        setStatusTone('info');
        setStatusMessage(`Synced ${result.syncedCount} offline update(s) to SquadLogic.`);
      } else if (result.failedCount > 0) {
        setStatusTone('warning');
        setStatusMessage(
          result.syncedCount > 0
            ? `Synced ${result.syncedCount} update(s); ${result.remainingCount} still queued for retry.`
            : `Could not sync ${result.remainingCount} queued update(s) yet. Saved safely on device — tap Sync Pending to retry.`,
        );
      }
    } finally {
      syncingRef.current = false;
      setIsSyncing(false);
    }
  }, [offlineScope]);

  // Dismiss modals on Escape key
  useEffect(() => {
    if (!medicalRider && !incidentRider) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMedicalRider(null);
        setIncidentRider(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [medicalRider, incidentRider]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onlineNow = navigator.onLine;
    setIsOnline(onlineNow);

    // Proactively purge any expired (>24h) medical cards on trailhead open
    void purgeExpiredTrailheadPacks().catch(() => 0);

    const onOnline = () => {
      setIsOnline(true);
      void syncOutbox();
    };
    const onOffline = () => setIsOnline(false);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    if (onlineNow) {
      void syncOutbox();
    } else {
      void refreshQueueState();
    }

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [syncOutbox, refreshQueueState]);

  // Load event list strictly for params.teamId (online) or scoped IndexedDB cache (offline)
  useEffect(() => {
    let cancelled = false;
    async function loadEventsOrCache() {
      if (!teamId) return;
      if (isOnline && user) {
        try {
          const res = await api.get<{ items: PracticeSummary[] }>(
            `/teams/${teamId}/events?limit=50`,
          );
          if (cancelled || activeTeamRef.current !== teamId) return;
          setEvents(res.items);
          setSelectedEventId((prev) => {
            if (prev && res.items.some((ev) => ev.eventId === prev)) return prev;
            return res.items[0]?.eventId ?? '';
          });
          return;
        } catch {
          // Fall back to team-scoped offline cache
        }
      }
      if (!offlineScope) return;
      const cached = await listCachedTrailheadPacks(offlineScope).catch(() => []);
      if (cancelled || activeTeamRef.current !== teamId) return;
      setEvents(
        cached.map((c) => ({
          eventId: c.eventId,
          title: c.event.title,
          startsAt: c.event.startsAt,
          locationName: c.event.locationName,
        })),
      );
      setSelectedEventId((prev) => {
        if (prev && cached.some((c) => c.eventId === prev)) return prev;
        return cached[0]?.eventId ?? '';
      });
    }
    void loadEventsOrCache();
    return () => {
      cancelled = true;
    };
  }, [isOnline, user, teamId, offlineScope]);

  const hydratePack = useCallback(
    async (eventId: string, forceOnline = false) => {
      if (!eventId || !offlineScope) return;
      const expectedTeamId = offlineScope.teamId;
      if (isOnline || forceOnline) {
        await syncOutbox();
        try {
          const fresh = await api.get<TrailheadPackApiResponse>(
            `/events/${eventId}/trailhead-pack`,
          );
          if (activeTeamRef.current !== expectedTeamId) return;
          if (fresh.event.teamId && fresh.event.teamId !== expectedTeamId) {
            setPack(null);
            setStatusTone('warning');
            setStatusMessage('This practice event does not belong to the active team.');
            return;
          }
          await saveTrailheadPack({
            ...fresh,
            userId: offlineScope.userId,
            organizationId: offlineScope.organizationId,
            teamId: expectedTeamId,
          });
          const saved = await loadTrailheadPack(offlineScope, eventId);
          if (activeTeamRef.current !== expectedTeamId) return;
          if (saved) {
            const pending = await listPendingMutations(offlineScope).catch(() => []);
            if (activeTeamRef.current !== expectedTeamId) return;
            setPack(saved);
            setAttendanceMap(
              buildAttendanceMapWithPending(saved.attendance, pending, eventId),
            );
            setStatusTone('info');
            setStatusMessage(
              'Trailhead pack & medical cards cached for offline use (auto-expires after 24h).',
            );
            return;
          }
        } catch {
          // Fall through to IndexedDB cache
        }
      }

      const cached = await loadTrailheadPack(offlineScope, eventId).catch(() => null);
      if (activeTeamRef.current !== expectedTeamId) return;
      if (cached) {
        const pending = await listPendingMutations(offlineScope).catch(() => []);
        if (activeTeamRef.current !== expectedTeamId) return;
        setPack(cached);
        setAttendanceMap(
          buildAttendanceMapWithPending(cached.attendance, pending, eventId),
        );
        setStatusTone('info');
        setStatusMessage('Loaded from offline trailhead cache.');
      } else if (!isOnline) {
        setPack(null);
        setStatusTone('warning');
        setStatusMessage(
          'No valid offline cache found for this practice (packs expire after 24h). Reconnect briefly to refresh.',
        );
      }
    },
    [isOnline, offlineScope, syncOutbox],
  );

  useEffect(() => {
    if (selectedEventId && offlineScope) {
      void hydratePack(selectedEventId);
    }
  }, [selectedEventId, offlineScope, hydratePack]);

  async function updateRiderCheckin(
    rider: CachedTrailheadMedicalCard,
    patch: Partial<Pick<CachedAttendance, 'abcdePassed' | 'checkedInAt' | 'checkedOutAt'>>,
  ) {
    if (!pack || !offlineScope) return;
    const prev = attendanceMap.get(rider.athleteId);
    const mutationId = makeMutationId();
    const next: CachedAttendance = {
      athleteId: rider.athleteId,
      groupId: rider.groupId,
      abcdePassed: patch.abcdePassed ?? prev?.abcdePassed ?? false,
      checkedInAt: patch.checkedInAt !== undefined ? patch.checkedInAt : prev?.checkedInAt ?? null,
      checkedOutAt: patch.checkedOutAt !== undefined ? patch.checkedOutAt : prev?.checkedOutAt ?? null,
      clientMutationId: mutationId,
    };

    const nextMap = new Map(attendanceMap);
    nextMap.set(rider.athleteId, next);
    setAttendanceMap(nextMap);

    // Update cached pack locally while preserving the original 24h medical card TTL
    await saveTrailheadPack(
      {
        userId: offlineScope.userId,
        organizationId: offlineScope.organizationId,
        teamId: offlineScope.teamId,
        generatedAt: pack.generatedAt,
        event: pack.event,
        groups: pack.groups,
        riders: pack.riders,
        attendance: [...nextMap.values()],
      },
      { cachedAt: pack.cachedAt },
    ).catch(() => undefined);

    await enqueueMutation({
      mutationId,
      kind: 'attendance',
      eventId: pack.eventId,
      userId: offlineScope.userId,
      organizationId: offlineScope.organizationId,
      teamId: offlineScope.teamId,
      payload: next,
      queuedAt: Date.now(),
    });
    await refreshQueueState();

    if (isOnline) {
      await syncOutbox();
    }
  }

  async function handleSubmitIncident(e: React.FormEvent) {
    e.preventDefault();
    if (!pack || !offlineScope || !incidentRider || !incidentDesc.trim() || !incidentAction.trim()) {
      return;
    }
    const mutationId = makeMutationId();
    await enqueueMutation({
      mutationId,
      kind: 'incident',
      userId: offlineScope.userId,
      organizationId: offlineScope.organizationId,
      teamId: offlineScope.teamId,
      payload: {
        eventId: pack.eventId,
        athleteId: incidentRider.athleteId,
        occurredAt: new Date().toISOString(),
        severity,
        description: incidentDesc.trim(),
        actionTaken: incidentAction.trim(),
        clientMutationId: mutationId,
      },
      queuedAt: Date.now(),
    });
    setIncidentRider(null);
    setIncidentDesc('');
    setIncidentAction('');
    setStatusTone('info');
    setStatusMessage('Incident saved locally (will sync immediately when online).');
    await refreshQueueState();
    if (isOnline) await syncOutbox();
  }

  async function handleDismissQuarantined() {
    if (quarantinedItems.length === 0) return;
    await dismissQuarantinedMutations(quarantinedItems.map((q) => q.mutationId));
    setQuarantinedItems([]);
  }

  const visibleRiders =
    pack?.riders.filter(
      (r) => selectedGroupId === 'ALL' || r.groupId === selectedGroupId,
    ) ?? [];
  const checkedInCount = visibleRiders.filter(
    (r) => Boolean(attendanceMap.get(r.athleteId)?.checkedInAt),
  ).length;
  const cacheExpiresAt = pack
    ? new Date(pack.cachedAt + PACK_TTL_MS).toLocaleTimeString([], {
        hour: 'numeric',
        minute: '2-digit',
      })
    : null;

  return (
    <div className="space-y-5 max-w-4xl mx-auto pb-safe">
      {/* Top Offline-Aware Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[var(--sl-ink)]">
            Trailhead Check-In (Offline PWA)
          </h1>
          <p className="text-xs text-[var(--sl-ink-muted)]">
            {teamDisplayName ? `${teamDisplayName} · ` : ''}
            1-tap ABCDE checks, attendance, and offline emergency/medical cards.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            role="status"
            className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold ${
              isOnline
                ? 'bg-[var(--sl-pine-soft)] text-[var(--sl-pine)] border border-[var(--sl-pine)]/30'
                : 'bg-[var(--sl-sandstone-soft)] text-[var(--sl-sandstone)] border border-[var(--sl-sandstone)]/30'
            }`}
          >
            {isOnline ? 'Online' : 'Offline Mode'}
          </span>
          {pendingCount > 0 && (
            <button
              type="button"
              disabled={isSyncing}
              onClick={() => void syncOutbox()}
              className="min-h-[44px] rounded-lg bg-[var(--sl-sandstone)] px-3.5 py-2 text-xs text-[var(--sl-on-sandstone)] font-semibold hover:bg-[var(--sl-sandstone-hover)] disabled:opacity-60"
            >
              {isSyncing ? 'Syncing...' : `Sync ${pendingCount} Pending`}
            </button>
          )}
          {selectedEventId && isOnline && (
            <button
              type="button"
              onClick={() => void hydratePack(selectedEventId, true)}
              className="min-h-[44px] rounded-lg border border-[var(--sl-border-strong)] bg-[var(--sl-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--sl-ink)] hover:bg-[var(--sl-surface-subtle)]"
            >
              Refresh Offline Cache
            </button>
          )}
        </div>
      </div>

      {quarantinedItems.length > 0 && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 px-4 py-3 text-xs text-red-800 dark:text-red-200 space-y-2"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-bold">
                {quarantinedItems.length} offline update(s) could not be synced due to an
                authorization or missing-record error and were quarantined.
              </p>
              <ul className="mt-1 list-disc pl-4 space-y-0.5 text-red-800 dark:text-red-200">
                {quarantinedItems.slice(0, 3).map((item) => (
                  <li key={item.mutationId}>
                    [{item.statusCode}] {item.kind}: {item.reason}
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

      {statusMessage && (
        <div
          role={statusTone === 'warning' ? 'alert' : 'status'}
          className={`rounded-lg border px-3 py-2 text-xs ${
            statusTone === 'warning'
              ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
              : 'bg-sl-pine-soft border-sl-pine/30 text-sl-ink'
          }`}
        >
          {statusMessage}
        </div>
      )}

      {/* Event & Group Selectors */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <select
          aria-label="Select Practice Event"
          value={selectedEventId}
          onChange={(e) => setSelectedEventId(e.target.value)}
          className="min-h-[44px] rounded-lg border border-[var(--sl-border-strong)] bg-[var(--sl-surface)] text-[var(--sl-ink)] px-3 py-2 text-base sm:text-sm"
        >
          <option value="">Select practice / event...</option>
          {events.map((ev) => (
            <option key={ev.eventId} value={ev.eventId}>
              {new Date(ev.startsAt).toLocaleDateString()} — {ev.title} ({ev.locationName})
            </option>
          ))}
        </select>

        {pack && (
          <select
            aria-label="Filter by Ride Group"
            value={selectedGroupId}
            onChange={(e) => setSelectedGroupId(e.target.value)}
            className="min-h-[44px] rounded-lg border border-[var(--sl-border-strong)] bg-[var(--sl-surface)] text-[var(--sl-ink)] px-3 py-2 text-base sm:text-sm"
          >
            <option value="ALL">All Groups ({pack.riders.length} riders)</option>
            {pack.groups.map((g) => (
              <option key={g.groupId} value={g.groupId}>
                {g.name}
              </option>
            ))}
          </select>
        )}
      </div>

      {pack && (
        <div className="space-y-3">
          <div className="rounded-xl bg-[var(--sl-surface)] border border-[var(--sl-border)] p-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-display font-bold text-[var(--sl-ink)]">{pack.event.title}</div>
              <div className="text-xs text-[var(--sl-ink-muted)] tabular-nums-data">
                {pack.event.locationName} · Checked in:{' '}
                <strong className="text-[var(--sl-ink)]">
                  {checkedInCount} / {visibleRiders.length}
                </strong>
                {cacheExpiresAt && (
                  <span className="ml-2">
                    · Medical cache valid until {cacheExpiresAt}
                  </span>
                )}
              </div>
            </div>
            {pack.event.sessionPlan?.skillFocus && (
              <div className="text-xs font-semibold text-[var(--sl-pine)] bg-[var(--sl-pine-soft)] rounded-full px-3 py-1">
                Focus: {pack.event.sessionPlan.skillFocus}
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            {visibleRiders.map((rider) => {
              const rec = attendanceMap.get(rider.athleteId);
              const isIn = Boolean(rec?.checkedInAt);
              const isOut = Boolean(rec?.checkedOutAt);
              const hasMedical = Boolean(
                rider.allergies || rider.medicalConditions || rider.medications,
              );
              return (
                <div
                  key={rider.athleteId}
                  className="rounded-xl bg-[var(--sl-surface)] border border-[var(--sl-border)] p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                >
                  <div>
                    <div className="font-semibold text-[var(--sl-ink)] text-sm">
                      {rider.firstName} {rider.lastName}
                      {hasMedical && (
                        <span className="ml-2 rounded bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-200 px-1.5 py-0.5 text-[11px] font-bold">
                          MED
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-[var(--sl-ink-muted)]">
                      {rider.groupName} {rider.grade ? `· Gr ${rider.grade}` : ''}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void updateRiderCheckin(rider, { abcdePassed: !rec?.abcdePassed })
                      }
                      aria-pressed={Boolean(rec?.abcdePassed)}
                      className={`min-h-[44px] rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                        rec?.abcdePassed
                          ? 'bg-[var(--sl-pine)] text-[var(--sl-on-pine)]'
                          : 'bg-[var(--sl-surface-subtle)] text-[var(--sl-ink)]'
                      }`}
                    >
                      ABCDE {rec?.abcdePassed ? '✓' : ''}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void updateRiderCheckin(rider, {
                          checkedInAt: isIn ? null : new Date().toISOString(),
                        })
                      }
                      aria-pressed={isIn}
                      className={`min-h-[44px] rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                        isIn
                          ? 'bg-[var(--sl-sandstone)] text-[var(--sl-on-sandstone)]'
                          : 'bg-[var(--sl-surface-subtle)] text-[var(--sl-ink)]'
                      }`}
                    >
                      {isIn ? 'In ✓' : 'Check In'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void updateRiderCheckin(rider, {
                          checkedOutAt: isOut ? null : new Date().toISOString(),
                        })
                      }
                      aria-pressed={isOut}
                      className={`min-h-[44px] rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
                        isOut
                          ? 'bg-[#181A1B] text-[#F4F3EE]'
                          : 'bg-[var(--sl-surface-subtle)] text-[var(--sl-ink)]'
                      }`}
                    >
                      {isOut ? 'Out ✓' : 'Check Out'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMedicalRider(rider)}
                      className="min-h-[44px] rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 px-3 py-2 text-xs font-semibold text-red-800 dark:text-red-200"
                    >
                      Medical
                    </button>
                    <button
                      type="button"
                      onClick={() => setIncidentRider(rider)}
                      className="min-h-[44px] rounded-lg border border-[var(--sl-sandstone)]/40 bg-[var(--sl-sandstone-soft)] px-3 py-2 text-xs font-semibold text-[var(--sl-sandstone)]"
                    >
                      Incident
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Offline Medical / Emergency Card Native Dialog Modal */}
      {medicalRider && (
        <Modal
          open
          dismissible
          onClose={() => setMedicalRider(null)}
          title={`Emergency & Medical Card — ${medicalRider.firstName} ${medicalRider.lastName}`}
          maxWidthClassName="max-w-md"
        >
          <div className="text-sm space-y-2 text-[var(--sl-ink)]">
            <div>
              <strong>Emergency Contact:</strong>{' '}
              {medicalRider.emergencyContactName ?? 'Not listed'}
            </div>
            <div>
              <strong>Phone:</strong>{' '}
              {medicalRider.emergencyContactPhone ? (
                <a
                  href={`tel:${medicalRider.emergencyContactPhone}`}
                  className="text-[var(--sl-pine)] font-semibold underline"
                >
                  {medicalRider.emergencyContactPhone}
                </a>
              ) : (
                'Not listed'
              )}
            </div>
            <div>
              <strong>Allergies:</strong> {medicalRider.allergies ?? 'None reported'}
            </div>
            <div>
              <strong>Medical Conditions:</strong>{' '}
              {medicalRider.medicalConditions ?? 'None reported'}
            </div>
            <div>
              <strong>Medications:</strong> {medicalRider.medications ?? 'None reported'}
            </div>
            {medicalRider.dietaryNotes && (
              <div>
                <strong>Dietary Notes:</strong> {medicalRider.dietaryNotes}
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* Offline Incident Capture Native Dialog Modal */}
      {incidentRider && (
        <Modal
          open
          onClose={() => setIncidentRider(null)}
          title={`Log Trailhead Incident — ${incidentRider.firstName} ${incidentRider.lastName}`}
          maxWidthClassName="max-w-md"
        >
          <form onSubmit={handleSubmitIncident} className="space-y-3">
            <p className="text-xs text-[var(--sl-sandstone)] bg-[var(--sl-sandstone-soft)] rounded-lg p-2.5">
              Reminder: Official NICA incident reports must also be filed in PitZone.
            </p>
            <div>
              <label
                htmlFor="incident-severity"
                className="block text-xs font-semibold text-[var(--sl-ink-muted)] mb-1"
              >
                Severity
              </label>
              <select
                id="incident-severity"
                name="severity"
                value={severity}
                onChange={(e) => setSeverity(e.target.value as 'minor' | 'moderate' | 'severe')}
                className="min-h-[44px] w-full rounded-lg border border-[var(--sl-border-strong)] bg-[var(--sl-surface)] text-[var(--sl-ink)] px-3 py-2 text-base sm:text-sm"
              >
                <option value="minor">Minor</option>
                <option value="moderate">Moderate</option>
                <option value="severe">Severe</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="incident-description"
                className="block text-xs font-semibold text-[var(--sl-ink-muted)] mb-1"
              >
                What happened
              </label>
              <textarea
                id="incident-description"
                name="description"
                rows={3}
                value={incidentDesc}
                onChange={(e) => setIncidentDesc(e.target.value)}
                required
                className="w-full rounded-lg border border-[var(--sl-border-strong)] bg-[var(--sl-surface)] text-[var(--sl-ink)] p-2.5 text-base sm:text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="incident-action"
                className="block text-xs font-semibold text-[var(--sl-ink-muted)] mb-1"
              >
                Action taken
              </label>
              <textarea
                id="incident-action"
                name="actionTaken"
                rows={2}
                value={incidentAction}
                onChange={(e) => setIncidentAction(e.target.value)}
                required
                className="w-full rounded-lg border border-[var(--sl-border-strong)] bg-[var(--sl-surface)] text-[var(--sl-ink)] p-2.5 text-base sm:text-sm"
              />
            </div>
            <button
              type="submit"
              className="min-h-[48px] w-full rounded-lg bg-[var(--sl-sandstone)] py-2.5 text-sm text-[var(--sl-on-sandstone)] font-semibold hover:bg-[var(--sl-sandstone-hover)]"
            >
              Save Incident
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}

export default function TeamTrailheadPage() {
  return (
    <Suspense fallback={<div className="py-12 text-center text-sl-ink-muted">Loading trailhead...</div>}>
      <TeamTrailheadInner />
    </Suspense>
  );
}

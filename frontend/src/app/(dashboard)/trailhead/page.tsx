'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useNav } from '@/lib/nav-context';
import {
  PACK_TTL_MS,
  enqueueMutation,
  flushPendingMutations,
  listCachedTrailheadPacks,
  listPendingMutations,
  loadTrailheadPack,
  purgeExpiredTrailheadPacks,
  saveTrailheadPack,
  type CachedAttendance,
  type CachedTrailheadMedicalCard,
  type CachedTrailheadPack,
} from '@/lib/trailhead-offline-db';

interface PracticeSummary {
  eventId: string;
  title: string;
  startsAt: string;
  locationName: string;
}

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

function TrailheadInner() {
  const searchParams = useSearchParams();
  const initialEventId = searchParams.get('eventId') ?? '';
  const { user } = useAuth();
  const { selectedTeam, teams } = useNav();
  const activeTeam = selectedTeam ?? teams[0] ?? null;

  const [isOnline, setIsOnline] = useState(true);
  const [events, setEvents] = useState<PracticeSummary[]>([]);
  const [selectedEventId, setSelectedEventId] = useState(initialEventId);
  const [pack, setPack] = useState<CachedTrailheadPack | null>(null);
  const [attendanceMap, setAttendanceMap] = useState<Map<string, CachedAttendance>>(new Map());
  const [selectedGroupId, setSelectedGroupId] = useState<string>('ALL');
  const [pendingCount, setPendingCount] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusTone, setStatusTone] = useState<'info' | 'warning'>('info');

  const [medicalRider, setMedicalRider] = useState<CachedTrailheadMedicalCard | null>(null);
  const [incidentRider, setIncidentRider] = useState<CachedTrailheadMedicalCard | null>(null);
  const [severity, setSeverity] = useState<'minor' | 'moderate' | 'severe'>('minor');
  const [incidentDesc, setIncidentDesc] = useState('');
  const [incidentAction, setIncidentAction] = useState('');

  const syncingRef = useRef(false);

  const refreshPendingCount = useCallback(async () => {
    const pending = await listPendingMutations().catch(() => []);
    setPendingCount(pending.length);
  }, []);

  const syncOutbox = useCallback(async () => {
    if (syncingRef.current) return;
    syncingRef.current = true;
    setIsSyncing(true);
    try {
      const result = await flushPendingMutations({
        syncAttendanceBatch: async (eventId, records) => {
          await api.post(`/events/${eventId}/attendance/batch`, { records });
        },
        submitIncident: async (teamId, payload) => {
          await api.post(`/teams/${teamId}/incidents`, payload);
        },
      });

      setPendingCount(result.remainingCount);

      if (result.syncedCount > 0 && result.failedCount === 0) {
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
  }, []);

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

    // If coach reopens PWA back in cell range, flush any queued mutations automatically
    if (onlineNow) {
      void syncOutbox();
    } else {
      void refreshPendingCount();
    }

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [syncOutbox, refreshPendingCount]);

  // Load event list (online) or cached packs (offline)
  useEffect(() => {
    async function loadEventsOrCache() {
      if (isOnline && user && activeTeam) {
        try {
          const res = await api.get<{ items: PracticeSummary[] }>(
            `/teams/${activeTeam.teamId}/events?limit=50`,
          );
          setEvents(res.items);
          if (!selectedEventId && res.items.length > 0) {
            setSelectedEventId(res.items[0].eventId);
          }
          return;
        } catch {
          // Fall back to offline cache
        }
      }
      const cached = await listCachedTrailheadPacks().catch(() => []);
      setEvents(
        cached.map((c) => ({
          eventId: c.eventId,
          title: c.event.title,
          startsAt: c.event.startsAt,
          locationName: c.event.locationName,
        })),
      );
      if (!selectedEventId && cached.length > 0) {
        setSelectedEventId(cached[0].eventId);
      }
    }
    void loadEventsOrCache();
  }, [isOnline, user, activeTeam, selectedEventId]);

  const hydratePack = useCallback(
    async (eventId: string, forceOnline = false) => {
      if (!eventId) return;
      if (isOnline || forceOnline) {
        // Flush any queued local updates first so fresh fetch reflects latest check-ins
        await syncOutbox();
        try {
          const fresh = await api.get<Omit<CachedTrailheadPack, 'eventId' | 'cachedAt'>>(
            `/events/${eventId}/trailhead-pack`,
          );
          await saveTrailheadPack(fresh);
          const saved = await loadTrailheadPack(eventId);
          if (saved) {
            const pending = await listPendingMutations().catch(() => []);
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

      const cached = await loadTrailheadPack(eventId).catch(() => null);
      if (cached) {
        const pending = await listPendingMutations().catch(() => []);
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
    [isOnline, syncOutbox],
  );

  useEffect(() => {
    if (selectedEventId) {
      void hydratePack(selectedEventId);
    }
  }, [selectedEventId, hydratePack]);

  async function updateRiderCheckin(
    rider: CachedTrailheadMedicalCard,
    patch: Partial<Pick<CachedAttendance, 'abcdePassed' | 'checkedInAt' | 'checkedOutAt'>>,
  ) {
    if (!pack) return;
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
        ...pack,
        attendance: [...nextMap.values()],
      },
      { cachedAt: pack.cachedAt },
    ).catch(() => undefined);

    await enqueueMutation({
      mutationId,
      kind: 'attendance',
      eventId: pack.eventId,
      payload: next,
      queuedAt: Date.now(),
    });
    await refreshPendingCount();

    if (isOnline) {
      await syncOutbox();
    }
  }

  async function handleSubmitIncident(e: React.FormEvent) {
    e.preventDefault();
    if (!pack || !incidentRider || !incidentDesc.trim() || !incidentAction.trim()) return;
    const mutationId = makeMutationId();
    await enqueueMutation({
      mutationId,
      kind: 'incident',
      teamId: pack.event.teamId,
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
    await refreshPendingCount();
    if (isOnline) await syncOutbox();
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
    <div className="space-y-5 max-w-4xl mx-auto">
      {/* Top Offline-Aware Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900">
            Trailhead Check-In (Offline PWA)
          </h1>
          <p className="text-xs text-gray-500">
            1-tap ABCDE checks, attendance, and offline emergency/medical cards.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            role="status"
            className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold ${
              isOnline ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'
            }`}
          >
            {isOnline ? 'Online' : 'Offline Mode'}
          </span>
          {pendingCount > 0 && (
            <button
              type="button"
              disabled={isSyncing}
              onClick={() => void syncOutbox()}
              className="min-h-[40px] rounded-lg bg-amber-600 px-3 py-1.5 text-xs text-white font-semibold hover:bg-amber-700 disabled:opacity-60"
            >
              {isSyncing ? 'Syncing...' : `Sync ${pendingCount} Pending`}
            </button>
          )}
          {selectedEventId && isOnline && (
            <button
              type="button"
              onClick={() => void hydratePack(selectedEventId, true)}
              className="min-h-[40px] rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
            >
              Refresh Offline Cache
            </button>
          )}
        </div>
      </div>

      {statusMessage && (
        <div
          role={statusTone === 'warning' ? 'alert' : 'status'}
          className={`rounded-lg border px-3 py-2 text-xs ${
            statusTone === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : 'bg-blue-50 border-blue-200 text-blue-900'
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
          className="min-h-[44px] rounded-lg border border-gray-300 bg-white px-3 py-2 text-base sm:text-sm"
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
            className="min-h-[44px] rounded-lg border border-gray-300 bg-white px-3 py-2 text-base sm:text-sm"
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
          <div className="rounded-xl bg-white border border-gray-200 p-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-bold text-gray-900">{pack.event.title}</div>
              <div className="text-xs text-gray-500">
                {pack.event.locationName} · Checked in:{' '}
                <strong>
                  {checkedInCount} / {visibleRiders.length}
                </strong>
                {cacheExpiresAt && (
                  <span className="ml-2 text-gray-400">
                    · Medical cache valid until {cacheExpiresAt}
                  </span>
                )}
              </div>
            </div>
            {pack.event.sessionPlan?.skillFocus && (
              <div className="text-xs text-blue-800 bg-blue-50 rounded px-2.5 py-1">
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
                  className="rounded-xl bg-white border border-gray-200 p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                >
                  <div>
                    <div className="font-semibold text-gray-900 text-sm">
                      {rider.firstName} {rider.lastName}
                      {hasMedical && (
                        <span className="ml-2 rounded bg-rose-100 text-rose-800 px-1.5 py-0.5 text-[11px] font-bold">
                          MED
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-gray-500">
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
                      className={`min-h-[44px] rounded-lg px-3 py-2 text-xs font-semibold ${
                        rec?.abcdePassed
                          ? 'bg-emerald-600 text-white'
                          : 'bg-gray-100 text-gray-700'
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
                      className={`min-h-[44px] rounded-lg px-3.5 py-2 text-xs font-semibold ${
                        isIn ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700'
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
                      className={`min-h-[44px] rounded-lg px-3.5 py-2 text-xs font-semibold ${
                        isOut ? 'bg-purple-600 text-white' : 'bg-gray-100 text-gray-700'
                      }`}
                    >
                      {isOut ? 'Out ✓' : 'Check Out'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMedicalRider(rider)}
                      className="min-h-[44px] rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800"
                    >
                      Medical
                    </button>
                    <button
                      type="button"
                      onClick={() => setIncidentRider(rider)}
                      className="min-h-[44px] rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900"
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

      {/* Offline Medical / Emergency Card Modal */}
      {medicalRider && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMedicalRider(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="medical-card-title"
            className="rounded-2xl bg-white max-w-md w-full p-5 space-y-3 shadow-xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 id="medical-card-title" className="text-lg font-bold text-gray-900">
                Emergency &amp; Medical Card — {medicalRider.firstName} {medicalRider.lastName}
              </h2>
              <button
                type="button"
                onClick={() => setMedicalRider(null)}
                className="min-h-[40px] px-2 text-sm font-medium text-gray-500 hover:text-gray-800"
              >
                Close
              </button>
            </div>
            <div className="text-sm space-y-2 text-gray-700">
              <div>
                <strong>Emergency Contact:</strong>{' '}
                {medicalRider.emergencyContactName ?? 'Not listed'}
              </div>
              <div>
                <strong>Phone:</strong>{' '}
                {medicalRider.emergencyContactPhone ? (
                  <a
                    href={`tel:${medicalRider.emergencyContactPhone}`}
                    className="text-blue-600 font-semibold underline"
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
          </div>
        </div>
      )}

      {/* Offline Incident Capture Modal */}
      {incidentRider && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIncidentRider(null);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="incident-modal-title"
            onSubmit={handleSubmitIncident}
            className="rounded-2xl bg-white max-w-md w-full p-5 space-y-3 shadow-xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 id="incident-modal-title" className="text-lg font-bold text-gray-900">
                Log Trailhead Incident — {incidentRider.firstName} {incidentRider.lastName}
              </h2>
              <button
                type="button"
                onClick={() => setIncidentRider(null)}
                className="min-h-[40px] px-2 text-sm font-medium text-gray-500 hover:text-gray-800"
              >
                Close
              </button>
            </div>
            <p className="text-xs text-amber-800 bg-amber-50 rounded p-2">
              Reminder: Official NICA incident reports must also be filed in PitZone.
            </p>
            <div>
              <label
                htmlFor="incident-severity"
                className="block text-xs font-semibold text-gray-600 mb-1"
              >
                Severity
              </label>
              <select
                id="incident-severity"
                name="severity"
                value={severity}
                onChange={(e) => setSeverity(e.target.value as 'minor' | 'moderate' | 'severe')}
                className="min-h-[44px] w-full rounded-lg border border-gray-300 px-3 py-2 text-base sm:text-sm"
              >
                <option value="minor">Minor</option>
                <option value="moderate">Moderate</option>
                <option value="severe">Severe</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="incident-description"
                className="block text-xs font-semibold text-gray-600 mb-1"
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
                className="w-full rounded-lg border border-gray-300 p-2.5 text-base sm:text-sm"
              />
            </div>
            <div>
              <label
                htmlFor="incident-action"
                className="block text-xs font-semibold text-gray-600 mb-1"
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
                className="w-full rounded-lg border border-gray-300 p-2.5 text-base sm:text-sm"
              />
            </div>
            <button
              type="submit"
              className="min-h-[48px] w-full rounded-lg bg-amber-600 py-2.5 text-sm text-white font-semibold hover:bg-amber-700"
            >
              Save Incident
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

export default function TrailheadPage() {
  return (
    <Suspense fallback={<div className="py-12 text-center text-gray-500">Loading trailhead...</div>}>
      <TrailheadInner />
    </Suspense>
  );
}

'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useNav } from '@/lib/nav-context';
import {
  enqueueMutation,
  listCachedTrailheadPacks,
  listPendingMutations,
  loadTrailheadPack,
  removeMutations,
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
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const [medicalRider, setMedicalRider] = useState<CachedTrailheadMedicalCard | null>(null);
  const [incidentRider, setIncidentRider] = useState<CachedTrailheadMedicalCard | null>(null);
  const [severity, setSeverity] = useState<'minor' | 'moderate' | 'severe'>('minor');
  const [incidentDesc, setIncidentDesc] = useState('');
  const [incidentAction, setIncidentAction] = useState('');

  const refreshPendingCount = useCallback(async () => {
    const pending = await listPendingMutations().catch(() => []);
    setPendingCount(pending.length);
  }, []);

  const syncOutbox = useCallback(async () => {
    const pending = await listPendingMutations().catch(() => []);
    if (pending.length === 0) return;

    const syncedIds: string[] = [];

    // Group attendance mutations by eventId for batch sync
    const attendanceByEvent = new Map<string, { mutationIds: string[]; records: CachedAttendance[] }>();
    for (const mut of pending) {
      if (mut.kind === 'attendance') {
        const bucket = attendanceByEvent.get(mut.eventId) ?? { mutationIds: [], records: [] };
        bucket.mutationIds.push(mut.mutationId);
        bucket.records.push(mut.payload);
        attendanceByEvent.set(mut.eventId, bucket);
      } else {
        try {
          await api.post(`/teams/${mut.teamId}/incidents`, mut.payload);
          syncedIds.push(mut.mutationId);
        } catch {
          // Retry next sync
        }
      }
    }

    for (const [evId, bucket] of attendanceByEvent.entries()) {
      try {
        await api.post(`/events/${evId}/attendance/batch`, { records: bucket.records });
        syncedIds.push(...bucket.mutationIds);
      } catch {
        // Retry next sync
      }
    }

    if (syncedIds.length > 0) {
      await removeMutations(syncedIds);
      setStatusMessage(`Synced ${syncedIds.length} offline update(s) to SquadLogic.`);
    }
    await refreshPendingCount();
  }, [refreshPendingCount]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    setIsOnline(navigator.onLine);
    const onOnline = () => {
      setIsOnline(true);
      syncOutbox();
    };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    refreshPendingCount();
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
    loadEventsOrCache();
  }, [isOnline, user, activeTeam, selectedEventId]);

  const hydratePack = useCallback(async (eventId: string, forceOnline = false) => {
    if (!eventId) return;
    if (isOnline || forceOnline) {
      try {
        const fresh = await api.get<Omit<CachedTrailheadPack, 'eventId' | 'cachedAt'>>(
          `/events/${eventId}/trailhead-pack`,
        );
        await saveTrailheadPack(fresh);
        const saved = await loadTrailheadPack(eventId);
        if (saved) {
          setPack(saved);
          setAttendanceMap(new Map(saved.attendance.map((a) => [a.athleteId, a])));
          setStatusMessage('Trailhead pack & medical cards cached for offline use (24h TTL).');
          return;
        }
      } catch {
        // Fall through to IndexedDB cache
      }
    }

    const cached = await loadTrailheadPack(eventId).catch(() => null);
    if (cached) {
      setPack(cached);
      setAttendanceMap(new Map(cached.attendance.map((a) => [a.athleteId, a])));
      setStatusMessage('Loaded from offline trailhead cache.');
    }
  }, [isOnline]);

  useEffect(() => {
    if (selectedEventId) {
      hydratePack(selectedEventId);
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

    // Update cached pack locally too
    await saveTrailheadPack({
      ...pack,
      attendance: [...nextMap.values()],
    }).catch(() => undefined);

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

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      {/* Top Offline-Aware Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Trailhead Check-In (Offline PWA)</h1>
          <p className="text-xs text-gray-500">
            1-tap ABCDE checks, attendance, and offline emergency/medical cards.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold ${
              isOnline ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-900'
            }`}
          >
            {isOnline ? 'Online' : 'Offline Mode'}
          </span>
          {pendingCount > 0 && (
            <button
              onClick={syncOutbox}
              className="rounded-lg bg-amber-600 px-3 py-1 text-xs text-white font-semibold"
            >
              Sync {pendingCount} Pending
            </button>
          )}
          {selectedEventId && isOnline && (
            <button
              onClick={() => hydratePack(selectedEventId, true)}
              className="rounded-lg border border-gray-300 bg-white px-3 py-1 text-xs font-medium text-gray-700"
            >
              Refresh Offline Cache
            </button>
          )}
        </div>
      </div>

      {statusMessage && (
        <div className="rounded-lg bg-blue-50 border border-blue-200 px-3 py-2 text-xs text-blue-900">
          {statusMessage}
        </div>
      )}

      {/* Event & Group Selectors */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <select
          aria-label="Select Practice Event"
          value={selectedEventId}
          onChange={(e) => setSelectedEventId(e.target.value)}
          className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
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
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm"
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
              </div>
            </div>
            {pack.event.sessionPlan?.skillFocus && (
              <div className="text-xs text-blue-800 bg-blue-50 rounded px-2.5 py-1">
                Focus: {pack.event.sessionPlan.skillFocus}
              </div>
            )}
          </div>

          <div className="space-y-2">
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
                  className="rounded-xl bg-white border border-gray-200 p-3.5 flex flex-wrap items-center justify-between gap-3"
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
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      onClick={() =>
                        updateRiderCheckin(rider, { abcdePassed: !rec?.abcdePassed })
                      }
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                        rec?.abcdePassed
                          ? 'bg-emerald-600 text-white'
                          : 'bg-gray-100 text-gray-700'
                      }`}
                    >
                      ABCDE {rec?.abcdePassed ? '✓' : ''}
                    </button>
                    <button
                      onClick={() =>
                        updateRiderCheckin(rider, {
                          checkedInAt: isIn ? null : new Date().toISOString(),
                        })
                      }
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                        isIn ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700'
                      }`}
                    >
                      {isIn ? 'In ✓' : 'Check In'}
                    </button>
                    <button
                      onClick={() =>
                        updateRiderCheckin(rider, {
                          checkedOutAt: isOut ? null : new Date().toISOString(),
                        })
                      }
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                        isOut ? 'bg-purple-600 text-white' : 'bg-gray-100 text-gray-700'
                      }`}
                    >
                      {isOut ? 'Out ✓' : 'Check Out'}
                    </button>
                    <button
                      onClick={() => setMedicalRider(rider)}
                      className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-800"
                    >
                      Medical
                    </button>
                    <button
                      onClick={() => setIncidentRider(rider)}
                      className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-semibold text-amber-900"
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
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <div className="rounded-2xl bg-white max-w-md w-full p-5 space-y-3 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-gray-900">
                Emergency &amp; Medical Card — {medicalRider.firstName} {medicalRider.lastName}
              </h2>
              <button
                onClick={() => setMedicalRider(null)}
                className="text-sm text-gray-500 hover:text-gray-800"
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
            </div>
          </div>
        </div>
      )}

      {/* Offline Incident Capture Modal */}
      {incidentRider && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <form
            onSubmit={handleSubmitIncident}
            className="rounded-2xl bg-white max-w-md w-full p-5 space-y-3 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-gray-900">
                Log Trailhead Incident — {incidentRider.firstName} {incidentRider.lastName}
              </h2>
              <button
                type="button"
                onClick={() => setIncidentRider(null)}
                className="text-sm text-gray-500"
              >
                Close
              </button>
            </div>
            <p className="text-xs text-amber-800 bg-amber-50 rounded p-2">
              Reminder: Official NICA incident reports must also be filed in PitZone.
            </p>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Severity</label>
              <select
                value={severity}
                onChange={(e) => setSeverity(e.target.value as 'minor' | 'moderate' | 'severe')}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              >
                <option value="minor">Minor</option>
                <option value="moderate">Moderate</option>
                <option value="severe">Severe</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">What happened</label>
              <textarea
                rows={3}
                value={incidentDesc}
                onChange={(e) => setIncidentDesc(e.target.value)}
                required
                className="w-full rounded-lg border border-gray-300 p-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Action taken</label>
              <textarea
                rows={2}
                value={incidentAction}
                onChange={(e) => setIncidentAction(e.target.value)}
                required
                className="w-full rounded-lg border border-gray-300 p-2 text-sm"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-amber-600 py-2 text-sm text-white font-semibold hover:bg-amber-700"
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

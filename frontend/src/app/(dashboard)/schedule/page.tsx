'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useNav } from '@/lib/nav-context';
import { RoleGuard } from '@/components/role-guard';

interface PracticeEvent {
  eventId: string;
  teamId: string;
  type: 'practice' | 'skills' | 'time_trial' | 'trail_work' | 'race' | 'social';
  title: string;
  startsAt: string;
  endsAt: string;
  locationName: string;
  trailheadUrl?: string | null;
  trailSyncBooked: boolean;
  weatherStatus: 'scheduled' | 'modified' | 'cancelled';
  weatherNote?: string | null;
  sessionPlan?: {
    warmup: string;
    skillFocus: string;
    mainSet: string;
    coachNotes: string;
  } | null;
}

const MANAGER_ROLES: ('SuperAdmin' | 'OrgAdmin' | 'OrgManager' | 'TeamAdmin' | 'TeamManager')[] = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
];

export default function SchedulePage() {
  const { user } = useAuth();
  const { selectedTeam, teams } = useNav();
  const activeTeam = selectedTeam ?? teams[0] ?? null;

  const [events, setEvents] = useState<PracticeEvent[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [copiedIcs, setCopiedIcs] = useState(false);

  const [type, setType] = useState<PracticeEvent['type']>('practice');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('2027-06-01');
  const [startTime, setStartTime] = useState('17:30');
  const [endTime, setEndTime] = useState('19:30');
  const [locationName, setLocationName] = useState('');
  const [trailheadUrl, setTrailheadUrl] = useState('');
  const [trailSyncBooked, setTrailSyncBooked] = useState(false);
  const [skillFocus, setSkillFocus] = useState('');
  const [mainSet, setMainSet] = useState('');

  const loadEvents = useCallback(async () => {
    if (!activeTeam) return;
    try {
      setIsLoading(true);
      setError(null);
      const res = await api.get<{ items: PracticeEvent[] }>(
        `/teams/${activeTeam.teamId}/events?limit=100`,
      );
      setEvents(res.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load schedule');
    } finally {
      setIsLoading(false);
    }
  }, [activeTeam]);

  useEffect(() => {
    if (user && activeTeam) loadEvents();
  }, [user, activeTeam, loadEvents]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTeam || !title.trim() || !locationName.trim()) return;
    try {
      await api.post(`/teams/${activeTeam.teamId}/events`, {
        type,
        title: title.trim(),
        startsAt: new Date(`${date}T${startTime}:00`).toISOString(),
        endsAt: new Date(`${date}T${endTime}:00`).toISOString(),
        locationName: locationName.trim(),
        trailheadUrl: trailheadUrl.trim() || undefined,
        trailSyncBooked,
        sessionPlan:
          skillFocus.trim() || mainSet.trim()
            ? { warmup: '', skillFocus: skillFocus.trim(), mainSet: mainSet.trim(), coachNotes: '' }
            : undefined,
      });
      setTitle('');
      setLocationName('');
      setTrailheadUrl('');
      setSkillFocus('');
      setMainSet('');
      setShowForm(false);
      await loadEvents();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create event');
    }
  }

  async function handleWeatherChange(event: PracticeEvent, weatherStatus: PracticeEvent['weatherStatus']) {
    try {
      const weatherNote =
        weatherStatus === 'cancelled'
          ? 'Cancelled due to weather / trail conditions'
          : weatherStatus === 'modified'
            ? 'Modified plan — check Teams Announcements'
            : undefined;
      await api.put(`/events/${event.eventId}`, { weatherStatus, weatherNote });
      await loadEvents();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update weather status');
    }
  }

  const apiBase = process.env.NEXT_PUBLIC_API_URL ?? '';
  const icsUrl =
    user?.organizationId && activeTeam
      ? `${apiBase}/public/calendars/${user.organizationId}/${activeTeam.teamId}.ics`
      : '';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Practice Schedule &amp; Session Plans</h1>
          <p className="text-sm text-gray-500 mt-1">
            {activeTeam ? `Team: ${activeTeam.name}` : 'Select a team in the sidebar to manage its schedule.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {icsUrl && (
            <button
              onClick={() => {
                navigator.clipboard?.writeText(icsUrl);
                setCopiedIcs(true);
                setTimeout(() => setCopiedIcs(false), 2500);
              }}
              className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              {copiedIcs ? 'Copied .ics Feed URL!' : 'Copy .ics Calendar Feed'}
            </button>
          )}
          <RoleGuard allowedRoles={MANAGER_ROLES}>
            <button
              onClick={() => setShowForm((s) => !s)}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white font-semibold hover:bg-blue-700"
            >
              {showForm ? 'Cancel' : 'Add Practice / Event'}
            </button>
          </RoleGuard>
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 border border-red-200 p-4 text-sm text-red-800">{error}</div>
      )}

      {showForm && activeTeam && (
        <form onSubmit={handleCreate} className="rounded-xl bg-white border border-blue-200 p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Type</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as PracticeEvent['type'])}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              >
                <option value="practice">Practice</option>
                <option value="skills">Skills Session</option>
                <option value="time_trial">Time Trial</option>
                <option value="trail_work">Trail Work</option>
                <option value="race">Race</option>
                <option value="social">Team Event</option>
              </select>
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-gray-600 mb-1">Title</label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Tuesday Practice — Corner Canyon"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Start</label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">End</label>
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Trailhead / Location</label>
              <input
                value={locationName}
                onChange={(e) => setLocationName(e.target.value)}
                placeholder="Equestrian Park Trailhead"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Map URL (optional)</label>
              <input
                value={trailheadUrl}
                onChange={(e) => setTrailheadUrl(e.target.value)}
                placeholder="https://maps.google.com/..."
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Skill Focus</label>
              <input
                value={skillFocus}
                onChange={(e) => setSkillFocus(e.target.value)}
                placeholder="Switchbacks & braking control"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-gray-600 mb-1">Main Set</label>
              <input
                value={mainSet}
                onChange={(e) => setMainSet(e.target.value)}
                placeholder="Zone 2 endurance climb + 2 skill loops"
                className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input
                type="checkbox"
                checked={trailSyncBooked}
                onChange={(e) => setTrailSyncBooked(e.target.checked)}
              />
              TrailSync trailhead &amp; rider count booked
            </label>
            <button
              type="submit"
              className="rounded-lg bg-blue-600 px-5 py-2 text-sm text-white font-semibold hover:bg-blue-700"
            >
              Publish Event
            </button>
          </div>
        </form>
      )}

      {isLoading ? (
        <div className="py-10 text-center text-gray-500">Loading schedule...</div>
      ) : events.length === 0 ? (
        <div className="rounded-xl bg-white shadow-sm border border-gray-200 p-10 text-center text-sm text-gray-500">
          No scheduled practices or events yet.
        </div>
      ) : (
        <div className="space-y-3">
          {events.map((ev) => (
            <div
              key={ev.eventId}
              className={`rounded-xl bg-white border p-5 shadow-sm flex flex-wrap items-start justify-between gap-4 ${
                ev.weatherStatus === 'cancelled' ? 'border-red-300 bg-red-50/40' : 'border-gray-200'
              }`}
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-blue-100 text-blue-800 px-2 py-0.5 text-xs font-semibold uppercase">
                    {ev.type.replace('_', ' ')}
                  </span>
                  <h2 className="text-lg font-bold text-gray-900">{ev.title}</h2>
                  {ev.trailSyncBooked && (
                    <span className="rounded bg-emerald-100 text-emerald-800 px-2 py-0.5 text-xs font-medium">
                      TrailSync ✓
                    </span>
                  )}
                  {ev.weatherStatus !== 'scheduled' && (
                    <span className="rounded bg-red-100 text-red-800 px-2 py-0.5 text-xs font-bold uppercase">
                      {ev.weatherStatus}
                    </span>
                  )}
                </div>
                <div className="text-sm text-gray-600">
                  {new Date(ev.startsAt).toLocaleString()} · <strong>{ev.locationName}</strong>
                </div>
                {ev.sessionPlan?.skillFocus && (
                  <div className="text-xs text-gray-600">
                    <strong>Focus:</strong> {ev.sessionPlan.skillFocus}
                    {ev.sessionPlan.mainSet ? ` · ${ev.sessionPlan.mainSet}` : ''}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/trailhead?eventId=${ev.eventId}`}
                  className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs text-white font-semibold hover:bg-emerald-700"
                >
                  Trailhead Check-In
                </Link>
                <RoleGuard allowedRoles={MANAGER_ROLES}>
                  <select
                    aria-label="Weather status"
                    value={ev.weatherStatus}
                    onChange={(e) =>
                      handleWeatherChange(ev, e.target.value as PracticeEvent['weatherStatus'])
                    }
                    className="rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-xs text-gray-700"
                  >
                    <option value="scheduled">Scheduled</option>
                    <option value="modified">Weather Modified</option>
                    <option value="cancelled">Weather Cancelled</option>
                  </select>
                </RoleGuard>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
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
    templateId?: string;
    templateTitle?: string;
  } | null;
}

interface PracticeTemplateSummary {
  templateId: string;
  title: string;
  durationMinutes: number;
  isBuiltIn: boolean;
}

interface ForecastEventSummary {
  eventId: string;
  status: 'ready' | 'warning' | 'critical';
  expectedTotalRiders: number;
  totalAdditionalLeadersNeeded: number;
}

interface TurnoutForecastSummary {
  effectiveMaxRiderToLeaderRatio?: number;
  summary: {
    upcomingEventCount: number;
    criticalAlertCount: number;
    warningAlertCount: number;
    eventsNeedingStaffing: number;
    eventsMissingSessionPlan: number;
  };
  upcomingEvents: ForecastEventSummary[];
}

interface CalendarTokenResponse {
  calendarToken: string;
  calendarFeedPath: string;
  createdAt: string;
}

const MANAGER_ROLES: ('SuperAdmin' | 'OrgAdmin' | 'OrgManager' | 'TeamAdmin' | 'TeamManager')[] = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
];

const ADMIN_ROLES: ('SuperAdmin' | 'OrgAdmin' | 'TeamAdmin')[] = [
  'SuperAdmin',
  'OrgAdmin',
  'TeamAdmin',
];

export default function TeamSchedulePage() {
  const params = useParams<{ teamId: string | string[] }>();
  const teamId = Array.isArray(params?.teamId) ? params.teamId[0] : params?.teamId ?? '';
  const { user } = useAuth();
  const { teams } = useNav();
  const teamDisplayName = teams.find((t) => t.teamId === teamId)?.name ?? null;

  const [events, setEvents] = useState<PracticeEvent[]>([]);
  const [templates, setTemplates] = useState<PracticeTemplateSummary[]>([]);
  const [forecast, setForecast] = useState<TurnoutForecastSummary | null>(null);
  const [calendarFeedPath, setCalendarFeedPath] = useState<string | null>(null);
  const [isRotatingToken, setIsRotatingToken] = useState(false);
  const [selectedTemplates, setSelectedTemplates] = useState<Record<string, string>>({});
  const [applyingEventId, setApplyingEventId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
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

  // Reset state whenever teamId changes
  useEffect(() => {
    setEvents([]);
    setForecast(null);
    setCalendarFeedPath(null);
    setSelectedTemplates({});
    setStatusMessage(null);
    setError(null);
    setShowForm(false);
  }, [teamId]);

  const loadEvents = useCallback(async () => {
    if (!teamId) return;
    try {
      setIsLoading(true);
      setError(null);
      const [eventsRes, templatesRes, forecastRes, calendarRes] = await Promise.all([
        api.get<{ items: PracticeEvent[] }>(`/teams/${teamId}/events?limit=100`),
        api
          .get<{ items: PracticeTemplateSummary[] }>('/practice-templates')
          .catch(() => ({ items: [] })),
        api
          .get<TurnoutForecastSummary>(`/teams/${teamId}/turnout-forecast?days=21`)
          .catch(() => null),
        api
          .get<CalendarTokenResponse>(`/teams/${teamId}/calendar-token`)
          .catch(() => null),
      ]);
      setEvents(eventsRes.items);
      setTemplates(templatesRes.items);
      setForecast(forecastRes);
      setCalendarFeedPath(calendarRes?.calendarFeedPath ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load schedule');
    } finally {
      setIsLoading(false);
    }
  }, [teamId]);

  useEffect(() => {
    if (user && teamId) {
      void loadEvents();
    }
  }, [user, teamId, loadEvents]);

  async function handleRotateCalendarToken() {
    if (!teamId) return;
    try {
      setIsRotatingToken(true);
      setError(null);
      const res = await api.post<CalendarTokenResponse>(
        `/teams/${teamId}/calendar-token/rotate`,
        {},
      );
      setCalendarFeedPath(res.calendarFeedPath);
      setStatusMessage(
        'Rotated opaque .ics calendar feed link. Prior calendar URLs have been invalidated.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to rotate calendar feed token');
    } finally {
      setIsRotatingToken(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!teamId || !title.trim() || !locationName.trim()) return;
    try {
      await api.post(`/teams/${teamId}/events`, {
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

  async function handleApplyTemplate(event: PracticeEvent) {
    const templateId = selectedTemplates[event.eventId];
    if (!templateId) return;
    try {
      setApplyingEventId(event.eventId);
      setError(null);
      await api.post(`/events/${event.eventId}/apply-template`, { templateId });
      const tpl = templates.find((t) => t.templateId === templateId);
      setStatusMessage(
        `Applied "${tpl?.title ?? 'Practice Template'}" to ${event.title}.`,
      );
      await loadEvents();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply practice template');
    } finally {
      setApplyingEventId(null);
    }
  }

  const forecastByEvent = new Map(
    (forecast?.upcomingEvents ?? []).map((f) => [f.eventId, f]),
  );
  const staffingAlertsTotal =
    (forecast?.summary.criticalAlertCount ?? 0) + (forecast?.summary.warningAlertCount ?? 0);
  const activeRatio = forecast?.effectiveMaxRiderToLeaderRatio;

  const apiBase = (process.env.NEXT_PUBLIC_API_URL ?? '').replace(/\/$/, '');
  const icsUrl = calendarFeedPath
    ? `${apiBase}${calendarFeedPath.startsWith('/') ? calendarFeedPath : `/${calendarFeedPath}`}`
    : '';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-sl-ink">Practice Schedule &amp; Session Plans</h1>
          <p className="text-sm text-sl-ink-muted mt-1">
            {teamDisplayName ? `Team: ${teamDisplayName}` : 'Manage team practices and session plans.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {icsUrl && (
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(icsUrl);
                setCopiedIcs(true);
                setTimeout(() => setCopiedIcs(false), 2500);
              }}
              className="rounded-lg border border-sl-border-strong bg-sl-surface px-3 py-2 text-sm font-medium text-sl-ink hover:bg-sl-surface-subtle"
            >
              {copiedIcs ? 'Copied .ics Feed URL!' : 'Copy .ics Calendar Feed'}
            </button>
          )}
          <RoleGuard allowedRoles={ADMIN_ROLES} teamId={teamId}>
            <button
              type="button"
              disabled={isRotatingToken}
              onClick={() => void handleRotateCalendarToken()}
              className="rounded-lg border border-sl-border-strong bg-sl-surface px-3 py-2 text-sm font-medium text-sl-ink hover:bg-sl-surface-subtle disabled:opacity-50"
            >
              {isRotatingToken ? 'Rotating...' : 'Rotate Calendar Link'}
            </button>
          </RoleGuard>
          <RoleGuard allowedRoles={MANAGER_ROLES} teamId={teamId}>
            <button
              type="button"
              onClick={() => setShowForm((s) => !s)}
              className="rounded-lg bg-sl-pine px-4 py-2 text-sm text-sl-on-pine font-semibold hover:bg-sl-pine-hover"
            >
              {showForm ? 'Cancel' : 'Add Practice / Event'}
            </button>
          </RoleGuard>
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 p-4 text-sm text-red-800 dark:text-red-200">{error}</div>
      )}

      {statusMessage && (
        <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 p-3 text-sm text-emerald-900 dark:text-emerald-200 flex items-center justify-between">
          <span>{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-xs font-semibold text-emerald-900 dark:text-emerald-200 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {teamId && (
        <div
          className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-4 ${
            (forecast?.summary.criticalAlertCount ?? 0) > 0
              ? 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800'
              : (forecast?.summary.warningAlertCount ?? 0) > 0
                ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800'
                : 'bg-sl-pine-soft border-sl-pine/30'
          }`}
        >
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-bold text-sl-ink">
                Practice Plans &amp; Turnout Forecast
              </span>
              {staffingAlertsTotal > 0 ? (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                    (forecast?.summary.criticalAlertCount ?? 0) > 0
                      ? 'bg-red-700 text-white'
                      : 'bg-amber-700 text-white'
                  }`}
                >
                  {staffingAlertsTotal} Staffing Alert{staffingAlertsTotal === 1 ? '' : 's'} (
                  {forecast?.summary.eventsNeedingStaffing ?? 0} practice
                  {forecast?.summary.eventsNeedingStaffing === 1 ? '' : 's'})
                </span>
              ) : (
                <span className="rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 px-2.5 py-0.5 text-xs font-semibold">
                  {activeRatio !== undefined
                    ? `${activeRatio}:1 & Two-Adult Staffing OK`
                    : 'Ratio & Two-Adult Staffing OK'}
                </span>
              )}
            </div>
            <p className="text-xs text-sl-ink">
              {staffingAlertsTotal > 0
                ? `Upcoming practices have active Two-Adult Rule or ${activeRatio !== undefined ? `${activeRatio}:1 ` : ''}rider-to-leader ratio alerts. Review staffing coverage before trailhead.`
                : 'Browse practice templates, track rider attendance streaks, and check upcoming turnout ratios.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/teams/${teamId}/practice-plans`}
              className="rounded-lg border border-sl-border-strong bg-sl-surface px-3 py-1.5 text-xs font-semibold text-sl-ink hover:bg-sl-surface-subtle"
            >
              Practice Plan Library
            </Link>
            <Link
              href={`/teams/${teamId}/practice-plans?tab=forecast`}
              className="rounded-lg bg-sl-pine px-3 py-1.5 text-xs font-semibold text-sl-on-pine hover:bg-sl-pine-hover"
            >
              View Turnout Forecast &amp; Alerts
            </Link>
          </div>
        </div>
      )}

      {showForm && teamId && (
        <form onSubmit={handleCreate} className="rounded-xl bg-sl-surface border border-sl-pine/30 p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-sl-ink-muted mb-1">Type</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as PracticeEvent['type'])}
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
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
              <label className="block text-xs font-semibold text-sl-ink-muted mb-1">Title</label>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Tuesday Practice — Corner Canyon"
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-sl-ink-muted mb-1">Date</label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-sl-ink-muted mb-1">Start</label>
              <input
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-sl-ink-muted mb-1">End</label>
              <input
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-sl-ink-muted mb-1">Trailhead / Location</label>
              <input
                value={locationName}
                onChange={(e) => setLocationName(e.target.value)}
                placeholder="Equestrian Park Trailhead"
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-sl-ink-muted mb-1">Map URL (optional)</label>
              <input
                value={trailheadUrl}
                onChange={(e) => setTrailheadUrl(e.target.value)}
                placeholder="https://maps.google.com/..."
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-sl-ink-muted mb-1">Skill Focus</label>
              <input
                value={skillFocus}
                onChange={(e) => setSkillFocus(e.target.value)}
                placeholder="Switchbacks & braking control"
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-sl-ink-muted mb-1">Main Set</label>
              <input
                value={mainSet}
                onChange={(e) => setMainSet(e.target.value)}
                placeholder="Zone 2 endurance climb + 2 skill loops"
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
              />
            </div>
          </div>

          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 text-sm text-sl-ink">
              <input
                type="checkbox"
                checked={trailSyncBooked}
                onChange={(e) => setTrailSyncBooked(e.target.checked)}
              />
              TrailSync trailhead &amp; rider count booked
            </label>
            <button
              type="submit"
              className="rounded-lg bg-sl-pine px-5 py-2 text-sm text-sl-on-pine font-semibold hover:bg-sl-pine-hover"
            >
              Publish Event
            </button>
          </div>
        </form>
      )}

      {isLoading ? (
        <div className="py-10 text-center text-sl-ink-muted">Loading schedule...</div>
      ) : events.length === 0 ? (
        <div className="rounded-xl bg-sl-surface shadow-sm border border-sl-border p-10 text-center text-sm text-sl-ink-muted">
          No scheduled practices or events yet.
        </div>
      ) : (
        <div className="space-y-3">
          {events.map((ev) => {
            const evForecast = forecastByEvent.get(ev.eventId);
            return (
              <div
                key={ev.eventId}
                className={`rounded-xl bg-sl-surface border p-5 shadow-sm flex flex-wrap items-start justify-between gap-4 ${
                  ev.weatherStatus === 'cancelled' ? 'border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50' : 'border-sl-border'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-sky-100 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200 px-2 py-0.5 text-xs font-semibold uppercase">
                      {ev.type.replace('_', ' ')}
                    </span>
                    <h2 className="text-lg font-bold text-sl-ink">{ev.title}</h2>
                    {ev.trailSyncBooked && (
                      <span className="rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 px-2 py-0.5 text-xs font-medium">
                        TrailSync ✓
                      </span>
                    )}
                    {ev.sessionPlan?.templateTitle && (
                      <span className="rounded bg-indigo-100 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-200 px-2 py-0.5 text-xs font-medium">
                        Plan: {ev.sessionPlan.templateTitle}
                      </span>
                    )}
                    {evForecast && evForecast.totalAdditionalLeadersNeeded > 0 && (
                      <span
                        className={`rounded px-2 py-0.5 text-xs font-bold ${
                          evForecast.status === 'critical'
                            ? 'bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-200'
                            : 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200'
                        }`}
                      >
                        +{evForecast.totalAdditionalLeadersNeeded} leader
                        {evForecast.totalAdditionalLeadersNeeded === 1 ? '' : 's'} needed
                      </span>
                    )}
                    {ev.weatherStatus !== 'scheduled' && (
                      <span className="rounded bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-200 px-2 py-0.5 text-xs font-bold uppercase">
                        {ev.weatherStatus}
                      </span>
                    )}
                  </div>
                  <div className="text-sm text-sl-ink-muted">
                    {new Date(ev.startsAt).toLocaleString()} · <strong>{ev.locationName}</strong>
                    {evForecast ? ` · ~${evForecast.expectedTotalRiders} expected riders` : ''}
                  </div>
                  {ev.sessionPlan?.skillFocus && (
                    <div className="text-xs text-sl-ink-muted">
                      <strong>Focus:</strong> {ev.sessionPlan.skillFocus}
                      {ev.sessionPlan.mainSet ? ` · ${ev.sessionPlan.mainSet}` : ''}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {ev.weatherStatus !== 'cancelled' && templates.length > 0 && (
                    <RoleGuard allowedRoles={MANAGER_ROLES} teamId={teamId}>
                      <div className="flex items-center gap-1.5">
                        <select
                          aria-label={`Apply plan template to ${ev.title}`}
                          value={selectedTemplates[ev.eventId] ?? ''}
                          onChange={(e) =>
                            setSelectedTemplates((prev) => ({
                              ...prev,
                              [ev.eventId]: e.target.value,
                            }))
                          }
                          className="rounded-lg border border-sl-border-strong bg-sl-surface px-2 py-1.5 text-xs text-sl-ink max-w-48"
                        >
                          <option value="">Apply Plan Template...</option>
                          {templates.map((tpl) => (
                            <option key={tpl.templateId} value={tpl.templateId}>
                              {tpl.isBuiltIn ? `[NICA] ${tpl.title}` : tpl.title} ({tpl.durationMinutes}m)
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={!selectedTemplates[ev.eventId] || applyingEventId === ev.eventId}
                          onClick={() => handleApplyTemplate(ev)}
                          className="rounded-lg bg-sl-pine px-2.5 py-1.5 text-xs font-semibold text-sl-on-pine hover:bg-sl-pine-hover disabled:opacity-50"
                        >
                          {applyingEventId === ev.eventId ? 'Applying...' : 'Apply'}
                        </button>
                      </div>
                    </RoleGuard>
                  )}
                  <Link
                    href={`/teams/${teamId}/trailhead?eventId=${ev.eventId}`}
                    className="rounded-lg bg-sl-pine px-3 py-1.5 text-xs text-sl-on-pine font-semibold hover:bg-sl-pine-hover"
                  >
                    Trailhead Check-In
                  </Link>
                  <RoleGuard allowedRoles={MANAGER_ROLES} teamId={teamId}>
                    <select
                      aria-label="Weather status"
                      value={ev.weatherStatus}
                      onChange={(e) =>
                        handleWeatherChange(ev, e.target.value as PracticeEvent['weatherStatus'])
                      }
                      className="rounded-lg border border-sl-border-strong bg-sl-surface px-2 py-1.5 text-xs text-sl-ink"
                    >
                      <option value="scheduled">Scheduled</option>
                      <option value="modified">Weather Modified</option>
                      <option value="cancelled">Weather Cancelled</option>
                    </select>
                  </RoleGuard>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

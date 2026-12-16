'use client';

import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  buildBrandCssVariables,
  buildCalendarSubscribeUrls,
  DEFAULT_BRAND_COLORS,
  getContrastTextColor,
  sanitizeHexColor,
  sanitizeHttpUrl,
} from '@/lib/brand-theme';

interface PublicHubBranding {
  teamDisplayName: string;
  tagline: string | null;
  logoUrl: string | null;
  primaryColor: string;
  accentColor: string;
  tertiaryColor: string;
  publicSlug: string;
  websiteUrl: string | null;
  contactEmail: string | null;
  raceScheduleNote: string | null;
}

interface PublicHubEvent {
  eventId: string;
  title: string;
  eventType: 'practice' | 'skills' | 'time_trial' | 'trail_work' | 'race' | 'social';
  startsAt: string;
  endsAt: string;
  location: string;
  weatherStatus: 'scheduled' | 'modified' | 'cancelled';
  weatherNote: string | null;
}

interface PublicTeamHubResponse {
  branding: PublicHubBranding;
  calendarFeedPath: string;
  upcomingEvents: PublicHubEvent[];
}

const EVENT_TYPE_LABELS: Record<PublicHubEvent['eventType'], string> = {
  practice: 'Practice',
  skills: 'Skills Session',
  time_trial: 'Time Trial',
  trail_work: 'Trail Work',
  race: 'Race Day',
  social: 'Team Social',
};

const WEATHER_BADGE_STYLES: Record<
  PublicHubEvent['weatherStatus'],
  { label: string; className: string }
> = {
  scheduled: {
    label: 'On Schedule',
    className: 'bg-emerald-100 text-emerald-900 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800',
  },
  modified: {
    label: 'Weather Modified',
    className: 'bg-amber-100 text-amber-900 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800',
  },
  cancelled: {
    label: 'Cancelled',
    className: 'bg-red-100 text-red-900 border border-red-200 dark:bg-red-950/60 dark:text-red-200 dark:border-red-800',
  },
};

function formatEventDateRange(startsAt: string, endsAt: string): {
  dateLabel: string;
  timeLabel: string;
} {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  if (Number.isNaN(start.getTime())) {
    return { dateLabel: startsAt, timeLabel: '' };
  }

  const dateLabel = new Intl.DateTimeFormat(undefined, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(start);

  const startTime = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(start);

  if (Number.isNaN(end.getTime())) {
    return { dateLabel, timeLabel: startTime };
  }

  const endTime = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(end);

  return { dateLabel, timeLabel: `${startTime} – ${endTime}` };
}

export default function PublicTeamHubPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = use(params);
  const apiBase = process.env.NEXT_PUBLIC_API_URL ?? '';

  const [hub, setHub] = useState<PublicTeamHubResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedFeed, setCopiedFeed] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setNotFound(false);
    setError(null);

    fetch(`${apiBase}/public/teams/${encodeURIComponent(slug)}`)
      .then(async (res) => {
        if (res.status === 404) {
          if (active) setNotFound(true);
          return;
        }
        const body = (await res.json().catch(() => null)) as
          | PublicTeamHubResponse
          | { message?: string }
          | null;
        if (!res.ok || !body || !('branding' in body)) {
          throw new Error(
            (body && 'message' in body && typeof body.message === 'string' && body.message) ||
              'Unable to load this team hub right now.',
          );
        }
        if (active) setHub(body);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error
            ? err.message
            : 'Network error while loading the team hub.',
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug, apiBase]);

  if (loading) {
    return (
      <main className="min-h-screen bg-sl-bg flex items-center justify-center p-6">
        <p role="status" className="text-sm text-sl-ink-muted">
          Loading team hub...
        </p>
      </main>
    );
  }

  if (notFound) {
    return (
      <main className="min-h-screen bg-sl-bg flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md rounded-2xl bg-sl-surface border border-sl-border shadow-xs p-6 sm:p-8 text-center space-y-4">
          <div className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-sl-surface-subtle text-sl-ink-muted text-lg font-bold">
            404
          </div>
          <h1 className="text-xl font-bold text-sl-ink">Team Hub Unavailable</h1>
          <p className="text-sm text-sl-ink-muted leading-relaxed">
            This public team hub could not be found or is currently disabled by the team coaches.
            Double-check the link from your coach or contact your team director.
          </p>
          <div className="pt-2">
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-sl-pine px-4 py-2 text-sm font-semibold text-sl-on-pine hover:bg-sl-pine-hover"
            >
              Go to SquadLogic
            </Link>
          </div>
        </div>
      </main>
    );
  }

  if (error || !hub) {
    return (
      <main className="min-h-screen bg-sl-bg flex items-center justify-center p-4 sm:p-6">
        <div
          role="alert"
          className="w-full max-w-md rounded-2xl bg-sl-surface border border-red-200 dark:border-red-800 shadow-xs p-6 space-y-2 text-center"
        >
          <h1 className="text-lg font-bold text-red-900 dark:text-red-200">Unable to Load Team Hub</h1>
          <p className="text-sm text-red-800 dark:text-red-200">{error ?? 'Unexpected error occurred.'}</p>
        </div>
      </main>
    );
  }

  const { branding, calendarFeedPath, upcomingEvents } = hub;
  const safePrimary = sanitizeHexColor(branding.primaryColor, DEFAULT_BRAND_COLORS.primaryColor);
  const safeAccent = sanitizeHexColor(branding.accentColor, DEFAULT_BRAND_COLORS.accentColor);
  const safeSurface = sanitizeHexColor(branding.tertiaryColor, DEFAULT_BRAND_COLORS.tertiaryColor);
  const safeLogoUrl = sanitizeHttpUrl(branding.logoUrl);
  const safeWebsiteUrl = sanitizeHttpUrl(branding.websiteUrl);

  const primaryTextColor = getContrastTextColor(safePrimary);
  const heroTextColor = getContrastTextColor(safeAccent);
  const cssVars = buildBrandCssVariables({
    primaryColor: safePrimary,
    accentColor: safeAccent,
    tertiaryColor: safeSurface,
  });

  const resolvedApiBase =
    apiBase || (typeof window !== 'undefined' ? window.location.origin : '');
  const { httpsUrl, webcalUrl, downloadUrl } = buildCalendarSubscribeUrls(
    calendarFeedPath,
    resolvedApiBase,
  );

  async function handleCopyCalendarUrl() {
    try {
      await navigator.clipboard.writeText(httpsUrl);
      setCopiedFeed(true);
      setTimeout(() => setCopiedFeed(false), 2000);
    } catch {
      // Clipboard API unavailable in restricted context
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-sl-bg" style={cssVars}>
      {/* Branded Hero */}
      <header
        className="w-full shadow-sm"
        style={{
          background: `linear-gradient(135deg, ${safeAccent} 0%, ${safePrimary} 100%)`,
          color: heroTextColor,
        }}
      >
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-6">
            {safeLogoUrl ? (
              <img
                src={safeLogoUrl}
                alt={`${branding.teamDisplayName} logo`}
                className="h-16 w-16 sm:h-20 sm:w-20 rounded-2xl object-contain bg-sl-surface p-2 shadow-sm shrink-0"
              />
            ) : (
              <div
                className="h-16 w-16 sm:h-20 sm:w-20 rounded-2xl bg-current/15 flex items-center justify-center text-2xl sm:text-3xl font-bold shrink-0"
                aria-hidden="true"
              >
                {branding.teamDisplayName.slice(0, 1).toUpperCase()}
              </div>
            )}

            <div className="min-w-0 space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-widest opacity-85">
                Team Schedule &amp; Family Hub
              </p>
              <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight break-words">
                {branding.teamDisplayName}
              </h1>
              {branding.tagline && (
                <p className="text-sm sm:text-base opacity-90 max-w-2xl leading-relaxed">
                  {branding.tagline}
                </p>
              )}
              {(safeWebsiteUrl || branding.contactEmail) && (
                <div className="flex flex-wrap items-center gap-3 pt-2 text-xs sm:text-sm font-medium">
                  {safeWebsiteUrl && (
                    <a
                      href={safeWebsiteUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center rounded-full bg-current/15 hover:bg-current/25 px-3 py-1 transition-colors"
                    >
                      Team Website &rarr;
                    </a>
                  )}
                  {branding.contactEmail && (
                    <a
                      href={`mailto:${branding.contactEmail}`}
                      className="inline-flex items-center rounded-full bg-current/15 hover:bg-current/25 px-3 py-1 transition-colors"
                    >
                      {branding.contactEmail}
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* 1-Click Calendar Subscription Card */}
        <section
          aria-labelledby="calendar-subscribe-heading"
          className="rounded-2xl bg-sl-surface border border-sl-border shadow-xs p-5 sm:p-6 space-y-4"
        >
          <div className="space-y-1">
            <h2
              id="calendar-subscribe-heading"
              className="text-base sm:text-lg font-bold text-sl-ink"
            >
              Subscribe to Live Team Calendar
            </h2>
            <p className="text-sm text-sl-ink-muted">
              Practices, skills sessions, and race days stay automatically synced in Apple Calendar,
              Google Calendar, or Outlook — no login required.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <a
              href={webcalUrl}
              className="min-h-[44px] inline-flex items-center justify-center rounded-xl px-4 py-2.5 text-sm font-semibold shadow-xs transition-opacity hover:opacity-90"
              style={{ backgroundColor: safePrimary, color: primaryTextColor }}
            >
              Subscribe via Webcal (.ics)
            </a>
            <a
              href={downloadUrl}
              download={`${branding.publicSlug}.ics`}
              className="min-h-[44px] inline-flex items-center justify-center rounded-xl bg-sl-surface border border-sl-border-strong px-4 py-2.5 text-sm font-semibold text-sl-ink hover:bg-sl-surface-subtle"
            >
              Download .ics File
            </a>
            <button
              type="button"
              onClick={() => void handleCopyCalendarUrl()}
              className="min-h-[44px] inline-flex items-center justify-center rounded-xl bg-sl-surface-subtle border border-sl-border px-4 py-2.5 text-sm font-semibold text-sl-ink hover:opacity-90"
            >
              {copiedFeed ? 'Calendar URL Copied!' : 'Copy Calendar URL'}
            </button>
          </div>
        </section>

        {/* Race & Season Schedule Note */}
        {branding.raceScheduleNote && (
          <section
            aria-labelledby="race-note-heading"
            className="rounded-2xl bg-sl-surface border border-sl-border shadow-xs p-5 sm:p-6 space-y-2"
            style={{ borderLeftWidth: '4px', borderLeftColor: safePrimary }}
          >
            <h2 id="race-note-heading" className="text-base font-bold text-sl-ink">
              Race &amp; Season Notes
            </h2>
            <p className="text-sm text-sl-ink whitespace-pre-line leading-relaxed">
              {branding.raceScheduleNote}
            </p>
          </section>
        )}

        {/* Upcoming Practices & Races */}
        <section aria-labelledby="upcoming-events-heading" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2
              id="upcoming-events-heading"
              className="text-lg font-bold text-sl-ink"
            >
              Upcoming Practices &amp; Races
            </h2>
            <span className="text-xs font-medium text-sl-ink-muted">Next 60 days</span>
          </div>

          {upcomingEvents.length === 0 ? (
            <div className="rounded-2xl bg-sl-surface border border-sl-border p-8 text-center text-sm text-sl-ink-muted">
              No upcoming practices or races are posted for the next 60 days yet. Subscribe to the
              calendar above to get notified automatically when coaches publish new sessions.
            </div>
          ) : (
            <ul className="space-y-3">
              {upcomingEvents.map((ev) => {
                const { dateLabel, timeLabel } = formatEventDateRange(ev.startsAt, ev.endsAt);
                const weatherBadge = WEATHER_BADGE_STYLES[ev.weatherStatus];
                const isCancelled = ev.weatherStatus === 'cancelled';

                return (
                  <li
                    key={ev.eventId}
                    className={`rounded-2xl bg-sl-surface border border-sl-border shadow-xs p-4 sm:p-5 space-y-2 ${
                      isCancelled ? 'opacity-85' : ''
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="inline-flex items-center rounded-md px-2 py-0.5 text-xs font-semibold"
                            style={{
                              backgroundColor: safeSurface,
                              color: safeAccent,
                              border: '1px solid rgba(15, 23, 42, 0.12)',
                            }}
                          >
                            {EVENT_TYPE_LABELS[ev.eventType] ?? ev.eventType}
                          </span>
                          <span className="text-xs font-semibold text-sl-ink-muted">
                            {dateLabel}
                            {timeLabel ? ` · ${timeLabel}` : ''}
                          </span>
                        </div>
                        <h3
                          className={`text-base font-bold ${
                            isCancelled ? 'line-through text-sl-ink-muted' : 'text-sl-ink'
                          }`}
                        >
                          {ev.title}
                        </h3>
                        <p className="text-sm text-sl-ink-muted">{ev.location}</p>
                      </div>

                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold shrink-0 ${weatherBadge.className}`}
                      >
                        {weatherBadge.label}
                      </span>
                    </div>

                    {ev.weatherNote && (
                      <div
                        className={`rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                          ev.weatherStatus === 'cancelled'
                            ? 'bg-red-50 dark:bg-red-950/50 text-red-900 dark:text-red-200 border border-red-200 dark:border-red-800'
                            : 'bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800'
                        }`}
                      >
                        <strong>Update:</strong> {ev.weatherNote}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </main>

      <footer className="w-full border-t border-sl-border bg-sl-surface/90 py-4 px-4 text-center text-xs text-sl-ink-muted">
        {branding.teamDisplayName} · Powered by{' '}
        <Link href="/" className="font-semibold text-sl-ink hover:underline">
          SquadLogic
        </Link>
      </footer>
    </div>
  );
}

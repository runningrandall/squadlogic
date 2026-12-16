'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useNav } from '@/lib/nav-context';
import { RoleGuard } from '@/components/role-guard';
import { PmcChart, type PmcPoint } from '@/components/training/PmcChart';
import {
  VolumeBarChart,
  type PeriodVolumeBucket,
  type VolumeMetric,
} from '@/components/training/VolumeBarChart';
import {
  ConsistencyHeatmap,
  type ConsistencyDay,
} from '@/components/training/ConsistencyHeatmap';
import {
  ReadinessBadge,
  type TrainingReadinessStatus,
} from '@/components/training/ReadinessBadge';
import {
  AthleteGoalCard,
  type AthleteGoalSummary,
} from '@/components/training/AthleteGoalCard';
import { formatRaceClock, type SeriesStage } from '@/lib/lap-tapper-offline-db';

interface PeriodKpiSummary {
  miles: number;
  elevationFeet: number;
  movingHours: number;
  rides: number;
  trainingLoad: number;
  avgRideMiles: number;
}

interface SportBreakdownItem {
  sportType: string;
  rides: number;
  miles: number;
  elevationFeet: number;
  movingHours: number;
  sharePct: number;
}

interface TrainingAlert {
  code: string;
  severity: 'info' | 'warning' | 'danger';
  title: string;
  message: string;
}

interface AthleteTrainingDashboardData {
  athlete: {
    athleteId: string;
    firstName: string;
    lastName: string;
    grade: number | null;
    stravaConnected: boolean;
    stravaConsentBy: string | null;
    stravaConsentAt: string | null;
  };
  analytics: {
    seasonStart: string;
    seasonEnd: string;
    readiness: {
      status: TrainingReadinessStatus;
      fitnessCtl: number;
      fatigueAtl: number;
      formTsb: number;
      acwr: number | null;
      ctlRamp7d: number;
      consecutiveActiveDays: number;
      daysSinceLastRide: number | null;
      alerts: TrainingAlert[];
    };
    thisWeek: PeriodKpiSummary;
    thisMonth: PeriodKpiSummary;
    season: PeriodKpiSummary & {
      longestRideMiles: number;
      biggestWeekMiles: number;
      biggestClimbWeekFeet: number;
      activeWeeks: number;
      sportBreakdown: SportBreakdownItem[];
    };
    pmcSeries: PmcPoint[];
    weeklyRollups: PeriodVolumeBucket[];
    monthlyRollups: PeriodVolumeBucket[];
    consistencyGrid: ConsistencyDay[];
  };
  timeTrials: {
    timeTrialId: string;
    recordedDate: string;
    durationSeconds: number;
    lapsCompleted: number;
  }[];
  attendance: {
    totalRecords: number;
    presentCount: number;
    attendanceRatePct: number | null;
  };
  goalSummary: AthleteGoalSummary | null;
}

interface CorrelatedRaceItem {
  raceId: string;
  raceName: string;
  raceDate: string;
  seasonYear: number;
  seriesStage: SeriesStage;
  category: string;
  status: 'finished' | 'dns' | 'dnf';
  finishPlace?: number;
  categorySize?: number;
  callUpPosition?: number;
  callUpDelta: number | null;
  teamPoints: number;
  totalTimeSeconds?: number;
  lapSplitsSeconds: number[];
  trainingLoadAtRace: {
    date: string;
    ctl: number;
    atl: number;
    tsb: number;
  } | null;
}

interface AthleteRaceHistoryData {
  seasonYear: number | null;
  summary: {
    totalRaces: number;
    finishedRaces: number;
    bestFinishPlace: number | null;
    totalTeamPoints: number;
    latestCallUp: number | null;
    seasonCallUpChange: number | null;
  };
  races: CorrelatedRaceItem[];
}

const RACE_STAGE_LABELS: Record<SeriesStage, string> = {
  region_1: 'Region 1',
  region_2: 'Region 2',
  region_3: 'Region 3',
  region_4: 'Region 4',
  state: 'State',
  other: 'Other',
};

const MANAGER_ROLES: ('SuperAdmin' | 'OrgAdmin' | 'OrgManager' | 'TeamAdmin' | 'TeamManager')[] = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
];

function formatDuration(sec: number): string {
  const mins = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}

function AthleteTrainingDashboardInner() {
  const { athleteId } = useParams<{ athleteId: string }>();
  const searchParams = useSearchParams();
  const queryTeamId = searchParams.get('teamId') ?? '';
  const { user } = useAuth();
  const { selectedTeam, teams } = useNav();
  const soleTeamId = teams.length === 1 ? teams.at(0)?.teamId ?? '' : '';
  const resolvedTeamId = queryTeamId || selectedTeam?.teamId || soleTeamId;

  const currentYear = new Date().getUTCFullYear();
  const [seasonStart, setSeasonStart] = useState(`${currentYear}-01-01`);
  const [seasonEnd, setSeasonEnd] = useState(`${currentYear}-12-31`);

  const [data, setData] = useState<AthleteTrainingDashboardData | null>(null);
  const [raceHistory, setRaceHistory] = useState<AthleteRaceHistoryData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [kpiTab, setKpiTab] = useState<'week' | 'month' | 'season'>('season');
  const [chartTab, setChartTab] = useState<'weekly' | 'monthly'>('weekly');
  const [metric, setMetric] = useState<VolumeMetric>('miles');

  const loadDashboard = useCallback(async () => {
    if (!athleteId) return;
    try {
      setIsLoading(true);
      setError(null);
      const parsedSeasonYear = parseInt(seasonStart.slice(0, 4), 10) || currentYear;
      const [res, raceRes] = await Promise.all([
        api.get<AthleteTrainingDashboardData>(
          `/athletes/${athleteId}/training-dashboard?seasonStart=${encodeURIComponent(seasonStart)}&seasonEnd=${encodeURIComponent(seasonEnd)}`,
        ),
        api
          .get<AthleteRaceHistoryData>(
            `/athletes/${athleteId}/race-results?seasonYear=${parsedSeasonYear}`,
          )
          .catch(() => null),
      ]);
      setData(res);
      setRaceHistory(raceRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load training dashboard');
    } finally {
      setIsLoading(false);
    }
  }, [athleteId, seasonStart, seasonEnd, currentYear]);

  useEffect(() => {
    if (user && athleteId) {
      loadDashboard();
    }
  }, [user, athleteId, loadDashboard]);

  async function handleBackfill365() {
    if (!resolvedTeamId || !athleteId) return;
    try {
      setIsSyncing(true);
      setError(null);
      setStatusMsg(null);
      const res = await api.post<{ activitiesUpserted: number; days: number }>(
        `/teams/${resolvedTeamId}/strava/athletes/${athleteId}/sync`,
        { days: 365 },
      );
      setStatusMsg(`Backfilled ${res.activitiesUpserted} Strava activity total(s) across the last ${res.days} days.`);
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to backfill Strava history');
    } finally {
      setIsSyncing(false);
    }
  }

  function applyPreset(preset: 'year' | 'nica' | '90d') {
    if (preset === 'year') {
      setSeasonStart(`${currentYear}-01-01`);
      setSeasonEnd(`${currentYear}-12-31`);
    } else if (preset === 'nica') {
      setSeasonStart(`${currentYear}-04-01`);
      setSeasonEnd(`${currentYear}-11-15`);
    } else {
      const now = new Date();
      const start = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);
      setSeasonStart(start.toISOString().slice(0, 10));
      setSeasonEnd(now.toISOString().slice(0, 10));
    }
  }

  const activeKpi: PeriodKpiSummary | null = data
    ? kpiTab === 'week'
      ? data.analytics.thisWeek
      : kpiTab === 'month'
        ? data.analytics.thisMonth
        : data.analytics.season
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <div className="flex items-center gap-4">
          <Link href={`/athletes/${athleteId}`} className="text-sl-pine hover:underline">
            &larr; Athlete Profile
          </Link>
          {resolvedTeamId ? (
            <Link href={`/teams/${resolvedTeamId}/strava`} className="text-sl-ink-muted hover:underline">
              Team Strava Watchlist
            </Link>
          ) : (
            <Link href="/teams" className="text-sl-ink-muted hover:underline">
              Select Team
            </Link>
          )}
        </div>
      </div>

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-bold text-sl-ink">
              {data ? `${data.athlete.firstName} ${data.athlete.lastName}` : 'Athlete'} — Training
              Dashboard
            </h1>
            {data && <ReadinessBadge status={data.analytics.readiness.status} />}
          </div>
          <p className="text-sm text-sl-ink-muted mt-1">
            {data?.athlete.stravaConnected
              ? `Strava Connected${data.athlete.stravaConsentBy ? ` (Consent: ${data.athlete.stravaConsentBy})` : ''} · Aggregate training load only (no GPS stored)`
              : 'Strava not yet connected for this athlete — send a signed consent link from the Strava Sync page.'}
          </p>
        </div>

        {data?.athlete.stravaConnected && resolvedTeamId && (
          <RoleGuard allowedRoles={MANAGER_ROLES} teamId={resolvedTeamId}>
            <button
              type="button"
              disabled={isSyncing}
              onClick={handleBackfill365}
              className="rounded-lg bg-sl-sandstone px-4 py-2 text-sm font-semibold text-sl-on-sandstone hover:bg-sl-sandstone-hover disabled:opacity-50"
            >
              {isSyncing ? 'Syncing 365d...' : 'Backfill 365-Day History'}
            </button>
          </RoleGuard>
        )}
      </div>

      {/* Configurable Season Window Bar */}
      <div className="rounded-xl bg-sl-surface border border-sl-border p-4 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-xs font-medium text-sl-ink-muted mb-1">Season Start</label>
            <input
              type="date"
              value={seasonStart}
              onChange={(e) => setSeasonStart(e.target.value)}
              className="rounded-lg border border-sl-border-strong px-3 py-1.5 text-sm bg-sl-surface text-sl-ink"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-sl-ink-muted mb-1">Season End</label>
            <input
              type="date"
              value={seasonEnd}
              onChange={(e) => setSeasonEnd(e.target.value)}
              className="rounded-lg border border-sl-border-strong px-3 py-1.5 text-sm bg-sl-surface text-sl-ink"
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <button
            type="button"
            onClick={() => applyPreset('year')}
            className="rounded-lg border border-sl-border-strong px-3 py-1.5 font-medium text-sl-ink hover:bg-sl-surface-subtle"
          >
            Full Year ({currentYear})
          </button>
          <button
            type="button"
            onClick={() => applyPreset('nica')}
            className="rounded-lg border border-sl-border-strong px-3 py-1.5 font-medium text-sl-ink hover:bg-sl-surface-subtle"
          >
            NICA Season (Apr–Nov)
          </button>
          <button
            type="button"
            onClick={() => applyPreset('90d')}
            className="rounded-lg border border-sl-border-strong px-3 py-1.5 font-medium text-sl-ink hover:bg-sl-surface-subtle"
          >
            Last 90 Days
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 p-4 text-sm text-red-800 dark:text-red-200">
          {error}
        </div>
      )}

      {statusMsg && (
        <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 p-4 text-sm text-emerald-900 dark:text-emerald-200">
          {statusMsg}
        </div>
      )}

      {isLoading || !data || !activeKpi ? (
        <div className="rounded-xl bg-sl-surface border border-sl-border p-10 text-center text-sm text-sl-ink-muted">
          Loading athlete training analytics...
        </div>
      ) : (
        <>
          {/* Athlete Season Goal & Personal Baseline Card */}
          <AthleteGoalCard
            athleteId={athleteId}
            teamId={resolvedTeamId}
            seasonYear={parseInt(seasonStart.slice(0, 4), 10) || currentYear}
            goalSummary={data.goalSummary ?? null}
            onUpdated={loadDashboard}
          />

          {/* Coach Guardrail Alerts */}
          {data.analytics.readiness.alerts.length > 0 && (
            <div className="space-y-2">
              {data.analytics.readiness.alerts.map((alert) => (
                <div
                  key={alert.code}
                  className={`rounded-xl border p-4 text-sm ${
                    alert.severity === 'danger'
                      ? 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
                      : alert.severity === 'warning'
                        ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                        : 'bg-sl-pine-soft border-sl-pine/30 text-sl-ink'
                  }`}
                >
                  <div className="font-semibold">{alert.title}</div>
                  <div className="text-xs mt-0.5 opacity-90">{alert.message}</div>
                </div>
              ))}
            </div>
          )}

          {/* Fitness / Fatigue / Form / ACWR Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl bg-sl-surface border border-sl-border p-4">
              <div className="text-xs font-medium text-sl-ink-muted">Fitness (42d CTL)</div>
              <div className="text-2xl font-bold text-sl-pine mt-1">
                {data.analytics.readiness.fitnessCtl}
              </div>
              <div className="text-xs text-sl-ink-muted mt-0.5">
                7d ramp: {data.analytics.readiness.ctlRamp7d >= 0 ? '+' : ''}
                {data.analytics.readiness.ctlRamp7d}
              </div>
            </div>
            <div className="rounded-xl bg-sl-surface border border-sl-border p-4">
              <div className="text-xs font-medium text-sl-ink-muted">Fatigue (7d ATL)</div>
              <div className="text-2xl font-bold text-sl-sandstone mt-1">
                {data.analytics.readiness.fatigueAtl}
              </div>
              <div className="text-xs text-sl-ink-muted mt-0.5">Short-term load</div>
            </div>
            <div className="rounded-xl bg-sl-surface border border-sl-border p-4">
              <div className="text-xs font-medium text-sl-ink-muted">Form (TSB)</div>
              <div
                className={`text-2xl font-bold mt-1 ${
                  data.analytics.readiness.formTsb < -30
                    ? 'text-red-800 dark:text-red-200'
                    : data.analytics.readiness.formTsb >= 5
                      ? 'text-emerald-900 dark:text-emerald-200'
                      : 'text-sl-ink'
                }`}
              >
                {data.analytics.readiness.formTsb > 0 ? '+' : ''}
                {data.analytics.readiness.formTsb}
              </div>
              <div className="text-xs text-sl-ink-muted mt-0.5">CTL minus ATL</div>
            </div>
            <div className="rounded-xl bg-sl-surface border border-sl-border p-4">
              <div className="text-xs font-medium text-sl-ink-muted">ACWR (Load Ratio)</div>
              <div
                className={`text-2xl font-bold mt-1 ${
                  (data.analytics.readiness.acwr ?? 0) > 1.5
                    ? 'text-red-800 dark:text-red-200'
                    : (data.analytics.readiness.acwr ?? 0) > 1.3
                      ? 'text-amber-900 dark:text-amber-200'
                      : 'text-sl-ink'
                }`}
              >
                {data.analytics.readiness.acwr !== null ? data.analytics.readiness.acwr : '—'}
              </div>
              <div className="text-xs text-sl-ink-muted mt-0.5">Sweet spot: 0.8 – 1.3</div>
            </div>
          </div>

          {/* Weekly / Monthly / Season KPI Switcher */}
          <div className="rounded-xl bg-sl-surface border border-sl-border p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-sl-ink">Volume Summary</h2>
              <div className="inline-flex rounded-lg border border-sl-border bg-sl-surface-subtle p-1 text-xs font-medium">
                {(['week', 'month', 'season'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setKpiTab(t)}
                    className={`rounded-md px-3 py-1 ${
                      kpiTab === t ? 'bg-sl-surface text-sl-ink shadow-sm' : 'text-sl-ink-muted'
                    }`}
                  >
                    {t === 'week' ? 'This Week' : t === 'month' ? 'This Month' : 'Season Window'}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
              <div className="rounded-lg bg-sl-surface-subtle p-3">
                <div className="text-xs text-sl-ink-muted">Distance</div>
                <div className="text-xl font-bold text-sl-ink">{activeKpi.miles} mi</div>
              </div>
              <div className="rounded-lg bg-sl-surface-subtle p-3">
                <div className="text-xs text-sl-ink-muted">Climbing</div>
                <div className="text-xl font-bold text-sl-ink">
                  {activeKpi.elevationFeet.toLocaleString()} ft
                </div>
              </div>
              <div className="rounded-lg bg-sl-surface-subtle p-3">
                <div className="text-xs text-sl-ink-muted">Moving Time</div>
                <div className="text-xl font-bold text-sl-ink">{activeKpi.movingHours} hrs</div>
              </div>
              <div className="rounded-lg bg-sl-surface-subtle p-3">
                <div className="text-xs text-sl-ink-muted">Activities</div>
                <div className="text-xl font-bold text-sl-ink">{activeKpi.rides}</div>
              </div>
              <div className="rounded-lg bg-sl-surface-subtle p-3">
                <div className="text-xs text-sl-ink-muted">Training Load</div>
                <div className="text-xl font-bold text-sl-ink">{activeKpi.trainingLoad}</div>
              </div>
            </div>

            {kpiTab === 'season' && (
              <div className="pt-2 border-t border-sl-border flex flex-wrap gap-6 text-xs text-sl-ink-muted">
                <span>
                  Longest Ride: <strong>{data.analytics.season.longestRideMiles} mi</strong>
                </span>
                <span>
                  Biggest Week: <strong>{data.analytics.season.biggestWeekMiles} mi</strong>
                </span>
                <span>
                  Biggest Climb Week:{' '}
                  <strong>{data.analytics.season.biggestClimbWeekFeet.toLocaleString()} ft</strong>
                </span>
                <span>
                  Active Weeks: <strong>{data.analytics.season.activeWeeks}</strong>
                </span>
              </div>
            )}
          </div>

          {/* Performance Management Chart */}
          <div className="rounded-xl bg-sl-surface border border-sl-border p-6 space-y-3">
            <div>
              <h2 className="text-lg font-semibold text-sl-ink">
                Performance Management Chart (Fitness, Fatigue &amp; Form)
              </h2>
              <p className="text-xs text-sl-ink-muted">
                Hover over any day to inspect Fitness (CTL), Fatigue (ATL), and Form (TSB). Red
                shaded zone below -30 indicates deep fatigue / overreaching.
              </p>
            </div>
            <PmcChart
              series={data.analytics.pmcSeries}
              targetPeakCtl={data.goalSummary?.requirements.targetPeakCtl}
            />
          </div>

          {/* Weekly / Monthly Progression Bar Chart */}
          <div className="rounded-xl bg-sl-surface border border-sl-border p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-sl-ink">Training Progression</h2>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-sl-border bg-sl-surface-subtle p-1 text-xs font-medium">
                  <button
                    type="button"
                    onClick={() => setChartTab('weekly')}
                    className={`rounded-md px-3 py-1 ${
                      chartTab === 'weekly' ? 'bg-sl-surface text-sl-ink shadow-sm' : 'text-sl-ink-muted'
                    }`}
                  >
                    Weekly (16w)
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartTab('monthly')}
                    className={`rounded-md px-3 py-1 ${
                      chartTab === 'monthly' ? 'bg-sl-surface text-sl-ink shadow-sm' : 'text-sl-ink-muted'
                    }`}
                  >
                    Monthly (Season)
                  </button>
                </div>
                <select
                  value={metric}
                  onChange={(e) => setMetric(e.target.value as VolumeMetric)}
                  className="rounded-lg border border-sl-border-strong px-2.5 py-1.5 text-xs font-medium text-sl-ink bg-sl-surface"
                >
                  <option value="miles">Miles</option>
                  <option value="elevationFeet">Climbing (ft)</option>
                  <option value="movingHours">Hours</option>
                  <option value="trainingLoad">Training Load</option>
                </select>
              </div>
            </div>

            <VolumeBarChart
              buckets={
                chartTab === 'weekly'
                  ? data.analytics.weeklyRollups
                  : data.analytics.monthlyRollups
              }
              metric={metric}
              targetValue={
                chartTab === 'weekly' && data.goalSummary
                  ? metric === 'miles'
                    ? data.goalSummary.requirements.targetWeeklyMiles
                    : metric === 'elevationFeet'
                      ? data.goalSummary.requirements.targetWeeklyElevationFeet
                      : metric === 'movingHours'
                        ? data.goalSummary.requirements.targetWeeklyHours
                        : null
                  : null
              }
            />
          </div>

          {/* Bottom Grid: Consistency Heatmap + Sport Mix + TT/Attendance Correlation */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl bg-sl-surface border border-sl-border p-6 space-y-4">
              <h2 className="text-lg font-semibold text-sl-ink">16-Week Riding Consistency</h2>
              <ConsistencyHeatmap
                days={data.analytics.consistencyGrid}
                consecutiveActiveDays={data.analytics.readiness.consecutiveActiveDays}
                daysSinceLastRide={data.analytics.readiness.daysSinceLastRide}
              />

              <div className="pt-4 border-t border-sl-border space-y-2">
                <h3 className="text-sm font-semibold text-sl-ink">Season Sport Breakdown</h3>
                {data.analytics.season.sportBreakdown.length === 0 ? (
                  <p className="text-xs text-sl-ink-muted">No activities logged in season window.</p>
                ) : (
                  <div className="space-y-2">
                    {data.analytics.season.sportBreakdown.map((s) => (
                      <div key={s.sportType} className="space-y-1">
                        <div className="flex justify-between text-xs text-sl-ink">
                          <span className="font-medium">{s.sportType}</span>
                          <span>
                            {s.rides} rides · {s.miles} mi · {s.elevationFeet.toLocaleString()} ft (
                            {s.sharePct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-sl-surface-subtle overflow-hidden">
                          <div
                            className="h-full bg-sl-pine rounded-full"
                            style={{ width: `${s.sharePct}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-xl bg-sl-surface border border-sl-border p-6 space-y-4">
              <h2 className="text-lg font-semibold text-sl-ink">
                SquadLogic Performance &amp; Practice Correlation
              </h2>

              <div className="rounded-lg bg-sl-surface-subtle border border-sl-border p-4 flex items-center justify-between">
                <div>
                  <div className="text-xs font-medium text-sl-ink-muted">
                    Season Practice Attendance
                  </div>
                  <div className="text-2xl font-bold text-sl-ink mt-0.5">
                    {data.attendance.attendanceRatePct !== null
                      ? `${data.attendance.attendanceRatePct}%`
                      : '—'}
                  </div>
                </div>
                <div className="text-xs text-sl-ink-muted">
                  {data.attendance.presentCount} of {data.attendance.totalRecords} logged events
                </div>
              </div>

              <div>
                <h3 className="text-sm font-semibold text-sl-ink mb-2">
                  Season Time Trial Splits
                </h3>
                {data.timeTrials.length === 0 ? (
                  <p className="text-xs text-sl-ink-muted">
                    No time trial results recorded in this season window yet.
                  </p>
                ) : (
                  <table className="w-full text-xs text-left">
                    <thead className="border-b border-sl-border text-sl-ink-muted uppercase">
                      <tr>
                        <th className="py-1.5 pr-3">Date</th>
                        <th className="py-1.5 pr-3">Time</th>
                        <th className="py-1.5">Laps</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-sl-border">
                      {data.timeTrials.map((tt) => (
                        <tr key={`${tt.timeTrialId}-${tt.recordedDate}`}>
                          <td className="py-1.5 pr-3 text-sl-ink">{tt.recordedDate}</td>
                          <td className="py-1.5 pr-3 font-semibold text-sl-ink">
                            {formatDuration(tt.durationSeconds)}
                          </td>
                          <td className="py-1.5 text-sl-ink-muted">{tt.lapsCompleted}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>

          {/* Season Race Performance & Load Correlation Card */}
          <div className="rounded-xl bg-sl-surface border border-sl-border p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold text-sl-ink">
                  Season Race Performance &amp; Load Correlation
                </h2>
                <p className="text-xs text-sl-ink-muted">
                  Correlates race finishes, call-up progression, and lap splits against race-day
                  Fitness (CTL), Fatigue (ATL), and Form (TSB).
                </p>
              </div>
              {resolvedTeamId && (
                <Link
                  href={`/teams/${resolvedTeamId}/race-day/results`}
                  className="text-xs font-semibold text-sl-pine hover:underline"
                >
                  Team Race Results &rarr;
                </Link>
              )}
            </div>

            {!raceHistory || raceHistory.races.length === 0 ? (
              <p className="text-xs text-sl-ink-muted">
                No season race results logged for this athlete yet. Add results on the Season Race
                Results page or sync splits from the Feed-Zone Lap Tapper.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-lg bg-sl-surface-subtle p-3">
                    <div className="text-xs text-sl-ink-muted">Races Finished</div>
                    <div className="text-xl font-bold text-sl-ink">
                      {raceHistory.summary.finishedRaces} / {raceHistory.summary.totalRaces}
                    </div>
                  </div>
                  <div className="rounded-lg bg-sl-surface-subtle p-3">
                    <div className="text-xs text-sl-ink-muted">Best Finish</div>
                    <div className="text-xl font-bold text-sl-ink">
                      {raceHistory.summary.bestFinishPlace !== null
                        ? `P${raceHistory.summary.bestFinishPlace}`
                        : '—'}
                    </div>
                  </div>
                  <div className="rounded-lg bg-sl-surface-subtle p-3">
                    <div className="text-xs text-sl-ink-muted">Call-Up Trend</div>
                    <div className="text-xl font-bold text-sl-ink">
                      {raceHistory.summary.latestCallUp !== null
                        ? `#${raceHistory.summary.latestCallUp}`
                        : '—'}
                      {raceHistory.summary.seasonCallUpChange !== null && (
                        <span
                          className={`ml-2 text-xs font-semibold ${
                            raceHistory.summary.seasonCallUpChange > 0
                              ? 'text-emerald-900 dark:text-emerald-200'
                              : raceHistory.summary.seasonCallUpChange < 0
                                ? 'text-amber-900 dark:text-amber-200'
                                : 'text-sl-ink-muted'
                          }`}
                        >
                          {raceHistory.summary.seasonCallUpChange > 0
                            ? `▲ +${raceHistory.summary.seasonCallUpChange}`
                            : raceHistory.summary.seasonCallUpChange < 0
                              ? `▼ ${raceHistory.summary.seasonCallUpChange}`
                              : '0'}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="rounded-lg bg-sl-surface-subtle p-3">
                    <div className="text-xs text-sl-ink-muted">Team Points</div>
                    <div className="text-xl font-bold text-sl-pine">
                      {raceHistory.summary.totalTeamPoints}
                    </div>
                  </div>
                </div>

                <div
                  tabIndex={0}
                  role="region"
                  aria-label="Season race performance and PMC correlation"
                  className="overflow-x-auto"
                >
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="border-b border-sl-border text-sl-ink-muted uppercase">
                      <tr>
                        <th className="py-2 pr-3">Race</th>
                        <th className="py-2 pr-3">Finish</th>
                        <th className="py-2 pr-3">Call-Up</th>
                        <th className="py-2 pr-3">Time &amp; Lap Splits</th>
                        <th className="py-2">Race-Day PMC (CTL / TSB)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-sl-border">
                      {raceHistory.races.map((race) => (
                        <tr key={`${race.raceId}-${race.raceDate}`}>
                          <td className="py-2.5 pr-3">
                            <div className="font-semibold text-sl-ink">{race.raceName}</div>
                            <div className="text-[11px] text-sl-ink-muted">
                              {race.raceDate} · {RACE_STAGE_LABELS[race.seriesStage]} ·{' '}
                              {race.category}
                            </div>
                          </td>
                          <td className="py-2.5 pr-3">
                            {race.status === 'finished' ? (
                              <span className="font-bold text-sl-ink">
                                {race.finishPlace !== undefined
                                  ? `P${race.finishPlace}${race.categorySize ? ` / ${race.categorySize}` : ''}`
                                  : 'Finished'}
                              </span>
                            ) : (
                              <span className="rounded bg-red-100 dark:bg-red-950/60 px-1.5 py-0.5 font-semibold uppercase text-red-800 dark:text-red-200">
                                {race.status}
                              </span>
                            )}
                            <div className="text-[11px] text-sl-pine font-medium">
                              {race.teamPoints} pts
                            </div>
                          </td>
                          <td className="py-2.5 pr-3">
                            <span className="font-semibold text-sl-ink">
                              {race.callUpPosition !== undefined ? `#${race.callUpPosition}` : '—'}
                            </span>
                            {race.callUpDelta !== null && (
                              <div
                                className={`text-[11px] font-semibold ${
                                  race.callUpDelta > 0
                                    ? 'text-emerald-900 dark:text-emerald-200'
                                    : race.callUpDelta < 0
                                      ? 'text-amber-900 dark:text-amber-200'
                                      : 'text-sl-ink-muted'
                                }`}
                              >
                                {race.callUpDelta > 0
                                  ? `▲ +${race.callUpDelta} spots`
                                  : race.callUpDelta < 0
                                    ? `▼ ${race.callUpDelta} spots`
                                    : 'No change'}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 pr-3">
                            <div className="font-mono font-semibold text-sl-ink">
                              {race.totalTimeSeconds !== undefined
                                ? formatRaceClock(race.totalTimeSeconds)
                                : '—'}
                            </div>
                            {race.lapSplitsSeconds.length > 0 && (
                              <div className="text-[11px] font-mono text-sl-ink-muted">
                                {race.lapSplitsSeconds
                                  .map((s, idx) => `L${idx + 1} ${formatRaceClock(s)}`)
                                  .join(' · ')}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5">
                            {race.trainingLoadAtRace ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="rounded bg-sl-pine-soft px-2 py-0.5 font-semibold text-sl-ink">
                                  CTL {race.trainingLoadAtRace.ctl}
                                </span>
                                <span
                                  className={`rounded px-2 py-0.5 font-semibold ${
                                    race.trainingLoadAtRace.tsb >= 5
                                      ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
                                      : race.trainingLoadAtRace.tsb < -20
                                        ? 'bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-200'
                                        : 'bg-sl-surface-subtle text-sl-ink'
                                  }`}
                                >
                                  TSB {race.trainingLoadAtRace.tsb > 0 ? '+' : ''}
                                  {race.trainingLoadAtRace.tsb}
                                </span>
                                <span className="text-[11px] text-sl-ink-muted">
                                  (ATL {race.trainingLoadAtRace.atl})
                                </span>
                              </div>
                            ) : (
                              <span className="text-sl-ink-muted">No Strava data</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default function AthleteTrainingDashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-xl bg-sl-surface border border-sl-border p-10 text-center text-sm text-sl-ink-muted">
          Loading athlete training analytics...
        </div>
      }
    >
      <AthleteTrainingDashboardInner />
    </Suspense>
  );
}

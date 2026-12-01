'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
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

export default function AthleteTrainingDashboardPage() {
  const { athleteId } = useParams<{ athleteId: string }>();
  const { user } = useAuth();
  const { selectedTeam, teams } = useNav();
  const activeTeam = selectedTeam ?? teams[0] ?? null;

  const currentYear = new Date().getUTCFullYear();
  const [seasonStart, setSeasonStart] = useState(`${currentYear}-01-01`);
  const [seasonEnd, setSeasonEnd] = useState(`${currentYear}-12-31`);

  const [data, setData] = useState<AthleteTrainingDashboardData | null>(null);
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
      const res = await api.get<AthleteTrainingDashboardData>(
        `/athletes/${athleteId}/training-dashboard?seasonStart=${encodeURIComponent(seasonStart)}&seasonEnd=${encodeURIComponent(seasonEnd)}`,
      );
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load training dashboard');
    } finally {
      setIsLoading(false);
    }
  }, [athleteId, seasonStart, seasonEnd]);

  useEffect(() => {
    if (user && athleteId) {
      loadDashboard();
    }
  }, [user, athleteId, loadDashboard]);

  async function handleBackfill365() {
    if (!activeTeam || !athleteId) return;
    try {
      setIsSyncing(true);
      setError(null);
      setStatusMsg(null);
      const res = await api.post<{ activitiesUpserted: number; days: number }>(
        `/teams/${activeTeam.teamId}/strava/athletes/${athleteId}/sync`,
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
          <Link href={`/athletes/${athleteId}`} className="text-blue-600 hover:underline">
            &larr; Athlete Profile
          </Link>
          <Link href="/strava" className="text-gray-600 hover:underline">
            Team Strava Watchlist
          </Link>
        </div>
      </div>

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-bold text-gray-900">
              {data ? `${data.athlete.firstName} ${data.athlete.lastName}` : 'Athlete'} — Training
              Dashboard
            </h1>
            {data && <ReadinessBadge status={data.analytics.readiness.status} />}
          </div>
          <p className="text-sm text-gray-500 mt-1">
            {data?.athlete.stravaConnected
              ? `Strava Connected${data.athlete.stravaConsentBy ? ` (Consent: ${data.athlete.stravaConsentBy})` : ''} · Aggregate training load only (no GPS stored)`
              : 'Strava not yet connected for this athlete — send a signed consent link from the Strava Sync page.'}
          </p>
        </div>

        {data?.athlete.stravaConnected && activeTeam && (
          <RoleGuard allowedRoles={MANAGER_ROLES}>
            <button
              type="button"
              disabled={isSyncing}
              onClick={handleBackfill365}
              className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
            >
              {isSyncing ? 'Syncing 365d...' : 'Backfill 365-Day History'}
            </button>
          </RoleGuard>
        )}
      </div>

      {/* Configurable Season Window Bar */}
      <div className="rounded-xl bg-white border border-gray-200 p-4 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Season Start</label>
            <input
              type="date"
              value={seasonStart}
              onChange={(e) => setSeasonStart(e.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">Season End</label>
            <input
              type="date"
              value={seasonEnd}
              onChange={(e) => setSeasonEnd(e.target.value)}
              className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm"
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <button
            type="button"
            onClick={() => applyPreset('year')}
            className="rounded-lg border border-gray-300 px-3 py-1.5 font-medium text-gray-700 hover:bg-gray-50"
          >
            Full Year ({currentYear})
          </button>
          <button
            type="button"
            onClick={() => applyPreset('nica')}
            className="rounded-lg border border-gray-300 px-3 py-1.5 font-medium text-gray-700 hover:bg-gray-50"
          >
            NICA Season (Apr–Nov)
          </button>
          <button
            type="button"
            onClick={() => applyPreset('90d')}
            className="rounded-lg border border-gray-300 px-3 py-1.5 font-medium text-gray-700 hover:bg-gray-50"
          >
            Last 90 Days
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 border border-red-200 p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      {statusMsg && (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-4 text-sm text-emerald-800">
          {statusMsg}
        </div>
      )}

      {isLoading || !data || !activeKpi ? (
        <div className="rounded-xl bg-white border border-gray-200 p-10 text-center text-sm text-gray-500">
          Loading athlete training analytics...
        </div>
      ) : (
        <>
          {/* Athlete Season Goal & Personal Baseline Card */}
          <AthleteGoalCard
            athleteId={athleteId}
            teamId={activeTeam?.teamId ?? ''}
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
                      ? 'bg-red-50 border-red-200 text-red-900'
                      : alert.severity === 'warning'
                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                        : 'bg-blue-50 border-blue-200 text-blue-900'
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
            <div className="rounded-xl bg-white border border-gray-200 p-4">
              <div className="text-xs font-medium text-gray-500">Fitness (42d CTL)</div>
              <div className="text-2xl font-bold text-blue-700 mt-1">
                {data.analytics.readiness.fitnessCtl}
              </div>
              <div className="text-xs text-gray-500 mt-0.5">
                7d ramp: {data.analytics.readiness.ctlRamp7d >= 0 ? '+' : ''}
                {data.analytics.readiness.ctlRamp7d}
              </div>
            </div>
            <div className="rounded-xl bg-white border border-gray-200 p-4">
              <div className="text-xs font-medium text-gray-500">Fatigue (7d ATL)</div>
              <div className="text-2xl font-bold text-orange-600 mt-1">
                {data.analytics.readiness.fatigueAtl}
              </div>
              <div className="text-xs text-gray-500 mt-0.5">Short-term load</div>
            </div>
            <div className="rounded-xl bg-white border border-gray-200 p-4">
              <div className="text-xs font-medium text-gray-500">Form (TSB)</div>
              <div
                className={`text-2xl font-bold mt-1 ${
                  data.analytics.readiness.formTsb < -30
                    ? 'text-red-600'
                    : data.analytics.readiness.formTsb >= 5
                      ? 'text-emerald-600'
                      : 'text-gray-900'
                }`}
              >
                {data.analytics.readiness.formTsb > 0 ? '+' : ''}
                {data.analytics.readiness.formTsb}
              </div>
              <div className="text-xs text-gray-500 mt-0.5">CTL minus ATL</div>
            </div>
            <div className="rounded-xl bg-white border border-gray-200 p-4">
              <div className="text-xs font-medium text-gray-500">ACWR (Load Ratio)</div>
              <div
                className={`text-2xl font-bold mt-1 ${
                  (data.analytics.readiness.acwr ?? 0) > 1.5
                    ? 'text-red-600'
                    : (data.analytics.readiness.acwr ?? 0) > 1.3
                      ? 'text-amber-600'
                      : 'text-gray-900'
                }`}
              >
                {data.analytics.readiness.acwr !== null ? data.analytics.readiness.acwr : '—'}
              </div>
              <div className="text-xs text-gray-500 mt-0.5">Sweet spot: 0.8 – 1.3</div>
            </div>
          </div>

          {/* Weekly / Monthly / Season KPI Switcher */}
          <div className="rounded-xl bg-white border border-gray-200 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-gray-900">Volume Summary</h2>
              <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-1 text-xs font-medium">
                {(['week', 'month', 'season'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setKpiTab(t)}
                    className={`rounded-md px-3 py-1 ${
                      kpiTab === t ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600'
                    }`}
                  >
                    {t === 'week' ? 'This Week' : t === 'month' ? 'This Month' : 'Season Window'}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
              <div className="rounded-lg bg-gray-50 p-3">
                <div className="text-xs text-gray-500">Distance</div>
                <div className="text-xl font-bold text-gray-900">{activeKpi.miles} mi</div>
              </div>
              <div className="rounded-lg bg-gray-50 p-3">
                <div className="text-xs text-gray-500">Climbing</div>
                <div className="text-xl font-bold text-gray-900">
                  {activeKpi.elevationFeet.toLocaleString()} ft
                </div>
              </div>
              <div className="rounded-lg bg-gray-50 p-3">
                <div className="text-xs text-gray-500">Moving Time</div>
                <div className="text-xl font-bold text-gray-900">{activeKpi.movingHours} hrs</div>
              </div>
              <div className="rounded-lg bg-gray-50 p-3">
                <div className="text-xs text-gray-500">Activities</div>
                <div className="text-xl font-bold text-gray-900">{activeKpi.rides}</div>
              </div>
              <div className="rounded-lg bg-gray-50 p-3">
                <div className="text-xs text-gray-500">Training Load</div>
                <div className="text-xl font-bold text-gray-900">{activeKpi.trainingLoad}</div>
              </div>
            </div>

            {kpiTab === 'season' && (
              <div className="pt-2 border-t border-gray-100 flex flex-wrap gap-6 text-xs text-gray-600">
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
          <div className="rounded-xl bg-white border border-gray-200 p-6 space-y-3">
            <div>
              <h2 className="text-lg font-semibold text-gray-900">
                Performance Management Chart (Fitness, Fatigue &amp; Form)
              </h2>
              <p className="text-xs text-gray-500">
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
          <div className="rounded-xl bg-white border border-gray-200 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-gray-900">Training Progression</h2>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-1 text-xs font-medium">
                  <button
                    type="button"
                    onClick={() => setChartTab('weekly')}
                    className={`rounded-md px-3 py-1 ${
                      chartTab === 'weekly' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600'
                    }`}
                  >
                    Weekly (16w)
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartTab('monthly')}
                    className={`rounded-md px-3 py-1 ${
                      chartTab === 'monthly' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600'
                    }`}
                  >
                    Monthly (Season)
                  </button>
                </div>
                <select
                  value={metric}
                  onChange={(e) => setMetric(e.target.value as VolumeMetric)}
                  className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs font-medium text-gray-700"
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
            <div className="rounded-xl bg-white border border-gray-200 p-6 space-y-4">
              <h2 className="text-lg font-semibold text-gray-900">16-Week Riding Consistency</h2>
              <ConsistencyHeatmap
                days={data.analytics.consistencyGrid}
                consecutiveActiveDays={data.analytics.readiness.consecutiveActiveDays}
                daysSinceLastRide={data.analytics.readiness.daysSinceLastRide}
              />

              <div className="pt-4 border-t border-gray-100 space-y-2">
                <h3 className="text-sm font-semibold text-gray-800">Season Sport Breakdown</h3>
                {data.analytics.season.sportBreakdown.length === 0 ? (
                  <p className="text-xs text-gray-500">No activities logged in season window.</p>
                ) : (
                  <div className="space-y-2">
                    {data.analytics.season.sportBreakdown.map((s) => (
                      <div key={s.sportType} className="space-y-1">
                        <div className="flex justify-between text-xs text-gray-700">
                          <span className="font-medium">{s.sportType}</span>
                          <span>
                            {s.rides} rides · {s.miles} mi · {s.elevationFeet.toLocaleString()} ft (
                            {s.sharePct}%)
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                          <div
                            className="h-full bg-blue-600 rounded-full"
                            style={{ width: `${s.sharePct}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-xl bg-white border border-gray-200 p-6 space-y-4">
              <h2 className="text-lg font-semibold text-gray-900">
                SquadLogic Performance &amp; Practice Correlation
              </h2>

              <div className="rounded-lg bg-gray-50 border border-gray-100 p-4 flex items-center justify-between">
                <div>
                  <div className="text-xs font-medium text-gray-500">
                    Season Practice Attendance
                  </div>
                  <div className="text-2xl font-bold text-gray-900 mt-0.5">
                    {data.attendance.attendanceRatePct !== null
                      ? `${data.attendance.attendanceRatePct}%`
                      : '—'}
                  </div>
                </div>
                <div className="text-xs text-gray-600">
                  {data.attendance.presentCount} of {data.attendance.totalRecords} logged events
                </div>
              </div>

              <div>
                <h3 className="text-sm font-semibold text-gray-800 mb-2">
                  Season Time Trial Splits
                </h3>
                {data.timeTrials.length === 0 ? (
                  <p className="text-xs text-gray-500">
                    No time trial results recorded in this season window yet.
                  </p>
                ) : (
                  <table className="w-full text-xs text-left">
                    <thead className="border-b border-gray-200 text-gray-500 uppercase">
                      <tr>
                        <th className="py-1.5 pr-3">Date</th>
                        <th className="py-1.5 pr-3">Time</th>
                        <th className="py-1.5">Laps</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {data.timeTrials.map((tt) => (
                        <tr key={`${tt.timeTrialId}-${tt.recordedDate}`}>
                          <td className="py-1.5 pr-3 text-gray-700">{tt.recordedDate}</td>
                          <td className="py-1.5 pr-3 font-semibold text-gray-900">
                            {formatDuration(tt.durationSeconds)}
                          </td>
                          <td className="py-1.5 text-gray-600">{tt.lapsCompleted}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

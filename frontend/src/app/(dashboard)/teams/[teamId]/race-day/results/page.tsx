'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useNav } from '@/lib/nav-context';
import { RoleGuard } from '@/components/role-guard';
import { formatRaceClock, type SeriesStage } from '@/lib/lap-tapper-offline-db';

type RaceResultStatus = 'finished' | 'dns' | 'dnf';
type RaceResultSource = 'manual' | 'csv_import' | 'lap_tapper';

interface RaceResultItem {
  raceId: string;
  raceName: string;
  raceDate: string;
  seasonYear: number;
  seriesStage: SeriesStage;
  athleteId: string;
  athleteName: string;
  category: string;
  status: RaceResultStatus;
  finishPlace?: number;
  categorySize?: number;
  callUpPosition?: number;
  teamPoints: number;
  totalTimeSeconds?: number;
  lapSplitsSeconds: number[];
  source: RaceResultSource;
  notes?: string;
}

interface RaceSummary {
  raceId: string;
  raceName: string;
  raceDate: string;
  seasonYear: number;
  seriesStage: SeriesStage;
  totalEntries: number;
  starters: number;
  finishers: number;
  dnsCount: number;
  dnfCount: number;
  totalTeamPoints: number;
  podiums: number;
}

interface StageSnapshot {
  raceId: string;
  raceName: string;
  raceDate: string;
  status: RaceResultStatus;
  callUpPosition?: number;
  finishPlace?: number;
  categorySize?: number;
  teamPoints: number;
  totalTimeSeconds?: number;
}

interface AthleteCallUpProgression {
  athleteId: string;
  athleteName: string;
  category: string;
  totalTeamPoints: number;
  racesCompleted: number;
  bestFinishPlace: number | null;
  firstCallUp: number | null;
  latestCallUp: number | null;
  callUpChange: number | null;
  stages: Partial<Record<SeriesStage, StageSnapshot>>;
}

interface TeamSeasonOverview {
  teamId: string;
  seasonYear: number | null;
  raceId: string | null;
  availableSeasons: number[];
  teamSeasonPoints: number;
  races: RaceSummary[];
  callUpProgression: AthleteCallUpProgression[];
  results: RaceResultItem[];
}

interface CsvImportReport {
  raceId: string;
  imported: number;
  unmatchedRows: { row: number; athleteId?: string; athleteName?: string; category: string }[];
  errors: { row: number; message: string }[];
}

interface RosterAthlete {
  athleteId: string;
  firstName: string;
  lastName: string;
  status: string;
}

const MANAGER_ROLES: ('SuperAdmin' | 'OrgAdmin' | 'OrgManager' | 'TeamAdmin' | 'TeamManager')[] = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
];

const STAGE_TABS: { key: 'ALL' | SeriesStage; label: string }[] = [
  { key: 'ALL', label: 'All Races' },
  { key: 'region_1', label: 'Region 1' },
  { key: 'region_2', label: 'Region 2' },
  { key: 'region_3', label: 'Region 3' },
  { key: 'region_4', label: 'Region 4' },
  { key: 'state', label: 'State' },
  { key: 'other', label: 'Other' },
];

const PROGRESSION_STAGES: SeriesStage[] = [
  'region_1',
  'region_2',
  'region_3',
  'region_4',
  'state',
];

const STAGE_LABEL_MAP: Record<SeriesStage, string> = {
  region_1: 'Region 1',
  region_2: 'Region 2',
  region_3: 'Region 3',
  region_4: 'Region 4',
  state: 'State',
  other: 'Other',
};

function slugifyRaceId(raceDate: string, stage: SeriesStage, raceName: string): string {
  const cleanName = raceName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${raceDate}-${stage}${cleanName ? `-${cleanName}` : ''}`;
}

function parseTimeInputToSeconds(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  const parts = trimmed.split(':').map(Number);
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return undefined;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return undefined;
}

export default function TeamSeasonRaceResultsPage() {
  const params = useParams<{ teamId: string | string[] }>();
  const teamId = Array.isArray(params?.teamId) ? params.teamId[0] : params?.teamId ?? '';
  const { user } = useAuth();
  const { teams } = useNav();
  const teamDisplayName = teams.find((t) => t.teamId === teamId)?.name ?? null;

  const currentYear = new Date().getUTCFullYear();
  const todayIso = new Date().toISOString().slice(0, 10);

  const [seasonYear, setSeasonYear] = useState<string>(String(currentYear));
  const [activeStageTab, setActiveStageTab] = useState<'ALL' | SeriesStage>('ALL');
  const [overview, setOverview] = useState<TeamSeasonOverview | null>(null);
  const [athletes, setAthletes] = useState<RosterAthlete[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [bannerMsg, setBannerMsg] = useState<string | null>(null);

  // Manual Entry Modal
  const manualDialogRef = useRef<HTMLDialogElement>(null);
  const [manualRaceName, setManualRaceName] = useState('Region 1 Race');
  const [manualRaceDate, setManualRaceDate] = useState(todayIso);
  const [manualStage, setManualStage] = useState<SeriesStage>('region_1');
  const [manualAthleteId, setManualAthleteId] = useState('');
  const [manualCategory, setManualCategory] = useState('JV A Girls');
  const [manualStatus, setManualStatus] = useState<RaceResultStatus>('finished');
  const [manualFinishPlace, setManualFinishPlace] = useState('');
  const [manualCategorySize, setManualCategorySize] = useState('');
  const [manualCallUp, setManualCallUp] = useState('');
  const [manualTeamPoints, setManualTeamPoints] = useState('0');
  const [manualTotalTime, setManualTotalTime] = useState('');
  const [manualLapSplits, setManualLapSplits] = useState('');
  const [manualNotes, setManualNotes] = useState('');
  const [isSavingManual, setIsSavingManual] = useState(false);

  // CSV Import Modal
  const csvDialogRef = useRef<HTMLDialogElement>(null);
  const [csvRaceName, setCsvRaceName] = useState('Region 1 Race');
  const [csvRaceDate, setCsvRaceDate] = useState(todayIso);
  const [csvStage, setCsvStage] = useState<SeriesStage>('region_1');
  const [csvText, setCsvText] = useState('');
  const [isImportingCsv, setIsImportingCsv] = useState(false);
  const [csvReport, setCsvReport] = useState<CsvImportReport | null>(null);

  // Clear state when route teamId changes
  useEffect(() => {
    setOverview(null);
    setAthletes([]);
    setError(null);
    setBannerMsg(null);
    setCsvReport(null);
  }, [teamId]);

  const loadData = useCallback(async () => {
    if (!teamId) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const qs = seasonYear !== 'ALL' ? `?seasonYear=${encodeURIComponent(seasonYear)}` : '';
      const [overviewRes, athletesRes] = await Promise.all([
        api.get<TeamSeasonOverview>(`/teams/${teamId}/race-results${qs}`),
        api
          .get<{ items: RosterAthlete[] }>(
            `/athletes?teamId=${encodeURIComponent(teamId)}&limit=200`,
          )
          .catch(() => ({ items: [] })),
      ]);
      setOverview(overviewRes);
      const activeList = athletesRes.items
        .filter((a) => a.status === 'active')
        .sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`));
      setAthletes(activeList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load season race results');
    } finally {
      setIsLoading(false);
    }
  }, [teamId, seasonYear]);

  useEffect(() => {
    if (user && teamId) {
      void loadData();
    }
  }, [user, teamId, loadData]);

  const filteredRaces = useMemo(() => {
    if (!overview) return [];
    if (activeStageTab === 'ALL') return overview.races;
    return overview.races.filter((r) => r.seriesStage === activeStageTab);
  }, [overview, activeStageTab]);

  const filteredResults = useMemo(() => {
    if (!overview) return [];
    if (activeStageTab === 'ALL') return overview.results;
    return overview.results.filter((r) => r.seriesStage === activeStageTab);
  }, [overview, activeStageTab]);

  const seasonOptions = useMemo(() => {
    const years = new Set<number>([currentYear]);
    for (const y of overview?.availableSeasons ?? []) years.add(y);
    return Array.from(years).sort((a, b) => b - a);
  }, [overview, currentYear]);

  async function handleSaveManualResult(e: React.FormEvent) {
    e.preventDefault();
    if (!teamId || !manualAthleteId) return;
    setIsSavingManual(true);
    setError(null);
    try {
      const lapSplitsSeconds = manualLapSplits
        .split(/[;|,]/)
        .map((s) => parseTimeInputToSeconds(s))
        .filter((v): v is number => v !== undefined && v > 0);
      const totalTimeSeconds = parseTimeInputToSeconds(manualTotalTime);
      const parsedYear = parseInt(manualRaceDate.slice(0, 4), 10) || currentYear;
      const raceId = slugifyRaceId(manualRaceDate, manualStage, manualRaceName);

      await api.post(`/teams/${teamId}/race-results`, {
        raceId,
        raceName: manualRaceName.trim(),
        raceDate: manualRaceDate,
        seasonYear: parsedYear,
        seriesStage: manualStage,
        athleteId: manualAthleteId,
        category: manualCategory.trim() || 'Unspecified',
        status: manualStatus,
        finishPlace: manualFinishPlace ? parseInt(manualFinishPlace, 10) : undefined,
        categorySize: manualCategorySize ? parseInt(manualCategorySize, 10) : undefined,
        callUpPosition: manualCallUp ? parseInt(manualCallUp, 10) : undefined,
        teamPoints: Number(manualTeamPoints) || 0,
        totalTimeSeconds,
        lapSplitsSeconds,
        source: 'manual',
        notes: manualNotes.trim() || undefined,
      });

      manualDialogRef.current?.close();
      setBannerMsg('Race result saved.');
      setManualFinishPlace('');
      setManualCallUp('');
      setManualTotalTime('');
      setManualLapSplits('');
      setManualNotes('');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save race result');
    } finally {
      setIsSavingManual(false);
    }
  }

  async function handleImportCsv(e: React.FormEvent) {
    e.preventDefault();
    if (!teamId || !csvText.trim()) return;
    setIsImportingCsv(true);
    setError(null);
    setCsvReport(null);
    try {
      const parsedYear = parseInt(csvRaceDate.slice(0, 4), 10) || currentYear;
      const raceId = slugifyRaceId(csvRaceDate, csvStage, csvRaceName);
      const report = await api.post<CsvImportReport>(
        `/teams/${teamId}/race-results/import-csv`,
        {
          raceId,
          raceName: csvRaceName.trim(),
          raceDate: csvRaceDate,
          seasonYear: parsedYear,
          seriesStage: csvStage,
          csvText,
        },
      );
      setCsvReport(report);
      setBannerMsg(`Imported ${report.imported} race result(s) from CSV.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV import failed');
    } finally {
      setIsImportingCsv(false);
    }
  }

  async function handleDeleteResult(raceId: string, athleteId: string) {
    if (!teamId) return;
    try {
      await api.delete(`/teams/${teamId}/race-results/${raceId}/${athleteId}`);
      setBannerMsg('Race result removed.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete race result');
    }
  }

  function handleCsvFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      setCsvText(String(ev.target?.result ?? ''));
    };
    reader.readAsText(file);
  }

  const totalPodiums = overview?.races.reduce((s, r) => s + r.podiums, 0) ?? 0;
  const totalFinishers = overview?.races.reduce((s, r) => s + r.finishers, 0) ?? 0;
  const totalStarters = overview?.races.reduce((s, r) => s + r.starters, 0) ?? 0;

  return (
    <div className="max-w-6xl mx-auto space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 text-sm mb-1">
            <Link href={`/teams/${teamId}/race-day`} className="text-sl-pine hover:underline">
              &larr; Race Day Schedule
            </Link>
            <Link href={`/teams/${teamId}/race-day/lap-tapper`} className="text-emerald-900 dark:text-emerald-200 font-medium hover:underline">
              Open Feed-Zone Lap Tapper &rarr;
            </Link>
          </div>
          <h1 className="text-2xl font-bold text-sl-ink">Season Race Results &amp; Call-Up Tracker</h1>
          <p className="text-sm text-sl-ink-muted mt-0.5">
            Track team points, call-up progression across Region 1–4 &amp; State, and lap splits from
            manual entry, CSV imports, or the offline Feed-Zone Lap Tapper.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter season year"
            value={seasonYear}
            onChange={(e) => setSeasonYear(e.target.value)}
            className="rounded-lg border border-sl-border-strong bg-sl-surface px-3 py-2 text-sm font-medium text-sl-ink"
          >
            <option value="ALL">All Seasons</option>
            {seasonOptions.map((y) => (
              <option key={y} value={String(y)}>
                {y} Season
              </option>
            ))}
          </select>

          <RoleGuard allowedRoles={MANAGER_ROLES} teamId={teamId}>
            <button
              type="button"
              onClick={() => manualDialogRef.current?.showModal()}
              className="rounded-lg bg-sl-pine px-4 py-2 text-sm font-semibold text-sl-on-pine hover:bg-sl-pine-hover"
            >
              + Log Result
            </button>
            <button
              type="button"
              onClick={() => {
                setCsvReport(null);
                csvDialogRef.current?.showModal();
              }}
              className="rounded-lg border border-sl-border-strong bg-sl-surface px-4 py-2 text-sm font-semibold text-sl-ink hover:bg-sl-surface-subtle"
            >
              Import CSV
            </button>
          </RoleGuard>
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 p-4 text-sm text-red-800 dark:text-red-200">
          {error}
        </div>
      )}

      {bannerMsg && (
        <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 p-4 text-sm text-emerald-900 dark:text-emerald-200">
          {bannerMsg}
        </div>
      )}

      {isLoading || !overview ? (
        <div className="rounded-xl bg-sl-surface border border-sl-border p-10 text-center text-sm text-sl-ink-muted">
          Loading season race results...
        </div>
      ) : (
        <>
          {/* Season KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl bg-sl-surface border border-sl-border p-4">
              <div className="text-xs font-medium text-sl-ink-muted">Team Season Points</div>
              <div className="text-2xl font-bold text-sl-pine mt-1">
                {overview.teamSeasonPoints.toLocaleString()}
              </div>
              {teamDisplayName && (
                <div className="text-xs text-sl-ink-muted mt-0.5">{teamDisplayName}</div>
              )}
            </div>
            <div className="rounded-xl bg-sl-surface border border-sl-border p-4">
              <div className="text-xs font-medium text-sl-ink-muted">Races Logged</div>
              <div className="text-2xl font-bold text-sl-ink mt-1">{overview.races.length}</div>
              <div className="text-xs text-sl-ink-muted mt-0.5">Regionals &amp; State</div>
            </div>
            <div className="rounded-xl bg-sl-surface border border-sl-border p-4">
              <div className="text-xs font-medium text-sl-ink-muted">Top-5 Podiums</div>
              <div className="text-2xl font-bold text-amber-900 dark:text-amber-200 mt-1">{totalPodiums}</div>
              <div className="text-xs text-sl-ink-muted mt-0.5">Individual category finishes</div>
            </div>
            <div className="rounded-xl bg-sl-surface border border-sl-border p-4">
              <div className="text-xs font-medium text-sl-ink-muted">Finish Rate</div>
              <div className="text-2xl font-bold text-emerald-900 dark:text-emerald-200 mt-1">
                {totalStarters > 0 ? `${Math.round((totalFinishers / totalStarters) * 100)}%` : '—'}
              </div>
              <div className="text-xs text-sl-ink-muted mt-0.5">
                {totalFinishers} finished / {totalStarters} starters
              </div>
            </div>
          </div>

          {/* Single-Row Scrollable Race Stage Tabs */}
          <div
            role="tablist"
            aria-label="Race series stages"
            className="flex items-center gap-1 overflow-x-auto border-b border-sl-border"
          >
            {STAGE_TABS.map((tab) => {
              const selected = activeStageTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveStageTab(tab.key)}
                  className={`flex-none px-4 py-2.5 text-sm font-medium border-b-2 transition ${
                    selected
                      ? 'border-sl-pine text-sl-pine'
                      : 'border-transparent text-sl-ink-muted hover:text-sl-ink'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Per-Race Summary Cards */}
          {filteredRaces.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredRaces.map((race) => (
                <div
                  key={race.raceId}
                  className="rounded-xl bg-sl-surface border border-sl-border p-4 space-y-2 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span className="inline-block rounded bg-sl-pine-soft px-2 py-0.5 text-[11px] font-semibold text-sl-ink">
                        {STAGE_LABEL_MAP[race.seriesStage]}
                      </span>
                      <h3 className="text-sm font-bold text-sl-ink mt-1">{race.raceName}</h3>
                      <p className="text-xs text-sl-ink-muted">{race.raceDate}</p>
                    </div>
                    <div className="text-right">
                      <div className="text-lg font-extrabold text-sl-pine">
                        {race.totalTeamPoints}
                      </div>
                      <div className="text-[11px] text-sl-ink-muted">team pts</div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-2 border-t border-sl-border text-xs text-sl-ink-muted">
                    <span>
                      Starters: <strong>{race.starters}</strong>
                    </span>
                    <span>
                      Finishers: <strong>{race.finishers}</strong>
                    </span>
                    <span>
                      Podiums: <strong>{race.podiums}</strong>
                    </span>
                    {race.dnfCount > 0 && (
                      <span className="text-red-800 dark:text-red-200 font-medium">DNF: {race.dnfCount}</span>
                    )}
                    {race.dnsCount > 0 && (
                      <span className="text-sl-ink-muted">DNS: {race.dnsCount}</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Team Points Leaderboard & Call-Up Progression Table */}
          <div className="rounded-xl bg-sl-surface border border-sl-border overflow-hidden">
            <div className="px-5 py-4 border-b border-sl-border flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-sl-ink">
                  Team Points Leaderboard &amp; Call-Up Progression
                </h2>
                <p className="text-xs text-sl-ink-muted">
                  Shows staging call-up number and finish place across Region 1 → State. Positive
                  trend means the rider moved up toward the front row.
                </p>
              </div>
            </div>

            {overview.callUpProgression.length === 0 ? (
              <div className="p-8 text-center text-sm text-sl-ink-muted">
                No race results recorded yet. Log a result, import a league CSV, or sync from the
                Feed-Zone Lap Tapper.
              </div>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label="Team points leaderboard and call-up progression"
                className="overflow-x-auto"
              >
                <table className="w-full text-sm text-left border-collapse">
                  <thead className="bg-sl-surface-subtle text-xs uppercase text-sl-ink-muted border-b border-sl-border">
                    <tr>
                      <th className="px-4 py-3 font-semibold">#</th>
                      <th className="px-4 py-3 font-semibold sticky left-0 bg-sl-surface-subtle">Athlete</th>
                      <th className="px-4 py-3 font-semibold">Category</th>
                      {PROGRESSION_STAGES.map((st) => (
                        <th key={st} className="px-3 py-3 font-semibold text-center">
                          {STAGE_LABEL_MAP[st]}
                        </th>
                      ))}
                      <th className="px-3 py-3 font-semibold text-center">Call-Up Trend</th>
                      <th className="px-3 py-3 font-semibold text-center">Best</th>
                      <th className="px-4 py-3 font-semibold text-right">Team Pts</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-sl-border">
                    {overview.callUpProgression.map((row, idx) => (
                      <tr key={row.athleteId} className="hover:bg-sl-surface-subtle">
                        <td className="px-4 py-3 text-sl-ink-muted font-medium">{idx + 1}</td>
                        <th className="px-4 py-3 font-semibold text-sl-ink sticky left-0 bg-sl-surface">
                          <Link
                            href={`/athletes/${row.athleteId}/training?teamId=${encodeURIComponent(teamId)}`}
                            className="text-sl-pine hover:underline"
                          >
                            {row.athleteName}
                          </Link>
                        </th>
                        <td className="px-4 py-3 text-xs text-sl-ink-muted">{row.category}</td>
                        {PROGRESSION_STAGES.map((st) => {
                          const snap = row.stages[st];
                          if (!snap) {
                            return (
                              <td key={st} className="px-3 py-3 text-center text-xs text-sl-ink-muted">
                                —
                              </td>
                            );
                          }
                          return (
                            <td key={st} className="px-3 py-3 text-center text-xs">
                              <div className="font-semibold text-sl-ink">
                                {snap.status === 'finished'
                                  ? snap.finishPlace !== undefined
                                    ? `P${snap.finishPlace}`
                                    : 'Fin'
                                  : snap.status.toUpperCase()}
                              </div>
                              <div className="text-[11px] text-sl-ink-muted">
                                {snap.callUpPosition !== undefined
                                  ? `CU #${snap.callUpPosition}`
                                  : '—'}
                              </div>
                            </td>
                          );
                        })}
                        <td className="px-3 py-3 text-center text-xs font-bold">
                          {row.callUpChange === null ? (
                            <span className="text-sl-ink-muted">—</span>
                          ) : row.callUpChange > 0 ? (
                            <span className="inline-flex rounded-full bg-emerald-100 dark:bg-emerald-950/60 px-2 py-0.5 text-emerald-900 dark:text-emerald-200">
                              ▲ +{row.callUpChange}
                            </span>
                          ) : row.callUpChange < 0 ? (
                            <span className="inline-flex rounded-full bg-amber-100 dark:bg-amber-950/60 px-2 py-0.5 text-amber-900 dark:text-amber-200">
                              ▼ {row.callUpChange}
                            </span>
                          ) : (
                            <span className="text-sl-ink-muted">0</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-center text-xs font-semibold text-sl-ink">
                          {row.bestFinishPlace !== null ? `P${row.bestFinishPlace}` : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-sl-pine">
                          {row.totalTeamPoints}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Individual Race Results Table */}
          <div className="rounded-xl bg-sl-surface border border-sl-border overflow-hidden">
            <div className="px-5 py-4 border-b border-sl-border">
              <h2 className="text-base font-bold text-sl-ink">
                Race Result Entries ({filteredResults.length})
              </h2>
            </div>

            {filteredResults.length === 0 ? (
              <div className="p-8 text-center text-sm text-sl-ink-muted">
                No entries for this stage filter yet.
              </div>
            ) : (
              <div
                tabIndex={0}
                role="region"
                aria-label="Individual race result entries"
                className="overflow-x-auto"
              >
                <table className="w-full text-sm text-left border-collapse">
                  <thead className="bg-sl-surface-subtle text-xs uppercase text-sl-ink-muted border-b border-sl-border">
                    <tr>
                      <th className="px-4 py-2.5">Race</th>
                      <th className="px-4 py-2.5">Athlete</th>
                      <th className="px-4 py-2.5">Category</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-3 py-2.5 text-center">Call-Up</th>
                      <th className="px-3 py-2.5 text-center">Place</th>
                      <th className="px-3 py-2.5 text-right">Pts</th>
                      <th className="px-3 py-2.5">Time &amp; Laps</th>
                      <th className="px-3 py-2.5">Source</th>
                      <th className="px-3 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-sl-border">
                    {filteredResults.map((res) => (
                      <tr key={`${res.raceId}-${res.athleteId}`} className="hover:bg-sl-surface-subtle">
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-sl-ink">{res.raceName}</div>
                          <div className="text-xs text-sl-ink-muted">
                            {res.raceDate} · {STAGE_LABEL_MAP[res.seriesStage]}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-sl-ink">
                          <Link
                            href={`/athletes/${res.athleteId}/training?teamId=${encodeURIComponent(teamId)}`}
                            className="text-sl-pine hover:underline"
                          >
                            {res.athleteName}
                          </Link>
                        </td>
                        <td className="px-4 py-2.5 text-xs text-sl-ink-muted">{res.category}</td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase ${
                              res.status === 'finished'
                                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
                                : res.status === 'dnf'
                                  ? 'bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-200'
                                  : 'bg-sl-surface-subtle text-sl-ink'
                            }`}
                          >
                            {res.status}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-center text-xs text-sl-ink">
                          {res.callUpPosition !== undefined ? `#${res.callUpPosition}` : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-center text-xs font-bold text-sl-ink">
                          {res.finishPlace !== undefined
                            ? `${res.finishPlace}${res.categorySize ? ` / ${res.categorySize}` : ''}`
                            : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right text-xs font-bold text-sl-pine">
                          {res.teamPoints}
                        </td>
                        <td className="px-3 py-2.5 text-xs">
                          <div className="font-mono font-semibold text-sl-ink">
                            {res.totalTimeSeconds !== undefined
                              ? formatRaceClock(res.totalTimeSeconds)
                              : '—'}
                          </div>
                          {res.lapSplitsSeconds.length > 0 && (
                            <div className="text-[11px] font-mono text-sl-ink-muted">
                              {res.lapSplitsSeconds
                                .map((s, idx) => `L${idx + 1} ${formatRaceClock(s)}`)
                                .join(' · ')}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-sl-ink-muted">
                          {res.source === 'lap_tapper'
                            ? 'Lap Tapper'
                            : res.source === 'csv_import'
                              ? 'CSV'
                              : 'Manual'}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <RoleGuard allowedRoles={MANAGER_ROLES} teamId={teamId}>
                            <button
                              type="button"
                              onClick={() => void handleDeleteResult(res.raceId, res.athleteId)}
                              className="text-xs font-medium text-red-800 dark:text-red-200 hover:underline"
                            >
                              Delete
                            </button>
                          </RoleGuard>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* Manual Result Entry Native Modal Dialog */}
      <dialog
        ref={manualDialogRef}
        aria-labelledby="manual-result-title"
        className="m-auto w-full max-w-xl rounded-2xl border border-sl-border bg-sl-surface p-0 shadow-2xl backdrop:bg-black/50"
      >
        <form onSubmit={handleSaveManualResult} className="p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-sl-border pb-3">
            <h1 id="manual-result-title" className="text-lg font-bold text-sl-ink">
              Log Rider Race Result
            </h1>
            <button
              type="button"
              onClick={() => manualDialogRef.current?.close()}
              className="rounded-lg px-2.5 py-1 text-sm text-sl-ink-muted hover:bg-sl-surface-subtle"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-sl-ink mb-1">Race Name *</label>
              <input
                type="text"
                required
                value={manualRaceName}
                onChange={(e) => setManualRaceName(e.target.value)}
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-sl-ink mb-1">Stage *</label>
              <select
                value={manualStage}
                onChange={(e) => setManualStage(e.target.value as SeriesStage)}
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
              >
                {(Object.keys(STAGE_LABEL_MAP) as SeriesStage[]).map((st) => (
                  <option key={st} value={st}>
                    {STAGE_LABEL_MAP[st]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-sl-ink mb-1">Race Date *</label>
              <input
                type="date"
                required
                value={manualRaceDate}
                onChange={(e) => setManualRaceDate(e.target.value)}
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-sl-ink mb-1">Athlete *</label>
              <select
                required
                value={manualAthleteId}
                onChange={(e) => setManualAthleteId(e.target.value)}
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
              >
                <option value="">Select athlete...</option>
                {athletes.map((a) => (
                  <option key={a.athleteId} value={a.athleteId}>
                    {a.lastName}, {a.firstName}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-sl-ink mb-1">Category *</label>
              <input
                type="text"
                required
                value={manualCategory}
                onChange={(e) => setManualCategory(e.target.value)}
                placeholder="JV A Girls"
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-sl-ink mb-1">Status *</label>
              <select
                value={manualStatus}
                onChange={(e) => setManualStatus(e.target.value as RaceResultStatus)}
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
              >
                <option value="finished">Finished</option>
                <option value="dnf">DNF</option>
                <option value="dns">DNS</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-sl-ink mb-1">Finish Place</label>
              <input
                type="number"
                min={1}
                value={manualFinishPlace}
                onChange={(e) => setManualFinishPlace(e.target.value)}
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-sl-ink mb-1">Category Size</label>
              <input
                type="number"
                min={1}
                value={manualCategorySize}
                onChange={(e) => setManualCategorySize(e.target.value)}
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-sl-ink mb-1">Call-Up #</label>
              <input
                type="number"
                min={1}
                value={manualCallUp}
                onChange={(e) => setManualCallUp(e.target.value)}
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-sl-ink mb-1">Team Points</label>
              <input
                type="number"
                min={0}
                step="0.5"
                value={manualTeamPoints}
                onChange={(e) => setManualTeamPoints(e.target.value)}
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-sl-ink mb-1">
                Total Time (MM:SS or H:MM:SS)
              </label>
              <input
                type="text"
                value={manualTotalTime}
                onChange={(e) => setManualTotalTime(e.target.value)}
                placeholder="41:25 (auto from laps if blank)"
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-sl-ink mb-1">
                Lap Splits (; separated)
              </label>
              <input
                type="text"
                value={manualLapSplits}
                onChange={(e) => setManualLapSplits(e.target.value)}
                placeholder="20:15;21:10"
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-sl-ink mb-1">Notes</label>
            <input
              type="text"
              value={manualNotes}
              onChange={(e) => setManualNotes(e.target.value)}
              placeholder="Mechanical, course conditions, pacing notes..."
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-sl-border">
            <button
              type="button"
              onClick={() => manualDialogRef.current?.close()}
              className="rounded-lg border border-sl-border-strong px-4 py-2 text-sm font-medium text-sl-ink hover:bg-sl-surface-subtle"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSavingManual || !manualAthleteId}
              className="rounded-lg bg-sl-pine px-4 py-2 text-sm font-semibold text-sl-on-pine hover:bg-sl-pine-hover disabled:opacity-50"
            >
              {isSavingManual ? 'Saving...' : 'Save Result'}
            </button>
          </div>
        </form>
      </dialog>

      {/* CSV Import Native Modal Dialog */}
      <dialog
        ref={csvDialogRef}
        aria-labelledby="csv-import-title"
        className="m-auto w-full max-w-2xl rounded-2xl border border-sl-border bg-sl-surface p-0 shadow-2xl backdrop:bg-black/50"
      >
        <form onSubmit={handleImportCsv} className="p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-sl-border pb-3">
            <h1 id="csv-import-title" className="text-lg font-bold text-sl-ink">
              Import Race Results CSV
            </h1>
            <button
              type="button"
              onClick={() => csvDialogRef.current?.close()}
              className="rounded-lg px-2.5 py-1 text-sm text-sl-ink-muted hover:bg-sl-surface-subtle"
            >
              Close
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-sl-ink mb-1">Race Name *</label>
              <input
                type="text"
                required
                value={csvRaceName}
                onChange={(e) => setCsvRaceName(e.target.value)}
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-sl-ink mb-1">Race Date *</label>
              <input
                type="date"
                required
                value={csvRaceDate}
                onChange={(e) => setCsvRaceDate(e.target.value)}
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-sl-ink mb-1">Stage *</label>
              <select
                value={csvStage}
                onChange={(e) => setCsvStage(e.target.value as SeriesStage)}
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
              >
                {(Object.keys(STAGE_LABEL_MAP) as SeriesStage[]).map((st) => (
                  <option key={st} value={st}>
                    {STAGE_LABEL_MAP[st]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="rounded-lg bg-sl-surface-subtle border border-sl-border p-3 text-xs text-sl-ink-muted">
            <strong>Supported CSV columns:</strong>{' '}
            <code>
              athleteName, category, status, finishPlace, categorySize, callUpPosition, teamPoints,
              totalTime, lapSplits
            </code>
          </div>

          <div>
            <label className="block text-xs font-medium text-sl-ink mb-1">
              Upload .csv file or paste CSV rows below
            </label>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={handleCsvFileUpload}
              className="block w-full text-xs text-sl-ink-muted mb-2"
            />
            <textarea
              rows={7}
              required
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder={
                'athleteName,category,status,finishPlace,categorySize,callUpPosition,teamPoints,totalTime,lapSplits\nMaya Jensen,JV A Girls,finished,3,42,14,525,40:50,"20:10;20:40"'
              }
              className="w-full rounded-lg border border-sl-border-strong p-3 font-mono text-xs bg-sl-surface text-sl-ink"
            />
          </div>

          {csvReport && (
            <div className="rounded-lg bg-sl-pine-soft border border-sl-pine/30 p-3 text-xs space-y-1">
              <div className="font-bold text-sl-pine">
                Imported {csvReport.imported} row(s) · {csvReport.unmatchedRows.length} unmatched ·{' '}
                {csvReport.errors.length} error(s)
              </div>
              {csvReport.unmatchedRows.length > 0 && (
                <div className="text-amber-900 dark:text-amber-200">
                  Unmatched:{' '}
                  {csvReport.unmatchedRows
                    .map((u) => `Row ${u.row} (${u.athleteName ?? u.athleteId ?? 'unknown'})`)
                    .join(', ')}
                </div>
              )}
              {csvReport.errors.length > 0 && (
                <div className="text-red-800 dark:text-red-200">
                  Errors: {csvReport.errors.map((err) => `Row ${err.row}: ${err.message}`).join(' · ')}
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-sl-border">
            <button
              type="button"
              onClick={() => csvDialogRef.current?.close()}
              className="rounded-lg border border-sl-border-strong px-4 py-2 text-sm font-medium text-sl-ink hover:bg-sl-surface-subtle"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={isImportingCsv || !csvText.trim()}
              className="rounded-lg bg-sl-pine px-4 py-2 text-sm font-semibold text-sl-on-pine hover:bg-sl-pine-hover disabled:opacity-50"
            >
              {isImportingCsv ? 'Importing...' : 'Import CSV Results'}
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}

'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { isOrgWideRole, useAuth } from '@/lib/auth-context';
import { useOptionalNav, type Team } from '@/lib/nav-context';
import { RoleGuard } from '@/components/role-guard';
import {
  ManagePersonTeamsModal,
  TeamMembershipBadges,
  type DirectoryTeamMembership,
} from '@/components/person-team-memberships';

interface Athlete {
  athleteId: string;
  firstName: string;
  lastName: string;
  email: string;
  grade?: number | null;
  positions: string[];
  status: string;
  pitzoneStatus?: 'pending' | 'verified';
  duesStatus?: 'unpaid' | 'partial' | 'paid' | 'scholarship';
  kitOrdered?: boolean;
  kitPickedUp?: boolean;
  allergies?: string | null;
  dietaryNotes?: string | null;
  teamMemberships?: DirectoryTeamMembership[];
}

interface Obligation {
  athleteId: string;
  seasonYear: number;
  pitzoneVerified: boolean;
  trailWorkHours: number;
  teamShiftsCompleted: number;
  leagueShiftsCompleted: number;
  raceEligible: boolean;
}

type ImportMode = 'zeffy' | 'pitzone' | null;

const MANAGER_ROLES: (
  | 'SuperAdmin'
  | 'OrgAdmin'
  | 'OrgManager'
  | 'TeamAdmin'
  | 'TeamManager'
)[] = ['SuperAdmin', 'OrgAdmin', 'OrgManager', 'TeamAdmin', 'TeamManager'];

const ORG_ASSIGNMENT_ROLES: ('SuperAdmin' | 'OrgAdmin' | 'OrgManager')[] = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
];

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function AthletesPage() {
  const { user, orgRole } = useAuth();
  const nav = useOptionalNav();
  const router = useRouter();
  const [seasonYear, setSeasonYear] = useState(2027);
  const [teamFilter, setTeamFilter] = useState('all');
  const [fallbackTeams, setFallbackTeams] = useState<Team[]>([]);
  const [athletes, setAthletes] = useState<Athlete[]>([]);
  const [obligations, setObligations] = useState<Map<string, Obligation>>(
    new Map(),
  );
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [managingAthlete, setManagingAthlete] = useState<Athlete | null>(null);

  const [importMode, setImportMode] = useState<ImportMode>(null);
  const [csvText, setCsvText] = useState('');
  const [importBusy, setImportBusy] = useState(false);
  const [importResult, setImportResult] = useState<string | null>(null);

  const navTeams = nav?.teams;
  const authorizedTeams = navTeams ?? fallbackTeams;
  const canFilterUnassigned = isOrgWideRole(orgRole);

  useEffect(() => {
    if (nav || !user) return;
    let cancelled = false;
    api
      .get<{ items: Team[] }>('/teams')
      .then((res) => {
        if (!cancelled) {
          setFallbackTeams(Array.isArray(res.items) ? res.items : []);
        }
      })
      .catch(() => {
        if (!cancelled) setFallbackTeams([]);
      });
    return () => {
      cancelled = true;
    };
  }, [nav, user]);

  const fetchRoster = useCallback(async (options?: { silent?: boolean }) => {
    try {
      if (!options?.silent) {
        setIsLoading(true);
      }
      setError(null);
      const query = new URLSearchParams({ limit: '100' });
      if (teamFilter !== 'all') {
        query.set('teamId', teamFilter);
      }
      const [athRes, obRes] = await Promise.all([
        api.get<{ items: Athlete[] }>(`/athletes?${query.toString()}`),
        api
          .get<{ items: Obligation[] }>(`/obligations?seasonYear=${seasonYear}`)
          .catch(() => ({
            items: [] as Obligation[],
          })),
      ]);
      setAthletes(athRes.items ?? []);
      setObligations(new Map((obRes.items ?? []).map((o) => [o.athleteId, o])));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load athletes');
    } finally {
      if (!options?.silent) {
        setIsLoading(false);
      }
    }
  }, [seasonYear, teamFilter]);

  useEffect(() => {
    if (user?.userId) {
      void fetchRoster();
    }
  }, [user?.userId, fetchRoster]);

  async function handleCsvFile(file: File | undefined) {
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
  }

  async function handleRunImport() {
    if (!importMode || !csvText.trim()) return;
    try {
      setImportBusy(true);
      setImportResult(null);
      if (importMode === 'zeffy') {
        const res = await api.post<{
          created: number;
          updated: number;
          skipped: number;
          errors: string[];
        }>('/roster/import/zeffy', { csvText, seasonYear });
        setImportResult(
          `Zeffy import complete: ${res.created} created, ${res.updated} updated, ${res.skipped} skipped.`,
        );
      } else {
        const res = await api.post<{
          athletesVerified: number;
          coachesUpdated: number;
          unmatchedRows: string[];
        }>('/roster/reconcile/pitzone', { csvText, seasonYear });
        const unmatched = res.unmatchedRows.length
          ? ` Unmatched: ${res.unmatchedRows.slice(0, 5).join(', ')}${res.unmatchedRows.length > 5 ? '…' : ''}`
          : '';
        setImportResult(
          `PitZone reconciliation complete: ${res.athletesVerified} athletes verified, ${res.coachesUpdated} coaches updated.${unmatched}`,
        );
      }
      setCsvText('');
      await fetchRoster();
    } catch (err) {
      setImportResult(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setImportBusy(false);
    }
  }

  async function handleExport(kind: 'roster' | 'dietary') {
    try {
      const path =
        kind === 'roster'
          ? `/roster/export/csv?seasonYear=${seasonYear}`
          : '/roster/export/dietary-csv';
      const blob = await api.getBlob(path);
      triggerDownload(
        blob,
        kind === 'roster'
          ? `roster-${seasonYear}.csv`
          : 'dietary-allergies.csv',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed');
    }
  }

  const pitzoneVerifiedCount = athletes.filter(
    (a) => a.pitzoneStatus === 'verified',
  ).length;
  const duesPaidCount = athletes.filter(
    (a) => a.duesStatus === 'paid' || a.duesStatus === 'scholarship',
  ).length;
  const raceEligibleCount = athletes.filter(
    (a) => obligations.get(a.athleteId)?.raceEligible,
  ).length;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-sl-ink-muted">Loading athletes...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 p-4">
        <p className="text-red-800 dark:text-red-200">{error}</p>
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-3xl font-bold text-sl-ink">All Athletes</h1>
            <span className="inline-flex items-center rounded-full bg-indigo-100 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200 px-3 py-0.5 text-xs font-semibold">
              Organization Directory
            </span>
          </div>
          <p className="text-sm text-sl-ink-muted mt-1">
            Organization-wide rider directory, team memberships, PitZone
            verification, dues, and race eligibility.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by team"
            value={teamFilter}
            onChange={(e) => setTeamFilter(e.target.value)}
            className="rounded-lg border border-sl-border-strong bg-sl-surface px-3 py-2 text-sm text-sl-ink"
          >
            <option value="all">All Authorized Teams</option>
            {authorizedTeams.map((team) => (
              <option key={team.teamId} value={team.teamId}>
                {team.name}
              </option>
            ))}
            {canFilterUnassigned && (
              <option value="unassigned">Unassigned</option>
            )}
          </select>
          <select
            aria-label="Season Year"
            value={seasonYear}
            onChange={(e) => setSeasonYear(Number(e.target.value))}
            className="rounded-lg border border-sl-border-strong bg-sl-surface px-3 py-2 text-sm text-sl-ink"
          >
            <option value={2026}>2026 Season</option>
            <option value={2027}>2027 Season</option>
            <option value={2028}>2028 Season</option>
          </select>
          <RoleGuard allowedRoles={MANAGER_ROLES}>
            <button
              type="button"
              onClick={() => {
                setImportMode('zeffy');
                setImportResult(null);
              }}
              className="rounded-lg border border-sl-border-strong bg-sl-surface px-3 py-2 text-sm font-medium text-sl-ink hover:bg-sl-surface-subtle"
            >
              Import Zeffy CSV
            </button>
            <button
              type="button"
              onClick={() => {
                setImportMode('pitzone');
                setImportResult(null);
              }}
              className="rounded-lg border border-sl-border-strong bg-sl-surface px-3 py-2 text-sm font-medium text-sl-ink hover:bg-sl-surface-subtle"
            >
              Reconcile PitZone
            </button>
            <button
              type="button"
              onClick={() => handleExport('roster')}
              className="rounded-lg border border-sl-border-strong bg-sl-surface px-3 py-2 text-sm font-medium text-sl-ink hover:bg-sl-surface-subtle"
            >
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => handleExport('dietary')}
              className="rounded-lg border border-sl-border-strong bg-sl-surface px-3 py-2 text-sm font-medium text-sl-ink hover:bg-sl-surface-subtle"
            >
              Allergy CSV
            </button>
            <button
              type="button"
              onClick={() => router.push('/athletes/new')}
              className="rounded-lg bg-sl-pine px-4 py-2 text-sm text-sl-on-pine font-semibold hover:bg-sl-pine-hover transition-colors"
            >
              Add Athlete
            </button>
          </RoleGuard>
        </div>
      </div>

      {/* Readiness KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div className="rounded-xl bg-sl-surface border border-sl-border p-4">
          <div className="text-xs font-medium text-sl-ink-muted uppercase">
            Total Riders
          </div>
          <div className="text-2xl font-bold text-sl-ink mt-1">
            {athletes.length}
          </div>
        </div>
        <div className="rounded-xl bg-sl-surface border border-sl-border p-4">
          <div className="text-xs font-medium text-sl-ink-muted uppercase">
            PitZone Verified
          </div>
          <div className="text-2xl font-bold text-sl-pine mt-1">
            {pitzoneVerifiedCount} / {athletes.length}
          </div>
        </div>
        <div className="rounded-xl bg-sl-surface border border-sl-border p-4">
          <div className="text-xs font-medium text-sl-ink-muted uppercase">
            Dues Cleared
          </div>
          <div className="text-2xl font-bold text-emerald-900 dark:text-emerald-200 mt-1">
            {duesPaidCount} / {athletes.length}
          </div>
        </div>
        <div className="rounded-xl bg-sl-surface border border-sl-border p-4">
          <div className="text-xs font-medium text-sl-ink-muted uppercase">
            Race Eligible
          </div>
          <div className="text-2xl font-bold text-purple-900 dark:text-purple-200 mt-1">
            {raceEligibleCount} / {athletes.length}
          </div>
        </div>
      </div>

      {/* Inline CSV Import Panel */}
      {importMode && (
        <div className="rounded-xl bg-sl-surface border border-sl-pine/30 shadow-sm p-5 mb-6">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-semibold text-sl-ink">
              {importMode === 'zeffy'
                ? `Import Zeffy Registration CSV (${seasonYear})`
                : `Reconcile PitZone Roster CSV (${seasonYear})`}
            </h2>
            <button
              type="button"
              onClick={() => setImportMode(null)}
              className="text-sm text-sl-ink-muted hover:text-sl-ink"
            >
              Close
            </button>
          </div>
          <div className="flex flex-col gap-3">
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => handleCsvFile(e.target.files?.[0])}
              className="text-sm text-sl-ink-muted"
            />
            <textarea
              rows={4}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder="Or paste CSV content here..."
              className="w-full rounded-lg border border-sl-border-strong p-2 text-xs font-mono bg-sl-surface text-sl-ink"
            />
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={importBusy || !csvText.trim()}
                onClick={handleRunImport}
                className="rounded-lg bg-sl-pine px-4 py-2 text-sm text-sl-on-pine font-semibold hover:bg-sl-pine-hover disabled:opacity-50"
              >
                {importBusy ? 'Processing...' : 'Run Import'}
              </button>
              {importResult && (
                <span className="text-sm text-sl-ink">{importResult}</span>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="rounded-xl bg-sl-surface shadow-sm border border-sl-border overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-sl-border">
              <th className="px-5 py-3 text-left text-xs font-semibold uppercase text-sl-ink-muted">
                Rider
              </th>
              <th className="px-5 py-3 text-left text-xs font-semibold uppercase text-sl-ink-muted">
                Teams
              </th>
              <th className="px-5 py-3 text-left text-xs font-semibold uppercase text-sl-ink-muted">
                PitZone
              </th>
              <th className="px-5 py-3 text-left text-xs font-semibold uppercase text-sl-ink-muted">
                Dues
              </th>
              <th className="px-5 py-3 text-left text-xs font-semibold uppercase text-sl-ink-muted">
                Kit
              </th>
              <th className="px-5 py-3 text-left text-xs font-semibold uppercase text-sl-ink-muted">
                Trail / Shifts
              </th>
              <th className="px-5 py-3 text-left text-xs font-semibold uppercase text-sl-ink-muted">
                Race Eligible
              </th>
              <th className="px-5 py-3 text-left text-xs font-semibold uppercase text-sl-ink-muted">
                Medical
              </th>
            </tr>
          </thead>
          <tbody>
            {athletes.length === 0 ? (
              <tr>
                <td
                  colSpan={8}
                  className="px-6 py-12 text-center text-sm text-sl-ink-muted"
                >
                  {teamFilter === 'all'
                    ? 'No athletes yet. Add an athlete or import a Zeffy CSV to get started.'
                    : 'No athletes match the selected team filter.'}
                </td>
              </tr>
            ) : (
              athletes.map((athlete) => {
                const ob = obligations.get(athlete.athleteId);
                const hasMedicalFlag = Boolean(
                  athlete.allergies || athlete.dietaryNotes,
                );
                return (
                  <tr
                    key={athlete.athleteId}
                    className="border-b border-sl-border hover:bg-sl-surface-subtle"
                  >
                    <td className="px-5 py-3.5">
                      <Link
                        href={`/athletes/${athlete.athleteId}`}
                        className="text-sl-pine hover:underline font-medium"
                      >
                        {athlete.firstName} {athlete.lastName}
                      </Link>
                      <div className="text-xs text-sl-ink-muted">
                        {athlete.grade ? `Grade ${athlete.grade}` : 'Grade —'}
                        {athlete.email ? ` · ${athlete.email}` : ''}
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <TeamMembershipBadges
                          memberships={athlete.teamMemberships}
                        />
                        <RoleGuard allowedRoles={ORG_ASSIGNMENT_ROLES}>
                          <button
                            type="button"
                            onClick={() => setManagingAthlete(athlete)}
                            className="text-xs font-medium text-sl-pine hover:underline"
                          >
                            Manage Teams
                          </button>
                        </RoleGuard>
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          athlete.pitzoneStatus === 'verified'
                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
                            : 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200'
                        }`}
                      >
                        {athlete.pitzoneStatus === 'verified'
                          ? 'Verified'
                          : 'Pending'}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-xs">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-medium ${
                          athlete.duesStatus === 'paid' ||
                          athlete.duesStatus === 'scholarship'
                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
                            : athlete.duesStatus === 'partial'
                              ? 'bg-sky-100 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200'
                              : 'bg-sl-surface-subtle text-sl-ink'
                        }`}
                      >
                        {athlete.duesStatus ?? 'unpaid'}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-sl-ink">
                      {athlete.kitPickedUp
                        ? 'Picked Up'
                        : athlete.kitOrdered
                          ? 'Ordered'
                          : '—'}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-sl-ink">
                      {ob
                        ? `${ob.trailWorkHours}h trail · ${ob.teamShiftsCompleted}T / ${ob.leagueShiftsCompleted}L`
                        : '0h trail · 0T / 0L'}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          ob?.raceEligible
                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
                            : 'bg-sl-surface-subtle text-sl-ink-muted'
                        }`}
                      >
                        {ob?.raceEligible ? 'Eligible' : 'Incomplete'}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-xs">
                      {hasMedicalFlag ? (
                        <span className="inline-flex items-center rounded-full bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-200 px-2.5 py-0.5 font-medium">
                          Allergy / Diet
                        </span>
                      ) : (
                        <span className="text-sl-ink-muted">—</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {managingAthlete && (
        <ManagePersonTeamsModal
          memberId={managingAthlete.athleteId}
          memberType="athlete"
          personName={`${managingAthlete.firstName} ${managingAthlete.lastName}`}
          onClose={() => setManagingAthlete(null)}
          onUpdated={() => fetchRoster({ silent: true })}
        />
      )}
    </div>
  );
}

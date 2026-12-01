'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { RoleGuard } from '@/components/role-guard';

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

const MANAGER_ROLES: ('SuperAdmin' | 'OrgAdmin' | 'OrgManager' | 'TeamAdmin' | 'TeamManager')[] = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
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
  const { user } = useAuth();
  const router = useRouter();
  const [seasonYear, setSeasonYear] = useState(2027);
  const [athletes, setAthletes] = useState<Athlete[]>([]);
  const [obligations, setObligations] = useState<Map<string, Obligation>>(new Map());
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [importMode, setImportMode] = useState<ImportMode>(null);
  const [csvText, setCsvText] = useState('');
  const [importBusy, setImportBusy] = useState(false);
  const [importResult, setImportResult] = useState<string | null>(null);

  const fetchRoster = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      const [athRes, obRes] = await Promise.all([
        api.get<{ items: Athlete[] }>('/athletes?limit=100'),
        api.get<{ items: Obligation[] }>(`/obligations?seasonYear=${seasonYear}`).catch(() => ({
          items: [] as Obligation[],
        })),
      ]);
      setAthletes(athRes.items);
      setObligations(new Map(obRes.items.map((o) => [o.athleteId, o])));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load athletes');
    } finally {
      setIsLoading(false);
    }
  }, [seasonYear]);

  useEffect(() => {
    if (user) {
      fetchRoster();
    }
  }, [user, fetchRoster]);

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
        kind === 'roster' ? `roster-${seasonYear}.csv` : 'dietary-allergies.csv',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed');
    }
  }

  const pitzoneVerifiedCount = athletes.filter((a) => a.pitzoneStatus === 'verified').length;
  const duesPaidCount = athletes.filter(
    (a) => a.duesStatus === 'paid' || a.duesStatus === 'scholarship',
  ).length;
  const raceEligibleCount = athletes.filter((a) => obligations.get(a.athleteId)?.raceEligible).length;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-gray-500">Loading athletes...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg bg-red-50 border border-red-200 p-4">
        <p className="text-red-800">{error}</p>
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Roster &amp; Readiness</h1>
          <p className="text-sm text-gray-500 mt-1">
            Master rider roster, PitZone verification, dues, and race eligibility.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Season Year"
            value={seasonYear}
            onChange={(e) => setSeasonYear(Number(e.target.value))}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700"
          >
            <option value={2026}>2026 Season</option>
            <option value={2027}>2027 Season</option>
            <option value={2028}>2028 Season</option>
          </select>
          <RoleGuard allowedRoles={MANAGER_ROLES}>
            <button
              onClick={() => {
                setImportMode('zeffy');
                setImportResult(null);
              }}
              className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              Import Zeffy CSV
            </button>
            <button
              onClick={() => {
                setImportMode('pitzone');
                setImportResult(null);
              }}
              className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              Reconcile PitZone
            </button>
            <button
              onClick={() => handleExport('roster')}
              className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              Export CSV
            </button>
            <button
              onClick={() => handleExport('dietary')}
              className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
            >
              Allergy CSV
            </button>
            <button
              onClick={() => router.push('/athletes/new')}
              className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white font-semibold hover:bg-blue-700 transition-colors"
            >
              Add Athlete
            </button>
          </RoleGuard>
        </div>
      </div>

      {/* Readiness KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div className="rounded-xl bg-white border border-gray-200 p-4">
          <div className="text-xs font-medium text-gray-500 uppercase">Total Riders</div>
          <div className="text-2xl font-bold text-gray-900 mt-1">{athletes.length}</div>
        </div>
        <div className="rounded-xl bg-white border border-gray-200 p-4">
          <div className="text-xs font-medium text-gray-500 uppercase">PitZone Verified</div>
          <div className="text-2xl font-bold text-blue-700 mt-1">
            {pitzoneVerifiedCount} / {athletes.length}
          </div>
        </div>
        <div className="rounded-xl bg-white border border-gray-200 p-4">
          <div className="text-xs font-medium text-gray-500 uppercase">Dues Cleared</div>
          <div className="text-2xl font-bold text-emerald-700 mt-1">
            {duesPaidCount} / {athletes.length}
          </div>
        </div>
        <div className="rounded-xl bg-white border border-gray-200 p-4">
          <div className="text-xs font-medium text-gray-500 uppercase">Race Eligible</div>
          <div className="text-2xl font-bold text-purple-700 mt-1">
            {raceEligibleCount} / {athletes.length}
          </div>
        </div>
      </div>

      {/* Inline CSV Import Panel */}
      {importMode && (
        <div className="rounded-xl bg-white border border-blue-200 shadow-sm p-5 mb-6">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-semibold text-gray-900">
              {importMode === 'zeffy'
                ? `Import Zeffy Registration CSV (${seasonYear})`
                : `Reconcile PitZone Roster CSV (${seasonYear})`}
            </h2>
            <button
              onClick={() => setImportMode(null)}
              className="text-sm text-gray-500 hover:text-gray-700"
            >
              Close
            </button>
          </div>
          <div className="flex flex-col gap-3">
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => handleCsvFile(e.target.files?.[0])}
              className="text-sm text-gray-600"
            />
            <textarea
              rows={4}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder="Or paste CSV content here..."
              className="w-full rounded-lg border border-gray-300 p-2 text-xs font-mono"
            />
            <div className="flex items-center gap-3">
              <button
                disabled={importBusy || !csvText.trim()}
                onClick={handleRunImport}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white font-semibold hover:bg-blue-700 disabled:opacity-50"
              >
                {importBusy ? 'Processing...' : 'Run Import'}
              </button>
              {importResult && <span className="text-sm text-gray-700">{importResult}</span>}
            </div>
          </div>
        </div>
      )}

      <div className="rounded-xl bg-white shadow-sm border border-gray-200 overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-gray-200">
              <th className="px-5 py-3 text-left text-xs font-semibold uppercase text-gray-500">Rider</th>
              <th className="px-5 py-3 text-left text-xs font-semibold uppercase text-gray-500">PitZone</th>
              <th className="px-5 py-3 text-left text-xs font-semibold uppercase text-gray-500">Dues</th>
              <th className="px-5 py-3 text-left text-xs font-semibold uppercase text-gray-500">Kit</th>
              <th className="px-5 py-3 text-left text-xs font-semibold uppercase text-gray-500">Trail / Shifts</th>
              <th className="px-5 py-3 text-left text-xs font-semibold uppercase text-gray-500">Race Eligible</th>
              <th className="px-5 py-3 text-left text-xs font-semibold uppercase text-gray-500">Medical</th>
            </tr>
          </thead>
          <tbody>
            {athletes.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-6 py-12 text-center text-sm text-gray-500">
                  No athletes yet. Add an athlete or import a Zeffy CSV to get started.
                </td>
              </tr>
            ) : (
              athletes.map((athlete) => {
                const ob = obligations.get(athlete.athleteId);
                const hasMedicalFlag = Boolean(athlete.allergies || athlete.dietaryNotes);
                return (
                  <tr key={athlete.athleteId} className="border-b border-gray-100 hover:bg-gray-50">
                    <td className="px-5 py-3.5">
                      <Link
                        href={`/athletes/${athlete.athleteId}`}
                        className="text-blue-600 hover:underline font-medium"
                      >
                        {athlete.firstName} {athlete.lastName}
                      </Link>
                      <div className="text-xs text-gray-500">
                        {athlete.grade ? `Grade ${athlete.grade}` : 'Grade —'}
                        {athlete.email ? ` · ${athlete.email}` : ''}
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          athlete.pitzoneStatus === 'verified'
                            ? 'bg-green-100 text-green-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {athlete.pitzoneStatus === 'verified' ? 'Verified' : 'Pending'}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-xs">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-medium ${
                          athlete.duesStatus === 'paid' || athlete.duesStatus === 'scholarship'
                            ? 'bg-green-100 text-green-800'
                            : athlete.duesStatus === 'partial'
                              ? 'bg-blue-100 text-blue-800'
                              : 'bg-gray-100 text-gray-700'
                        }`}
                      >
                        {athlete.duesStatus ?? 'unpaid'}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-gray-700">
                      {athlete.kitPickedUp
                        ? 'Picked Up'
                        : athlete.kitOrdered
                          ? 'Ordered'
                          : '—'}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-gray-700">
                      {ob
                        ? `${ob.trailWorkHours}h trail · ${ob.teamShiftsCompleted}T / ${ob.leagueShiftsCompleted}L`
                        : '0h trail · 0T / 0L'}
                    </td>
                    <td className="px-5 py-3.5">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          ob?.raceEligible
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-gray-100 text-gray-600'
                        }`}
                      >
                        {ob?.raceEligible ? 'Eligible' : 'Incomplete'}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-xs">
                      {hasMedicalFlag ? (
                        <span className="inline-flex items-center rounded-full bg-rose-100 text-rose-800 px-2.5 py-0.5 font-medium">
                          Allergy / Diet
                        </span>
                      ) : (
                        <span className="text-gray-400">—</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

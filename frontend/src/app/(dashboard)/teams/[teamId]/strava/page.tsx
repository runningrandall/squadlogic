'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useNav } from '@/lib/nav-context';
import { RoleGuard } from '@/components/role-guard';
import {
  ReadinessBadge,
  type TrainingReadinessStatus,
} from '@/components/training/ReadinessBadge';

interface PublicStravaOrgConfig {
  enabled: boolean;
  clientId?: string;
  hasClientSecret: boolean;
  hasWebhookVerifyToken: boolean;
  connectedRiderCount: number;
}

interface RiderVolumeRow {
  athleteId: string;
  firstName: string;
  lastName: string;
  connected: boolean;
  stravaConsentBy: string | null;
  stravaConsentAt: string | null;
  miles7d: number;
  elevationFeet7d: number;
  rides7d: number;
  miles30d: number;
  elevationFeet30d: number;
  rides30d: number;
}

interface TeamStravaSummary {
  teamId: string;
  connectedRiders: number;
  totalMiles7d: number;
  totalElevationFeet7d: number;
  totalMiles30d: number;
  totalElevationFeet30d: number;
  riders: RiderVolumeRow[];
}

interface TeamWatchlistRow {
  athleteId: string;
  firstName: string;
  lastName: string;
  connected: boolean;
  status: TrainingReadinessStatus;
  fitnessCtl: number;
  fatigueAtl: number;
  formTsb: number;
  acwr: number | null;
  seasonMiles: number;
  seasonElevationFeet: number;
  alerts: { code: string; severity: string; title: string; message: string }[];
}

interface TeamTrainingWatchlist {
  teamId: string;
  seasonStart: string;
  seasonEnd: string;
  flaggedCount: number;
  connectedCount: number;
  flaggedRiders: TeamWatchlistRow[];
  riders: TeamWatchlistRow[];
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

const ORG_ADMIN_ROLES: ('SuperAdmin' | 'OrgAdmin')[] = ['SuperAdmin', 'OrgAdmin'];

export default function TeamStravaSyncPage() {
  const params = useParams<{ teamId: string | string[] }>();
  const teamId = Array.isArray(params?.teamId) ? params.teamId[0] : params?.teamId ?? '';
  const { user } = useAuth();
  const { teams } = useNav();
  const teamDisplayName = teams.find((t) => t.teamId === teamId)?.name ?? null;

  const currentYear = new Date().getUTCFullYear();
  const [seasonStart, setSeasonStart] = useState(`${currentYear}-01-01`);
  const [seasonEnd, setSeasonEnd] = useState(`${currentYear}-12-31`);

  const [config, setConfig] = useState<PublicStravaOrgConfig | null>(null);
  const [summary, setSummary] = useState<TeamStravaSummary | null>(null);
  const [watchlist, setWatchlist] = useState<TeamTrainingWatchlist | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [copiedAthleteId, setCopiedAthleteId] = useState<string | null>(null);

  // Org-level Strava OAuth config form
  const [enabled, setEnabled] = useState(true);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [webhookVerifyToken, setWebhookVerifyToken] = useState('');

  // Clear state when route teamId changes
  useEffect(() => {
    setConfig(null);
    setSummary(null);
    setWatchlist(null);
    setError(null);
    setStatusMessage(null);
    setCopiedAthleteId(null);
  }, [teamId]);

  const loadData = useCallback(async () => {
    if (!teamId) return;
    try {
      setIsLoading(true);
      setError(null);
      const [cfg, sum, wl] = await Promise.all([
        api.get<PublicStravaOrgConfig>(`/teams/${teamId}/strava/config`),
        api.get<TeamStravaSummary>(`/teams/${teamId}/strava/summary`),
        api
          .get<TeamTrainingWatchlist>(
            `/teams/${teamId}/strava/watchlist?seasonStart=${encodeURIComponent(seasonStart)}&seasonEnd=${encodeURIComponent(seasonEnd)}`,
          )
          .catch(() => null),
      ]);
      setConfig(cfg);
      setSummary(sum);
      setWatchlist(wl);
      setEnabled(cfg.enabled);
      setClientId(cfg.clientId ?? '');
      setClientSecret('');
      setWebhookVerifyToken('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Strava sync data');
    } finally {
      setIsLoading(false);
    }
  }, [teamId, seasonStart, seasonEnd]);

  useEffect(() => {
    if (user && teamId) {
      void loadData();
    }
  }, [user, teamId, loadData]);

  async function handleCopyConnectLink(athleteId: string) {
    if (!teamId) return;
    try {
      setError(null);
      const baseUrl = typeof window !== 'undefined' ? window.location.origin : undefined;
      const res = await api.post<{ connectUrl: string }>(
        `/teams/${teamId}/strava/connect-link`,
        { athleteId, baseUrl },
      );
      await navigator.clipboard?.writeText(res.connectUrl);
      setCopiedAthleteId(athleteId);
      setStatusMessage('Signed 48-hour single-use guardian consent link copied to clipboard.');
      setTimeout(() => setCopiedAthleteId(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate Strava connect link');
    }
  }

  async function handleSync(days: 30 | 365) {
    if (!teamId) return;
    try {
      setIsSyncing(true);
      setError(null);
      const res = await api.post<{ syncedRiders: number; activitiesUpserted: number }>(
        `/teams/${teamId}/strava/sync`,
        { days },
      );
      setStatusMessage(
        `Synced ${res.activitiesUpserted} activity total(s) (${days}-day window) across ${res.syncedRiders} connected rider(s).`,
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Strava sync failed');
    } finally {
      setIsSyncing(false);
    }
  }

  async function handlePublishBrief() {
    if (!teamId) return;
    try {
      setIsSyncing(true);
      setError(null);
      await api.post(`/teams/${teamId}/strava/weekly-brief`, {});
      setStatusMessage('Published Weekly #Coaches Strava Briefing event to Teams sync pipeline.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish weekly coaches brief');
    } finally {
      setIsSyncing(false);
    }
  }

  async function handleRevoke(athleteId: string, name: string) {
    if (!teamId) return;
    try {
      setError(null);
      await api.delete(`/teams/${teamId}/strava/athletes/${athleteId}`);
      setStatusMessage(`Disconnected Strava and purged stored totals for ${name}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to disconnect rider');
    }
  }

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!teamId) return;
    try {
      setIsSavingConfig(true);
      setError(null);
      const updated = await api.put<PublicStravaOrgConfig>(
        `/teams/${teamId}/strava/config`,
        {
          enabled,
          clientId: clientId.trim() || undefined,
          clientSecret: clientSecret.trim() || undefined,
          webhookVerifyToken: webhookVerifyToken.trim() || undefined,
        },
      );
      setConfig(updated);
      setClientSecret('');
      setWebhookVerifyToken('');
      setStatusMessage('Strava integration configuration saved to Secrets Manager.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save Strava settings');
    } finally {
      setIsSavingConfig(false);
    }
  }

  const watchlistByAthlete = new Map(
    (watchlist?.riders ?? []).map((row) => [row.athleteId, row]),
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-sl-ink">Strava Training &amp; Volume Sync</h1>
          <p className="text-sm text-sl-ink-muted mt-1">
            {teamDisplayName
              ? `Team: ${teamDisplayName} · Fitness/Fatigue/Form & overtraining guardrails (no GPS stored)`
              : 'Fitness/Fatigue/Form & overtraining guardrails (no GPS stored)'}
          </p>
        </div>
        {teamId && (
          <RoleGuard allowedRoles={MANAGER_ROLES} teamId={teamId}>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isSyncing}
                onClick={() => handleSync(30)}
                className="rounded-lg bg-sl-sandstone px-4 py-2 text-sm font-semibold text-sl-on-sandstone hover:bg-sl-sandstone-hover disabled:opacity-50"
              >
                {isSyncing ? 'Syncing...' : 'Sync 30d Now'}
              </button>
              <button
                type="button"
                disabled={isSyncing}
                onClick={() => handleSync(365)}
                className="rounded-lg border border-sl-sandstone/40 bg-sl-sandstone-soft px-4 py-2 text-sm font-semibold text-sl-sandstone hover:bg-sl-sandstone-soft disabled:opacity-50"
              >
                Backfill Season (365d)
              </button>
              <button
                type="button"
                disabled={isSyncing}
                onClick={handlePublishBrief}
                className="rounded-lg border border-sl-border-strong bg-sl-surface px-4 py-2 text-sm font-medium text-sl-ink hover:bg-sl-surface-subtle disabled:opacity-50"
              >
                Send Weekly #Coaches Brief
              </button>
            </div>
          </RoleGuard>
        )}
      </div>

      {teamId && (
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
          <div className="flex gap-2 text-xs">
            <button
              type="button"
              onClick={() => {
                setSeasonStart(`${currentYear}-01-01`);
                setSeasonEnd(`${currentYear}-12-31`);
              }}
              className="rounded-lg border border-sl-border-strong px-3 py-1.5 font-medium text-sl-ink hover:bg-sl-surface-subtle"
            >
              Full Year
            </button>
            <button
              type="button"
              onClick={() => {
                setSeasonStart(`${currentYear}-04-01`);
                setSeasonEnd(`${currentYear}-11-15`);
              }}
              className="rounded-lg border border-sl-border-strong px-3 py-1.5 font-medium text-sl-ink hover:bg-sl-surface-subtle"
            >
              NICA Season (Apr–Nov)
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 p-4 text-sm text-red-800 dark:text-red-200">
          {error}
        </div>
      )}

      {statusMessage && (
        <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 p-4 text-sm text-emerald-900 dark:text-emerald-200">
          {statusMessage}
        </div>
      )}

      {/* Coaches Overtraining & Recovery Watchlist */}
      {watchlist && watchlist.flaggedRiders.length > 0 && (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-amber-900 dark:text-amber-200">
              Coaches Watchlist ({watchlist.flaggedRiders.length} flagged)
            </h2>
            <span className="text-xs text-amber-900 dark:text-amber-200">
              Overtraining risk, consecutive active days, or 14d+ inactivity
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {watchlist.flaggedRiders.map((rider) => (
              <Link
                key={rider.athleteId}
                href={`/athletes/${rider.athleteId}/training?teamId=${encodeURIComponent(teamId)}`}
                className="rounded-lg bg-sl-surface border border-amber-200 dark:border-amber-800 p-3.5 hover:border-amber-400 dark:hover:border-amber-600 transition-colors block"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sl-ink text-sm">
                    {rider.firstName} {rider.lastName}
                  </span>
                  <ReadinessBadge status={rider.status} />
                </div>
                <div className="text-xs text-sl-ink-muted mt-1">
                  CTL {rider.fitnessCtl} · TSB {rider.formTsb} · ACWR {rider.acwr ?? '—'}
                </div>
                {rider.alerts[0] && (
                  <div className="text-xs text-amber-900 dark:text-amber-200 mt-1">{rider.alerts[0].message}</div>
                )}
              </Link>
            ))}
          </div>
        </div>
      )}

      {teamId && summary && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl bg-sl-surface border border-sl-border p-4">
              <div className="text-xs font-medium text-sl-ink-muted">Connected Riders</div>
              <div className="text-2xl font-bold text-sl-ink mt-1">
                {summary.connectedRiders}
              </div>
            </div>
            <div className="rounded-xl bg-sl-surface border border-sl-border p-4">
              <div className="text-xs font-medium text-sl-ink-muted">Team 7-Day Miles</div>
              <div className="text-2xl font-bold text-sl-ink mt-1">
                {summary.totalMiles7d} mi
              </div>
            </div>
            <div className="rounded-xl bg-sl-surface border border-sl-border p-4">
              <div className="text-xs font-medium text-sl-ink-muted">Team 7-Day Climbing</div>
              <div className="text-2xl font-bold text-sl-ink mt-1">
                {summary.totalElevationFeet7d.toLocaleString()} ft
              </div>
            </div>
            <div className="rounded-xl bg-sl-surface border border-sl-border p-4">
              <div className="text-xs font-medium text-sl-ink-muted">Team 30-Day Miles</div>
              <div className="text-2xl font-bold text-sl-ink mt-1">
                {summary.totalMiles30d} mi
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-sl-surface shadow-sm border border-sl-border p-6">
            <h2 className="text-lg font-semibold text-sl-ink mb-4">
              Rider Training Readiness &amp; Consent Links
            </h2>
            {isLoading ? (
              <p className="text-sm text-sl-ink-muted">Loading riders...</p>
            ) : summary.riders.length === 0 ? (
              <p className="text-sm text-sl-ink-muted">No active riders found.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="border-b border-sl-border text-xs uppercase text-sl-ink-muted">
                    <tr>
                      <th className="py-2 pr-4">Rider</th>
                      <th className="py-2 pr-4">Readiness</th>
                      <th className="py-2 pr-4">CTL / TSB / ACWR</th>
                      <th className="py-2 pr-4">7-Day</th>
                      <th className="py-2 pr-4">Season</th>
                      <th className="py-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-sl-border">
                    {summary.riders.map((r) => {
                      const wlRow = watchlistByAthlete.get(r.athleteId);
                      return (
                        <tr key={r.athleteId}>
                          <td className="py-2.5 pr-4">
                            <Link
                              href={`/athletes/${r.athleteId}/training?teamId=${encodeURIComponent(teamId)}`}
                              className="font-medium text-sl-pine hover:underline"
                            >
                              {r.firstName} {r.lastName}
                            </Link>
                            {r.connected && r.stravaConsentBy && (
                              <div className="text-[11px] text-sl-ink-muted">
                                Consent: {r.stravaConsentBy}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 pr-4">
                            {r.connected && wlRow ? (
                              <ReadinessBadge status={wlRow.status} />
                            ) : (
                              <span className="inline-flex items-center rounded-full bg-sl-surface-subtle px-2.5 py-0.5 text-xs text-sl-ink-muted">
                                Not Connected
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 pr-4 text-xs text-sl-ink font-mono">
                            {wlRow && r.connected
                              ? `${wlRow.fitnessCtl} / ${wlRow.formTsb > 0 ? '+' : ''}${wlRow.formTsb} / ${wlRow.acwr ?? '—'}`
                              : '—'}
                          </td>
                          <td className="py-2.5 pr-4 text-sl-ink">
                            {r.miles7d} mi · {r.elevationFeet7d.toLocaleString()} ft
                          </td>
                          <td className="py-2.5 pr-4 text-sl-ink">
                            {wlRow
                              ? `${wlRow.seasonMiles} mi · ${wlRow.seasonElevationFeet.toLocaleString()} ft`
                              : `${r.miles30d} mi`}
                          </td>
                          <td className="py-2.5 flex flex-wrap gap-2">
                            <Link
                              href={`/athletes/${r.athleteId}/training?teamId=${encodeURIComponent(teamId)}`}
                              className="rounded border border-sl-pine/30 bg-sl-pine-soft px-2.5 py-1 text-xs font-medium text-sl-ink hover:bg-sl-pine-soft"
                            >
                              Dashboard
                            </Link>
                            <RoleGuard allowedRoles={MANAGER_ROLES} teamId={teamId}>
                              <button
                                type="button"
                                onClick={() => handleCopyConnectLink(r.athleteId)}
                                className="rounded border border-sl-border-strong px-2.5 py-1 text-xs font-medium text-sl-ink hover:bg-sl-surface-subtle"
                              >
                                {copiedAthleteId === r.athleteId
                                  ? 'Copied Link!'
                                  : 'Copy Connect Link'}
                              </button>
                            </RoleGuard>
                            {r.connected && (
                              <RoleGuard allowedRoles={ADMIN_ROLES} teamId={teamId}>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleRevoke(r.athleteId, `${r.firstName} ${r.lastName}`)
                                  }
                                  className="rounded border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 px-2.5 py-1 text-xs font-medium text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-950/70"
                                >
                                  Disconnect
                                </button>
                              </RoleGuard>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <RoleGuard allowedRoles={ORG_ADMIN_ROLES} teamId={teamId}>
            <form
              onSubmit={handleSaveConfig}
              className="rounded-xl bg-sl-surface shadow-sm border border-sl-border p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-sl-ink">Strava API Settings</h2>
                  <p className="text-xs text-sl-ink-muted">
                    Stored encrypted per organization in AWS Secrets Manager (OrgAdmin only).
                  </p>
                </div>
                <label className="flex items-center gap-2 text-sm font-medium text-sl-ink">
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => setEnabled(e.target.checked)}
                    className="rounded border-sl-border-strong"
                  />
                  Enable Strava Sync
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-medium text-sl-ink mb-1">
                    Strava Client ID
                  </label>
                  <input
                    type="text"
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    placeholder="123456"
                    className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-sl-ink mb-1">
                    Client Secret {config?.hasClientSecret ? '(saved)' : ''}
                  </label>
                  <input
                    type="password"
                    value={clientSecret}
                    onChange={(e) => setClientSecret(e.target.value)}
                    placeholder={config?.hasClientSecret ? '••••••••••••' : 'Paste secret'}
                    className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-sl-ink mb-1">
                    Webhook Verify Token {config?.hasWebhookVerifyToken ? '(saved)' : ''}
                  </label>
                  <input
                    type="password"
                    value={webhookVerifyToken}
                    onChange={(e) => setWebhookVerifyToken(e.target.value)}
                    placeholder={config?.hasWebhookVerifyToken ? '••••••••' : 'Optional token'}
                    className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isSavingConfig}
                className="rounded-lg bg-sl-pine px-4 py-2 text-sm font-semibold text-sl-on-pine hover:bg-sl-pine-hover disabled:opacity-50"
              >
                {isSavingConfig ? 'Saving...' : 'Save Strava Settings'}
              </button>
            </form>
          </RoleGuard>
        </>
      )}
    </div>
  );
}

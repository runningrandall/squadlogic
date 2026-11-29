'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useNav } from '@/lib/nav-context';
import { RoleGuard } from '@/components/role-guard';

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

export default function StravaSyncPage() {
  const { user } = useAuth();
  const { selectedTeam, teams } = useNav();
  const activeTeam = selectedTeam ?? teams[0] ?? null;

  const [config, setConfig] = useState<PublicStravaOrgConfig | null>(null);
  const [summary, setSummary] = useState<TeamStravaSummary | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [copiedAthleteId, setCopiedAthleteId] = useState<string | null>(null);

  // Admin config form
  const [enabled, setEnabled] = useState(true);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [webhookVerifyToken, setWebhookVerifyToken] = useState('');

  const loadData = useCallback(async () => {
    if (!activeTeam) return;
    try {
      setIsLoading(true);
      setError(null);
      const [cfg, sum] = await Promise.all([
        api.get<PublicStravaOrgConfig>(`/teams/${activeTeam.teamId}/strava/config`),
        api.get<TeamStravaSummary>(`/teams/${activeTeam.teamId}/strava/summary`),
      ]);
      setConfig(cfg);
      setSummary(sum);
      setEnabled(cfg.enabled);
      setClientId(cfg.clientId ?? '');
      setClientSecret('');
      setWebhookVerifyToken('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Strava sync data');
    } finally {
      setIsLoading(false);
    }
  }, [activeTeam]);

  useEffect(() => {
    if (user && activeTeam) {
      loadData();
    }
  }, [user, activeTeam, loadData]);

  async function handleCopyConnectLink(athleteId: string) {
    if (!activeTeam) return;
    try {
      setError(null);
      const baseUrl = typeof window !== 'undefined' ? window.location.origin : undefined;
      const res = await api.post<{ connectUrl: string }>(
        `/teams/${activeTeam.teamId}/strava/connect-link`,
        { athleteId, baseUrl },
      );
      await navigator.clipboard?.writeText(res.connectUrl);
      setCopiedAthleteId(athleteId);
      setStatusMessage('Signed 7-day guardian consent link copied to clipboard.');
      setTimeout(() => setCopiedAthleteId(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not generate Strava connect link');
    }
  }

  async function handleSyncNow() {
    if (!activeTeam) return;
    try {
      setIsSyncing(true);
      setError(null);
      const res = await api.post<{ syncedRiders: number; activitiesUpserted: number }>(
        `/teams/${activeTeam.teamId}/strava/sync`,
        {},
      );
      setStatusMessage(
        `Synced ${res.activitiesUpserted} activity total(s) across ${res.syncedRiders} connected rider(s).`,
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Strava sync failed');
    } finally {
      setIsSyncing(false);
    }
  }

  async function handlePublishBrief() {
    if (!activeTeam) return;
    try {
      setIsSyncing(true);
      setError(null);
      await api.post(`/teams/${activeTeam.teamId}/strava/weekly-brief`, {});
      setStatusMessage('Published Weekly #Coaches Strava Briefing event to Teams sync pipeline.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish weekly coaches brief');
    } finally {
      setIsSyncing(false);
    }
  }

  async function handleRevoke(athleteId: string, name: string) {
    if (!activeTeam) return;
    try {
      setError(null);
      await api.delete(`/teams/${activeTeam.teamId}/strava/athletes/${athleteId}`);
      setStatusMessage(`Disconnected Strava and purged stored totals for ${name}.`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to disconnect rider');
    }
  }

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTeam) return;
    try {
      setIsSavingConfig(true);
      setError(null);
      const updated = await api.put<PublicStravaOrgConfig>(
        `/teams/${activeTeam.teamId}/strava/config`,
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Optional Strava Volume Sync</h1>
          <p className="text-sm text-gray-500 mt-1">
            {activeTeam
              ? `Team: ${activeTeam.name} · Privacy-safe aggregate miles & climbing (no GPS stored)`
              : 'Select a team in the sidebar to view rider Strava volume.'}
          </p>
        </div>
        {activeTeam && (
          <RoleGuard allowedRoles={MANAGER_ROLES}>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isSyncing}
                onClick={handleSyncNow}
                className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
              >
                {isSyncing ? 'Syncing...' : 'Sync Strava Now'}
              </button>
              <button
                type="button"
                disabled={isSyncing}
                onClick={handlePublishBrief}
                className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
              >
                Send Weekly #Coaches Brief
              </button>
            </div>
          </RoleGuard>
        )}
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 border border-red-200 p-4 text-sm text-red-700">
          {error}
        </div>
      )}

      {statusMessage && (
        <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-4 text-sm text-emerald-800">
          {statusMessage}
        </div>
      )}

      {activeTeam && summary && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl bg-white border border-gray-200 p-4">
              <div className="text-xs font-medium text-gray-500">Connected Riders</div>
              <div className="text-2xl font-bold text-gray-900 mt-1">
                {summary.connectedRiders}
              </div>
            </div>
            <div className="rounded-xl bg-white border border-gray-200 p-4">
              <div className="text-xs font-medium text-gray-500">Team 7-Day Miles</div>
              <div className="text-2xl font-bold text-gray-900 mt-1">
                {summary.totalMiles7d} mi
              </div>
            </div>
            <div className="rounded-xl bg-white border border-gray-200 p-4">
              <div className="text-xs font-medium text-gray-500">Team 7-Day Climbing</div>
              <div className="text-2xl font-bold text-gray-900 mt-1">
                {summary.totalElevationFeet7d.toLocaleString()} ft
              </div>
            </div>
            <div className="rounded-xl bg-white border border-gray-200 p-4">
              <div className="text-xs font-medium text-gray-500">Team 30-Day Miles</div>
              <div className="text-2xl font-bold text-gray-900 mt-1">
                {summary.totalMiles30d} mi
              </div>
            </div>
          </div>

          <div className="rounded-xl bg-white shadow-sm border border-gray-200 p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">
              Rider Training Volume &amp; Consent Links
            </h2>
            {isLoading ? (
              <p className="text-sm text-gray-500">Loading riders...</p>
            ) : summary.riders.length === 0 ? (
              <p className="text-sm text-gray-500">No active riders found.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="border-b border-gray-200 text-xs uppercase text-gray-500">
                    <tr>
                      <th className="py-2 pr-4">Rider</th>
                      <th className="py-2 pr-4">Status / Consent</th>
                      <th className="py-2 pr-4">7-Day</th>
                      <th className="py-2 pr-4">30-Day</th>
                      <th className="py-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {summary.riders.map((r) => (
                      <tr key={r.athleteId}>
                        <td className="py-2.5 pr-4 font-medium text-gray-900">
                          {r.firstName} {r.lastName}
                        </td>
                        <td className="py-2.5 pr-4">
                          {r.connected ? (
                            <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                              Connected {r.stravaConsentBy ? `(${r.stravaConsentBy})` : ''}
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-full bg-gray-100 px-2.5 py-0.5 text-xs text-gray-600">
                              Not Connected
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 pr-4 text-gray-700">
                          {r.miles7d} mi · {r.elevationFeet7d.toLocaleString()} ft ({r.rides7d})
                        </td>
                        <td className="py-2.5 pr-4 text-gray-700">
                          {r.miles30d} mi · {r.elevationFeet30d.toLocaleString()} ft ({r.rides30d})
                        </td>
                        <td className="py-2.5 flex flex-wrap gap-2">
                          <RoleGuard allowedRoles={MANAGER_ROLES}>
                            <button
                              type="button"
                              onClick={() => handleCopyConnectLink(r.athleteId)}
                              className="rounded border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50"
                            >
                              {copiedAthleteId === r.athleteId
                                ? 'Copied Link!'
                                : 'Copy Connect Link'}
                            </button>
                          </RoleGuard>
                          {r.connected && (
                            <RoleGuard allowedRoles={ADMIN_ROLES}>
                              <button
                                type="button"
                                onClick={() =>
                                  handleRevoke(r.athleteId, `${r.firstName} ${r.lastName}`)
                                }
                                className="rounded border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-100"
                              >
                                Disconnect
                              </button>
                            </RoleGuard>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <RoleGuard allowedRoles={ADMIN_ROLES}>
            <form
              onSubmit={handleSaveConfig}
              className="rounded-xl bg-white shadow-sm border border-gray-200 p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-gray-900">Strava API Settings</h2>
                  <p className="text-xs text-gray-500">
                    Stored encrypted per organization in AWS Secrets Manager.
                  </p>
                </div>
                <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => setEnabled(e.target.checked)}
                    className="rounded border-gray-300"
                  />
                  Enable Strava Sync
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Strava Client ID
                  </label>
                  <input
                    type="text"
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    placeholder="123456"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Client Secret {config?.hasClientSecret ? '(saved)' : ''}
                  </label>
                  <input
                    type="password"
                    value={clientSecret}
                    onChange={(e) => setClientSecret(e.target.value)}
                    placeholder={config?.hasClientSecret ? '••••••••••••' : 'Paste secret'}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Webhook Verify Token {config?.hasWebhookVerifyToken ? '(saved)' : ''}
                  </label>
                  <input
                    type="password"
                    value={webhookVerifyToken}
                    onChange={(e) => setWebhookVerifyToken(e.target.value)}
                    placeholder={config?.hasWebhookVerifyToken ? '••••••••' : 'Optional token'}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={isSavingConfig}
                className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800 disabled:opacity-50"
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

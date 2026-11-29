'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useNav } from '@/lib/nav-context';
import { RoleGuard } from '@/components/role-guard';

type WebhookChannel = 'announcements' | 'practices' | 'races' | 'coaches';
type InviteMode = 'guardians_and_riders' | 'guardians_only' | 'riders_only';

interface PublicTeamsSyncConfig {
  enabled: boolean;
  tenantId?: string;
  clientId?: string;
  teamId?: string;
  inviteMode: InviteMode;
  hasClientSecret: boolean;
  webhooks: {
    announcements?: string;
    practices?: string;
    races?: string;
    coaches?: string;
  };
}

interface TeamsSyncLog {
  syncId: string;
  action: 'webhook_post' | 'roster_sync' | 'offboarding' | 'channel_sync';
  status: 'success' | 'warning' | 'error';
  summary: string;
  createdAt: string;
}

interface RosterSyncReport {
  dryRun: boolean;
  guestsInvited: number;
  teamMembersAdded: number;
  channelMembersAdded: number;
  skippedGroups: { groupId: string; groupName: string; reason: string }[];
  warnings: string[];
}

interface OffboardReport {
  dryRun: boolean;
  candidateCount: number;
  removedCount: number;
  athletes: { athleteId: string; name: string; teamsGuestUserId: string }[];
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

const OFFBOARD_ROLES: ('SuperAdmin' | 'OrgAdmin')[] = ['SuperAdmin', 'OrgAdmin'];

export default function CommunicationsPage() {
  const { user } = useAuth();
  const { selectedTeam, teams } = useNav();
  const activeTeam = selectedTeam ?? teams[0] ?? null;

  const [config, setConfig] = useState<PublicTeamsSyncConfig | null>(null);
  const [logs, setLogs] = useState<TeamsSyncLog[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Quick Post form state
  const [channel, setChannel] = useState<WebhookChannel>('announcements');
  const [postTitle, setPostTitle] = useState('');
  const [postBody, setPostBody] = useState('');
  const [isPosting, setIsPosting] = useState(false);

  // Sync & Offboard state
  const [syncReport, setSyncReport] = useState<RosterSyncReport | null>(null);
  const [offboardReport, setOffboardReport] = useState<OffboardReport | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  // Config form state
  const [enabled, setEnabled] = useState(true);
  const [tenantId, setTenantId] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [teamsTeamId, setTeamsTeamId] = useState('');
  const [inviteMode, setInviteMode] = useState<InviteMode>('guardians_and_riders');
  const [whAnnouncements, setWhAnnouncements] = useState('');
  const [whPractices, setWhPractices] = useState('');
  const [whRaces, setWhRaces] = useState('');
  const [whCoaches, setWhCoaches] = useState('');
  const [isSavingConfig, setIsSavingConfig] = useState(false);

  const loadData = useCallback(async () => {
    if (!activeTeam) return;
    try {
      setIsLoading(true);
      setError(null);
      const [cfg, logRes] = await Promise.all([
        api.get<PublicTeamsSyncConfig>(`/teams/${activeTeam.teamId}/teams-sync/config`),
        api.get<{ items: TeamsSyncLog[] }>(`/teams/${activeTeam.teamId}/teams-sync/logs?limit=25`),
      ]);
      setConfig(cfg);
      setLogs(logRes.items);
      setEnabled(cfg.enabled);
      setTenantId(cfg.tenantId ?? '');
      setClientId(cfg.clientId ?? '');
      setClientSecret('');
      setTeamsTeamId(cfg.teamId ?? '');
      setInviteMode(cfg.inviteMode);
      setWhAnnouncements(cfg.webhooks.announcements ?? '');
      setWhPractices(cfg.webhooks.practices ?? '');
      setWhRaces(cfg.webhooks.races ?? '');
      setWhCoaches(cfg.webhooks.coaches ?? '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Teams sync settings');
    } finally {
      setIsLoading(false);
    }
  }, [activeTeam]);

  useEffect(() => {
    if (user && activeTeam) {
      loadData();
    }
  }, [user, activeTeam, loadData]);

  async function handlePostAnnouncement(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTeam || !postTitle.trim() || !postBody.trim()) return;
    try {
      setIsPosting(true);
      setError(null);
      setStatusMessage(null);
      await api.post(`/teams/${activeTeam.teamId}/teams-sync/announce`, {
        channel,
        title: postTitle.trim(),
        body: postBody.trim(),
        facts: [],
      });
      setPostTitle('');
      setPostBody('');
      setStatusMessage(`Posted Adaptive Card to #${channel}`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post to Teams');
    } finally {
      setIsPosting(false);
    }
  }

  async function handleRosterSync(dryRun: boolean) {
    if (!activeTeam) return;
    try {
      setIsSyncing(true);
      setError(null);
      setStatusMessage(null);
      const report = await api.post<RosterSyncReport>(
        `/teams/${activeTeam.teamId}/teams-sync/sync-roster`,
        { dryRun },
      );
      setSyncReport(report);
      setStatusMessage(
        dryRun
          ? 'Dry-run preview complete (no Teams changes applied).'
          : 'Live Microsoft Teams roster sync completed.',
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Roster sync failed');
    } finally {
      setIsSyncing(false);
    }
  }

  async function handleOffboard(dryRun: boolean) {
    if (!activeTeam) return;
    try {
      setIsSyncing(true);
      setError(null);
      setStatusMessage(null);
      const report = await api.post<OffboardReport>(
        `/teams/${activeTeam.teamId}/teams-sync/offboard`,
        { dryRun },
      );
      setOffboardReport(report);
      setStatusMessage(
        dryRun
          ? `Offboard preview found ${report.candidateCount} inactive guest(s).`
          : `Removed ${report.removedCount} inactive guest(s) from Microsoft Teams.`,
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Guest offboarding failed');
    } finally {
      setIsSyncing(false);
    }
  }

  async function handleSaveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTeam) return;
    try {
      setIsSavingConfig(true);
      setError(null);
      setStatusMessage(null);
      const updated = await api.put<PublicTeamsSyncConfig>(
        `/teams/${activeTeam.teamId}/teams-sync/config`,
        {
          enabled,
          tenantId: tenantId.trim() || undefined,
          clientId: clientId.trim() || undefined,
          clientSecret: clientSecret.trim() || undefined,
          teamId: teamsTeamId.trim() || undefined,
          inviteMode,
          webhooks: {
            announcements: whAnnouncements.trim(),
            practices: whPractices.trim(),
            races: whRaces.trim(),
            coaches: whCoaches.trim(),
          },
        },
      );
      setConfig(updated);
      setClientSecret('');
      setStatusMessage('Microsoft Teams configuration saved to Secrets Manager.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save configuration');
    } finally {
      setIsSavingConfig(false);
    }
  }

  const graphConfigured = Boolean(
    config?.enabled && config.tenantId && config.clientId && config.hasClientSecret && config.teamId,
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Microsoft Teams Communications Hub</h1>
          <p className="text-sm text-gray-500 mt-1">
            {activeTeam
              ? `Team: ${activeTeam.name} · Adaptive Card webhooks & guest roster sync`
              : 'Select a team in the sidebar to manage Microsoft Teams sync.'}
          </p>
        </div>
        {config && (
          <div className="flex items-center gap-2">
            <span
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                config.enabled
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-gray-200 text-gray-700'
              }`}
            >
              {config.enabled ? 'Teams Sync Enabled' : 'Teams Sync Disabled'}
            </span>
            <span
              className={`rounded-full px-3 py-1 text-xs font-semibold ${
                graphConfigured
                  ? 'bg-blue-100 text-blue-800'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {graphConfigured ? 'Graph API Ready' : 'Webhooks Only'}
            </span>
          </div>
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

      {!activeTeam ? (
        <div className="rounded-xl bg-white shadow-sm border border-gray-200 p-6 text-sm text-gray-500">
          Choose a team in the sidebar to configure Microsoft Teams channels and send announcements.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Quick Post Adaptive Card */}
            <RoleGuard allowedRoles={MANAGER_ROLES}>
              <form
                onSubmit={handlePostAnnouncement}
                className="rounded-xl bg-white shadow-sm border border-gray-200 p-6 space-y-4"
              >
                <div>
                  <h2 className="text-lg font-semibold text-gray-900">Quick Post to Teams</h2>
                  <p className="text-xs text-gray-500">
                    Sends a formatted Adaptive Card to the selected Teams channel webhook.
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Channel</label>
                  <select
                    value={channel}
                    onChange={(e) => setChannel(e.target.value as WebhookChannel)}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  >
                    <option value="announcements">#Announcements</option>
                    <option value="practices">#Practices</option>
                    <option value="races">#Races</option>
                    <option value="coaches">#Coaches</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Title</label>
                  <input
                    type="text"
                    required
                    value={postTitle}
                    onChange={(e) => setPostTitle(e.target.value)}
                    placeholder="Tuesday Practice — Eagle Mountain Trailhead"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Message</label>
                  <textarea
                    required
                    rows={4}
                    value={postBody}
                    onChange={(e) => setPostBody(e.target.value)}
                    placeholder="Meet at 5:30 PM sharp. Bring 2 bottles and a tube!"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isPosting}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {isPosting ? 'Posting...' : `Post to #${channel}`}
                </button>
              </form>
            </RoleGuard>

            {/* Roster & Ride-Group Sync Panel */}
            <RoleGuard allowedRoles={MANAGER_ROLES}>
              <div className="rounded-xl bg-white shadow-sm border border-gray-200 p-6 space-y-4">
                <div>
                  <h2 className="text-lg font-semibold text-gray-900">
                    Roster &amp; Ride-Group Channel Sync
                  </h2>
                  <p className="text-xs text-gray-500">
                    Invites active riders/guardians as Microsoft Teams guests and syncs ride-group
                    channels (enforces Two-Adult Rule: ≥2 leaders required per group).
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={isSyncing}
                    onClick={() => handleRosterSync(true)}
                    className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                  >
                    Preview Dry Run
                  </button>
                  <button
                    type="button"
                    disabled={isSyncing}
                    onClick={() => handleRosterSync(false)}
                    className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    Run Live Sync
                  </button>
                </div>

                <RoleGuard allowedRoles={OFFBOARD_ROLES}>
                  <div className="pt-2 border-t border-gray-100 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={isSyncing}
                      onClick={() => handleOffboard(true)}
                      className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                    >
                      Preview Guest Offboard
                    </button>
                    <button
                      type="button"
                      disabled={isSyncing}
                      onClick={() => handleOffboard(false)}
                      className="rounded-lg bg-red-600 px-3 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                    >
                      Offboard Inactive Guests
                    </button>
                  </div>
                </RoleGuard>

                {syncReport && (
                  <div className="rounded-lg bg-gray-50 border border-gray-200 p-4 text-sm space-y-2">
                    <div className="font-semibold text-gray-900">
                      Sync Report {syncReport.dryRun ? '(Dry Run)' : '(Live)'}
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div className="rounded bg-white p-2 border border-gray-200">
                        <div className="text-gray-500">Guests Invited</div>
                        <div className="text-lg font-bold">{syncReport.guestsInvited}</div>
                      </div>
                      <div className="rounded bg-white p-2 border border-gray-200">
                        <div className="text-gray-500">Team Members</div>
                        <div className="text-lg font-bold">{syncReport.teamMembersAdded}</div>
                      </div>
                      <div className="rounded bg-white p-2 border border-gray-200">
                        <div className="text-gray-500">Channel Adds</div>
                        <div className="text-lg font-bold">{syncReport.channelMembersAdded}</div>
                      </div>
                    </div>
                    {syncReport.warnings.length > 0 && (
                      <ul className="list-disc pl-5 text-xs text-amber-800 space-y-1">
                        {syncReport.warnings.map((w, idx) => (
                          <li key={idx}>{w}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {offboardReport && (
                  <div className="rounded-lg bg-amber-50 border border-amber-200 p-4 text-sm space-y-1">
                    <div className="font-semibold text-amber-900">
                      Offboarding {offboardReport.dryRun ? 'Preview' : 'Complete'}:{' '}
                      {offboardReport.removedCount}/{offboardReport.candidateCount} removed
                    </div>
                    {offboardReport.athletes.length > 0 && (
                      <ul className="list-disc pl-5 text-xs text-amber-900">
                        {offboardReport.athletes.map((a) => (
                          <li key={a.athleteId}>{a.name}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            </RoleGuard>
          </div>

          {/* Admin Configuration Panel */}
          <RoleGuard allowedRoles={ADMIN_ROLES}>
            <form
              onSubmit={handleSaveConfig}
              className="rounded-xl bg-white shadow-sm border border-gray-200 p-6 space-y-4"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-gray-900">
                    Microsoft Teams Integration Settings
                  </h2>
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
                  Enable Integration
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Entra Tenant ID
                  </label>
                  <input
                    type="text"
                    value={tenantId}
                    onChange={(e) => setTenantId(e.target.value)}
                    placeholder="00000000-0000-0000-0000-000000000000"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    App Registration Client ID
                  </label>
                  <input
                    type="text"
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    placeholder="Application (client) ID"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Client Secret {config?.hasClientSecret ? '(saved — leave blank to keep)' : ''}
                  </label>
                  <input
                    type="password"
                    value={clientSecret}
                    onChange={(e) => setClientSecret(e.target.value)}
                    placeholder={config?.hasClientSecret ? '••••••••••••' : 'Paste secret value'}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Microsoft Teams Team ID
                  </label>
                  <input
                    type="text"
                    value={teamsTeamId}
                    onChange={(e) => setTeamsTeamId(e.target.value)}
                    placeholder="Teams Group/Team GUID"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Guest Invite Mode
                  </label>
                  <select
                    value={inviteMode}
                    onChange={(e) => setInviteMode(e.target.value as InviteMode)}
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  >
                    <option value="guardians_and_riders">Guardians &amp; Riders</option>
                    <option value="guardians_only">Guardians Only</option>
                    <option value="riders_only">Riders Only</option>
                  </select>
                </div>
              </div>

              <div className="pt-2 border-t border-gray-100">
                <h3 className="text-sm font-semibold text-gray-800 mb-3">
                  Workflow / Incoming Webhook URLs
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">
                      #Announcements Webhook
                    </label>
                    <input
                      type="url"
                      value={whAnnouncements}
                      onChange={(e) => setWhAnnouncements(e.target.value)}
                      placeholder="https://prod-..."
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">
                      #Practices Webhook
                    </label>
                    <input
                      type="url"
                      value={whPractices}
                      onChange={(e) => setWhPractices(e.target.value)}
                      placeholder="https://prod-..."
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">
                      #Races Webhook
                    </label>
                    <input
                      type="url"
                      value={whRaces}
                      onChange={(e) => setWhRaces(e.target.value)}
                      placeholder="https://prod-..."
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">
                      #Coaches Webhook
                    </label>
                    <input
                      type="url"
                      value={whCoaches}
                      onChange={(e) => setWhCoaches(e.target.value)}
                      placeholder="https://prod-..."
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSavingConfig}
                className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800 disabled:opacity-50"
              >
                {isSavingConfig ? 'Saving...' : 'Save Teams Configuration'}
              </button>
            </form>
          </RoleGuard>

          {/* Recent Activity Logs */}
          <div className="rounded-xl bg-white shadow-sm border border-gray-200 p-6">
            <h2 className="text-lg font-semibold text-gray-900 mb-4">Recent Sync Activity</h2>
            {isLoading ? (
              <p className="text-sm text-gray-500">Loading activity logs...</p>
            ) : logs.length === 0 ? (
              <p className="text-sm text-gray-500">No Teams sync events recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="border-b border-gray-200 text-xs uppercase text-gray-500">
                    <tr>
                      <th className="py-2 pr-4">Action</th>
                      <th className="py-2 pr-4">Status</th>
                      <th className="py-2 pr-4">Summary</th>
                      <th className="py-2">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {logs.map((entry) => (
                      <tr key={entry.syncId}>
                        <td className="py-2 pr-4 font-mono text-xs text-gray-700">
                          {entry.action}
                        </td>
                        <td className="py-2 pr-4">
                          <span
                            className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                              entry.status === 'success'
                                ? 'bg-emerald-100 text-emerald-800'
                                : entry.status === 'warning'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-red-100 text-red-800'
                            }`}
                          >
                            {entry.status}
                          </span>
                        </td>
                        <td className="py-2 pr-4 text-gray-800">{entry.summary}</td>
                        <td className="py-2 text-xs text-gray-500">
                          {new Date(entry.createdAt).toLocaleString()}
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
    </div>
  );
}

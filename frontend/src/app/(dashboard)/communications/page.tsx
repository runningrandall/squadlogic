'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useNav } from '@/lib/nav-context';
import { RoleGuard } from '@/components/role-guard';

export type IntegrationChannel = 'announcements' | 'practices' | 'races' | 'coaches';
export type InviteMode = 'guardians_and_riders' | 'guardians_only' | 'riders_only';
export type SesAudienceMode = 'guardians_and_riders' | 'guardians_only' | 'coaches_only';
export type IntegrationProvider = 'ms_teams' | 'slack' | 'ses_email';
type HubTab = 'composer' | 'ms_teams' | 'slack' | 'ses_email';

export interface RedactedWebhookChannel {
  configured: boolean;
  maskedUrl?: string;
}

export interface RedactedWebhooks {
  announcements: RedactedWebhookChannel;
  practices: RedactedWebhookChannel;
  races: RedactedWebhookChannel;
  coaches: RedactedWebhookChannel;
}

export interface PublicTeamIntegrationsConfig {
  teamId: string;
  msTeams: {
    enabled: boolean;
    tenantId?: string;
    clientId?: string;
    teamId?: string;
    inviteMode: InviteMode;
    clientSecretConfigured: boolean;
    hasClientSecret: boolean;
    configured: boolean;
    inheritedFromOrg: boolean;
    webhooks: RedactedWebhooks;
  };
  slack: {
    enabled: boolean;
    botTokenConfigured: boolean;
    defaultChannelId?: string;
    configured: boolean;
    webhooks: RedactedWebhooks;
  };
  sesEmail: {
    enabled: boolean;
    senderEmail?: string;
    senderName?: string;
    replyToEmail?: string;
    audienceMode: SesAudienceMode;
    configured: boolean;
  };
}

interface TeamsSyncLog {
  syncId: string;
  action: 'webhook_post' | 'roster_sync' | 'offboarding' | 'channel_sync';
  status: 'success' | 'warning' | 'error';
  summary: string;
  createdAt: string;
}

interface ChannelDeliveryResult {
  provider: IntegrationProvider;
  status: 'delivered' | 'skipped' | 'failed';
  message: string;
  recipientCount?: number;
  batchCount?: number;
}

interface DispatchAnnouncementReport {
  channel: IntegrationChannel;
  title: string;
  urgentEmailRequested: boolean;
  deliveredCount: number;
  results: ChannelDeliveryResult[];
}

interface TestIntegrationResult {
  provider: IntegrationProvider;
  delivered: boolean;
  message: string;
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

interface SlackSyncResult {
  dryRun: boolean;
  groupCount?: number;
  groupName?: string;
  blockedByTwoAdultRule?: boolean;
  invitedCount?: number;
  eligibleCount?: number;
  results?: {
    groupId: string;
    groupName: string;
    blockedByTwoAdultRule: boolean;
    eligibleCount: number;
    invitedCount: number;
    warnings: string[];
  }[];
  warnings: string[];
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

const PROVIDER_LABELS: Record<IntegrationProvider, string> = {
  ms_teams: 'Microsoft Teams',
  slack: 'Slack',
  ses_email: 'AWS SES Urgent Email',
};

const AUDIENCE_LABELS: Record<SesAudienceMode, string> = {
  guardians_and_riders: 'Guardians & Riders',
  guardians_only: 'Guardians Only',
  coaches_only: 'Coaches Only',
};

export default function CommunicationsPage() {
  const { user } = useAuth();
  const { selectedTeam, teams, selectTeam } = useNav();
  const activeTeam = selectedTeam ?? teams[0] ?? null;

  const [activeTab, setActiveTab] = useState<HubTab>('composer');
  const [config, setConfig] = useState<PublicTeamIntegrationsConfig | null>(null);
  const [logs, setLogs] = useState<TeamsSyncLog[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Quick Announcement / Weather Alert Composer state
  const [channel, setChannel] = useState<IntegrationChannel>('announcements');
  const [postTitle, setPostTitle] = useState('');
  const [postBody, setPostBody] = useState('');
  const [urgentEmail, setUrgentEmail] = useState(false);
  const [isPosting, setIsPosting] = useState(false);
  const [deliveryReport, setDeliveryReport] = useState<DispatchAnnouncementReport | null>(null);

  // Sync & Offboard state
  const [syncReport, setSyncReport] = useState<RosterSyncReport | null>(null);
  const [offboardReport, setOffboardReport] = useState<OffboardReport | null>(null);
  const [slackSyncReport, setSlackSyncReport] = useState<SlackSyncResult | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);

  // Microsoft Teams form state
  const [teamsEnabled, setTeamsEnabled] = useState(false);
  const [tenantId, setTenantId] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [teamsTeamId, setTeamsTeamId] = useState('');
  const [inviteMode, setInviteMode] = useState<InviteMode>('guardians_and_riders');
  const [teamsWhAnnouncements, setTeamsWhAnnouncements] = useState('');
  const [teamsWhPractices, setTeamsWhPractices] = useState('');
  const [teamsWhRaces, setTeamsWhRaces] = useState('');
  const [teamsWhCoaches, setTeamsWhCoaches] = useState('');
  const [teamsTestChannel, setTeamsTestChannel] = useState<IntegrationChannel>('announcements');
  const [isSavingTeams, setIsSavingTeams] = useState(false);

  // Slack form state
  const [slackEnabled, setSlackEnabled] = useState(false);
  const [slackBotToken, setSlackBotToken] = useState('');
  const [slackDefaultChannelId, setSlackDefaultChannelId] = useState('');
  const [slackWhAnnouncements, setSlackWhAnnouncements] = useState('');
  const [slackWhPractices, setSlackWhPractices] = useState('');
  const [slackWhRaces, setSlackWhRaces] = useState('');
  const [slackWhCoaches, setSlackWhCoaches] = useState('');
  const [slackTestChannel, setSlackTestChannel] = useState<IntegrationChannel>('announcements');
  const [isSavingSlack, setIsSavingSlack] = useState(false);

  // AWS SES Urgent Email form state
  const [sesEnabled, setSesEnabled] = useState(false);
  const [sesSenderEmail, setSesSenderEmail] = useState('');
  const [sesSenderName, setSesSenderName] = useState('');
  const [sesReplyToEmail, setSesReplyToEmail] = useState('');
  const [sesAudienceMode, setSesAudienceMode] = useState<SesAudienceMode>('guardians_and_riders');
  const [sesTestRecipient, setSesTestRecipient] = useState('');
  const [isSavingSes, setIsSavingSes] = useState(false);

  // Test button loading state
  const [testingProvider, setTestingProvider] = useState<IntegrationProvider | null>(null);

  const hydrateFromConfig = useCallback((cfg: PublicTeamIntegrationsConfig) => {
    setConfig(cfg);

    setTeamsEnabled(cfg.msTeams.enabled);
    setTenantId(cfg.msTeams.tenantId ?? '');
    setClientId(cfg.msTeams.clientId ?? '');
    setClientSecret('');
    setTeamsTeamId(cfg.msTeams.teamId ?? '');
    setInviteMode(cfg.msTeams.inviteMode);
    setTeamsWhAnnouncements('');
    setTeamsWhPractices('');
    setTeamsWhRaces('');
    setTeamsWhCoaches('');

    setSlackEnabled(cfg.slack.enabled);
    setSlackBotToken('');
    setSlackDefaultChannelId(cfg.slack.defaultChannelId ?? '');
    setSlackWhAnnouncements('');
    setSlackWhPractices('');
    setSlackWhRaces('');
    setSlackWhCoaches('');

    setSesEnabled(cfg.sesEmail.enabled);
    setSesSenderEmail(cfg.sesEmail.senderEmail ?? '');
    setSesSenderName(cfg.sesEmail.senderName ?? '');
    setSesReplyToEmail(cfg.sesEmail.replyToEmail ?? '');
    setSesAudienceMode(cfg.sesEmail.audienceMode);
  }, []);

  const loadData = useCallback(async () => {
    if (!activeTeam) return;
    try {
      setIsLoading(true);
      setError(null);
      const [cfg, logRes] = await Promise.all([
        api.get<PublicTeamIntegrationsConfig>(`/teams/${activeTeam.teamId}/integrations`),
        api.get<{ items: TeamsSyncLog[] }>(`/teams/${activeTeam.teamId}/teams-sync/logs?limit=25`),
      ]);
      hydrateFromConfig(cfg);
      setLogs(logRes.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load team integrations settings');
    } finally {
      setIsLoading(false);
    }
  }, [activeTeam, hydrateFromConfig]);

  useEffect(() => {
    if (user && activeTeam) {
      loadData();
    }
  }, [user, activeTeam, loadData]);

  async function handleDispatchAnnouncement(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTeam || !postTitle.trim() || !postBody.trim()) return;
    try {
      setIsPosting(true);
      setError(null);
      setStatusMessage(null);
      const report = await api.post<DispatchAnnouncementReport>(
        `/teams/${activeTeam.teamId}/integrations/announce`,
        {
          channel,
          title: postTitle.trim(),
          message: postBody.trim(),
          urgentEmail,
          facts: [],
        },
      );
      setDeliveryReport(report);
      setPostTitle('');
      setPostBody('');
      setUrgentEmail(false);
      setStatusMessage(
        `Dispatched "${report.title}" across ${report.deliveredCount} integration channel(s).`,
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to dispatch announcement');
    } finally {
      setIsPosting(false);
    }
  }

  async function handleSaveTeams(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTeam) return;
    try {
      setIsSavingTeams(true);
      setError(null);
      setStatusMessage(null);
      const updated = await api.put<PublicTeamIntegrationsConfig>(
        `/teams/${activeTeam.teamId}/integrations`,
        {
          msTeams: {
            enabled: teamsEnabled,
            tenantId: tenantId.trim() || undefined,
            clientId: clientId.trim() || undefined,
            clientSecret: clientSecret.trim() || undefined,
            teamId: teamsTeamId.trim() || undefined,
            inviteMode,
            webhooks: {
              announcements: teamsWhAnnouncements.trim(),
              practices: teamsWhPractices.trim(),
              races: teamsWhRaces.trim(),
              coaches: teamsWhCoaches.trim(),
            },
          },
        },
      );
      hydrateFromConfig(updated);
      setStatusMessage('Microsoft Teams settings saved for this team.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save Microsoft Teams settings');
    } finally {
      setIsSavingTeams(false);
    }
  }

  async function handleSaveSlack(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTeam) return;
    try {
      setIsSavingSlack(true);
      setError(null);
      setStatusMessage(null);
      const updated = await api.put<PublicTeamIntegrationsConfig>(
        `/teams/${activeTeam.teamId}/integrations`,
        {
          slack: {
            enabled: slackEnabled,
            botToken: slackBotToken.trim() || undefined,
            defaultChannelId: slackDefaultChannelId.trim() || undefined,
            webhooks: {
              announcements: slackWhAnnouncements.trim(),
              practices: slackWhPractices.trim(),
              races: slackWhRaces.trim(),
              coaches: slackWhCoaches.trim(),
            },
          },
        },
      );
      hydrateFromConfig(updated);
      setStatusMessage('Slack integration settings saved for this team.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save Slack settings');
    } finally {
      setIsSavingSlack(false);
    }
  }

  async function handleSaveSes(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTeam) return;
    try {
      setIsSavingSes(true);
      setError(null);
      setStatusMessage(null);
      const updated = await api.put<PublicTeamIntegrationsConfig>(
        `/teams/${activeTeam.teamId}/integrations`,
        {
          sesEmail: {
            enabled: sesEnabled,
            senderEmail: sesSenderEmail.trim(),
            senderName: sesSenderName.trim() || undefined,
            replyToEmail: sesReplyToEmail.trim(),
            audienceMode: sesAudienceMode,
          },
        },
      );
      hydrateFromConfig(updated);
      setStatusMessage('AWS SES urgent email settings saved for this team.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save AWS SES settings');
    } finally {
      setIsSavingSes(false);
    }
  }

  async function handleSendTest(provider: IntegrationProvider) {
    if (!activeTeam) return;
    try {
      setTestingProvider(provider);
      setError(null);
      setStatusMessage(null);
      const payload =
        provider === 'ms_teams'
          ? { provider, channel: teamsTestChannel }
          : provider === 'slack'
            ? { provider, channel: slackTestChannel }
            : { provider, recipientEmail: sesTestRecipient.trim() };

      const result = await api.post<TestIntegrationResult>(
        `/teams/${activeTeam.teamId}/integrations/test`,
        payload,
      );
      setStatusMessage(result.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Test message failed for ${PROVIDER_LABELS[provider]}`);
    } finally {
      setTestingProvider(null);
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

  async function handleSlackChannelSync(dryRun: boolean) {
    if (!activeTeam) return;
    try {
      setIsSyncing(true);
      setError(null);
      setStatusMessage(null);
      const report = await api.post<SlackSyncResult>(
        `/teams/${activeTeam.teamId}/integrations/slack/sync-channels`,
        { dryRun },
      );
      setSlackSyncReport(report);
      setStatusMessage(
        dryRun
          ? 'Slack ride-group channel dry-run preview complete.'
          : 'Live Slack ride-group channel sync completed.',
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Slack channel sync failed');
    } finally {
      setIsSyncing(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header + Team Selector + Provider Status Badges */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Team Integrations Hub</h1>
          <p className="text-sm text-gray-500 mt-1">
            {activeTeam
              ? `Unified announcements & channel sync for ${activeTeam.name} across Teams, Slack, and AWS SES.`
              : 'Select a team to configure Microsoft Teams, Slack, and AWS SES urgent email.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {teams.length > 0 && (
            <div className="flex items-center gap-2">
              <label htmlFor="hub-team-select" className="text-xs font-medium text-gray-600">
                Team
              </label>
              <select
                id="hub-team-select"
                value={activeTeam?.teamId ?? ''}
                onChange={(e) => {
                  const chosen = teams.find((t) => t.teamId === e.target.value) ?? null;
                  selectTeam(chosen);
                  setDeliveryReport(null);
                  setSyncReport(null);
                  setOffboardReport(null);
                  setSlackSyncReport(null);
                }}
                className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-800"
              >
                {teams.map((team) => (
                  <option key={team.teamId} value={team.teamId}>
                    {team.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {config && (
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  config.msTeams.enabled && config.msTeams.configured
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-gray-100 text-gray-600'
                }`}
              >
                Teams: {config.msTeams.enabled && config.msTeams.configured ? 'Active' : 'Off'}
              </span>
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  config.slack.enabled && config.slack.configured
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-gray-100 text-gray-600'
                }`}
              >
                Slack: {config.slack.enabled && config.slack.configured ? 'Active' : 'Off'}
              </span>
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  config.sesEmail.enabled && config.sesEmail.configured
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-gray-100 text-gray-600'
                }`}
              >
                SES Email: {config.sesEmail.enabled && config.sesEmail.configured ? 'Active' : 'Off'}
              </span>
            </div>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg bg-red-50 border border-red-200 p-4 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      {statusMessage && (
        <div
          role="status"
          className="rounded-lg bg-emerald-50 border border-emerald-200 p-4 text-sm text-emerald-800"
        >
          {statusMessage}
        </div>
      )}

      {!activeTeam ? (
        <div className="rounded-xl bg-white shadow-sm border border-gray-200 p-6 text-sm text-gray-500">
          Choose a team to configure integrations and send announcements.
        </div>
      ) : (
        <>
          {/* Navigation Tabs */}
          <div
            role="tablist"
            aria-label="Integrations Hub sections"
            className="flex flex-wrap gap-2 border-b border-gray-200 pb-2"
          >
            {(
              [
                { id: 'composer', label: 'Compose & Sync' },
                { id: 'ms_teams', label: 'Microsoft Teams' },
                { id: 'slack', label: 'Slack' },
                { id: 'ses_email', label: 'AWS SES Urgent Email' },
              ] as { id: HubTab; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                  activeTab === tab.id
                    ? 'bg-gray-900 text-white'
                    : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-50'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* TAB 1: Composer + Roster/Channel Sync + Activity Logs */}
          {activeTab === 'composer' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Quick Announcement / Weather Alert Composer */}
                <RoleGuard allowedRoles={MANAGER_ROLES}>
                  <form
                    onSubmit={handleDispatchAnnouncement}
                    className="rounded-xl bg-white shadow-sm border border-gray-200 p-6 space-y-4"
                  >
                    <div>
                      <h2 className="text-lg font-semibold text-gray-900">
                        Quick Announcement / Weather Alert Composer
                      </h2>
                      <p className="text-xs text-gray-500">
                        Dispatches to enabled Microsoft Teams and Slack channel webhooks, with
                        optional one-way BCC urgent email via AWS SES.
                      </p>
                    </div>

                    <div>
                      <label
                        htmlFor="composer-channel"
                        className="block text-sm font-medium text-gray-700 mb-1"
                      >
                        Channel
                      </label>
                      <select
                        id="composer-channel"
                        value={channel}
                        onChange={(e) => setChannel(e.target.value as IntegrationChannel)}
                        className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                      >
                        <option value="announcements">#Announcements</option>
                        <option value="practices">#Practices</option>
                        <option value="races">#Races</option>
                        <option value="coaches">#Coaches</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="composer-title"
                        className="block text-sm font-medium text-gray-700 mb-1"
                      >
                        Title
                      </label>
                      <input
                        id="composer-title"
                        type="text"
                        required
                        value={postTitle}
                        onChange={(e) => setPostTitle(e.target.value)}
                        placeholder="Lightning Delay — Eagle Mountain Trailhead"
                        className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="composer-message"
                        className="block text-sm font-medium text-gray-700 mb-1"
                      >
                        Message
                      </label>
                      <textarea
                        id="composer-message"
                        required
                        rows={4}
                        value={postBody}
                        onChange={(e) => setPostBody(e.target.value)}
                        placeholder="Practice delayed 30 minutes due to lightning. Please shelter in vehicles."
                        className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                      />
                    </div>

                    <div className="rounded-lg bg-amber-50 border border-amber-200 p-3">
                      <label className="flex items-start gap-2.5 text-sm font-medium text-amber-950 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={urgentEmail}
                          onChange={(e) => setUrgentEmail(e.target.checked)}
                          className="mt-0.5 rounded border-amber-400"
                        />
                        <span>
                          Also send one-way urgent email via AWS SES
                          <span className="block text-xs font-normal text-amber-800 mt-0.5">
                            {config?.sesEmail.enabled && config.sesEmail.configured
                              ? `BCC privacy-safe delivery to ${AUDIENCE_LABELS[config.sesEmail.audienceMode]} (from ${config.sesEmail.senderEmail}).`
                              : 'Configure and enable AWS SES Urgent Email in the SES tab to activate email delivery.'}
                          </span>
                        </span>
                      </label>
                    </div>

                    <button
                      type="submit"
                      disabled={isPosting}
                      className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      {isPosting ? 'Dispatching...' : `Send to #${channel}`}
                    </button>

                    {deliveryReport && (
                      <div className="rounded-lg bg-gray-50 border border-gray-200 p-4 space-y-2">
                        <div className="text-sm font-semibold text-gray-900">
                          Delivery Summary ({deliveryReport.deliveredCount} delivered)
                        </div>
                        <ul className="space-y-1.5 text-xs">
                          {deliveryReport.results.map((item) => (
                            <li
                              key={item.provider}
                              className="flex items-start justify-between gap-2 rounded bg-white p-2 border border-gray-200"
                            >
                              <div>
                                <span className="font-semibold text-gray-800">
                                  {PROVIDER_LABELS[item.provider]}
                                </span>
                                <p className="text-gray-600 mt-0.5">{item.message}</p>
                              </div>
                              <span
                                className={`shrink-0 rounded-full px-2 py-0.5 font-semibold ${
                                  item.status === 'delivered'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : item.status === 'failed'
                                      ? 'bg-red-100 text-red-800'
                                      : 'bg-gray-100 text-gray-600'
                                }`}
                              >
                                {item.status}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </form>
                </RoleGuard>

                {/* Roster & Ride-Group Channel Sync */}
                <RoleGuard allowedRoles={MANAGER_ROLES}>
                  <div className="rounded-xl bg-white shadow-sm border border-gray-200 p-6 space-y-4">
                    <div>
                      <h2 className="text-lg font-semibold text-gray-900">
                        Roster &amp; Ride-Group Channel Sync
                      </h2>
                      <p className="text-xs text-gray-500">
                        Syncs active riders/guardians to Teams or Slack ride-group channels. Both
                        providers enforce the Two-Adult Rule (≥2 ride leaders required per group).
                      </p>
                    </div>

                    <div className="space-y-3">
                      <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                        Microsoft Teams Sync
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={isSyncing}
                          onClick={() => handleRosterSync(true)}
                          className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                        >
                          Preview Teams Dry Run
                        </button>
                        <button
                          type="button"
                          disabled={isSyncing}
                          onClick={() => handleRosterSync(false)}
                          className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                        >
                          Run Live Teams Sync
                        </button>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-gray-100 space-y-3">
                      <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                        Slack Ride-Group Channel Sync
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={isSyncing}
                          onClick={() => handleSlackChannelSync(true)}
                          className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                        >
                          Preview Slack Sync
                        </button>
                        <button
                          type="button"
                          disabled={isSyncing}
                          onClick={() => handleSlackChannelSync(false)}
                          className="rounded-lg bg-purple-600 px-3 py-2 text-sm font-semibold text-white hover:bg-purple-700 disabled:opacity-50"
                        >
                          Run Live Slack Sync
                        </button>
                      </div>
                    </div>

                    <RoleGuard allowedRoles={OFFBOARD_ROLES}>
                      <div className="pt-3 border-t border-gray-100 flex flex-wrap gap-2">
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
                          Teams Sync Report {syncReport.dryRun ? '(Dry Run)' : '(Live)'}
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
                            <div className="text-lg font-bold">
                              {syncReport.channelMembersAdded}
                            </div>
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

                    {slackSyncReport && (
                      <div className="rounded-lg bg-purple-50 border border-purple-200 p-4 text-sm space-y-2">
                        <div className="font-semibold text-purple-950">
                          Slack Sync Report {slackSyncReport.dryRun ? '(Dry Run)' : '(Live)'}
                        </div>
                        {slackSyncReport.results && slackSyncReport.results.length > 0 && (
                          <ul className="space-y-1 text-xs text-purple-900">
                            {slackSyncReport.results.map((r) => (
                              <li key={r.groupId}>
                                <span className="font-semibold">{r.groupName}:</span>{' '}
                                {r.blockedByTwoAdultRule
                                  ? 'Blocked (Two-Adult Rule)'
                                  : `${r.eligibleCount} eligible, ${r.invitedCount} invited`}
                              </li>
                            ))}
                          </ul>
                        )}
                        {slackSyncReport.warnings.length > 0 && (
                          <ul className="list-disc pl-5 text-xs text-amber-800 space-y-1">
                            {slackSyncReport.warnings.map((w, idx) => (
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

              {/* Recent Activity Logs */}
              <div className="rounded-xl bg-white shadow-sm border border-gray-200 p-6">
                <h2 className="text-lg font-semibold text-gray-900 mb-4">Recent Sync Activity</h2>
                {isLoading ? (
                  <p className="text-sm text-gray-500">Loading activity logs...</p>
                ) : logs.length === 0 ? (
                  <p className="text-sm text-gray-500">No integration events recorded yet.</p>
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
            </div>
          )}

          {/* TAB 2: Microsoft Teams Card */}
          {activeTab === 'ms_teams' && (
            <RoleGuard allowedRoles={ADMIN_ROLES}>
              <form
                onSubmit={handleSaveTeams}
                className="rounded-xl bg-white shadow-sm border border-gray-200 p-6 space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-semibold text-gray-900">
                      Microsoft Teams Integration
                    </h2>
                    <p className="text-xs text-gray-500">
                      Per-team override stored encrypted in AWS Secrets Manager
                      {config?.msTeams.inheritedFromOrg
                        ? ' (currently inheriting organization-level Teams config).'
                        : '.'}
                    </p>
                  </div>
                  <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
                    <input
                      type="checkbox"
                      checked={teamsEnabled}
                      onChange={(e) => setTeamsEnabled(e.target.checked)}
                      className="rounded border-gray-300"
                    />
                    Enable Microsoft Teams
                  </label>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="teams-tenant-id"
                      className="block text-sm font-medium text-gray-700 mb-1"
                    >
                      Entra Tenant ID
                    </label>
                    <input
                      id="teams-tenant-id"
                      type="text"
                      value={tenantId}
                      onChange={(e) => setTenantId(e.target.value)}
                      placeholder="00000000-0000-0000-0000-000000000000"
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="teams-client-id"
                      className="block text-sm font-medium text-gray-700 mb-1"
                    >
                      App Registration Client ID
                    </label>
                    <input
                      id="teams-client-id"
                      type="text"
                      value={clientId}
                      onChange={(e) => setClientId(e.target.value)}
                      placeholder="Application (client) ID"
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="teams-client-secret"
                      className="block text-sm font-medium text-gray-700 mb-1"
                    >
                      Client Secret{' '}
                      {config?.msTeams.clientSecretConfigured
                        ? '(configured — leave blank to keep)'
                        : ''}
                    </label>
                    <input
                      id="teams-client-secret"
                      type="password"
                      value={clientSecret}
                      onChange={(e) => setClientSecret(e.target.value)}
                      placeholder={
                        config?.msTeams.clientSecretConfigured
                          ? '••••••••••••'
                          : 'Paste secret value'
                      }
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="teams-team-id"
                      className="block text-sm font-medium text-gray-700 mb-1"
                    >
                      Microsoft Teams Team ID
                    </label>
                    <input
                      id="teams-team-id"
                      type="text"
                      value={teamsTeamId}
                      onChange={(e) => setTeamsTeamId(e.target.value)}
                      placeholder="Teams Group/Team GUID"
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="teams-invite-mode"
                      className="block text-sm font-medium text-gray-700 mb-1"
                    >
                      Guest Invite Mode
                    </label>
                    <select
                      id="teams-invite-mode"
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

                <div className="pt-3 border-t border-gray-100">
                  <h3 className="text-sm font-semibold text-gray-800 mb-3">
                    Incoming Webhook URLs (leave blank to preserve stored URLs)
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label
                        htmlFor="teams-wh-announcements"
                        className="block text-xs font-medium text-gray-600 mb-1"
                      >
                        #Announcements Webhook{' '}
                        {config?.msTeams.webhooks.announcements.configured ? '(configured)' : ''}
                      </label>
                      <input
                        id="teams-wh-announcements"
                        type="url"
                        value={teamsWhAnnouncements}
                        onChange={(e) => setTeamsWhAnnouncements(e.target.value)}
                        placeholder={
                          config?.msTeams.webhooks.announcements.maskedUrl ?? 'https://prod-...'
                        }
                        className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="teams-wh-practices"
                        className="block text-xs font-medium text-gray-600 mb-1"
                      >
                        #Practices Webhook{' '}
                        {config?.msTeams.webhooks.practices.configured ? '(configured)' : ''}
                      </label>
                      <input
                        id="teams-wh-practices"
                        type="url"
                        value={teamsWhPractices}
                        onChange={(e) => setTeamsWhPractices(e.target.value)}
                        placeholder={
                          config?.msTeams.webhooks.practices.maskedUrl ?? 'https://prod-...'
                        }
                        className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="teams-wh-races"
                        className="block text-xs font-medium text-gray-600 mb-1"
                      >
                        #Races Webhook{' '}
                        {config?.msTeams.webhooks.races.configured ? '(configured)' : ''}
                      </label>
                      <input
                        id="teams-wh-races"
                        type="url"
                        value={teamsWhRaces}
                        onChange={(e) => setTeamsWhRaces(e.target.value)}
                        placeholder={config?.msTeams.webhooks.races.maskedUrl ?? 'https://prod-...'}
                        className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="teams-wh-coaches"
                        className="block text-xs font-medium text-gray-600 mb-1"
                      >
                        #Coaches Webhook{' '}
                        {config?.msTeams.webhooks.coaches.configured ? '(configured)' : ''}
                      </label>
                      <input
                        id="teams-wh-coaches"
                        type="url"
                        value={teamsWhCoaches}
                        onChange={(e) => setTeamsWhCoaches(e.target.value)}
                        placeholder={
                          config?.msTeams.webhooks.coaches.maskedUrl ?? 'https://prod-...'
                        }
                        className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="submit"
                    disabled={isSavingTeams}
                    className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800 disabled:opacity-50"
                  >
                    {isSavingTeams ? 'Saving...' : 'Save Teams Settings'}
                  </button>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Microsoft Teams test channel"
                      value={teamsTestChannel}
                      onChange={(e) => setTeamsTestChannel(e.target.value as IntegrationChannel)}
                      className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    >
                      <option value="announcements">#Announcements</option>
                      <option value="practices">#Practices</option>
                      <option value="races">#Races</option>
                      <option value="coaches">#Coaches</option>
                    </select>
                    <button
                      type="button"
                      disabled={testingProvider === 'ms_teams'}
                      onClick={() => handleSendTest('ms_teams')}
                      className="rounded-lg border border-blue-300 bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-800 hover:bg-blue-100 disabled:opacity-50"
                    >
                      {testingProvider === 'ms_teams' ? 'Sending...' : 'Send Test Message'}
                    </button>
                  </div>
                </div>
              </form>
            </RoleGuard>
          )}

          {/* TAB 3: Slack Card */}
          {activeTab === 'slack' && (
            <RoleGuard allowedRoles={ADMIN_ROLES}>
              <form
                onSubmit={handleSaveSlack}
                className="rounded-xl bg-white shadow-sm border border-gray-200 p-6 space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-semibold text-gray-900">Slack Integration</h2>
                    <p className="text-xs text-gray-500">
                      Configure Slack Incoming Webhooks for formatted Block Kit alerts and an
                      optional Bot Token for Two-Adult-Rule ride-group channel invites.
                    </p>
                  </div>
                  <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
                    <input
                      type="checkbox"
                      checked={slackEnabled}
                      onChange={(e) => setSlackEnabled(e.target.checked)}
                      className="rounded border-gray-300"
                    />
                    Enable Slack
                  </label>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="slack-wh-announcements"
                      className="block text-xs font-medium text-gray-600 mb-1"
                    >
                      #announcements Webhook{' '}
                      {config?.slack.webhooks.announcements.configured ? '(configured)' : ''}
                    </label>
                    <input
                      id="slack-wh-announcements"
                      type="url"
                      value={slackWhAnnouncements}
                      onChange={(e) => setSlackWhAnnouncements(e.target.value)}
                      placeholder={
                        config?.slack.webhooks.announcements.maskedUrl ??
                        'https://hooks.slack.com/services/...'
                      }
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="slack-wh-practices"
                      className="block text-xs font-medium text-gray-600 mb-1"
                    >
                      #practices Webhook{' '}
                      {config?.slack.webhooks.practices.configured ? '(configured)' : ''}
                    </label>
                    <input
                      id="slack-wh-practices"
                      type="url"
                      value={slackWhPractices}
                      onChange={(e) => setSlackWhPractices(e.target.value)}
                      placeholder={
                        config?.slack.webhooks.practices.maskedUrl ??
                        'https://hooks.slack.com/services/...'
                      }
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="slack-wh-races"
                      className="block text-xs font-medium text-gray-600 mb-1"
                    >
                      #races Webhook {config?.slack.webhooks.races.configured ? '(configured)' : ''}
                    </label>
                    <input
                      id="slack-wh-races"
                      type="url"
                      value={slackWhRaces}
                      onChange={(e) => setSlackWhRaces(e.target.value)}
                      placeholder={
                        config?.slack.webhooks.races.maskedUrl ??
                        'https://hooks.slack.com/services/...'
                      }
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="slack-wh-coaches"
                      className="block text-xs font-medium text-gray-600 mb-1"
                    >
                      #coaches Webhook{' '}
                      {config?.slack.webhooks.coaches.configured ? '(configured)' : ''}
                    </label>
                    <input
                      id="slack-wh-coaches"
                      type="url"
                      value={slackWhCoaches}
                      onChange={(e) => setSlackWhCoaches(e.target.value)}
                      placeholder={
                        config?.slack.webhooks.coaches.maskedUrl ??
                        'https://hooks.slack.com/services/...'
                      }
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div className="pt-3 border-t border-gray-100 grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="slack-bot-token"
                      className="block text-sm font-medium text-gray-700 mb-1"
                    >
                      Bot Token (Optional){' '}
                      {config?.slack.botTokenConfigured
                        ? '(configured — leave blank to keep)'
                        : ''}
                    </label>
                    <input
                      id="slack-bot-token"
                      type="password"
                      value={slackBotToken}
                      onChange={(e) => setSlackBotToken(e.target.value)}
                      placeholder={
                        config?.slack.botTokenConfigured ? '••••••••••••' : 'xoxb-...'
                      }
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="slack-default-channel"
                      className="block text-sm font-medium text-gray-700 mb-1"
                    >
                      Default Channel ID (for Ride-Group Invites)
                    </label>
                    <input
                      id="slack-default-channel"
                      type="text"
                      value={slackDefaultChannelId}
                      onChange={(e) => setSlackDefaultChannelId(e.target.value)}
                      placeholder="C0123456789"
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div className="pt-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="submit"
                    disabled={isSavingSlack}
                    className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800 disabled:opacity-50"
                  >
                    {isSavingSlack ? 'Saving...' : 'Save Slack Settings'}
                  </button>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Slack test channel"
                      value={slackTestChannel}
                      onChange={(e) => setSlackTestChannel(e.target.value as IntegrationChannel)}
                      className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    >
                      <option value="announcements">#announcements</option>
                      <option value="practices">#practices</option>
                      <option value="races">#races</option>
                      <option value="coaches">#coaches</option>
                    </select>
                    <button
                      type="button"
                      disabled={testingProvider === 'slack'}
                      onClick={() => handleSendTest('slack')}
                      className="rounded-lg border border-purple-300 bg-purple-50 px-3 py-2 text-sm font-semibold text-purple-800 hover:bg-purple-100 disabled:opacity-50"
                    >
                      {testingProvider === 'slack' ? 'Sending...' : 'Send Test Message'}
                    </button>
                  </div>
                </div>
              </form>
            </RoleGuard>
          )}

          {/* TAB 4: AWS SES Urgent Email Card */}
          {activeTab === 'ses_email' && (
            <RoleGuard allowedRoles={ADMIN_ROLES}>
              <form
                onSubmit={handleSaveSes}
                className="rounded-xl bg-white shadow-sm border border-gray-200 p-6 space-y-5"
              >
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-semibold text-gray-900">
                      AWS SES Urgent Email (One-Way BCC)
                    </h2>
                    <p className="text-xs text-gray-500">
                      Sends privacy-safe BCC weather and trailhead alerts in batches of up to 50
                      recipients without exposing family email addresses.
                    </p>
                  </div>
                  <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
                    <input
                      type="checkbox"
                      checked={sesEnabled}
                      onChange={(e) => setSesEnabled(e.target.checked)}
                      className="rounded border-gray-300"
                    />
                    Enable AWS SES Urgent Email
                  </label>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="ses-sender-email"
                      className="block text-sm font-medium text-gray-700 mb-1"
                    >
                      Verified Sender Email
                    </label>
                    <input
                      id="ses-sender-email"
                      type="email"
                      value={sesSenderEmail}
                      onChange={(e) => setSesSenderEmail(e.target.value)}
                      placeholder="alerts@squadlogic.io"
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="ses-sender-name"
                      className="block text-sm font-medium text-gray-700 mb-1"
                    >
                      Sender Display Name
                    </label>
                    <input
                      id="ses-sender-name"
                      type="text"
                      value={sesSenderName}
                      onChange={(e) => setSesSenderName(e.target.value)}
                      placeholder="Lehi MTB Alerts"
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="ses-reply-to"
                      className="block text-sm font-medium text-gray-700 mb-1"
                    >
                      Reply-To Email (Optional)
                    </label>
                    <input
                      id="ses-reply-to"
                      type="email"
                      value={sesReplyToEmail}
                      onChange={(e) => setSesReplyToEmail(e.target.value)}
                      placeholder="headcoach@team.org"
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="ses-audience-mode"
                      className="block text-sm font-medium text-gray-700 mb-1"
                    >
                      Audience Mode
                    </label>
                    <select
                      id="ses-audience-mode"
                      value={sesAudienceMode}
                      onChange={(e) => setSesAudienceMode(e.target.value as SesAudienceMode)}
                      className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    >
                      <option value="guardians_and_riders">Guardians &amp; Riders</option>
                      <option value="guardians_only">Guardians Only</option>
                      <option value="coaches_only">Coaches Only</option>
                    </select>
                  </div>
                </div>

                <div className="pt-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="submit"
                    disabled={isSavingSes}
                    className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800 disabled:opacity-50"
                  >
                    {isSavingSes ? 'Saving...' : 'Save SES Settings'}
                  </button>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="email"
                      aria-label="Test recipient email"
                      value={sesTestRecipient}
                      onChange={(e) => setSesTestRecipient(e.target.value)}
                      placeholder="coach@example.com"
                      className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
                    />
                    <button
                      type="button"
                      disabled={testingProvider === 'ses_email' || !sesTestRecipient.trim()}
                      onClick={() => handleSendTest('ses_email')}
                      className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-50"
                    >
                      {testingProvider === 'ses_email' ? 'Sending...' : 'Send Test Email'}
                    </button>
                  </div>
                </div>
              </form>
            </RoleGuard>
          )}
        </>
      )}
    </div>
  );
}

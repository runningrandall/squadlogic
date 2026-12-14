'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth, type UserRole } from '@/lib/auth-context';
import { useNav } from '@/lib/nav-context';
import { RoleGuard } from '@/components/role-guard';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  Select,
} from '@/components/ui';

export type ChatChannelType =
  | 'announcements'
  | 'general'
  | 'ride_group'
  | 'supervised';

export interface ChatChannelSummary {
  organizationId: string;
  teamId: string;
  channelId: string;
  type: ChatChannelType;
  name: string;
  description?: string;
  groupId?: string;
  athleteId?: string;
  participantUserIds?: string[];
  lastMessageAt?: string;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
  unreadCount: number;
  isMuted: boolean;
}

export interface ChatMessageItem {
  organizationId: string;
  channelId: string;
  messageId: string;
  teamId: string;
  parentMessageId?: string;
  authorUserId: string;
  authorName: string;
  authorRole: string;
  body: string;
  replyCount: number;
  reportedCount: number;
  isDeleted: boolean;
  deletedAt?: string;
  deletedByUserId?: string;
  createdAt: string;
}

export interface ChatReportItem {
  organizationId: string;
  teamId: string;
  reportId: string;
  channelId: string;
  messageId: string;
  reporterUserId: string;
  reason: string;
  status: 'open' | 'reviewed' | 'dismissed';
  reviewedByUserId?: string;
  reviewedAt?: string;
  createdAt: string;
  messageAuthorName?: string;
  messageBody?: string;
  messageIsDeleted?: boolean;
}

interface ChatMuteBlockItem {
  organizationId: string;
  userId: string;
  kind: 'mute_channel' | 'block_user';
  targetId: string;
  createdAt: string;
}

interface AthleteOption {
  athleteId: string;
  firstName: string;
  lastName: string;
}

const COACH_ROLES: UserRole[] = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
  'RideLeader',
];

const MANAGER_ROLES: UserRole[] = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
];

const POLL_INTERVAL_MS = 8000;

function formatTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getChannelPrefix(type: ChatChannelType): string {
  return type === 'supervised' ? '' : '#';
}

export default function TeamChatPage() {
  const params = useParams<{ teamId: string | string[] }>();
  const teamId = Array.isArray(params?.teamId)
    ? params.teamId[0]
    : (params?.teamId ?? '');

  const { user, getEffectiveRole } = useAuth();
  const { teams } = useNav();

  const teamDisplayName = teams.find((t) => t.teamId === teamId)?.name ?? null;
  const effectiveRole: UserRole | null =
    typeof getEffectiveRole === 'function'
      ? getEffectiveRole(teamId)
      : (user?.role ?? null);
  const canPostAnnouncements =
    effectiveRole !== null && COACH_ROLES.includes(effectiveRole);
  const isManager =
    effectiveRole !== null && MANAGER_ROLES.includes(effectiveRole);

  // Core chat state
  const [activeView, setActiveView] = useState<'chat' | 'moderation'>('chat');
  const [channels, setChannels] = useState<ChatChannelSummary[]>([]);
  const [selectedChannelId, setSelectedChannelId] = useState<string>('');
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [latestMessageId, setLatestMessageId] = useState<string | undefined>(
    undefined,
  );
  const [blockedUsers, setBlockedUsers] = useState<ChatMuteBlockItem[]>([]);
  const [athletes, setAthletes] = useState<AthleteOption[]>([]);

  // Threaded replies side panel state
  const [activeThreadParent, setActiveThreadParent] =
    useState<ChatMessageItem | null>(null);
  const [threadReplies, setThreadReplies] = useState<ChatMessageItem[]>([]);
  const [isLoadingReplies, setIsLoadingReplies] = useState(false);
  const [replyDraft, setReplyDraft] = useState('');
  const [isPostingReply, setIsPostingReply] = useState(false);

  // Composer state
  const [messageDraft, setMessageDraft] = useState('');
  const [isPosting, setIsPosting] = useState(false);

  // Loading & feedback state
  const [isLoadingChannels, setIsLoadingChannels] = useState(false);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Moderation queue state
  const [reports, setReports] = useState<ChatReportItem[]>([]);
  const [reportFilter, setReportFilter] = useState<
    'open' | 'reviewed' | 'dismissed' | 'all'
  >('open');
  const [isLoadingReports, setIsLoadingReports] = useState(false);

  // Modals state
  const [supervisedModalOpen, setSupervisedModalOpen] = useState(false);
  const [supervisedAthleteId, setSupervisedAthleteId] = useState('');
  const [supervisedAdditionalAdults, setSupervisedAdditionalAdults] =
    useState('');
  const [supervisedThreadName, setSupervisedThreadName] = useState('');
  const [supervisedError, setSupervisedError] = useState<string | null>(null);
  const [isCreatingSupervised, setIsCreatingSupervised] = useState(false);

  const [newChannelModalOpen, setNewChannelModalOpen] = useState(false);
  const [newChannelType, setNewChannelType] = useState<'ride_group' | 'general'>(
    'ride_group',
  );
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelDescription, setNewChannelDescription] = useState('');
  const [isCreatingChannel, setIsCreatingChannel] = useState(false);

  const [reportTarget, setReportTarget] = useState<ChatMessageItem | null>(
    null,
  );
  const [reportReason, setReportReason] = useState('');
  const [isSubmittingReport, setIsSubmittingReport] = useState(false);

  const latestMessageIdRef = useRef<string | undefined>(undefined);
  latestMessageIdRef.current = latestMessageId;

  const selectedChannel = useMemo(
    () => channels.find((c) => c.channelId === selectedChannelId) ?? null,
    [channels, selectedChannelId],
  );

  const openReportCount = useMemo(
    () => reports.filter((r) => r.status === 'open').length,
    [reports],
  );

  const markChannelRead = useCallback(
    async (channelId: string, lastReadMessageId: string) => {
      if (!teamId || !channelId || !lastReadMessageId) return;
      try {
        await api.put(`/teams/${teamId}/chat/channels/${channelId}/read`, {
          lastReadMessageId,
        });
        setChannels((prev) =>
          prev.map((ch) =>
            ch.channelId === channelId ? { ...ch, unreadCount: 0 } : ch,
          ),
        );
      } catch {
        // Best-effort read cursor sync
      }
    },
    [teamId],
  );

  const loadChannels = useCallback(async () => {
    if (!teamId) return;
    try {
      setIsLoadingChannels(true);
      setError(null);
      const res = await api.get<{ items: ChatChannelSummary[] }>(
        `/teams/${teamId}/chat/channels`,
      );
      setChannels(res.items);
      setSelectedChannelId((current) => {
        if (current && res.items.some((ch) => ch.channelId === current)) {
          return current;
        }
        return res.items[0]?.channelId ?? '';
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load chat channels',
      );
    } finally {
      setIsLoadingChannels(false);
    }
  }, [teamId]);

  const loadMessages = useCallback(
    async (channelId: string, after?: string) => {
      if (!teamId || !channelId) return;
      try {
        if (!after) {
          setIsLoadingMessages(true);
        }
        const query = after ? `?after=${encodeURIComponent(after)}` : '';
        const res = await api.get<{
          items: ChatMessageItem[];
          latestMessageId?: string;
        }>(`/teams/${teamId}/chat/channels/${channelId}/messages${query}`);

        if (after) {
          if (res.items.length > 0) {
            setMessages((prev) => {
              const seen = new Set(prev.map((m) => m.messageId));
              const appended = res.items.filter((m) => !seen.has(m.messageId));
              return appended.length > 0 ? [...prev, ...appended] : prev;
            });
          }
          if (res.latestMessageId) {
            setLatestMessageId(res.latestMessageId);
            if (res.items.length > 0) {
              void markChannelRead(channelId, res.latestMessageId);
            }
          }
        } else {
          setMessages(res.items);
          setLatestMessageId(res.latestMessageId);
          if (res.latestMessageId) {
            void markChannelRead(channelId, res.latestMessageId);
          }
        }
      } catch (err) {
        if (!after) {
          setError(
            err instanceof Error ? err.message : 'Failed to load chat messages',
          );
        }
      } finally {
        if (!after) {
          setIsLoadingMessages(false);
        }
      }
    },
    [teamId, markChannelRead],
  );

  const loadBlockedUsers = useCallback(async () => {
    try {
      const res = await api.get<{ items: ChatMuteBlockItem[] }>(
        '/me/chat-blocks',
      );
      setBlockedUsers(res.items);
    } catch {
      // Non-blocking
    }
  }, []);

  const loadReports = useCallback(async () => {
    if (!teamId || !isManager) return;
    try {
      setIsLoadingReports(true);
      const res = await api.get<{ items: ChatReportItem[] }>(
        `/teams/${teamId}/chat/reports`,
      );
      setReports(res.items);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load moderation queue',
      );
    } finally {
      setIsLoadingReports(false);
    }
  }, [teamId, isManager]);

  const loadAthletes = useCallback(async () => {
    if (!teamId) return;
    try {
      const res = await api.get<{ items: AthleteOption[] }>(
        `/athletes?teamId=${encodeURIComponent(teamId)}&limit=200`,
      );
      setAthletes(res.items ?? []);
    } catch {
      setAthletes([]);
    }
  }, [teamId]);

  // Reset state on teamId change
  useEffect(() => {
    setChannels([]);
    setSelectedChannelId('');
    setMessages([]);
    setLatestMessageId(undefined);
    setActiveThreadParent(null);
    setThreadReplies([]);
    setReports([]);
    setError(null);
    setStatusMessage(null);
  }, [teamId]);

  const currentUserId = user?.userId ?? null;

  // Initial load
  useEffect(() => {
    if (!currentUserId || !teamId) return;
    void loadChannels();
    void loadBlockedUsers();
    void loadAthletes();
    if (isManager) {
      void loadReports();
    }
  }, [
    currentUserId,
    teamId,
    isManager,
    loadChannels,
    loadBlockedUsers,
    loadAthletes,
    loadReports,
  ]);

  // Load messages when selected channel changes
  useEffect(() => {
    if (!teamId || !selectedChannelId) return;
    setActiveThreadParent(null);
    setThreadReplies([]);
    setLatestMessageId(undefined);
    void loadMessages(selectedChannelId);
  }, [teamId, selectedChannelId, loadMessages]);

  // Auto-polling incremental sync (?after=)
  useEffect(() => {
    if (!teamId || !selectedChannelId || activeView !== 'chat') return;
    const timer = setInterval(() => {
      void loadMessages(selectedChannelId, latestMessageIdRef.current);
    }, POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [teamId, selectedChannelId, activeView, loadMessages]);

  const openThread = useCallback(
    async (parentMessage: ChatMessageItem) => {
      if (!teamId || !selectedChannelId) return;
      setActiveThreadParent(parentMessage);
      setReplyDraft('');
      try {
        setIsLoadingReplies(true);
        const res = await api.get<{
          parent: ChatMessageItem;
          items: ChatMessageItem[];
        }>(
          `/teams/${teamId}/chat/channels/${selectedChannelId}/messages/${parentMessage.messageId}/replies`,
        );
        setActiveThreadParent(res.parent);
        setThreadReplies(res.items);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Failed to load thread replies',
        );
      } finally {
        setIsLoadingReplies(false);
      }
    },
    [teamId, selectedChannelId],
  );

  async function handlePostMessage(e: React.FormEvent) {
    e.preventDefault();
    const body = messageDraft.trim();
    if (!teamId || !selectedChannelId || !body) return;

    try {
      setIsPosting(true);
      setError(null);
      const posted = await api.post<ChatMessageItem>(
        `/teams/${teamId}/chat/channels/${selectedChannelId}/messages`,
        { body },
      );
      setMessages((prev) => [...prev, posted]);
      setLatestMessageId(posted.messageId);
      setMessageDraft('');
      void markChannelRead(selectedChannelId, posted.messageId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send message');
    } finally {
      setIsPosting(false);
    }
  }

  async function handlePostReply(e: React.FormEvent) {
    e.preventDefault();
    const body = replyDraft.trim();
    if (!teamId || !selectedChannelId || !activeThreadParent || !body) return;

    try {
      setIsPostingReply(true);
      setError(null);
      const posted = await api.post<ChatMessageItem>(
        `/teams/${teamId}/chat/channels/${selectedChannelId}/messages`,
        {
          body,
          parentMessageId: activeThreadParent.messageId,
        },
      );
      setThreadReplies((prev) => [...prev, posted]);
      setReplyDraft('');
      setActiveThreadParent((prev) =>
        prev ? { ...prev, replyCount: prev.replyCount + 1 } : prev,
      );
      setMessages((prev) =>
        prev.map((m) =>
          m.messageId === activeThreadParent.messageId
            ? { ...m, replyCount: m.replyCount + 1 }
            : m,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post reply');
    } finally {
      setIsPostingReply(false);
    }
  }

  async function handleDeleteMessage(msg: ChatMessageItem) {
    if (!teamId || !selectedChannelId) return;
    try {
      setError(null);
      const deleted = await api.delete<ChatMessageItem>(
        `/teams/${teamId}/chat/channels/${selectedChannelId}/messages/${msg.messageId}`,
      );
      if (msg.parentMessageId) {
        setThreadReplies((prev) =>
          prev.map((r) => (r.messageId === msg.messageId ? deleted : r)),
        );
      } else {
        setMessages((prev) =>
          prev.map((m) => (m.messageId === msg.messageId ? deleted : m)),
        );
        if (activeThreadParent?.messageId === msg.messageId) {
          setActiveThreadParent(deleted);
        }
      }
      setStatusMessage(
        'Message removed from chat (immutable audit copy retained).',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete message');
    }
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    if (!teamId || !selectedChannelId || !reportTarget) return;
    const reason = reportReason.trim();
    if (reason.length < 3) return;

    try {
      setIsSubmittingReport(true);
      setError(null);
      await api.post(
        `/teams/${teamId}/chat/channels/${selectedChannelId}/messages/${reportTarget.messageId}/report`,
        { reason },
      );
      setReportTarget(null);
      setReportReason('');
      setStatusMessage(
        'Message reported to team moderators for review.',
      );
      if (isManager) {
        void loadReports();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit report');
    } finally {
      setIsSubmittingReport(false);
    }
  }

  async function handleToggleMute(channel: ChatChannelSummary) {
    try {
      setError(null);
      if (channel.isMuted) {
        await api.delete(`/me/chat-mutes/${channel.channelId}`);
      } else {
        await api.put(`/me/chat-mutes/${channel.channelId}`, {});
      }
      setChannels((prev) =>
        prev.map((ch) =>
          ch.channelId === channel.channelId
            ? { ...ch, isMuted: !channel.isMuted }
            : ch,
        ),
      );
      setStatusMessage(
        channel.isMuted
          ? `Unmuted ${channel.name}.`
          : `Muted notifications for ${channel.name}.`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to update mute preference',
      );
    }
  }

  async function handleBlockUser(targetUserId: string, authorName: string) {
    try {
      setError(null);
      await api.put(`/me/chat-blocks/${targetUserId}`, {});
      setStatusMessage(
        `Blocked ${authorName}. Their messages are hidden from your feed.`,
      );
      await loadBlockedUsers();
      if (selectedChannelId) {
        await loadMessages(selectedChannelId);
      }
      if (activeThreadParent) {
        setThreadReplies((prev) =>
          prev.filter((r) => r.authorUserId !== targetUserId),
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to block user');
    }
  }

  async function handleUnblockUser(targetUserId: string) {
    try {
      setError(null);
      await api.delete(`/me/chat-blocks/${targetUserId}`);
      setStatusMessage('User unblocked.');
      await loadBlockedUsers();
      if (selectedChannelId) {
        await loadMessages(selectedChannelId);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to unblock user');
    }
  }

  async function handleCreateSupervisedThread(e: React.FormEvent) {
    e.preventDefault();
    const athleteId = supervisedAthleteId.trim();
    if (!teamId || !athleteId) return;

    const additionalAdultUserIds = supervisedAdditionalAdults
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);

    try {
      setIsCreatingSupervised(true);
      setSupervisedError(null);
      const created = await api.post<ChatChannelSummary>(
        `/teams/${teamId}/chat/supervised-threads`,
        {
          athleteId,
          ...(additionalAdultUserIds.length > 0 && { additionalAdultUserIds }),
          ...(supervisedThreadName.trim() && {
            name: supervisedThreadName.trim(),
          }),
        },
      );
      setSupervisedModalOpen(false);
      setSupervisedAthleteId('');
      setSupervisedAdditionalAdults('');
      setSupervisedThreadName('');
      await loadChannels();
      setSelectedChannelId(created.channelId);
      setActiveView('chat');
      setStatusMessage(
        `Created SafeSport Supervised thread "${created.name}".`,
      );
    } catch (err) {
      setSupervisedError(
        err instanceof Error
          ? err.message
          : 'Unable to create SafeSport supervised thread',
      );
    } finally {
      setIsCreatingSupervised(false);
    }
  }

  async function handleCreateChannel(e: React.FormEvent) {
    e.preventDefault();
    const name = newChannelName.trim();
    if (!teamId || !name) return;

    try {
      setIsCreatingChannel(true);
      setError(null);
      const created = await api.post<ChatChannelSummary>(
        `/teams/${teamId}/chat/channels`,
        {
          type: newChannelType,
          name,
          ...(newChannelDescription.trim() && {
            description: newChannelDescription.trim(),
          }),
        },
      );
      setNewChannelModalOpen(false);
      setNewChannelName('');
      setNewChannelDescription('');
      await loadChannels();
      setSelectedChannelId(created.channelId);
      setActiveView('chat');
      setStatusMessage(`Created channel #${created.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create channel');
    } finally {
      setIsCreatingChannel(false);
    }
  }

  async function handleResolveReport(
    reportId: string,
    status: 'reviewed' | 'dismissed',
  ) {
    if (!teamId) return;
    try {
      setError(null);
      const updated = await api.put<ChatReportItem>(
        `/teams/${teamId}/chat/reports/${reportId}`,
        { status },
      );
      setReports((prev) =>
        prev.map((r) => (r.reportId === reportId ? { ...r, ...updated } : r)),
      );
      setStatusMessage(`Marked report as ${status}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update report');
    }
  }

  const filteredReports = useMemo(() => {
    if (reportFilter === 'all') return reports;
    return reports.filter((r) => r.status === reportFilter);
  }, [reports, reportFilter]);

  return (
    <div className="space-y-6">
      <PageHeader
        scopeLabel="SafeSport Threaded Chat"
        scopeTone="pine"
        title={teamDisplayName ? `${teamDisplayName} Chat` : 'Team Chat'}
        subtitle="Team channels, threaded replies, two-deep SafeSport supervised threads, and Apple 1.2 moderation."
        actions={
          <>
            <Button
              variant="primary"
              size="md"
              onClick={() => {
                setSupervisedError(null);
                setSupervisedModalOpen(true);
              }}
            >
              New Supervised Thread
            </Button>
            <RoleGuard allowedRoles={COACH_ROLES} teamId={teamId}>
              <Button
                variant="secondary"
                size="md"
                onClick={() => setNewChannelModalOpen(true)}
              >
                New Channel
              </Button>
            </RoleGuard>
            <RoleGuard allowedRoles={MANAGER_ROLES} teamId={teamId}>
              <Button
                variant={activeView === 'moderation' ? 'accent' : 'secondary'}
                size="md"
                onClick={() => {
                  const next = activeView === 'moderation' ? 'chat' : 'moderation';
                  setActiveView(next);
                  if (next === 'moderation') {
                    void loadReports();
                  }
                }}
              >
                Moderation Queue
                {openReportCount > 0 && (
                  <Badge tone="danger" className="ml-1 tabular-nums">
                    {openReportCount}
                  </Badge>
                )}
              </Button>
            </RoleGuard>
          </>
        }
      />

      {error && (
        <Alert variant="danger" title="Chat Error">
          {error}
        </Alert>
      )}

      {statusMessage && (
        <Alert variant="success">{statusMessage}</Alert>
      )}

      {activeView === 'moderation' ? (
        <RoleGuard allowedRoles={MANAGER_ROLES} teamId={teamId}>
          <Card>
            <CardHeader>
              <div className="space-y-1">
                <CardTitle>Moderation Queue</CardTitle>
                <p className="text-xs text-[var(--sl-ink-muted)]">
                  Review reported chat messages and mark reports reviewed or dismissed.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(['open', 'reviewed', 'dismissed', 'all'] as const).map(
                  (status) => (
                    <Button
                      key={status}
                      variant={reportFilter === status ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={() => setReportFilter(status)}
                    >
                      {status.charAt(0).toUpperCase() + status.slice(1)}
                    </Button>
                  ),
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setActiveView('chat')}
                >
                  Back to Chat
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {isLoadingReports ? (
                <p className="text-sm text-[var(--sl-ink-muted)]">
                  Loading moderation reports...
                </p>
              ) : filteredReports.length === 0 ? (
                <EmptyState
                  title="No moderation reports"
                  description={`There are no ${reportFilter === 'all' ? '' : `${reportFilter} `}reports for this team.`}
                />
              ) : (
                <ul className="space-y-3">
                  {filteredReports.map((report) => (
                    <li
                      key={report.reportId}
                      className="rounded-xl border border-[var(--sl-border)] bg-[var(--sl-surface-subtle)]/40 p-4 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge
                            tone={
                              report.status === 'open'
                                ? 'warning'
                                : report.status === 'reviewed'
                                  ? 'success'
                                  : 'neutral'
                            }
                          >
                            {report.status}
                          </Badge>
                          <span className="text-xs text-[var(--sl-ink-muted)]">
                            Channel: {report.channelId} · Reported{' '}
                            {formatTimestamp(report.createdAt)}
                          </span>
                        </div>
                        {report.status === 'open' && (
                          <div className="flex items-center gap-2">
                            <Button
                              variant="primary"
                              size="sm"
                              onClick={() =>
                                void handleResolveReport(
                                  report.reportId,
                                  'reviewed',
                                )
                              }
                            >
                              Mark Reviewed
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() =>
                                void handleResolveReport(
                                  report.reportId,
                                  'dismissed',
                                )
                              }
                            >
                              Dismiss
                            </Button>
                          </div>
                        )}
                      </div>
                      <p className="text-sm font-semibold text-[var(--sl-ink)]">
                        Reason: {report.reason}
                      </p>
                      {report.messageBody && (
                        <div className="rounded-lg border border-[var(--sl-border)] bg-[var(--sl-surface)] p-3 text-xs text-[var(--sl-ink-muted)]">
                          <span className="font-semibold text-[var(--sl-ink)]">
                            {report.messageAuthorName ?? 'Participant'}:
                          </span>{' '}
                          {report.messageBody}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </RoleGuard>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Channel Sidebar */}
          <Card className="lg:col-span-3">
            <CardHeader>
              <CardTitle>Channels</CardTitle>
              <Badge tone="neutral" className="tabular-nums">
                {channels.length}
              </Badge>
            </CardHeader>
            <CardContent className="p-3 space-y-1.5">
              {isLoadingChannels && channels.length === 0 ? (
                <p className="px-2 py-4 text-sm text-[var(--sl-ink-muted)]">
                  Loading channels...
                </p>
              ) : channels.length === 0 ? (
                <p className="px-2 py-4 text-sm text-[var(--sl-ink-muted)]">
                  No channels available.
                </p>
              ) : (
                <nav aria-label="Team chat channels" className="space-y-1">
                  {channels.map((channel) => {
                    const isActive = channel.channelId === selectedChannelId;
                    return (
                      <button
                        key={channel.channelId}
                        type="button"
                        onClick={() => setSelectedChannelId(channel.channelId)}
                        aria-current={isActive ? 'true' : undefined}
                        className={[
                          'w-full min-h-[44px] text-left rounded-xl px-3 py-2.5 transition-colors flex flex-col gap-1 border',
                          isActive
                            ? 'bg-[var(--sl-pine-soft)] text-[var(--sl-pine)] border-[var(--sl-pine)]/30 font-semibold'
                            : 'bg-transparent text-[var(--sl-ink)] border-transparent hover:bg-[var(--sl-surface-subtle)]',
                        ].join(' ')}
                      >
                        <div className="flex items-center justify-between gap-2 w-full">
                          <span className="truncate text-sm">
                            {getChannelPrefix(channel.type)}
                            {channel.name}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            {channel.isMuted && (
                              <Badge tone="neutral">Muted</Badge>
                            )}
                            {channel.unreadCount > 0 && (
                              <Badge tone="sandstone" className="tabular-nums">
                                {channel.unreadCount}
                              </Badge>
                            )}
                          </div>
                        </div>
                        {channel.type === 'supervised' && (
                          <div>
                            <Badge tone="pine">SafeSport Supervised</Badge>
                          </div>
                        )}
                      </button>
                    );
                  })}
                </nav>
              )}

              {blockedUsers.length > 0 && (
                <div className="pt-3 mt-3 border-t border-[var(--sl-border)] px-2 space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wide text-[var(--sl-ink-muted)]">
                    Blocked Users ({blockedUsers.length})
                  </div>
                  <ul className="space-y-1.5">
                    {blockedUsers.map((entry) => (
                      <li
                        key={entry.targetId}
                        className="flex items-center justify-between gap-2 text-xs text-[var(--sl-ink-muted)]"
                      >
                        <span className="truncate font-mono">
                          {entry.targetId}
                        </span>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => void handleUnblockUser(entry.targetId)}
                        >
                          Unblock
                        </Button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Main Message Timeline */}
          <Card
            className={
              activeThreadParent ? 'lg:col-span-5' : 'lg:col-span-9'
            }
          >
            <CardHeader>
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>
                    {selectedChannel
                      ? `${getChannelPrefix(selectedChannel.type)}${selectedChannel.name}`
                      : 'Select a Channel'}
                  </CardTitle>
                  {selectedChannel?.type === 'supervised' && (
                    <Badge tone="pine">SafeSport Supervised</Badge>
                  )}
                  {selectedChannel?.type === 'announcements' && (
                    <Badge tone="sandstone">Coach Broadcast</Badge>
                  )}
                </div>
                {selectedChannel?.description && (
                  <p className="text-xs text-[var(--sl-ink-muted)]">
                    {selectedChannel.description}
                  </p>
                )}
              </div>

              {selectedChannel && (
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleToggleMute(selectedChannel)}
                  >
                    {selectedChannel.isMuted ? 'Unmute Channel' : 'Mute Channel'}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      void loadMessages(
                        selectedChannel.channelId,
                        latestMessageId,
                      )
                    }
                  >
                    Refresh
                  </Button>
                </div>
              )}
            </CardHeader>

            <CardContent className="space-y-4">
              {!selectedChannel ? (
                <EmptyState
                  title="Choose a channel"
                  description="Select a team channel or start a SafeSport Supervised thread to begin messaging."
                />
              ) : isLoadingMessages ? (
                <p className="text-sm text-[var(--sl-ink-muted)] py-6 text-center">
                  Loading messages...
                </p>
              ) : messages.length === 0 ? (
                <EmptyState
                  title="No messages yet"
                  description="Start the conversation in this channel."
                />
              ) : (
                <ol
                  aria-label="Channel messages"
                  className="space-y-3 max-h-[540px] overflow-y-auto pr-1"
                >
                  {messages.map((msg) => {
                    const isOwn = user?.userId === msg.authorUserId;
                    const canDelete = !msg.isDeleted && (isOwn || isManager);
                    return (
                      <li
                        key={msg.messageId}
                        className="rounded-xl border border-[var(--sl-border)] bg-[var(--sl-surface-subtle)]/35 p-3.5 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-[var(--sl-ink)]">
                              {msg.authorName}
                            </span>
                            <Badge tone="neutral">{msg.authorRole}</Badge>
                          </div>
                          <time className="text-xs text-[var(--sl-ink-muted)] tabular-nums">
                            {formatTimestamp(msg.createdAt)}
                          </time>
                        </div>

                        <p
                          className={
                            msg.isDeleted
                              ? 'text-sm italic text-[var(--sl-ink-muted)]'
                              : 'text-sm text-[var(--sl-ink)] whitespace-pre-wrap break-words'
                          }
                        >
                          {msg.body}
                        </p>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void openThread(msg)}
                          >
                            {msg.replyCount > 0
                              ? `${msg.replyCount} ${msg.replyCount === 1 ? 'reply' : 'replies'}`
                              : 'Reply'}
                          </Button>

                          {!msg.isDeleted && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setReportTarget(msg);
                                setReportReason('');
                              }}
                            >
                              Report
                            </Button>
                          )}

                          {!isOwn && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() =>
                                void handleBlockUser(
                                  msg.authorUserId,
                                  msg.authorName,
                                )
                              }
                            >
                              Block User
                            </Button>
                          )}

                          {canDelete && (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => void handleDeleteMessage(msg)}
                            >
                              Delete
                            </Button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              )}

              {/* Message Composer */}
              {selectedChannel && (
                <div className="pt-3 border-t border-[var(--sl-border)]">
                  {selectedChannel.type === 'announcements' &&
                  !canPostAnnouncements ? (
                    <Alert
                      variant="info"
                      title="Announcement channel — threaded replies enabled"
                    >
                      Only coaches and ride leaders may post top-level
                      announcements. Use <strong>Reply</strong> on any
                      announcement above to ask a question in its thread.
                    </Alert>
                  ) : (
                    <form
                      onSubmit={handlePostMessage}
                      className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-end"
                    >
                      <div className="flex-1">
                        <Input
                          label={`Message ${getChannelPrefix(selectedChannel.type)}${selectedChannel.name}`}
                          value={messageDraft}
                          onChange={(e) => setMessageDraft(e.target.value)}
                          placeholder="Write a message to your team..."
                          maxLength={4000}
                        />
                      </div>
                      <Button
                        type="submit"
                        variant="primary"
                        size="md"
                        disabled={isPosting || !messageDraft.trim()}
                      >
                        {isPosting ? 'Sending...' : 'Send'}
                      </Button>
                    </form>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Threaded Reply Side Panel */}
          {activeThreadParent && (
            <Card className="lg:col-span-4" aria-label="Thread replies">
              <CardHeader>
                <div className="space-y-0.5">
                  <CardTitle>Thread</CardTitle>
                  <p className="text-xs text-[var(--sl-ink-muted)]">
                    Replies to {activeThreadParent.authorName}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setActiveThreadParent(null);
                    setThreadReplies([]);
                  }}
                >
                  Close
                </Button>
              </CardHeader>

              <CardContent className="space-y-4">
                <div className="rounded-xl border border-[var(--sl-pine)]/25 bg-[var(--sl-pine-soft)]/50 p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[var(--sl-ink)]">
                      {activeThreadParent.authorName}
                    </span>
                    <span className="text-[var(--sl-ink-muted)]">
                      {formatTimestamp(activeThreadParent.createdAt)}
                    </span>
                  </div>
                  <p className="text-sm text-[var(--sl-ink)]">
                    {activeThreadParent.body}
                  </p>
                </div>

                {isLoadingReplies ? (
                  <p className="text-sm text-[var(--sl-ink-muted)]">
                    Loading replies...
                  </p>
                ) : threadReplies.length === 0 ? (
                  <p className="text-sm text-[var(--sl-ink-muted)]">
                    No replies yet. Start the thread below.
                  </p>
                ) : (
                  <ol
                    aria-label="Thread reply list"
                    className="space-y-2.5 max-h-[360px] overflow-y-auto pr-1"
                  >
                    {threadReplies.map((reply) => {
                      const isOwn = user?.userId === reply.authorUserId;
                      const canDelete = !reply.isDeleted && (isOwn || isManager);
                      return (
                        <li
                          key={reply.messageId}
                          className="rounded-xl border border-[var(--sl-border)] bg-[var(--sl-surface-subtle)]/35 p-3 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-[var(--sl-ink)]">
                              {reply.authorName}
                            </span>
                            <span className="text-[var(--sl-ink-muted)]">
                              {formatTimestamp(reply.createdAt)}
                            </span>
                          </div>
                          <p
                            className={
                              reply.isDeleted
                                ? 'text-sm italic text-[var(--sl-ink-muted)]'
                                : 'text-sm text-[var(--sl-ink)] whitespace-pre-wrap break-words'
                            }
                          >
                            {reply.body}
                          </p>
                          <div className="flex items-center gap-2">
                            {!reply.isDeleted && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => {
                                  setReportTarget(reply);
                                  setReportReason('');
                                }}
                              >
                                Report
                              </Button>
                            )}
                            {canDelete && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => void handleDeleteMessage(reply)}
                              >
                                Delete
                              </Button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}

                <form
                  onSubmit={handlePostReply}
                  className="pt-3 border-t border-[var(--sl-border)] space-y-2"
                >
                  <Input
                    label="Reply in thread"
                    value={replyDraft}
                    onChange={(e) => setReplyDraft(e.target.value)}
                    placeholder="Write a threaded reply..."
                    maxLength={4000}
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    fullWidth
                    disabled={isPostingReply || !replyDraft.trim()}
                  >
                    {isPostingReply ? 'Posting reply...' : 'Post Reply'}
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* Modal: Create SafeSport Supervised Thread */}
      <Modal
        open={supervisedModalOpen}
        onClose={() => setSupervisedModalOpen(false)}
        title="New SafeSport Supervised Thread"
        dismissible
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setSupervisedModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="create-supervised-thread-form"
              variant="primary"
              size="sm"
              disabled={isCreatingSupervised || !supervisedAthleteId.trim()}
            >
              {isCreatingSupervised
                ? 'Creating...'
                : 'Create Supervised Thread'}
            </Button>
          </>
        }
      >
        <Alert variant="info" title="SafeSport Two-Deep Protection">
          All linked parents/guardians for the selected athlete are
          automatically attached. Private 1-on-1 adult-to-minor threads are
          prohibited — at least one linked guardian or two supervising adults
          are required.
        </Alert>

        {supervisedError && (
          <Alert variant="danger" title="SafeSport Requirement Not Met">
            {supervisedError}
          </Alert>
        )}

        <form
          id="create-supervised-thread-form"
          onSubmit={handleCreateSupervisedThread}
          className="space-y-4"
        >
          {athletes.length > 0 ? (
            <Select
              label="Athlete"
              required
              value={supervisedAthleteId}
              onChange={(e) => setSupervisedAthleteId(e.target.value)}
            >
              <option value="">Select a team athlete...</option>
              {athletes.map((ath) => (
                <option key={ath.athleteId} value={ath.athleteId}>
                  {ath.firstName} {ath.lastName}
                </option>
              ))}
            </Select>
          ) : (
            <Input
              label="Athlete ID"
              required
              value={supervisedAthleteId}
              onChange={(e) => setSupervisedAthleteId(e.target.value)}
              placeholder="ath-123"
            />
          )}

          <Input
            label="Additional Supervising Adult User IDs (optional)"
            value={supervisedAdditionalAdults}
            onChange={(e) => setSupervisedAdditionalAdults(e.target.value)}
            placeholder="coach-2, head-coach-1"
            helperText="Comma-separated user IDs for additional supervising coaches or adults."
          />

          <Input
            label="Thread Name (optional)"
            value={supervisedThreadName}
            onChange={(e) => setSupervisedThreadName(e.target.value)}
            placeholder="e.g., Race Week Check-In"
            maxLength={120}
          />
        </form>
      </Modal>

      {/* Modal: Create Ride Group / Custom Channel */}
      <Modal
        open={newChannelModalOpen}
        onClose={() => setNewChannelModalOpen(false)}
        title="New Team Channel"
        dismissible
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setNewChannelModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="create-chat-channel-form"
              variant="primary"
              size="sm"
              disabled={isCreatingChannel || !newChannelName.trim()}
            >
              {isCreatingChannel ? 'Creating...' : 'Create Channel'}
            </Button>
          </>
        }
      >
        <form
          id="create-chat-channel-form"
          onSubmit={handleCreateChannel}
          className="space-y-4"
        >
          <Select
            label="Channel Type"
            value={newChannelType}
            onChange={(e) =>
              setNewChannelType(e.target.value as 'ride_group' | 'general')
            }
          >
            <option value="ride_group">Ride Group</option>
            <option value="general">General Discussion</option>
          </Select>

          <Input
            label="Channel Name"
            required
            value={newChannelName}
            onChange={(e) => setNewChannelName(e.target.value)}
            placeholder="e.g., varsity-trail-group"
            maxLength={80}
          />

          <Input
            label="Description (optional)"
            value={newChannelDescription}
            onChange={(e) => setNewChannelDescription(e.target.value)}
            placeholder="Coordination for Varsity ride group practices"
            maxLength={300}
          />
        </form>
      </Modal>

      {/* Modal: Report Message (Apple 1.2 Moderation) */}
      <Modal
        open={Boolean(reportTarget)}
        onClose={() => setReportTarget(null)}
        title="Report Message"
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setReportTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="report-chat-message-form"
              variant="danger"
              size="sm"
              disabled={isSubmittingReport || reportReason.trim().length < 3}
            >
              {isSubmittingReport ? 'Submitting...' : 'Submit Report'}
            </Button>
          </>
        }
      >
        {reportTarget && (
          <div className="rounded-lg border border-[var(--sl-border)] bg-[var(--sl-surface-subtle)]/50 p-3 text-xs text-[var(--sl-ink-muted)]">
            <span className="font-semibold text-[var(--sl-ink)]">
              {reportTarget.authorName}:
            </span>{' '}
            {reportTarget.body}
          </div>
        )}

        <form
          id="report-chat-message-form"
          onSubmit={handleSubmitReport}
          className="space-y-3"
        >
          <Input
            label="Reason for report"
            required
            minLength={3}
            maxLength={500}
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            placeholder="Describe the safety or conduct concern..."
          />
        </form>
      </Modal>
    </div>
  );
}

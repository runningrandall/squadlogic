import { trace } from '../../test-utils/trace.js';
import { ChatService } from '../chat-service.js';
import type { Athlete } from '../../domain/athlete.js';
import {
  generateSortableMessageId,
  REMOVED_MESSAGE_PLACEHOLDER,
  SAFESPORT_SUPERVISION_ERROR_CODE,
  type ChatChannel,
  type ChatMessage,
  type ChatMuteBlock,
  type ChatReadCursor,
  type ChatReport,
} from '../../domain/chat.js';
import type { GuardianLink } from '../../domain/guardian-link.js';
import type { TeamMember } from '../../domain/team-member.js';
import {
  ForbiddenError,
  NotFoundError,
  UnprocessableEntityError,
  ValidationError,
} from '../../lib/errors.js';
import type { AthleteRepository } from '../../ports/athlete-repository.js';
import type { ChatRepository } from '../../ports/chat-repository.js';
import type { EventPublisher } from '../../ports/event-publisher.js';
import type { GuardianLinkRepository } from '../../ports/guardian-link-repository.js';
import type { TeamMemberRepository } from '../../ports/team-member-repository.js';

function createInMemoryChatRepo(): ChatRepository & {
  channels: Map<string, ChatChannel>;
  messages: Map<string, ChatMessage>;
  reports: Map<string, ChatReport>;
  muteBlocks: Map<string, ChatMuteBlock>;
  cursors: Map<string, ChatReadCursor>;
} {
  const channels = new Map<string, ChatChannel>();
  const messages = new Map<string, ChatMessage>();
  const reports = new Map<string, ChatReport>();
  const muteBlocks = new Map<string, ChatMuteBlock>();
  const cursors = new Map<string, ChatReadCursor>();
  let tick = 0;
  const nextIso = () =>
    new Date(Date.parse('2026-12-14T00:00:00.000Z') + ++tick * 1000).toISOString();

  return {
    channels,
    messages,
    reports,
    muteBlocks,
    cursors,
    async getChannel(orgId, teamId, channelId) {
      return channels.get(`${orgId}#${teamId}#${channelId}`) ?? null;
    },
    async putChannel(input) {
      const now = nextIso();
      const record: ChatChannel = {
        ...input,
        createdAt: now,
        updatedAt: now,
      };
      channels.set(
        `${input.organizationId}#${input.teamId}#${input.channelId}`,
        record,
      );
      return record;
    },
    async listChannelsByTeam(orgId, teamId) {
      const prefix = `${orgId}#${teamId}#`;
      return [...channels.entries()]
        .filter(([k]) => k.startsWith(prefix))
        .map(([, v]) => v);
    },
    async updateChannelLastMessageAt(orgId, teamId, channelId, lastMessageAt) {
      const key = `${orgId}#${teamId}#${channelId}`;
      const existing = channels.get(key);
      if (existing) {
        channels.set(key, { ...existing, lastMessageAt, updatedAt: nextIso() });
      }
    },
    async updateChannelParticipants(orgId, teamId, channelId, participantUserIds) {
      const key = `${orgId}#${teamId}#${channelId}`;
      const existing = channels.get(key);
      if (!existing) return null;
      const updated: ChatChannel = {
        ...existing,
        participantUserIds,
        updatedAt: nextIso(),
      };
      channels.set(key, updated);
      return updated;
    },
    async createMessage(input) {
      const now = nextIso();
      const msg: ChatMessage = {
        ...input,
        replyCount: 0,
        reportedCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      messages.set(
        `${input.organizationId}#${input.channelId}#${input.messageId}`,
        msg,
      );
      return msg;
    },
    async getMessage(orgId, channelId, messageId) {
      return messages.get(`${orgId}#${channelId}#${messageId}`) ?? null;
    },
    async listMessagesByChannel(orgId, channelId, options) {
      const prefix = `${orgId}#${channelId}#`;
      return [...messages.entries()]
        .filter(([k]) => k.startsWith(prefix))
        .map(([, v]) => v)
        .sort((a, b) => a.messageId.localeCompare(b.messageId))
        .filter((m) => !options?.after || m.messageId > options.after);
    },
    async listReplies(orgId, channelId, parentMessageId) {
      const prefix = `${orgId}#${channelId}#`;
      return [...messages.entries()]
        .filter(([k]) => k.startsWith(prefix))
        .map(([, v]) => v)
        .filter((m) => m.parentMessageId === parentMessageId)
        .sort((a, b) => a.messageId.localeCompare(b.messageId));
    },
    async incrementReplyCount(orgId, channelId, messageId) {
      const key = `${orgId}#${channelId}#${messageId}`;
      const existing = messages.get(key);
      if (existing) {
        messages.set(key, {
          ...existing,
          replyCount: existing.replyCount + 1,
        });
      }
    },
    async incrementReportedCount(orgId, channelId, messageId) {
      const key = `${orgId}#${channelId}#${messageId}`;
      const existing = messages.get(key);
      if (existing) {
        messages.set(key, {
          ...existing,
          reportedCount: existing.reportedCount + 1,
        });
      }
    },
    async softDeleteMessage(orgId, channelId, messageId, deletedByUserId, deletedAt) {
      const key = `${orgId}#${channelId}#${messageId}`;
      const existing = messages.get(key);
      if (!existing) return null;
      const updated: ChatMessage = {
        ...existing,
        deletedAt,
        deletedByUserId,
        updatedAt: nextIso(),
      };
      messages.set(key, updated);
      return updated;
    },
    async createReport(input) {
      const now = nextIso();
      const report: ChatReport = {
        ...input,
        status: 'open',
        createdAt: now,
        updatedAt: now,
      };
      reports.set(
        `${input.organizationId}#${input.teamId}#${input.reportId}`,
        report,
      );
      return report;
    },
    async getReport(orgId, teamId, reportId) {
      return reports.get(`${orgId}#${teamId}#${reportId}`) ?? null;
    },
    async listReportsByTeam(orgId, teamId) {
      const prefix = `${orgId}#${teamId}#`;
      return [...reports.entries()]
        .filter(([k]) => k.startsWith(prefix))
        .map(([, v]) => v);
    },
    async updateReportStatus(orgId, teamId, reportId, status, reviewedByUserId, reviewedAt) {
      const key = `${orgId}#${teamId}#${reportId}`;
      const existing = reports.get(key);
      if (!existing) return null;
      const updated: ChatReport = {
        ...existing,
        status,
        reviewedByUserId,
        reviewedAt,
        updatedAt: nextIso(),
      };
      reports.set(key, updated);
      return updated;
    },
    async putMuteBlock(input) {
      const record: ChatMuteBlock = { ...input, createdAt: nextIso() };
      muteBlocks.set(
        `${input.organizationId}#${input.userId}#${input.kind}#${input.targetId}`,
        record,
      );
      return record;
    },
    async deleteMuteBlock(orgId, userId, kind, targetId) {
      muteBlocks.delete(`${orgId}#${userId}#${kind}#${targetId}`);
    },
    async listMuteBlocksByUser(orgId, userId, kind) {
      const prefix = `${orgId}#${userId}#`;
      return [...muteBlocks.entries()]
        .filter(([k]) => k.startsWith(prefix))
        .map(([, v]) => v)
        .filter((r) => !kind || r.kind === kind);
    },
    async putReadCursor(input) {
      cursors.set(
        `${input.organizationId}#${input.userId}#${input.channelId}`,
        input,
      );
      return input;
    },
    async listReadCursorsByUser(orgId, userId) {
      const prefix = `${orgId}#${userId}#`;
      return [...cursors.entries()]
        .filter(([k]) => k.startsWith(prefix))
        .map(([, v]) => v);
    },
  };
}

const sampleAthlete: Athlete = {
  athleteId: 'ath-1',
  organizationId: 'org-1',
  firstName: 'Maya',
  lastName: 'Lin',
  email: 'maya@example.com',
  phone: '',
  dateOfBirth: '2011-05-10',
  positions: [],
  jerseyNumber: null,
  status: 'active',
  emergencyContactName: null,
  emergencyContactPhone: null,
  userId: 'ath-user-1',
  notes: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const activeMembership: TeamMember = {
  teamMemberId: 'tm-1',
  organizationId: 'org-1',
  teamId: 'team-1',
  memberId: 'ath-1',
  memberType: 'athlete',
  role: 'player',
  status: 'active',
  joinedAt: '2026-01-01T00:00:00.000Z',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('ChatService', () => {
  let chatRepo: ReturnType<typeof createInMemoryChatRepo>;
  let athleteRepo: { getById: ReturnType<typeof vi.fn> };
  let teamMemberRepo: { getByTeamAndMember: ReturnType<typeof vi.fn> };
  let guardianLinkRepo: { listByAthlete: ReturnType<typeof vi.fn> };
  let eventPublisher: { publish: ReturnType<typeof vi.fn> };
  let service: ChatService;

  beforeEach(() => {
    vi.clearAllMocks();
    chatRepo = createInMemoryChatRepo();
    athleteRepo = { getById: vi.fn() };
    teamMemberRepo = { getByTeamAndMember: vi.fn() };
    guardianLinkRepo = { listByAthlete: vi.fn() };
    eventPublisher = { publish: vi.fn().mockResolvedValue(undefined) };

    service = new ChatService(
      chatRepo,
      athleteRepo as unknown as AthleteRepository,
      teamMemberRepo as unknown as TeamMemberRepository,
      guardianLinkRepo as unknown as GuardianLinkRepository,
      eventPublisher as unknown as EventPublisher,
    );
  });

  it('auto-seeds #announcements and #general, sorts channels, and enforces announcement top-level vs reply permissions', async () => {
    trace("FR-027-AC-1");
    const seeded = await service.listChannels(
      'org-1',
      'team-1',
      'coach-1',
      'RideLeader',
    );
    expect(seeded.map((c) => c.channelId)).toEqual(['announcements', 'general']);
    expect(seeded[0]!.unreadCount).toBe(0);
    expect(seeded[0]!.isMuted).toBe(false);

    // Calling again does not duplicate defaults
    const seededAgain = await service.listChannels(
      'org-1',
      'team-1',
      'coach-1',
      'RideLeader',
    );
    expect(seededAgain).toHaveLength(2);

    // Coach can create ride_group channel; Parent cannot
    await expect(
      service.createChannel('org-1', 'team-1', 'parent-1', 'Parent', {
        type: 'ride_group',
        name: 'Varsity',
      }),
    ).rejects.toThrow(ForbiddenError);

    const varsity = await service.createChannel(
      'org-1',
      'team-1',
      'coach-1',
      'RideLeader',
      {
        type: 'ride_group',
        name: 'Varsity',
        description: 'Varsity trail riders',
        groupId: 'grp-1',
      },
    );
    expect(varsity.type).toBe('ride_group');

    // Parent & Athlete are rejected from top-level posts on #announcements
    await expect(
      service.postMessage(
        'org-1',
        'team-1',
        'announcements',
        { userId: 'parent-1', name: 'Parent', role: 'Parent' },
        { body: 'Unauthorized broadcast' },
      ),
    ).rejects.toThrow(ForbiddenError);

    await expect(
      service.postMessage(
        'org-1',
        'team-1',
        'announcements',
        { userId: 'ath-user-1', name: 'Maya', role: 'Athlete' },
        { body: 'Unauthorized athlete broadcast' },
      ),
    ).rejects.toThrow(ForbiddenError);

    // RideLeader posts top-level announcement, Parent replies in thread
    const announcement = await service.postMessage(
      'org-1',
      'team-1',
      'announcements',
      { userId: 'coach-1', name: 'Coach', role: 'RideLeader' },
      { body: 'Practice starts at 4:30 PM!' },
    );
    const parentReply = await service.postMessage(
      'org-1',
      'team-1',
      'announcements',
      { userId: 'parent-1', name: 'Parent', role: 'Parent' },
      { body: 'Thanks! Bringing extra water.', parentMessageId: announcement.messageId },
    );
    expect(parentReply.parentMessageId).toBe(announcement.messageId);
  });

  it('auto-attaches linked Parent guardians and rejects any 1-on-1 adult-to-minor supervised thread with 422 SAFESPORT_SUPERVISION_REQUIRED', async () => {
    trace("FR-027-AC-2");
    athleteRepo.getById.mockResolvedValue(sampleAthlete);
    teamMemberRepo.getByTeamAndMember.mockResolvedValue(activeMembership);

    // 0 linked parents + 0 additional adults -> 1 adult + 1 minor -> 422
    guardianLinkRepo.listByAthlete.mockResolvedValueOnce([]);
    try {
      await service.createSupervisedThread(
        'org-1',
        'team-1',
        'coach-1',
        'RideLeader',
        { athleteId: 'ath-1' },
      );
      expect.unreachable('Expected UnprocessableEntityError');
    } catch (err) {
      expect(err).toBeInstanceOf(UnprocessableEntityError);
      expect((err as UnprocessableEntityError).code).toBe(
        SAFESPORT_SUPERVISION_ERROR_CODE,
      );
    }

    // Attempt to bypass by listing self or minor in additionalAdultUserIds -> still 422
    guardianLinkRepo.listByAthlete.mockResolvedValueOnce([]);
    await expect(
      service.createSupervisedThread('org-1', 'team-1', 'coach-1', 'RideLeader', {
        athleteId: 'ath-1',
        additionalAdultUserIds: ['coach-1', 'ath-user-1'],
      }),
    ).rejects.toThrow(UnprocessableEntityError);

    // Athlete with only 1 adult coach and no linked parent -> 422
    guardianLinkRepo.listByAthlete.mockResolvedValueOnce([]);
    await expect(
      service.createSupervisedThread('org-1', 'team-1', 'ath-user-1', 'Athlete', {
        athleteId: 'ath-1',
        additionalAdultUserIds: ['coach-1'],
      }),
    ).rejects.toThrow(UnprocessableEntityError);

    // Linked parent auto-attached (revoked links ignored) -> succeeds with coach + active parent + athlete
    const links: GuardianLink[] = [
      {
        organizationId: 'org-1',
        parentUserId: 'parent-1',
        athleteId: 'ath-1',
        relationship: 'parent',
        status: 'active',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        organizationId: 'org-1',
        parentUserId: 'revoked-parent',
        athleteId: 'ath-1',
        relationship: 'guardian',
        status: 'revoked',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    guardianLinkRepo.listByAthlete.mockResolvedValueOnce(links);
    const parentSupervised = await service.createSupervisedThread(
      'org-1',
      'team-1',
      'coach-1',
      'RideLeader',
      { athleteId: 'ath-1' },
    );
    expect(parentSupervised.type).toBe('supervised');
    expect(parentSupervised.name).toBe('Supervised: Maya Lin');
    expect(parentSupervised.participantUserIds).toEqual(
      expect.arrayContaining(['coach-1', 'parent-1', 'ath-user-1']),
    );
    expect(parentSupervised.participantUserIds).not.toContain('revoked-parent');

    // Two-deep adult supervision (2 coaches even with 0 linked parents) -> succeeds
    guardianLinkRepo.listByAthlete.mockResolvedValueOnce([]);
    const twoDeep = await service.createSupervisedThread(
      'org-1',
      'team-1',
      'coach-1',
      'RideLeader',
      {
        athleteId: 'ath-1',
        additionalAdultUserIds: ['coach-2'],
        name: 'Maya Race Check-In',
      },
    );
    expect(twoDeep.name).toBe('Maya Race Check-In');
    expect(twoDeep.participantUserIds).toEqual(
      expect.arrayContaining(['coach-1', 'coach-2', 'ath-user-1']),
    );

    // Visibility isolation: non-participant RideLeader cannot view supervised thread;
    // OrgAdmin/TeamAdmin audit reviewer CAN view it
    const outsiderChannels = await service.listChannels(
      'org-1',
      'team-1',
      'coach-outsider',
      'RideLeader',
    );
    expect(
      outsiderChannels.some((c) => c.channelId === parentSupervised.channelId),
    ).toBe(false);

    await expect(
      service.listMessages(
        'org-1',
        'team-1',
        parentSupervised.channelId,
        'coach-outsider',
        'RideLeader',
      ),
    ).rejects.toThrow(ForbiddenError);

    const adminChannels = await service.listChannels(
      'org-1',
      'team-1',
      'org-admin-1',
      'OrgAdmin',
    );
    expect(
      adminChannels.some((c) => c.channelId === parentSupervised.channelId),
    ).toBe(true);

    // Missing athlete or athlete not on team -> 404
    athleteRepo.getById.mockResolvedValueOnce(null);
    await expect(
      service.createSupervisedThread('org-1', 'team-1', 'coach-1', 'RideLeader', {
        athleteId: 'missing',
      }),
    ).rejects.toThrow(NotFoundError);

    athleteRepo.getById.mockResolvedValueOnce(sampleAthlete);
    teamMemberRepo.getByTeamAndMember.mockResolvedValueOnce(null);
    await expect(
      service.createSupervisedThread('org-1', 'team-1', 'coach-1', 'RideLeader', {
        athleteId: 'ath-1',
      }),
    ).rejects.toThrow(NotFoundError);
  });

  it('supports threaded replies, ?after= incremental sync, replyCount, unread read cursors, and ChatMessagePosted events', async () => {
    trace("FR-027-AC-3");
    // Direct post auto-seeds default #general channel
    const msg1 = await service.postMessage(
      'org-1',
      'team-1',
      'general',
      { userId: 'coach-1', name: 'Coach', role: 'RideLeader' },
      { body: 'First message' },
    );
    expect(eventPublisher.publish).toHaveBeenCalledWith(
      'ChatMessagePosted',
      expect.objectContaining({
        organizationId: 'org-1',
        teamId: 'team-1',
        channelId: 'general',
        messageId: msg1.messageId,
        parentMessageId: null,
      }),
    );

    // EventBridge publish failure is swallowed gracefully
    eventPublisher.publish.mockRejectedValueOnce(new Error('EB down'));
    const msg2 = await service.postMessage(
      'org-1',
      'team-1',
      'general',
      { userId: 'coach-1', name: 'Coach', role: 'RideLeader' },
      { body: 'Second message' },
    );

    // Threaded reply increments replyCount
    const reply1 = await service.postMessage(
      'org-1',
      'team-1',
      'general',
      { userId: 'parent-1', name: 'Parent', role: 'Parent' },
      { body: 'Reply to first', parentMessageId: msg1.messageId },
    );

    // Replying to a reply is rejected (single-level threads)
    await expect(
      service.postMessage(
        'org-1',
        'team-1',
        'general',
        { userId: 'coach-1', name: 'Coach', role: 'RideLeader' },
        { body: 'Nested reply', parentMessageId: reply1.messageId },
      ),
    ).rejects.toThrow(ValidationError);

    // Replying to missing parent throws 404
    await expect(
      service.postMessage(
        'org-1',
        'team-1',
        'general',
        { userId: 'coach-1', name: 'Coach', role: 'RideLeader' },
        { body: 'Orphan reply', parentMessageId: 'nonexistent' },
      ),
    ).rejects.toThrow(NotFoundError);

    // List top-level messages excludes replies and supports limit + after cursor
    const allTop = await service.listMessages(
      'org-1',
      'team-1',
      'general',
      'parent-1',
      'Parent',
    );
    expect(allTop.items.map((m) => m.messageId)).toEqual([
      msg1.messageId,
      msg2.messageId,
    ]);
    expect(allTop.items[0]!.replyCount).toBe(1);
    expect(allTop.latestMessageId).toBe(msg2.messageId);

    const limitedInitial = await service.listMessages(
      'org-1',
      'team-1',
      'general',
      'parent-1',
      'Parent',
      { limit: 1 },
    );
    expect(limitedInitial.items.map((m) => m.messageId)).toEqual([msg2.messageId]);

    const afterFirst = await service.listMessages(
      'org-1',
      'team-1',
      'general',
      'parent-1',
      'Parent',
      { after: msg1.messageId, limit: 1 },
    );
    expect(afterFirst.items.map((m) => m.messageId)).toEqual([msg2.messageId]);

    // List replies returns parent and chronological replies
    const thread = await service.listReplies(
      'org-1',
      'team-1',
      'general',
      msg1.messageId,
      'parent-1',
      'Parent',
    );
    expect(thread.parent.messageId).toBe(msg1.messageId);
    expect(thread.items).toHaveLength(1);
    expect(thread.items[0]!.messageId).toBe(reply1.messageId);

    await expect(
      service.listReplies(
        'org-1',
        'team-1',
        'general',
        'missing-msg',
        'parent-1',
        'Parent',
      ),
    ).rejects.toThrow(NotFoundError);

    // Unread tracking before and after markChannelRead
    let channels = await service.listChannels(
      'org-1',
      'team-1',
      'parent-1',
      'Parent',
    );
    const generalBefore = channels.find((c) => c.channelId === 'general')!;
    expect(generalBefore.unreadCount).toBe(2);

    await service.markChannelRead(
      'org-1',
      'team-1',
      'general',
      'parent-1',
      'Parent',
      msg2.messageId,
    );
    channels = await service.listChannels(
      'org-1',
      'team-1',
      'parent-1',
      'Parent',
    );
    const generalAfter = channels.find((c) => c.channelId === 'general')!;
    expect(generalAfter.unreadCount).toBe(0);

    // Missing channel throws 404
    await expect(
      service.listMessages('org-1', 'team-1', 'no-such-ch', 'parent-1', 'Parent'),
    ).rejects.toThrow(NotFoundError);

    // Sortable message IDs are monotonically ordered
    expect(generateSortableMessageId(1000) < generateSortableMessageId(2000)).toBe(
      true,
    );
  });

  it('enforces immutable soft-delete audit retention, Apple 1.2 reporting/triage, muting, and user blocking', async () => {
    trace("FR-027-AC-4");
    const msg = await service.postMessage(
      'org-1',
      'team-1',
      'general',
      { userId: 'u-author', name: 'Rider', role: 'Athlete' },
      { body: 'Original sensitive content' },
    );

    // Another non-manager cannot delete someone else's message
    await expect(
      service.deleteMessage(
        'org-1',
        'team-1',
        'general',
        msg.messageId,
        'other-parent',
        'Parent',
      ),
    ).rejects.toThrow(ForbiddenError);

    // Report message
    const report = await service.reportMessage(
      'org-1',
      'team-1',
      'general',
      msg.messageId,
      'other-parent',
      'Parent',
      { reason: 'Unsportsmanlike comment' },
    );
    expect(report.status).toBe('open');
    const storedAfterReport = await chatRepo.getMessage(
      'org-1',
      'general',
      msg.messageId,
    );
    expect(storedAfterReport?.reportedCount).toBe(1);

    // Report missing message -> 404
    await expect(
      service.reportMessage(
        'org-1',
        'team-1',
        'general',
        'missing',
        'other-parent',
        'Parent',
        { reason: 'Missing' },
      ),
    ).rejects.toThrow(NotFoundError);

    // Non-manager cannot view or resolve reports
    await expect(
      service.listReports('org-1', 'team-1', 'RideLeader'),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.resolveReport('org-1', 'team-1', report.reportId, 'rl-1', 'RideLeader', {
        status: 'reviewed',
      }),
    ).rejects.toThrow(ForbiddenError);

    // Manager lists and resolves reports
    const openReports = await service.listReports(
      'org-1',
      'team-1',
      'TeamManager',
      'open',
    );
    expect(openReports).toHaveLength(1);
    expect(openReports[0]!.messageBody).toBe('Original sensitive content');

    const resolved = await service.resolveReport(
      'org-1',
      'team-1',
      report.reportId,
      'mgr-1',
      'TeamManager',
      { status: 'reviewed' },
    );
    expect(resolved.status).toBe('reviewed');
    expect(resolved.reviewedByUserId).toBe('mgr-1');

    await expect(
      service.resolveReport(
        'org-1',
        'team-1',
        'missing-report',
        'mgr-1',
        'TeamManager',
        { status: 'dismissed' },
      ),
    ).rejects.toThrow(NotFoundError);

    // Manager soft-deletes message: API masks body & strips originalBody, DynamoDB retains originalBody!
    const deletedPublic = await service.deleteMessage(
      'org-1',
      'team-1',
      'general',
      msg.messageId,
      'mgr-1',
      'TeamManager',
    );
    expect(deletedPublic.body).toBe(REMOVED_MESSAGE_PLACEHOLDER);
    expect(deletedPublic.isDeleted).toBe(true);
    expect('originalBody' in deletedPublic).toBe(false);

    const storedAfterDelete = await chatRepo.getMessage(
      'org-1',
      'general',
      msg.messageId,
    );
    expect(storedAfterDelete?.originalBody).toBe('Original sensitive content');
    expect(storedAfterDelete?.deletedByUserId).toBe('mgr-1');

    // Deleting missing message -> 404
    await expect(
      service.deleteMessage('org-1', 'team-1', 'general', 'missing', 'mgr-1', 'TeamManager'),
    ).rejects.toThrow(NotFoundError);

    // Channel mute & unmute
    await service.setChannelMute('org-1', 'other-parent', 'general');
    let channels = await service.listChannels(
      'org-1',
      'team-1',
      'other-parent',
      'Parent',
    );
    expect(channels.find((c) => c.channelId === 'general')?.isMuted).toBe(true);
    await service.removeChannelMute('org-1', 'other-parent', 'general');
    channels = await service.listChannels(
      'org-1',
      'team-1',
      'other-parent',
      'Parent',
    );
    expect(channels.find((c) => c.channelId === 'general')?.isMuted).toBe(false);

    // Block user hides their messages from blocker without affecting others
    await expect(
      service.blockUser('org-1', 'other-parent', 'other-parent'),
    ).rejects.toThrow(ValidationError);

    const msg2 = await service.postMessage(
      'org-1',
      'team-1',
      'general',
      { userId: 'u-author', name: 'Rider', role: 'Athlete' },
      { body: 'Another message from Rider' },
    );
    await service.blockUser('org-1', 'other-parent', 'u-author');
    expect(await service.listBlockedUsers('org-1', 'other-parent')).toHaveLength(1);

    const blockerFeed = await service.listMessages(
      'org-1',
      'team-1',
      'general',
      'other-parent',
      'Parent',
    );
    expect(blockerFeed.items.some((m) => m.messageId === msg2.messageId)).toBe(false);

    // Unblock restores visibility
    await service.unblockUser('org-1', 'other-parent', 'u-author');
    const unblockedFeed = await service.listMessages(
      'org-1',
      'team-1',
      'general',
      'other-parent',
      'Parent',
    );
    expect(unblockedFeed.items.some((m) => m.messageId === msg2.messageId)).toBe(true);
  });

  it('manages ride_group and supervised channel members with SafeSport supervision guardrails', async () => {
    trace("FR-027-AC-2");
    // Creating a channel with participantUserIds deduplicates and always includes creator
    const rideGroup = await service.createChannel(
      'org-1',
      'team-1',
      'coach-1',
      'RideLeader',
      {
        type: 'ride_group',
        name: 'JV Trail',
        participantUserIds: ['rider-1', 'coach-1', 'rider-1'],
      },
    );
    expect(rideGroup.participantUserIds).toEqual(['coach-1', 'rider-1']);

    // Non-coach cannot add or remove channel members
    await expect(
      service.addChannelMember(
        'org-1',
        'team-1',
        rideGroup.channelId,
        'parent-1',
        'Parent',
        'rider-2',
      ),
    ).rejects.toThrow(ForbiddenError);
    await expect(
      service.removeChannelMember(
        'org-1',
        'team-1',
        rideGroup.channelId,
        'parent-1',
        'Parent',
        'rider-1',
      ),
    ).rejects.toThrow(ForbiddenError);

    // Rejects default team-wide channels (both before and after seeding)
    await expect(
      service.addChannelMember(
        'org-1',
        'team-1',
        'announcements',
        'coach-1',
        'RideLeader',
        'rider-2',
      ),
    ).rejects.toThrow(ValidationError);

    await service.listChannels('org-1', 'team-1', 'coach-1', 'RideLeader');
    await expect(
      service.addChannelMember(
        'org-1',
        'team-1',
        'general',
        'coach-1',
        'RideLeader',
        'rider-2',
      ),
    ).rejects.toThrow(ValidationError);
    await expect(
      service.removeChannelMember(
        'org-1',
        'team-1',
        'announcements',
        'coach-1',
        'RideLeader',
        'rider-1',
      ),
    ).rejects.toThrow(ValidationError);

    // Missing channel throws 404
    await expect(
      service.addChannelMember(
        'org-1',
        'team-1',
        'missing-ch',
        'coach-1',
        'RideLeader',
        'rider-2',
      ),
    ).rejects.toThrow(NotFoundError);
    await expect(
      service.removeChannelMember(
        'org-1',
        'team-1',
        'missing-ch',
        'coach-1',
        'RideLeader',
        'rider-2',
      ),
    ).rejects.toThrow(NotFoundError);

    // Add & deduplicate members on ride_group (including channel created without participantUserIds)
    const emptyRideGroup = await service.createChannel(
      'org-1',
      'team-1',
      'coach-1',
      'RideLeader',
      { type: 'ride_group', name: 'Open Group' },
    );
    const addedFirst = await service.addChannelMember(
      'org-1',
      'team-1',
      emptyRideGroup.channelId,
      'coach-1',
      'RideLeader',
      'rider-2',
    );
    expect(addedFirst.participantUserIds).toEqual(['rider-2']);

    const dedupedAdd = await service.addChannelMember(
      'org-1',
      'team-1',
      rideGroup.channelId,
      'coach-1',
      'RideLeader',
      'rider-1',
    );
    expect(dedupedAdd.participantUserIds).toEqual(['coach-1', 'rider-1']);

    const addedRideMember = await service.addChannelMember(
      'org-1',
      'team-1',
      rideGroup.channelId,
      'coach-1',
      'RideLeader',
      'rider-2',
    );
    expect(addedRideMember.participantUserIds).toEqual([
      'coach-1',
      'rider-1',
      'rider-2',
    ]);

    // Remove members freely on ride_group (even down to empty)
    const removedOne = await service.removeChannelMember(
      'org-1',
      'team-1',
      emptyRideGroup.channelId,
      'coach-1',
      'RideLeader',
      'rider-2',
    );
    expect(removedOne.participantUserIds).toEqual([]);

    // Supervised thread member add/remove + SafeSport guardrails
    athleteRepo.getById.mockResolvedValue(sampleAthlete);
    teamMemberRepo.getByTeamAndMember.mockResolvedValue(activeMembership);
    const twoGuardians: GuardianLink[] = [
      {
        organizationId: 'org-1',
        parentUserId: 'parent-1',
        athleteId: 'ath-1',
        relationship: 'parent',
        status: 'active',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        organizationId: 'org-1',
        parentUserId: 'parent-2',
        athleteId: 'ath-1',
        relationship: 'parent',
        status: 'active',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];
    guardianLinkRepo.listByAthlete.mockResolvedValue(twoGuardians);

    const supervised = await service.createSupervisedThread(
      'org-1',
      'team-1',
      'coach-1',
      'RideLeader',
      { athleteId: 'ath-1' },
    );

    // Adding an extra coach to supervised thread succeeds
    const withCoach2 = await service.addChannelMember(
      'org-1',
      'team-1',
      supervised.channelId,
      'coach-1',
      'RideLeader',
      'coach-2',
    );
    expect(withCoach2.participantUserIds).toContain('coach-2');

    // Blocking removal of minor athlete -> 400 ValidationError
    await expect(
      service.removeChannelMember(
        'org-1',
        'team-1',
        supervised.channelId,
        'coach-1',
        'RideLeader',
        'ath-user-1',
      ),
    ).rejects.toThrow(ValidationError);

    // Removing extra coach succeeds while linked guardians remain
    const afterRemovingCoach2 = await service.removeChannelMember(
      'org-1',
      'team-1',
      supervised.channelId,
      'coach-1',
      'RideLeader',
      'coach-2',
    );
    expect(afterRemovingCoach2.participantUserIds).not.toContain('coach-2');

    // Removing parent-2 succeeds because parent-1 remains
    const afterRemovingParent2 = await service.removeChannelMember(
      'org-1',
      'team-1',
      supervised.channelId,
      'coach-1',
      'RideLeader',
      'parent-2',
    );
    expect(afterRemovingParent2.participantUserIds).not.toContain('parent-2');
    expect(afterRemovingParent2.participantUserIds).toContain('parent-1');

    // Removing the LAST linked Parent -> 422 SAFESPORT_SUPERVISION_REQUIRED
    try {
      await service.removeChannelMember(
        'org-1',
        'team-1',
        supervised.channelId,
        'coach-1',
        'RideLeader',
        'parent-1',
      );
      expect.unreachable('Expected UnprocessableEntityError');
    } catch (err) {
      expect(err).toBeInstanceOf(UnprocessableEntityError);
      expect((err as UnprocessableEntityError).code).toBe(
        SAFESPORT_SUPERVISION_ERROR_CODE,
      );
    }

    // Supervised thread with missing athleteId still blocks removal cleanly
    const orphanSupervised = await chatRepo.putChannel({
      organizationId: 'org-1',
      teamId: 'team-1',
      channelId: 'sup-no-athlete',
      type: 'supervised',
      name: 'Orphan Supervised',
      createdByUserId: 'coach-1',
    });
    await expect(
      service.removeChannelMember(
        'org-1',
        'team-1',
        orphanSupervised.channelId,
        'coach-1',
        'RideLeader',
        'coach-1',
      ),
    ).rejects.toThrow(UnprocessableEntityError);

    // Concurrent channel deletion during updateChannelParticipants -> 404
    const updateSpy = vi
      .spyOn(chatRepo, 'updateChannelParticipants')
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    await expect(
      service.addChannelMember(
        'org-1',
        'team-1',
        rideGroup.channelId,
        'coach-1',
        'RideLeader',
        'rider-3',
      ),
    ).rejects.toThrow(NotFoundError);
    await expect(
      service.removeChannelMember(
        'org-1',
        'team-1',
        rideGroup.channelId,
        'coach-1',
        'RideLeader',
        'rider-1',
      ),
    ).rejects.toThrow(NotFoundError);
    updateSpy.mockRestore();
  });
});

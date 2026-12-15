import { randomUUID } from 'node:crypto';
import type { UserRole } from '../domain/auth.js';
import {
  generateSortableMessageId,
  SAFESPORT_SUPERVISION_ERROR_CODE,
  toPublicChatMessage,
  type ChatChannel,
  type ChatChannelSummary,
  type ChatMessage,
  type ChatMuteBlock,
  type ChatReadCursor,
  type ChatReport,
  type ChatReportStatus,
  type ChatReportView,
  type CreateChatChannelDto,
  type CreateSupervisedThreadDto,
  type PostChatMessageDto,
  type PublicChatMessage,
  type ReportChatMessageDto,
  type ResolveChatReportDto,
} from '../domain/chat.js';
import {
  ForbiddenError,
  NotFoundError,
  UnprocessableEntityError,
  ValidationError,
} from '../lib/errors.js';
import { logger } from '../lib/logger.js';
import {
  COACH_ROLES,
  MANAGER_ROLES,
  TEAM_ADMIN_ROLES,
} from '../lib/team-scoping.js';
import type { AthleteRepository } from '../ports/athlete-repository.js';
import type { ChatRepository } from '../ports/chat-repository.js';
import type { EventPublisher } from '../ports/event-publisher.js';
import type { GuardianLinkRepository } from '../ports/guardian-link-repository.js';
import type { TeamMemberRepository } from '../ports/team-member-repository.js';

export interface ChatAuthor {
  userId: string;
  name: string;
  role: UserRole;
}

export interface ListMessagesResult {
  items: PublicChatMessage[];
  latestMessageId?: string;
}

export interface ListRepliesResult {
  parent: PublicChatMessage;
  items: PublicChatMessage[];
}

const DEFAULT_CHANNELS: ReadonlyArray<{
  channelId: 'announcements' | 'general';
  type: 'announcements' | 'general';
  name: string;
  description: string;
}> = [
  {
    channelId: 'announcements',
    type: 'announcements',
    name: 'Announcements',
    description:
      'Official coach and ride-leader updates. Parents and athletes may reply in threads.',
  },
  {
    channelId: 'general',
    type: 'general',
    name: 'General',
    description: 'Team-wide discussion for coaches, parents, and athletes.',
  },
];

const CHANNEL_SORT_ORDER: Record<ChatChannel['type'], number> = {
  announcements: 0,
  general: 1,
  ride_group: 2,
  supervised: 3,
};

function isCoachRole(role: string): boolean {
  return (COACH_ROLES as readonly string[]).includes(role);
}

function isManagerRole(role: string): boolean {
  return (MANAGER_ROLES as readonly string[]).includes(role);
}

function isAuditReviewerRole(role: string): boolean {
  return (TEAM_ADMIN_ROLES as readonly string[]).includes(role);
}

function canViewChannel(
  channel: ChatChannel,
  userId: string,
  role: string,
): boolean {
  if (channel.type !== 'supervised') {
    return true;
  }
  if (isAuditReviewerRole(role)) {
    return true;
  }
  return Boolean(channel.participantUserIds?.includes(userId));
}

function sortChannels(channels: ChatChannel[]): ChatChannel[] {
  return [...channels].sort((a, b) => {
    const orderDiff = CHANNEL_SORT_ORDER[a.type] - CHANNEL_SORT_ORDER[b.type];
    if (orderDiff !== 0) {
      return orderDiff;
    }
    if (a.type === 'supervised') {
      const aTime = a.lastMessageAt ?? a.createdAt;
      const bTime = b.lastMessageAt ?? b.createdAt;
      return bTime.localeCompare(aTime);
    }
    return a.name.localeCompare(b.name);
  });
}

export class ChatService {
  constructor(
    private readonly chatRepo: ChatRepository,
    private readonly athleteRepo: AthleteRepository,
    private readonly teamMemberRepo: TeamMemberRepository,
    private readonly guardianLinkRepo: GuardianLinkRepository,
    private readonly eventPublisher: EventPublisher,
  ) {}

  private async ensureDefaultChannels(
    organizationId: string,
    teamId: string,
    existing: ChatChannel[],
  ): Promise<ChatChannel[]> {
    const byId = new Map(existing.map((ch) => [ch.channelId, ch]));
    const result = [...existing];

    for (const seed of DEFAULT_CHANNELS) {
      if (!byId.has(seed.channelId)) {
        const created = await this.chatRepo.putChannel({
          organizationId,
          teamId,
          channelId: seed.channelId,
          type: seed.type,
          name: seed.name,
          description: seed.description,
          createdByUserId: 'system',
        });
        result.push(created);
      }
    }

    return result;
  }

  private async assertChannelAccess(
    organizationId: string,
    teamId: string,
    channelId: string,
    userId: string,
    role: string,
  ): Promise<ChatChannel> {
    let channel = await this.chatRepo.getChannel(
      organizationId,
      teamId,
      channelId,
    );

    if (!channel) {
      const defaultSeed = DEFAULT_CHANNELS.find(
        (seed) => seed.channelId === channelId,
      );
      if (defaultSeed) {
        channel = await this.chatRepo.putChannel({
          organizationId,
          teamId,
          channelId: defaultSeed.channelId,
          type: defaultSeed.type,
          name: defaultSeed.name,
          description: defaultSeed.description,
          createdByUserId: 'system',
        });
      }
    }

    if (!channel) {
      throw new NotFoundError(`Chat channel ${channelId} not found`);
    }

    if (!canViewChannel(channel, userId, role)) {
      throw new ForbiddenError(
        'You do not have access to this supervised thread',
      );
    }

    return channel;
  }

  async listChannels(
    organizationId: string,
    teamId: string,
    userId: string,
    role: UserRole,
  ): Promise<ChatChannelSummary[]> {
    const existing = await this.chatRepo.listChannelsByTeam(
      organizationId,
      teamId,
    );
    const allChannels = await this.ensureDefaultChannels(
      organizationId,
      teamId,
      existing,
    );

    const visibleChannels = sortChannels(
      allChannels.filter((ch) => canViewChannel(ch, userId, role)),
    );

    const [muteBlocks, readCursors] = await Promise.all([
      this.chatRepo.listMuteBlocksByUser(organizationId, userId),
      this.chatRepo.listReadCursorsByUser(organizationId, userId),
    ]);

    const mutedChannelIds = new Set(
      muteBlocks
        .filter((item) => item.kind === 'mute_channel')
        .map((item) => item.targetId),
    );
    const blockedUserIds = new Set(
      muteBlocks
        .filter((item) => item.kind === 'block_user')
        .map((item) => item.targetId),
    );
    const cursorByChannelId = new Map(
      readCursors.map((cursor) => [cursor.channelId, cursor]),
    );

    const summaries = await Promise.all(
      visibleChannels.map(async (channel) => {
        const cursor = cursorByChannelId.get(channel.channelId);
        const messages = await this.chatRepo.listMessagesByChannel(
          organizationId,
          channel.channelId,
          cursor ? { after: cursor.lastReadMessageId } : undefined,
        );

        const unreadCount = messages.filter(
          (msg) =>
            !msg.parentMessageId &&
            !msg.deletedAt &&
            msg.authorUserId !== userId &&
            !blockedUserIds.has(msg.authorUserId),
        ).length;

        return {
          ...channel,
          unreadCount,
          isMuted: mutedChannelIds.has(channel.channelId),
        };
      }),
    );

    return summaries;
  }

  async createChannel(
    organizationId: string,
    teamId: string,
    actorUserId: string,
    actorRole: UserRole,
    dto: CreateChatChannelDto,
  ): Promise<ChatChannel> {
    if (!isCoachRole(actorRole)) {
      throw new ForbiddenError(
        'Only coaches and ride leaders may create team chat channels',
      );
    }

    const participantUserIds = dto.participantUserIds
      ? Array.from(new Set([actorUserId, ...dto.participantUserIds]))
      : undefined;

    return this.chatRepo.putChannel({
      organizationId,
      teamId,
      channelId: randomUUID(),
      type: dto.type,
      name: dto.name,
      ...(dto.description !== undefined && { description: dto.description }),
      ...(dto.groupId !== undefined && { groupId: dto.groupId }),
      ...(participantUserIds !== undefined && { participantUserIds }),
      createdByUserId: actorUserId,
    });
  }

  private async getManageableChannel(
    organizationId: string,
    teamId: string,
    channelId: string,
    actorRole: UserRole,
  ): Promise<ChatChannel> {
    if (!isCoachRole(actorRole)) {
      throw new ForbiddenError(
        'Only coaches and ride leaders may manage chat channel members',
      );
    }

    const channel = await this.chatRepo.getChannel(
      organizationId,
      teamId,
      channelId,
    );
    if (!channel) {
      if (DEFAULT_CHANNELS.some((seed) => seed.channelId === channelId)) {
        throw new ValidationError(
          'Default team-wide channels automatically include all team members',
        );
      }
      throw new NotFoundError(`Chat channel ${channelId} not found`);
    }

    if (channel.type === 'announcements' || channel.type === 'general') {
      throw new ValidationError(
        'Default team-wide channels automatically include all team members',
      );
    }

    return channel;
  }

  async addChannelMember(
    organizationId: string,
    teamId: string,
    channelId: string,
    _actorUserId: string,
    actorRole: UserRole,
    targetUserId: string,
  ): Promise<ChatChannel> {
    const channel = await this.getManageableChannel(
      organizationId,
      teamId,
      channelId,
      actorRole,
    );

    const nextParticipants = Array.from(
      new Set([...(channel.participantUserIds ?? []), targetUserId]),
    );

    const updated = await this.chatRepo.updateChannelParticipants(
      organizationId,
      teamId,
      channelId,
      nextParticipants,
    );
    if (!updated) {
      throw new NotFoundError(`Chat channel ${channelId} not found`);
    }

    return updated;
  }

  async removeChannelMember(
    organizationId: string,
    teamId: string,
    channelId: string,
    _actorUserId: string,
    actorRole: UserRole,
    targetUserId: string,
  ): Promise<ChatChannel> {
    const channel = await this.getManageableChannel(
      organizationId,
      teamId,
      channelId,
      actorRole,
    );

    const remainingParticipants = (channel.participantUserIds ?? []).filter(
      (id) => id !== targetUserId,
    );

    if (channel.type === 'supervised') {
      const [athlete, guardianLinks] = channel.athleteId
        ? await Promise.all([
            this.athleteRepo.getById(organizationId, channel.athleteId),
            this.guardianLinkRepo.listByAthlete(
              organizationId,
              channel.athleteId,
            ),
          ])
        : [null, []];

      if (athlete?.userId && targetUserId === athlete.userId) {
        throw new ValidationError(
          'Cannot remove the minor athlete from their supervised thread',
        );
      }

      const activeGuardianIds = new Set(
        guardianLinks
          .filter((link) => link.status === 'active')
          .map((link) => link.parentUserId)
          .filter(Boolean),
      );
      const hasRemainingGuardian = remainingParticipants.some((id) =>
        activeGuardianIds.has(id),
      );

      if (!hasRemainingGuardian) {
        throw new UnprocessableEntityError(
          'SafeSport requires at least one linked parent/guardian to remain on a supervised athlete thread.',
          SAFESPORT_SUPERVISION_ERROR_CODE,
        );
      }
    }

    const updated = await this.chatRepo.updateChannelParticipants(
      organizationId,
      teamId,
      channelId,
      remainingParticipants,
    );
    if (!updated) {
      throw new NotFoundError(`Chat channel ${channelId} not found`);
    }

    return updated;
  }

  async createSupervisedThread(
    organizationId: string,
    teamId: string,
    actorUserId: string,
    actorRole: UserRole,
    dto: CreateSupervisedThreadDto,
  ): Promise<ChatChannel> {
    const athlete = await this.athleteRepo.getById(
      organizationId,
      dto.athleteId,
    );
    if (!athlete) {
      throw new NotFoundError(`Athlete ${dto.athleteId} not found`);
    }

    const membership = await this.teamMemberRepo.getByTeamAndMember(
      organizationId,
      teamId,
      'athlete',
      dto.athleteId,
    );
    if (!membership || membership.status !== 'active') {
      throw new NotFoundError(
        `Athlete ${dto.athleteId} is not an active member of team ${teamId}`,
      );
    }

    const guardianLinks = await this.guardianLinkRepo.listByAthlete(
      organizationId,
      dto.athleteId,
    );
    const linkedParentUserIds = Array.from(
      new Set(
        guardianLinks
          .filter((link) => link.status === 'active')
          .map((link) => link.parentUserId)
          .filter(Boolean),
      ),
    );

    const athleteUserId = athlete.userId ?? undefined;
    const participantSet = new Set<string>([
      actorUserId,
      ...linkedParentUserIds,
      ...(dto.additionalAdultUserIds ?? []),
    ]);
    if (athleteUserId) {
      participantSet.add(athleteUserId);
    }

    const supervisingAdultIds = new Set<string>();
    for (const participantId of participantSet) {
      if (athleteUserId && participantId === athleteUserId) {
        continue;
      }
      if (actorRole === 'Athlete' && participantId === actorUserId) {
        continue;
      }
      supervisingAdultIds.add(participantId);
    }

    // Hard SafeSport two-deep / parent-CC invariant:
    // Direct 1-on-1 adult-to-minor messaging is strictly forbidden.
    if (supervisingAdultIds.size < 2) {
      throw new UnprocessableEntityError(
        'SafeSport requires at least one linked parent/guardian or two supervising adults on any athlete thread (1-on-1 adult-to-minor messaging is prohibited).',
        SAFESPORT_SUPERVISION_ERROR_CODE,
      );
    }

    const threadName =
      dto.name?.trim() ||
      `Supervised: ${athlete.firstName} ${athlete.lastName}`.trim();

    return this.chatRepo.putChannel({
      organizationId,
      teamId,
      channelId: `supervised-${randomUUID()}`,
      type: 'supervised',
      name: threadName,
      description: `SafeSport supervised thread for ${athlete.firstName} ${athlete.lastName}`,
      athleteId: dto.athleteId,
      participantUserIds: Array.from(participantSet),
      createdByUserId: actorUserId,
    });
  }

  async postMessage(
    organizationId: string,
    teamId: string,
    channelId: string,
    author: ChatAuthor,
    dto: PostChatMessageDto,
  ): Promise<PublicChatMessage> {
    const channel = await this.assertChannelAccess(
      organizationId,
      teamId,
      channelId,
      author.userId,
      author.role,
    );

    if (
      channel.type === 'announcements' &&
      !dto.parentMessageId &&
      !isCoachRole(author.role)
    ) {
      throw new ForbiddenError(
        'Only coaches and ride leaders may post top-level announcements; parents and athletes may reply in threads',
      );
    }

    if (dto.parentMessageId) {
      const parent = await this.chatRepo.getMessage(
        organizationId,
        channelId,
        dto.parentMessageId,
      );
      if (!parent || parent.teamId !== teamId) {
        throw new NotFoundError(
          `Parent message ${dto.parentMessageId} not found`,
        );
      }
      if (parent.parentMessageId) {
        throw new ValidationError(
          'Replies can only target top-level messages',
        );
      }
    }

    const messageId = generateSortableMessageId();
    const created = await this.chatRepo.createMessage({
      organizationId,
      channelId,
      messageId,
      teamId,
      ...(dto.parentMessageId !== undefined && {
        parentMessageId: dto.parentMessageId,
      }),
      authorUserId: author.userId,
      authorName: author.name,
      authorRole: author.role,
      body: dto.body,
      originalBody: dto.body,
    });

    if (dto.parentMessageId) {
      await this.chatRepo.incrementReplyCount(
        organizationId,
        channelId,
        dto.parentMessageId,
      );
    }

    await this.chatRepo.updateChannelLastMessageAt(
      organizationId,
      teamId,
      channelId,
      created.createdAt,
    );

    try {
      await this.eventPublisher.publish('ChatMessagePosted', {
        organizationId,
        teamId,
        channelId,
        channelType: channel.type,
        channelName: channel.name,
        messageId: created.messageId,
        parentMessageId: created.parentMessageId ?? null,
        authorUserId: created.authorUserId,
        authorName: created.authorName,
        preview: created.body.slice(0, 140),
        participantUserIds: channel.participantUserIds ?? null,
      });
    } catch (error) {
      logger.warn('Failed to publish ChatMessagePosted event', {
        error,
        organizationId,
        teamId,
        channelId,
        messageId: created.messageId,
      });
    }

    return toPublicChatMessage(created);
  }

  async listMessages(
    organizationId: string,
    teamId: string,
    channelId: string,
    userId: string,
    role: UserRole,
    options?: { after?: string; limit?: number },
  ): Promise<ListMessagesResult> {
    await this.assertChannelAccess(
      organizationId,
      teamId,
      channelId,
      userId,
      role,
    );

    const [blocks, rawMessages] = await Promise.all([
      this.chatRepo.listMuteBlocksByUser(organizationId, userId, 'block_user'),
      this.chatRepo.listMessagesByChannel(
        organizationId,
        channelId,
        options?.after ? { after: options.after } : undefined,
      ),
    ]);

    const blockedUserIds = new Set(blocks.map((b) => b.targetId));

    let topLevel = rawMessages.filter(
      (msg) => !msg.parentMessageId && !blockedUserIds.has(msg.authorUserId),
    );

    if (options?.limit && topLevel.length > options.limit) {
      topLevel = options.after
        ? topLevel.slice(0, options.limit)
        : topLevel.slice(-options.limit);
    }

    const items = topLevel.map(toPublicChatMessage);
    const latestMessageId =
      items.length > 0 ? items[items.length - 1]!.messageId : options?.after;

    return {
      items,
      ...(latestMessageId !== undefined && { latestMessageId }),
    };
  }

  async listReplies(
    organizationId: string,
    teamId: string,
    channelId: string,
    messageId: string,
    userId: string,
    role: UserRole,
  ): Promise<ListRepliesResult> {
    await this.assertChannelAccess(
      organizationId,
      teamId,
      channelId,
      userId,
      role,
    );

    const parent = await this.chatRepo.getMessage(
      organizationId,
      channelId,
      messageId,
    );
    if (!parent || parent.teamId !== teamId) {
      throw new NotFoundError(`Message ${messageId} not found`);
    }

    const [blocks, replies] = await Promise.all([
      this.chatRepo.listMuteBlocksByUser(organizationId, userId, 'block_user'),
      this.chatRepo.listReplies(organizationId, channelId, messageId),
    ]);
    const blockedUserIds = new Set(blocks.map((b) => b.targetId));

    const visibleReplies = replies
      .filter((reply) => !blockedUserIds.has(reply.authorUserId))
      .map(toPublicChatMessage);

    return {
      parent: toPublicChatMessage(parent),
      items: visibleReplies,
    };
  }

  async markChannelRead(
    organizationId: string,
    teamId: string,
    channelId: string,
    userId: string,
    role: UserRole,
    lastReadMessageId: string,
  ): Promise<ChatReadCursor> {
    await this.assertChannelAccess(
      organizationId,
      teamId,
      channelId,
      userId,
      role,
    );

    return this.chatRepo.putReadCursor({
      organizationId,
      userId,
      channelId,
      lastReadAt: new Date().toISOString(),
      lastReadMessageId,
    });
  }

  async deleteMessage(
    organizationId: string,
    teamId: string,
    channelId: string,
    messageId: string,
    actorUserId: string,
    actorRole: UserRole,
  ): Promise<PublicChatMessage> {
    await this.assertChannelAccess(
      organizationId,
      teamId,
      channelId,
      actorUserId,
      actorRole,
    );

    const message = await this.chatRepo.getMessage(
      organizationId,
      channelId,
      messageId,
    );
    if (!message || message.teamId !== teamId) {
      throw new NotFoundError(`Message ${messageId} not found`);
    }

    if (message.authorUserId !== actorUserId && !isManagerRole(actorRole)) {
      throw new ForbiddenError(
        'Only the message author or a team manager may delete this message',
      );
    }

    const deleted = await this.chatRepo.softDeleteMessage(
      organizationId,
      channelId,
      messageId,
      actorUserId,
      new Date().toISOString(),
    );
    if (!deleted) {
      throw new NotFoundError(`Message ${messageId} not found`);
    }

    return toPublicChatMessage(deleted);
  }

  async reportMessage(
    organizationId: string,
    teamId: string,
    channelId: string,
    messageId: string,
    reporterUserId: string,
    reporterRole: UserRole,
    dto: ReportChatMessageDto,
  ): Promise<ChatReport> {
    await this.assertChannelAccess(
      organizationId,
      teamId,
      channelId,
      reporterUserId,
      reporterRole,
    );

    const message = await this.chatRepo.getMessage(
      organizationId,
      channelId,
      messageId,
    );
    if (!message || message.teamId !== teamId) {
      throw new NotFoundError(`Message ${messageId} not found`);
    }

    const report = await this.chatRepo.createReport({
      organizationId,
      teamId,
      reportId: randomUUID(),
      channelId,
      messageId,
      reporterUserId,
      reason: dto.reason,
    });

    await this.chatRepo.incrementReportedCount(
      organizationId,
      channelId,
      messageId,
    );

    return report;
  }

  async listReports(
    organizationId: string,
    teamId: string,
    actorRole: UserRole,
    status?: ChatReportStatus,
  ): Promise<ChatReportView[]> {
    if (!isManagerRole(actorRole)) {
      throw new ForbiddenError(
        'Only team managers and admins may view chat moderation reports',
      );
    }

    const reports = await this.chatRepo.listReportsByTeam(
      organizationId,
      teamId,
    );
    const filtered = status
      ? reports.filter((r) => r.status === status)
      : reports;

    const sorted = [...filtered].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );

    const views = await Promise.all(
      sorted.map(async (report): Promise<ChatReportView> => {
        const msg: ChatMessage | null = await this.chatRepo.getMessage(
          organizationId,
          report.channelId,
          report.messageId,
        );
        if (!msg) {
          return report;
        }
        const pub = toPublicChatMessage(msg);
        return {
          ...report,
          messageAuthorName: pub.authorName,
          messageBody: pub.body,
          messageIsDeleted: pub.isDeleted,
        };
      }),
    );

    return views;
  }

  async resolveReport(
    organizationId: string,
    teamId: string,
    reportId: string,
    actorUserId: string,
    actorRole: UserRole,
    dto: ResolveChatReportDto,
  ): Promise<ChatReport> {
    if (!isManagerRole(actorRole)) {
      throw new ForbiddenError(
        'Only team managers and admins may resolve chat moderation reports',
      );
    }

    const existing = await this.chatRepo.getReport(
      organizationId,
      teamId,
      reportId,
    );
    if (!existing) {
      throw new NotFoundError(`Report ${reportId} not found`);
    }

    const updated = await this.chatRepo.updateReportStatus(
      organizationId,
      teamId,
      reportId,
      dto.status,
      actorUserId,
      new Date().toISOString(),
    );
    if (!updated) {
      throw new NotFoundError(`Report ${reportId} not found`);
    }

    return updated;
  }

  async setChannelMute(
    organizationId: string,
    userId: string,
    channelId: string,
  ): Promise<ChatMuteBlock> {
    return this.chatRepo.putMuteBlock({
      organizationId,
      userId,
      kind: 'mute_channel',
      targetId: channelId,
    });
  }

  async removeChannelMute(
    organizationId: string,
    userId: string,
    channelId: string,
  ): Promise<void> {
    await this.chatRepo.deleteMuteBlock(
      organizationId,
      userId,
      'mute_channel',
      channelId,
    );
  }

  async blockUser(
    organizationId: string,
    userId: string,
    targetUserId: string,
  ): Promise<ChatMuteBlock> {
    if (targetUserId === userId) {
      throw new ValidationError('You cannot block yourself');
    }
    return this.chatRepo.putMuteBlock({
      organizationId,
      userId,
      kind: 'block_user',
      targetId: targetUserId,
    });
  }

  async unblockUser(
    organizationId: string,
    userId: string,
    targetUserId: string,
  ): Promise<void> {
    await this.chatRepo.deleteMuteBlock(
      organizationId,
      userId,
      'block_user',
      targetUserId,
    );
  }

  async listBlockedUsers(
    organizationId: string,
    userId: string,
  ): Promise<ChatMuteBlock[]> {
    return this.chatRepo.listMuteBlocksByUser(
      organizationId,
      userId,
      'block_user',
    );
  }
}

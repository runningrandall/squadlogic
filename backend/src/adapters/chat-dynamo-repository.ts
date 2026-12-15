import type {
  ChatChannel,
  ChatMessage,
  ChatMuteBlock,
  ChatMuteBlockKind,
  ChatReadCursor,
  ChatReport,
  ChatReportStatus,
} from '../domain/chat.js';
import { ChatChannelEntity } from '../entities/chat-channel.js';
import { ChatMessageEntity } from '../entities/chat-message.js';
import { ChatMuteBlockEntity } from '../entities/chat-mute-block.js';
import { ChatReadCursorEntity } from '../entities/chat-read-cursor.js';
import { ChatReportEntity } from '../entities/chat-report.js';
import type {
  ChatRepository,
  CreateChatMessageInput,
  CreateChatReportInput,
  ListChannelMessagesOptions,
  PutChatChannelInput,
  PutChatMuteBlockInput,
  PutChatReadCursorInput,
} from '../ports/chat-repository.js';

export class ChatDynamoRepository implements ChatRepository {
  async getChannel(
    organizationId: string,
    teamId: string,
    channelId: string,
  ): Promise<ChatChannel | null> {
    const result = await ChatChannelEntity.get({
      organizationId,
      teamId,
      channelId,
    }).go();
    return (result.data as unknown as ChatChannel) ?? null;
  }

  async putChannel(input: PutChatChannelInput): Promise<ChatChannel> {
    const result = await ChatChannelEntity.put({
      organizationId: input.organizationId,
      teamId: input.teamId,
      channelId: input.channelId,
      type: input.type,
      name: input.name,
      ...(input.description !== undefined && { description: input.description }),
      ...(input.groupId !== undefined && { groupId: input.groupId }),
      ...(input.athleteId !== undefined && { athleteId: input.athleteId }),
      ...(input.participantUserIds !== undefined && {
        participantUserIds: input.participantUserIds,
      }),
      ...(input.lastMessageAt !== undefined && {
        lastMessageAt: input.lastMessageAt,
      }),
      createdByUserId: input.createdByUserId,
    }).go();

    return result.data as unknown as ChatChannel;
  }

  async listChannelsByTeam(
    organizationId: string,
    teamId: string,
  ): Promise<ChatChannel[]> {
    const result = await ChatChannelEntity.query
      .primary({ organizationId, teamId })
      .go({ pages: 'all' });
    return result.data as unknown as ChatChannel[];
  }

  async updateChannelLastMessageAt(
    organizationId: string,
    teamId: string,
    channelId: string,
    lastMessageAt: string,
  ): Promise<void> {
    await ChatChannelEntity.patch({
      organizationId,
      teamId,
      channelId,
    })
      .set({ lastMessageAt })
      .go();
  }

  async updateChannelParticipants(
    organizationId: string,
    teamId: string,
    channelId: string,
    participantUserIds: string[],
  ): Promise<ChatChannel | null> {
    try {
      const result = await ChatChannelEntity.patch({
        organizationId,
        teamId,
        channelId,
      })
        .set({
          participantUserIds,
          updatedAt: new Date().toISOString(),
        })
        .go({ response: 'all_new' });

      return (result.data as unknown as ChatChannel) ?? null;
    } catch (error) {
      const err = error as { name?: string; cause?: { name?: string } } | null;
      if (
        err?.name === 'ConditionalCheckFailedException' ||
        err?.cause?.name === 'ConditionalCheckFailedException'
      ) {
        return null;
      }
      throw error;
    }
  }

  async createMessage(input: CreateChatMessageInput): Promise<ChatMessage> {
    const result = await ChatMessageEntity.create({
      organizationId: input.organizationId,
      channelId: input.channelId,
      messageId: input.messageId,
      teamId: input.teamId,
      ...(input.parentMessageId !== undefined && {
        parentMessageId: input.parentMessageId,
      }),
      authorUserId: input.authorUserId,
      authorName: input.authorName,
      authorRole: input.authorRole,
      body: input.body,
      originalBody: input.originalBody,
      replyCount: 0,
      reportedCount: 0,
    }).go();

    return result.data as unknown as ChatMessage;
  }

  async getMessage(
    organizationId: string,
    channelId: string,
    messageId: string,
  ): Promise<ChatMessage | null> {
    const result = await ChatMessageEntity.get({
      organizationId,
      channelId,
      messageId,
    }).go();
    return (result.data as unknown as ChatMessage) ?? null;
  }

  async listMessagesByChannel(
    organizationId: string,
    channelId: string,
    options?: ListChannelMessagesOptions,
  ): Promise<ChatMessage[]> {
    const baseQuery = ChatMessageEntity.query.primary({
      organizationId,
      channelId,
    });
    const result = options?.after
      ? await baseQuery.gt({ messageId: options.after }).go({ pages: 'all' })
      : await baseQuery.go({ pages: 'all' });

    return result.data as unknown as ChatMessage[];
  }

  async listReplies(
    organizationId: string,
    channelId: string,
    parentMessageId: string,
  ): Promise<ChatMessage[]> {
    const result = await ChatMessageEntity.query
      .byParent({ organizationId, channelId, parentMessageId })
      .go({ pages: 'all' });
    return result.data as unknown as ChatMessage[];
  }

  async incrementReplyCount(
    organizationId: string,
    channelId: string,
    messageId: string,
  ): Promise<void> {
    await ChatMessageEntity.patch({
      organizationId,
      channelId,
      messageId,
    })
      .add({ replyCount: 1 })
      .go();
  }

  async incrementReportedCount(
    organizationId: string,
    channelId: string,
    messageId: string,
  ): Promise<void> {
    await ChatMessageEntity.patch({
      organizationId,
      channelId,
      messageId,
    })
      .add({ reportedCount: 1 })
      .go();
  }

  async softDeleteMessage(
    organizationId: string,
    channelId: string,
    messageId: string,
    deletedByUserId: string,
    deletedAt: string,
  ): Promise<ChatMessage | null> {
    const result = await ChatMessageEntity.patch({
      organizationId,
      channelId,
      messageId,
    })
      .set({
        deletedAt,
        deletedByUserId,
      })
      .go({ response: 'all_new' });

    return (result.data as unknown as ChatMessage) ?? null;
  }

  async createReport(input: CreateChatReportInput): Promise<ChatReport> {
    const result = await ChatReportEntity.create({
      organizationId: input.organizationId,
      teamId: input.teamId,
      reportId: input.reportId,
      channelId: input.channelId,
      messageId: input.messageId,
      reporterUserId: input.reporterUserId,
      reason: input.reason,
      status: 'open',
    }).go();

    return result.data as unknown as ChatReport;
  }

  async getReport(
    organizationId: string,
    teamId: string,
    reportId: string,
  ): Promise<ChatReport | null> {
    const result = await ChatReportEntity.get({
      organizationId,
      teamId,
      reportId,
    }).go();
    return (result.data as unknown as ChatReport) ?? null;
  }

  async listReportsByTeam(
    organizationId: string,
    teamId: string,
  ): Promise<ChatReport[]> {
    const result = await ChatReportEntity.query
      .primary({ organizationId, teamId })
      .go({ pages: 'all' });
    return result.data as unknown as ChatReport[];
  }

  async updateReportStatus(
    organizationId: string,
    teamId: string,
    reportId: string,
    status: ChatReportStatus,
    reviewedByUserId: string,
    reviewedAt: string,
  ): Promise<ChatReport | null> {
    const result = await ChatReportEntity.patch({
      organizationId,
      teamId,
      reportId,
    })
      .set({
        status,
        reviewedByUserId,
        reviewedAt,
      })
      .go({ response: 'all_new' });

    return (result.data as unknown as ChatReport) ?? null;
  }

  async putMuteBlock(input: PutChatMuteBlockInput): Promise<ChatMuteBlock> {
    const result = await ChatMuteBlockEntity.put({
      organizationId: input.organizationId,
      userId: input.userId,
      kind: input.kind,
      targetId: input.targetId,
    }).go();

    return result.data as unknown as ChatMuteBlock;
  }

  async deleteMuteBlock(
    organizationId: string,
    userId: string,
    kind: ChatMuteBlockKind,
    targetId: string,
  ): Promise<void> {
    await ChatMuteBlockEntity.delete({
      organizationId,
      userId,
      kind,
      targetId,
    }).go();
  }

  async listMuteBlocksByUser(
    organizationId: string,
    userId: string,
    kind?: ChatMuteBlockKind,
  ): Promise<ChatMuteBlock[]> {
    const queryParams = kind
      ? { organizationId, userId, kind }
      : { organizationId, userId };
    const result = await ChatMuteBlockEntity.query
      .primary(queryParams)
      .go({ pages: 'all' });

    return result.data as unknown as ChatMuteBlock[];
  }

  async putReadCursor(input: PutChatReadCursorInput): Promise<ChatReadCursor> {
    const result = await ChatReadCursorEntity.put({
      organizationId: input.organizationId,
      userId: input.userId,
      channelId: input.channelId,
      lastReadAt: input.lastReadAt,
      lastReadMessageId: input.lastReadMessageId,
    }).go();

    return result.data as unknown as ChatReadCursor;
  }

  async listReadCursorsByUser(
    organizationId: string,
    userId: string,
  ): Promise<ChatReadCursor[]> {
    const result = await ChatReadCursorEntity.query
      .primary({ organizationId, userId })
      .go({ pages: 'all' });
    return result.data as unknown as ChatReadCursor[];
  }
}

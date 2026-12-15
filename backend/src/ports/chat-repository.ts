import type {
  ChatChannel,
  ChatChannelType,
  ChatMessage,
  ChatMuteBlock,
  ChatMuteBlockKind,
  ChatReadCursor,
  ChatReport,
  ChatReportStatus,
} from '../domain/chat.js';

export interface PutChatChannelInput {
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
}

export interface CreateChatMessageInput {
  organizationId: string;
  channelId: string;
  messageId: string;
  teamId: string;
  parentMessageId?: string;
  authorUserId: string;
  authorName: string;
  authorRole: string;
  body: string;
  originalBody: string;
}

export interface CreateChatReportInput {
  organizationId: string;
  teamId: string;
  reportId: string;
  channelId: string;
  messageId: string;
  reporterUserId: string;
  reason: string;
}

export interface PutChatMuteBlockInput {
  organizationId: string;
  userId: string;
  kind: ChatMuteBlockKind;
  targetId: string;
}

export interface PutChatReadCursorInput {
  organizationId: string;
  userId: string;
  channelId: string;
  lastReadAt: string;
  lastReadMessageId: string;
}

export interface ListChannelMessagesOptions {
  after?: string;
}

export interface ChatRepository {
  getChannel(
    organizationId: string,
    teamId: string,
    channelId: string,
  ): Promise<ChatChannel | null>;
  putChannel(input: PutChatChannelInput): Promise<ChatChannel>;
  listChannelsByTeam(
    organizationId: string,
    teamId: string,
  ): Promise<ChatChannel[]>;
  updateChannelLastMessageAt(
    organizationId: string,
    teamId: string,
    channelId: string,
    lastMessageAt: string,
  ): Promise<void>;
  updateChannelParticipants(
    organizationId: string,
    teamId: string,
    channelId: string,
    participantUserIds: string[],
  ): Promise<ChatChannel | null>;

  createMessage(input: CreateChatMessageInput): Promise<ChatMessage>;
  getMessage(
    organizationId: string,
    channelId: string,
    messageId: string,
  ): Promise<ChatMessage | null>;
  listMessagesByChannel(
    organizationId: string,
    channelId: string,
    options?: ListChannelMessagesOptions,
  ): Promise<ChatMessage[]>;
  listReplies(
    organizationId: string,
    channelId: string,
    parentMessageId: string,
  ): Promise<ChatMessage[]>;
  incrementReplyCount(
    organizationId: string,
    channelId: string,
    messageId: string,
  ): Promise<void>;
  incrementReportedCount(
    organizationId: string,
    channelId: string,
    messageId: string,
  ): Promise<void>;
  softDeleteMessage(
    organizationId: string,
    channelId: string,
    messageId: string,
    deletedByUserId: string,
    deletedAt: string,
  ): Promise<ChatMessage | null>;

  createReport(input: CreateChatReportInput): Promise<ChatReport>;
  getReport(
    organizationId: string,
    teamId: string,
    reportId: string,
  ): Promise<ChatReport | null>;
  listReportsByTeam(
    organizationId: string,
    teamId: string,
  ): Promise<ChatReport[]>;
  updateReportStatus(
    organizationId: string,
    teamId: string,
    reportId: string,
    status: ChatReportStatus,
    reviewedByUserId: string,
    reviewedAt: string,
  ): Promise<ChatReport | null>;

  putMuteBlock(input: PutChatMuteBlockInput): Promise<ChatMuteBlock>;
  deleteMuteBlock(
    organizationId: string,
    userId: string,
    kind: ChatMuteBlockKind,
    targetId: string,
  ): Promise<void>;
  listMuteBlocksByUser(
    organizationId: string,
    userId: string,
    kind?: ChatMuteBlockKind,
  ): Promise<ChatMuteBlock[]>;

  putReadCursor(input: PutChatReadCursorInput): Promise<ChatReadCursor>;
  listReadCursorsByUser(
    organizationId: string,
    userId: string,
  ): Promise<ChatReadCursor[]>;
}

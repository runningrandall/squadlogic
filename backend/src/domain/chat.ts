import { randomUUID } from 'node:crypto';
import { z } from 'zod';

export const CHAT_CHANNEL_TYPES = [
  'announcements',
  'general',
  'ride_group',
  'supervised',
] as const;

export type ChatChannelType = (typeof CHAT_CHANNEL_TYPES)[number];

export const CHAT_REPORT_STATUSES = ['open', 'reviewed', 'dismissed'] as const;

export type ChatReportStatus = (typeof CHAT_REPORT_STATUSES)[number];

export const CHAT_MUTE_BLOCK_KINDS = ['mute_channel', 'block_user'] as const;

export type ChatMuteBlockKind = (typeof CHAT_MUTE_BLOCK_KINDS)[number];

export const REMOVED_MESSAGE_PLACEHOLDER = '[Message removed]';

export const SAFESPORT_SUPERVISION_ERROR_CODE = 'SAFESPORT_SUPERVISION_REQUIRED';

export interface ChatChannel {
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
}

export interface ChatChannelSummary extends ChatChannel {
  unreadCount: number;
  isMuted: boolean;
}

export interface ChatMessage {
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
  replyCount: number;
  reportedCount: number;
  deletedAt?: string;
  deletedByUserId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PublicChatMessage {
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

export interface ChatReport {
  organizationId: string;
  teamId: string;
  reportId: string;
  channelId: string;
  messageId: string;
  reporterUserId: string;
  reason: string;
  status: ChatReportStatus;
  reviewedByUserId?: string;
  reviewedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatReportView extends ChatReport {
  messageAuthorName?: string;
  messageBody?: string;
  messageIsDeleted?: boolean;
}

export interface ChatMuteBlock {
  organizationId: string;
  userId: string;
  kind: ChatMuteBlockKind;
  targetId: string;
  createdAt: string;
}

export interface ChatReadCursor {
  organizationId: string;
  userId: string;
  channelId: string;
  lastReadAt: string;
  lastReadMessageId: string;
}

export function generateSortableMessageId(nowMs = Date.now()): string {
  const ts = Math.max(0, Math.floor(nowMs)).toString(36).padStart(10, '0');
  const suffix = randomUUID().replace(/-/g, '').slice(0, 8);
  return `${ts}-${suffix}`;
}

export function toPublicChatMessage(message: ChatMessage): PublicChatMessage {
  const isDeleted = Boolean(message.deletedAt);
  return {
    organizationId: message.organizationId,
    channelId: message.channelId,
    messageId: message.messageId,
    teamId: message.teamId,
    ...(message.parentMessageId !== undefined && {
      parentMessageId: message.parentMessageId,
    }),
    authorUserId: message.authorUserId,
    authorName: message.authorName,
    authorRole: message.authorRole,
    body: isDeleted ? REMOVED_MESSAGE_PLACEHOLDER : message.body,
    replyCount: message.replyCount ?? 0,
    reportedCount: message.reportedCount ?? 0,
    isDeleted,
    ...(message.deletedAt !== undefined && { deletedAt: message.deletedAt }),
    ...(message.deletedByUserId !== undefined && {
      deletedByUserId: message.deletedByUserId,
    }),
    createdAt: message.createdAt,
  };
}

export const CreateChatChannelSchema = z.object({
  type: z.enum(['general', 'ride_group']).default('ride_group'),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300).optional(),
  groupId: z.string().trim().min(1).max(120).optional(),
  participantUserIds: z
    .array(z.string().trim().min(1).max(200))
    .max(100)
    .optional(),
});

export type CreateChatChannelDto = z.output<typeof CreateChatChannelSchema>;

export const ManageChatChannelMemberSchema = z.object({
  userId: z.string().trim().min(1).max(200),
});

export type ManageChatChannelMemberDto = z.output<
  typeof ManageChatChannelMemberSchema
>;

export const CreateSupervisedThreadSchema = z.object({
  athleteId: z.string().trim().min(1).max(120),
  additionalAdultUserIds: z
    .array(z.string().trim().min(1).max(200))
    .max(20)
    .optional(),
  name: z.string().trim().min(1).max(120).optional(),
});

export type CreateSupervisedThreadDto = z.output<
  typeof CreateSupervisedThreadSchema
>;

export const PostChatMessageSchema = z.object({
  body: z.string().trim().min(1).max(4000),
  parentMessageId: z.string().trim().min(1).max(120).optional(),
});

export type PostChatMessageDto = z.output<typeof PostChatMessageSchema>;

export const ListChatMessagesQuerySchema = z.object({
  after: z.string().trim().min(1).max(120).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export type ListChatMessagesQuery = z.output<typeof ListChatMessagesQuerySchema>;

export const MarkChannelReadSchema = z.object({
  lastReadMessageId: z.string().trim().min(1).max(120),
});

export type MarkChannelReadDto = z.output<typeof MarkChannelReadSchema>;

export const ReportChatMessageSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export type ReportChatMessageDto = z.output<typeof ReportChatMessageSchema>;

export const ResolveChatReportSchema = z.object({
  status: z.enum(['reviewed', 'dismissed']),
});

export type ResolveChatReportDto = z.output<typeof ResolveChatReportSchema>;

export const ListChatReportsQuerySchema = z.object({
  status: z.enum(CHAT_REPORT_STATUSES).optional(),
});

export type ListChatReportsQuery = z.output<typeof ListChatReportsQuerySchema>;

/**
 * Mobile Team Chat screen controller (`FR-027`, `FR-030`, `FR-030-AC-4`).
 *
 * - Loads team channels, messages, and threaded replies (`parentMessageId`)
 * - Posts messages/replies and soft-deletes messages
 * - Creates SafeSport Supervised Threads (surfacing `422 SAFESPORT_SUPERVISION_REQUIRED`
 *   clearly when a minor has no linked Parent/guardian)
 * - Implements Apple Guideline 1.2 moderation: report messages, mute channels,
 *   and block users with immediate local hiding of blocked authors
 * - Updates channel read cursors (`markChannelRead`)
 */

import {
  ApiClientError,
  type ChatChannel,
  type ChatChannelSummary,
  type ChatMuteBlock,
  type ChatReadCursor,
  type ChatReport,
  type CreateSupervisedThreadInput,
  type ListChatMessagesOptions,
  type ListChatMessagesResult,
  type ListChatRepliesResult,
  type PostChatMessageInput,
  type PublicChatMessage,
  type SquadLogicApiClient,
} from '@squadlogic/shared';

export const SAFESPORT_SUPERVISION_ERROR_CODE =
  'SAFESPORT_SUPERVISION_REQUIRED' as const;

export class SafeSportSupervisionError extends Error {
  readonly status = 422;
  readonly code = SAFESPORT_SUPERVISION_ERROR_CODE;
  readonly athleteId: string;

  constructor(athleteId: string, message?: string) {
    super(
      message ??
        'SafeSport supervision required: this minor athlete must have at least one linked Parent/guardian account before a supervised thread can be created.',
    );
    this.name = 'SafeSportSupervisionError';
    this.athleteId = athleteId;
  }
}

export type ChatScreenApiClient = Pick<
  SquadLogicApiClient,
  | 'listChatChannels'
  | 'listChatMessages'
  | 'listChatReplies'
  | 'postChatMessage'
  | 'deleteChatMessage'
  | 'createSupervisedThread'
  | 'reportChatMessage'
  | 'markChatChannelRead'
  | 'muteChatChannel'
  | 'unmuteChatChannel'
  | 'blockChatUser'
  | 'unblockChatUser'
>;

export interface ChatScreenControllerDeps {
  teamId: string;
  apiClient: ChatScreenApiClient;
  initialBlockedUserIds?: readonly string[];
}

export type MuteOrBlockInput =
  | { kind: 'mute_channel'; channelId: string }
  | { kind: 'block_user'; targetUserId: string };

function isSafeSportSupervisionApiError(error: unknown): error is ApiClientError {
  if (!(error instanceof ApiClientError)) {
    return false;
  }
  if (error.status !== 422) {
    return false;
  }
  return (
    error.code === SAFESPORT_SUPERVISION_ERROR_CODE ||
    error.message.includes(SAFESPORT_SUPERVISION_ERROR_CODE)
  );
}

export class ChatScreenController {
  readonly teamId: string;
  private readonly apiClient: ChatScreenApiClient;

  private channels: ChatChannelSummary[] = [];
  private readonly messagesByChannel = new Map<string, PublicChatMessage[]>();
  private readonly repliesByParentId = new Map<string, PublicChatMessage[]>();
  private readonly blockedUserIds: Set<string>;
  private readonly mutedChannelIds = new Set<string>();

  constructor(deps: ChatScreenControllerDeps) {
    const teamId = deps.teamId.trim();
    if (!teamId) {
      throw new Error('ChatScreenController requires a non-empty teamId.');
    }
    this.teamId = teamId;
    this.apiClient = deps.apiClient;
    this.blockedUserIds = new Set(deps.initialBlockedUserIds ?? []);
  }

  getChannels(): ChatChannelSummary[] {
    return this.channels.map((channel) => ({
      ...channel,
      isMuted: channel.isMuted || this.mutedChannelIds.has(channel.channelId),
    }));
  }

  getBlockedUserIds(): string[] {
    return Array.from(this.blockedUserIds);
  }

  getMutedChannelIds(): string[] {
    return Array.from(this.mutedChannelIds);
  }

  getVisibleMessages(channelId: string): PublicChatMessage[] {
    const messages = this.messagesByChannel.get(channelId) ?? [];
    return messages.filter(
      (message) => !this.blockedUserIds.has(message.authorUserId),
    );
  }

  getVisibleReplies(parentMessageId: string): PublicChatMessage[] {
    const replies = this.repliesByParentId.get(parentMessageId) ?? [];
    return replies.filter(
      (reply) => !this.blockedUserIds.has(reply.authorUserId),
    );
  }

  async loadChannels(): Promise<ChatChannelSummary[]> {
    const response = await this.apiClient.listChatChannels(this.teamId);
    this.channels = response.items.map((channel) => ({ ...channel }));
    this.mutedChannelIds.clear();
    for (const channel of this.channels) {
      if (channel.isMuted) {
        this.mutedChannelIds.add(channel.channelId);
      }
    }
    return this.getChannels();
  }

  async loadMessages(
    channelId: string,
    options?: ListChatMessagesOptions,
  ): Promise<ListChatMessagesResult> {
    const result = await this.apiClient.listChatMessages(
      this.teamId,
      channelId,
      options,
    );
    const filtered = result.items.filter(
      (message) => !this.blockedUserIds.has(message.authorUserId),
    );
    this.messagesByChannel.set(channelId, filtered);
    return {
      items: [...filtered],
      latestMessageId: result.latestMessageId,
    };
  }

  async loadReplies(
    channelId: string,
    parentMessageId: string,
  ): Promise<ListChatRepliesResult> {
    const result = await this.apiClient.listChatReplies(
      this.teamId,
      channelId,
      parentMessageId,
    );
    const filteredReplies = result.items.filter(
      (reply) => !this.blockedUserIds.has(reply.authorUserId),
    );
    this.repliesByParentId.set(parentMessageId, filteredReplies);
    return {
      parent: result.parent,
      items: [...filteredReplies],
    };
  }

  async postMessage(
    channelId: string,
    body: string,
    parentMessageId?: string,
  ): Promise<PublicChatMessage> {
    const trimmed = body.trim();
    if (!trimmed) {
      throw new Error('Chat message body cannot be empty.');
    }

    const payload: PostChatMessageInput = {
      body: trimmed,
      ...(parentMessageId ? { parentMessageId } : {}),
    };

    const created = await this.apiClient.postChatMessage(
      this.teamId,
      channelId,
      payload,
    );

    if (parentMessageId) {
      const existingReplies = this.repliesByParentId.get(parentMessageId) ?? [];
      this.repliesByParentId.set(parentMessageId, [...existingReplies, created]);
      const channelMessages = this.messagesByChannel.get(channelId);
      if (channelMessages) {
        this.messagesByChannel.set(
          channelId,
          channelMessages.map((msg) =>
            msg.messageId === parentMessageId
              ? { ...msg, replyCount: msg.replyCount + 1 }
              : msg,
          ),
        );
      }
    } else {
      const existingMessages = this.messagesByChannel.get(channelId) ?? [];
      this.messagesByChannel.set(channelId, [...existingMessages, created]);
    }

    return created;
  }

  async deleteMessage(
    channelId: string,
    messageId: string,
  ): Promise<PublicChatMessage> {
    const deleted = await this.apiClient.deleteChatMessage(
      this.teamId,
      channelId,
      messageId,
    );

    const existingMessages = this.messagesByChannel.get(channelId);
    if (existingMessages) {
      this.messagesByChannel.set(
        channelId,
        existingMessages.map((msg) =>
          msg.messageId === messageId ? deleted : msg,
        ),
      );
    }

    for (const [parentId, replies] of this.repliesByParentId.entries()) {
      if (replies.some((reply) => reply.messageId === messageId)) {
        this.repliesByParentId.set(
          parentId,
          replies.map((reply) =>
            reply.messageId === messageId ? deleted : reply,
          ),
        );
      }
    }

    return deleted;
  }

  async createSupervisedThread(
    input: CreateSupervisedThreadInput,
  ): Promise<ChatChannel> {
    try {
      const channel = await this.apiClient.createSupervisedThread(
        this.teamId,
        input,
      );
      const summary: ChatChannelSummary = {
        ...channel,
        unreadCount: 0,
        isMuted: false,
      };
      this.channels = [
        summary,
        ...this.channels.filter((c) => c.channelId !== channel.channelId),
      ];
      return channel;
    } catch (error: unknown) {
      if (isSafeSportSupervisionApiError(error)) {
        throw new SafeSportSupervisionError(input.athleteId, error.message);
      }
      throw error;
    }
  }

  async reportMessage(
    channelId: string,
    messageId: string,
    reason: string,
  ): Promise<ChatReport> {
    const trimmedReason = reason.trim();
    if (!trimmedReason) {
      throw new Error('A reason is required to report a chat message.');
    }
    return this.apiClient.reportChatMessage(
      this.teamId,
      channelId,
      messageId,
      trimmedReason,
    );
  }

  async muteOrBlockUser(input: MuteOrBlockInput): Promise<ChatMuteBlock> {
    if (input.kind === 'block_user') {
      const result = await this.apiClient.blockChatUser(input.targetUserId);
      this.blockedUserIds.add(input.targetUserId);

      // Apple Guideline 1.2: immediately remove blocked user's messages from visible feeds.
      for (const [channelId, messages] of this.messagesByChannel.entries()) {
        this.messagesByChannel.set(
          channelId,
          messages.filter((msg) => msg.authorUserId !== input.targetUserId),
        );
      }
      for (const [parentId, replies] of this.repliesByParentId.entries()) {
        this.repliesByParentId.set(
          parentId,
          replies.filter((reply) => reply.authorUserId !== input.targetUserId),
        );
      }
      return result;
    }

    const result = await this.apiClient.muteChatChannel(input.channelId);
    this.mutedChannelIds.add(input.channelId);
    this.channels = this.channels.map((channel) =>
      channel.channelId === input.channelId
        ? { ...channel, isMuted: true }
        : channel,
    );
    return result;
  }

  async unblockUser(targetUserId: string): Promise<void> {
    await this.apiClient.unblockChatUser(targetUserId);
    this.blockedUserIds.delete(targetUserId);
  }

  async unmuteChannel(channelId: string): Promise<void> {
    await this.apiClient.unmuteChatChannel(channelId);
    this.mutedChannelIds.delete(channelId);
    this.channels = this.channels.map((channel) =>
      channel.channelId === channelId
        ? { ...channel, isMuted: false }
        : channel,
    );
  }

  async markChannelRead(
    channelId: string,
    lastReadMessageId: string,
  ): Promise<ChatReadCursor> {
    const cursor = await this.apiClient.markChatChannelRead(
      this.teamId,
      channelId,
      lastReadMessageId,
    );
    this.channels = this.channels.map((channel) =>
      channel.channelId === channelId ? { ...channel, unreadCount: 0 } : channel,
    );
    return cursor;
  }
}

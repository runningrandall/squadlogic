export interface ChatCardFact {
  title: string;
  value: string;
}

export interface ChatCardMessage {
  title: string;
  message: string;
  facts?: ChatCardFact[];
  urgent?: boolean;
  brandColor?: string;
  channelLabel?: string;
}

export interface ChatChannelInviteResult {
  invitedCount: number;
  alreadyInChannel: boolean;
}

export interface ChatGatewayPort {
  postWebhookMessage(webhookUrl: string, card: ChatCardMessage): Promise<void>;
  lookupUserIdByEmail(botToken: string, email: string): Promise<string | null>;
  inviteUsersToChannel(
    botToken: string,
    channelId: string,
    userIds: string[],
  ): Promise<ChatChannelInviteResult>;
}

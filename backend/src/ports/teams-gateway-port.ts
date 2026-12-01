import type { AdaptiveCardPayload, TeamsSyncConfig } from '../domain/teams-sync.js';

export interface TeamsGatewayPort {
  postWebhookCard(webhookUrl: string, card: AdaptiveCardPayload): Promise<void>;
  inviteGuest(
    config: TeamsSyncConfig,
    input: { email: string; displayName: string; redirectUrl: string },
  ): Promise<{ userId: string }>;
  addTeamMember(config: TeamsSyncConfig, userId: string): Promise<void>;
  addChannelMember(config: TeamsSyncConfig, channelId: string, userId: string): Promise<void>;
  removeTeamMember(config: TeamsSyncConfig, userId: string): Promise<void>;
}

import type { AdaptiveCardPayload, TeamsSyncConfig } from '../domain/teams-sync.js';
import type { TeamsGatewayPort } from '../ports/teams-gateway-port.js';

const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';

export class MsTeamsGraphAdapter implements TeamsGatewayPort {
  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  async postWebhookCard(webhookUrl: string, card: AdaptiveCardPayload): Promise<void> {
    const res = await this.fetchImpl(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(card),
    });
    if (!res.ok) {
      throw new Error(`Teams webhook failed (${res.status})`);
    }
  }

  private async getAccessToken(config: TeamsSyncConfig): Promise<string> {
    if (!config.tenantId || !config.clientId || !config.clientSecret) {
      throw new Error('Microsoft Graph credentials (tenantId, clientId, clientSecret) are required');
    }
    const body = new URLSearchParams({
      client_id: config.clientId,
      client_secret: config.clientSecret,
      scope: 'https://graph.microsoft.com/.default',
      grant_type: 'client_credentials',
    });

    const res = await this.fetchImpl(
      `https://login.microsoftonline.com/${encodeURIComponent(config.tenantId)}/oauth2/v2.0/token`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      },
    );
    if (!res.ok) {
      throw new Error(`Microsoft Entra token request failed (${res.status})`);
    }
    const json = (await res.json()) as { access_token: string };
    return json.access_token;
  }

  async inviteGuest(
    config: TeamsSyncConfig,
    input: { email: string; displayName: string; redirectUrl: string },
  ): Promise<{ userId: string }> {
    const token = await this.getAccessToken(config);
    const res = await this.fetchImpl(`${GRAPH_BASE}/invitations`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        invitedUserEmailAddress: input.email,
        invitedUserDisplayName: input.displayName,
        inviteRedirectUrl: input.redirectUrl,
        sendInvitationMessage: true,
      }),
    });
    if (!res.ok) {
      throw new Error(`Graph guest invite failed (${res.status})`);
    }
    const json = (await res.json()) as { invitedUser: { id: string } };
    return { userId: json.invitedUser.id };
  }

  async addTeamMember(config: TeamsSyncConfig, userId: string): Promise<void> {
    if (!config.teamId) throw new Error('Microsoft Teams teamId is required');
    const token = await this.getAccessToken(config);
    const res = await this.fetchImpl(
      `${GRAPH_BASE}/teams/${encodeURIComponent(config.teamId)}/members`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          '@odata.type': '#microsoft.graph.aadUserConversationMember',
          roles: [],
          'user@odata.bind': `${GRAPH_BASE}/users('${userId}')`,
        }),
      },
    );
    if (!res.ok && res.status !== 409) {
      throw new Error(`Graph addTeamMember failed (${res.status})`);
    }
  }

  async addChannelMember(
    config: TeamsSyncConfig,
    channelId: string,
    userId: string,
  ): Promise<void> {
    if (!config.teamId) throw new Error('Microsoft Teams teamId is required');
    const token = await this.getAccessToken(config);
    const res = await this.fetchImpl(
      `${GRAPH_BASE}/teams/${encodeURIComponent(config.teamId)}/channels/${encodeURIComponent(channelId)}/members`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          '@odata.type': '#microsoft.graph.aadUserConversationMember',
          roles: [],
          'user@odata.bind': `${GRAPH_BASE}/users('${userId}')`,
        }),
      },
    );
    if (!res.ok && res.status !== 409) {
      throw new Error(`Graph addChannelMember failed (${res.status})`);
    }
  }

  async removeTeamMember(config: TeamsSyncConfig, userId: string): Promise<void> {
    if (!config.teamId) throw new Error('Microsoft Teams teamId is required');
    const token = await this.getAccessToken(config);
    const listRes = await this.fetchImpl(
      `${GRAPH_BASE}/teams/${encodeURIComponent(config.teamId)}/members`,
      {
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (!listRes.ok) {
      throw new Error(`Graph listTeamMembers failed (${listRes.status})`);
    }
    const listJson = (await listRes.json()) as {
      value: { id: string; userId: string }[];
    };
    const match = listJson.value.find((m) => m.userId === userId);
    if (!match) return;

    const delRes = await this.fetchImpl(
      `${GRAPH_BASE}/teams/${encodeURIComponent(config.teamId)}/members/${encodeURIComponent(match.id)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    if (!delRes.ok) {
      throw new Error(`Graph removeTeamMember failed (${delRes.status})`);
    }
  }
}

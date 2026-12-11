import type {
  ChatCardMessage,
  ChatChannelInviteResult,
  ChatGatewayPort,
} from '../ports/chat-gateway-port.js';

const SLACK_API_BASE = 'https://slack.com/api';
const SLACK_HEADER_MAX_LENGTH = 150;

export interface SlackBlockKitPayload {
  text: string;
  attachments: [
    {
      color: string;
      blocks: Record<string, unknown>[];
    },
  ];
}

function truncateHeader(text: string): string {
  if (text.length <= SLACK_HEADER_MAX_LENGTH) return text;
  return `${text.slice(0, SLACK_HEADER_MAX_LENGTH - 1)}…`;
}

export function buildSlackBlockKitPayload(card: ChatCardMessage): SlackBlockKitPayload {
  const headerText = card.urgent ? `🚨 ${card.title}` : card.title;
  const blocks: Record<string, unknown>[] = [
    {
      type: 'header',
      text: {
        type: 'plain_text',
        text: truncateHeader(headerText),
        emoji: true,
      },
    },
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: card.message,
      },
    },
  ];

  if (card.facts && card.facts.length > 0) {
    blocks.push({
      type: 'section',
      fields: card.facts.slice(0, 10).map((fact) => ({
        type: 'mrkdwn',
        text: `*${fact.title}*\n${fact.value}`,
      })),
    });
  }

  if (card.channelLabel) {
    blocks.push({
      type: 'context',
      elements: [
        {
          type: 'mrkdwn',
          text: `SquadLogic · #${card.channelLabel}`,
        },
      ],
    });
  }

  const color = card.urgent ? '#DC2626' : (card.brandColor ?? '#2563EB');

  return {
    text: `${card.title} — ${card.message}`,
    attachments: [
      {
        color,
        blocks,
      },
    ],
  };
}

export class SlackGatewayAdapter implements ChatGatewayPort {
  constructor(private readonly fetchImpl: typeof fetch = fetch) {}

  async postWebhookMessage(webhookUrl: string, card: ChatCardMessage): Promise<void> {
    const payload = buildSlackBlockKitPayload(card);
    const res = await this.fetchImpl(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(`Slack webhook failed (${res.status})`);
    }
  }

  async lookupUserIdByEmail(botToken: string, email: string): Promise<string | null> {
    const res = await this.fetchImpl(
      `${SLACK_API_BASE}/users.lookupByEmail?email=${encodeURIComponent(email)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${botToken}`,
        },
      },
    );
    if (!res.ok) {
      throw new Error(`Slack users.lookupByEmail HTTP error (${res.status})`);
    }
    const json = (await res.json()) as {
      ok: boolean;
      user?: { id?: string };
      error?: string;
    };
    if (!json.ok) {
      if (json.error === 'users_not_found') {
        return null;
      }
      throw new Error(`Slack users.lookupByEmail failed: ${json.error ?? 'unknown_error'}`);
    }
    return json.user?.id ?? null;
  }

  async inviteUsersToChannel(
    botToken: string,
    channelId: string,
    userIds: string[],
  ): Promise<ChatChannelInviteResult> {
    if (userIds.length === 0) {
      return { invitedCount: 0, alreadyInChannel: false };
    }

    const res = await this.fetchImpl(`${SLACK_API_BASE}/conversations.invite`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${botToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        channel: channelId,
        users: userIds.join(','),
      }),
    });
    if (!res.ok) {
      throw new Error(`Slack conversations.invite HTTP error (${res.status})`);
    }
    const json = (await res.json()) as { ok: boolean; error?: string };
    if (!json.ok) {
      if (json.error === 'already_in_channel') {
        return { invitedCount: 0, alreadyInChannel: true };
      }
      throw new Error(`Slack conversations.invite failed: ${json.error ?? 'unknown_error'}`);
    }
    return { invitedCount: userIds.length, alreadyInChannel: false };
  }
}

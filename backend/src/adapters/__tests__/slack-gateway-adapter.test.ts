import { buildSlackBlockKitPayload, SlackGatewayAdapter } from '../slack-gateway-adapter.js';

describe('SlackGatewayAdapter', () => {
  it('constructs with default fetch', () => {
    expect(new SlackGatewayAdapter()).toBeDefined();
  });

  it('builds Block Kit payloads for regular, urgent, facts, channelLabel, and long headers', () => {
    const regular = buildSlackBlockKitPayload({
      title: 'Practice Update',
      message: 'Meet at 5:30 PM',
      facts: [{ title: 'Location', value: 'Eagle Mountain' }],
      brandColor: '#10B981',
      channelLabel: 'practices',
    });

    expect(regular.text).toBe('Practice Update — Meet at 5:30 PM');
    expect(regular.attachments[0].color).toBe('#10B981');
    expect(regular.attachments[0].blocks).toHaveLength(4);

    const urgentLong = buildSlackBlockKitPayload({
      title: 'A'.repeat(170),
      message: 'Lightning detected',
      urgent: true,
    });
    expect(urgentLong.attachments[0].color).toBe('#DC2626');
    const headerBlock = urgentLong.attachments[0].blocks[0] as { text: { text: string } };
    expect(headerBlock.text.text.length).toBe(150);
    expect(headerBlock.text.text.endsWith('…')).toBe(true);

    const defaultColor = buildSlackBlockKitPayload({
      title: 'Simple',
      message: 'Body',
    });
    expect(defaultColor.attachments[0].color).toBe('#2563EB');
    expect(defaultColor.attachments[0].blocks).toHaveLength(2);
  });

  it('posts webhook Block Kit messages and throws on non-OK HTTP responses', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, status: 200 })
      .mockResolvedValueOnce({ ok: false, status: 403 });

    const adapter = new SlackGatewayAdapter(fetchMock as unknown as typeof fetch);

    await adapter.postWebhookMessage('https://hooks.slack.com/services/T1/B1/X', {
      title: 'Test',
      message: 'Hello Slack',
    });
    expect(fetchMock).toHaveBeenCalledWith(
      'https://hooks.slack.com/services/T1/B1/X',
      expect.objectContaining({ method: 'POST' }),
    );

    await expect(
      adapter.postWebhookMessage('https://hooks.slack.com/services/T1/B1/X', {
        title: 'Fail',
        message: 'Boom',
      }),
    ).rejects.toThrow('Slack webhook failed (403)');
  });

  it('looks up Slack users by email and handles not found and errors', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true, user: { id: 'U123' } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true, user: {} }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ok: false, error: 'users_not_found' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ok: false, error: 'invalid_auth' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ok: false }),
      })
      .mockResolvedValueOnce({ ok: false, status: 500 });

    const adapter = new SlackGatewayAdapter(fetchMock as unknown as typeof fetch);

    expect(await adapter.lookupUserIdByEmail('xoxb-1', 'rider@example.com')).toBe('U123');
    expect(await adapter.lookupUserIdByEmail('xoxb-1', 'empty@example.com')).toBeNull();
    expect(await adapter.lookupUserIdByEmail('xoxb-1', 'missing@example.com')).toBeNull();
    await expect(adapter.lookupUserIdByEmail('xoxb-1', 'a@b.com')).rejects.toThrow(
      'Slack users.lookupByEmail failed: invalid_auth',
    );
    await expect(adapter.lookupUserIdByEmail('xoxb-1', 'a@b.com')).rejects.toThrow(
      'Slack users.lookupByEmail failed: unknown_error',
    );
    await expect(adapter.lookupUserIdByEmail('xoxb-1', 'a@b.com')).rejects.toThrow(
      'Slack users.lookupByEmail HTTP error (500)',
    );
  });

  it('invites users to Slack channels and handles empty list, already_in_channel, and errors', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ ok: true }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ok: false, error: 'already_in_channel' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ok: false, error: 'not_in_channel' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ ok: false }),
      })
      .mockResolvedValueOnce({ ok: false, status: 502 });

    const adapter = new SlackGatewayAdapter(fetchMock as unknown as typeof fetch);

    expect(await adapter.inviteUsersToChannel('xoxb-1', 'C1', [])).toEqual({
      invitedCount: 0,
      alreadyInChannel: false,
    });
    expect(fetchMock).not.toHaveBeenCalled();

    expect(await adapter.inviteUsersToChannel('xoxb-1', 'C1', ['U1', 'U2'])).toEqual({
      invitedCount: 2,
      alreadyInChannel: false,
    });

    expect(await adapter.inviteUsersToChannel('xoxb-1', 'C1', ['U1'])).toEqual({
      invitedCount: 0,
      alreadyInChannel: true,
    });

    await expect(adapter.inviteUsersToChannel('xoxb-1', 'C1', ['U1'])).rejects.toThrow(
      'Slack conversations.invite failed: not_in_channel',
    );
    await expect(adapter.inviteUsersToChannel('xoxb-1', 'C1', ['U1'])).rejects.toThrow(
      'Slack conversations.invite failed: unknown_error',
    );
    await expect(adapter.inviteUsersToChannel('xoxb-1', 'C1', ['U1'])).rejects.toThrow(
      'Slack conversations.invite HTTP error (502)',
    );
  });
});

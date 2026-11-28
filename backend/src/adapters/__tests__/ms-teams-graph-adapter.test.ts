import { buildAdaptiveCard, type TeamsSyncConfig } from '../../domain/teams-sync.js';
import { MsTeamsGraphAdapter } from '../ms-teams-graph-adapter.js';

const validConfig: TeamsSyncConfig = {
  enabled: true,
  tenantId: 'tenant-1',
  clientId: 'client-1',
  clientSecret: 'secret-1',
  teamId: 'team-1',
  inviteMode: 'guardians_and_riders',
  webhooks: {},
};

function okJson(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

describe('MsTeamsGraphAdapter', () => {
  it('constructs with default fetch', () => {
    expect(new MsTeamsGraphAdapter()).toBeDefined();
  });

  it('posts webhook card and throws on non-ok response', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okJson({}, 200))
      .mockResolvedValueOnce(okJson({}, 500));
    const adapter = new MsTeamsGraphAdapter(fetchMock as unknown as typeof fetch);
    const card = buildAdaptiveCard('Hi', 'Body');

    await adapter.postWebhookCard('https://hook.test', card);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await expect(adapter.postWebhookCard('https://hook.test', card)).rejects.toThrow(
      'Teams webhook failed (500)',
    );
  });

  it('throws when credentials or teamId are missing or token request fails', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(okJson({}, 401));
    const adapter = new MsTeamsGraphAdapter(fetchMock as unknown as typeof fetch);

    await expect(
      adapter.inviteGuest(
        { ...validConfig, clientSecret: undefined },
        { email: 'a@b.com', displayName: 'A', redirectUrl: 'https://teams.microsoft.com' },
      ),
    ).rejects.toThrow('Microsoft Graph credentials');

    await expect(
      adapter.inviteGuest(validConfig, {
        email: 'a@b.com',
        displayName: 'A',
        redirectUrl: 'https://teams.microsoft.com',
      }),
    ).rejects.toThrow('Microsoft Entra token request failed (401)');

    await expect(
      adapter.addTeamMember({ ...validConfig, teamId: undefined }, 'u1'),
    ).rejects.toThrow('teamId is required');
    await expect(
      adapter.addChannelMember({ ...validConfig, teamId: undefined }, 'c1', 'u1'),
    ).rejects.toThrow('teamId is required');
    await expect(
      adapter.removeTeamMember({ ...validConfig, teamId: undefined }, 'u1'),
    ).rejects.toThrow('teamId is required');
  });

  it('invites guest and handles invite failure', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okJson({ access_token: 'tok' }))
      .mockResolvedValueOnce(okJson({ invitedUser: { id: 'guest-123' } }))
      .mockResolvedValueOnce(okJson({ access_token: 'tok' }))
      .mockResolvedValueOnce(okJson({}, 403));
    const adapter = new MsTeamsGraphAdapter(fetchMock as unknown as typeof fetch);

    const res = await adapter.inviteGuest(validConfig, {
      email: 'rider@example.com',
      displayName: 'Rider One',
      redirectUrl: 'https://teams.microsoft.com',
    });
    expect(res).toEqual({ userId: 'guest-123' });

    await expect(
      adapter.inviteGuest(validConfig, {
        email: 'rider@example.com',
        displayName: 'Rider One',
        redirectUrl: 'https://teams.microsoft.com',
      }),
    ).rejects.toThrow('Graph guest invite failed (403)');
  });

  it('adds team and channel members (treating 409 as idempotent success)', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(okJson({ access_token: 'tok' }))
      .mockResolvedValueOnce(okJson({}, 201))
      .mockResolvedValueOnce(okJson({ access_token: 'tok' }))
      .mockResolvedValueOnce(okJson({}, 409))
      .mockResolvedValueOnce(okJson({ access_token: 'tok' }))
      .mockResolvedValueOnce(okJson({}, 500))
      .mockResolvedValueOnce(okJson({ access_token: 'tok' }))
      .mockResolvedValueOnce(okJson({}, 409))
      .mockResolvedValueOnce(okJson({ access_token: 'tok' }))
      .mockResolvedValueOnce(okJson({}, 500));
    const adapter = new MsTeamsGraphAdapter(fetchMock as unknown as typeof fetch);

    await adapter.addTeamMember(validConfig, 'u1');
    await adapter.addTeamMember(validConfig, 'u1');
    await expect(adapter.addTeamMember(validConfig, 'u1')).rejects.toThrow(
      'Graph addTeamMember failed (500)',
    );

    await adapter.addChannelMember(validConfig, 'ch-1', 'u1');
    await expect(adapter.addChannelMember(validConfig, 'ch-1', 'u1')).rejects.toThrow(
      'Graph addChannelMember failed (500)',
    );
  });

  it('removes team member when matched, skips when absent, and throws on API errors', async () => {
    const fetchMock = vi
      .fn()
      // list fails
      .mockResolvedValueOnce(okJson({ access_token: 'tok' }))
      .mockResolvedValueOnce(okJson({}, 502))
      // member not found
      .mockResolvedValueOnce(okJson({ access_token: 'tok' }))
      .mockResolvedValueOnce(okJson({ value: [{ id: 'mem-1', userId: 'other' }] }))
      // member found & deleted
      .mockResolvedValueOnce(okJson({ access_token: 'tok' }))
      .mockResolvedValueOnce(okJson({ value: [{ id: 'mem-2', userId: 'u1' }] }))
      .mockResolvedValueOnce(okJson({}, 204))
      // member found & delete fails
      .mockResolvedValueOnce(okJson({ access_token: 'tok' }))
      .mockResolvedValueOnce(okJson({ value: [{ id: 'mem-2', userId: 'u1' }] }))
      .mockResolvedValueOnce(okJson({}, 500));

    const adapter = new MsTeamsGraphAdapter(fetchMock as unknown as typeof fetch);

    await expect(adapter.removeTeamMember(validConfig, 'u1')).rejects.toThrow(
      'Graph listTeamMembers failed (502)',
    );
    await adapter.removeTeamMember(validConfig, 'u1');
    await adapter.removeTeamMember(validConfig, 'u1');
    await expect(adapter.removeTeamMember(validConfig, 'u1')).rejects.toThrow(
      'Graph removeTeamMember failed (500)',
    );
  });
});

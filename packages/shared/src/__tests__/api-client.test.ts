import { describe, expect, it, vi } from 'vitest';
import { ApiClientError, SquadLogicApiClient } from '../index.js';
import { trace } from '../test-utils/trace.js';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('SquadLogicApiClient', () => {
  it('omits Content-Type on GET and bodyless DELETE/PUT calls while sending Bearer token', async () => {
    trace("FR-030-AC-1");

    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      calls.push({ url: String(input), init });
      if (init?.method === 'DELETE' && String(input).includes('/me/devices/')) {
        return new Response(null, { status: 204 });
      }
      if (init?.method === 'DELETE' && String(input).includes('/me/chat-mutes/')) {
        return new Response(null, { status: 204 });
      }
      if (init?.method === 'DELETE' && String(input).includes('/me/chat-blocks/')) {
        return new Response(null, { status: 204 });
      }
      return jsonResponse({ ok: true });
    });

    const client = new SquadLogicApiClient({
      baseUrl: 'https://api.squadlogic.io/',
      getAccessToken: async () => 'jwt-token-123',
      fetchImpl: fetchMock,
    });

    await client.getOnboardingStatus();
    await client.deleteDevice('dev-1');
    await client.deleteChatMessage('team-1', 'general', 'msg-1');
    await client.removeChatChannelMember('team-1', 'ch-1', 'user-2');
    await client.muteChatChannel('general');
    await client.unmuteChatChannel('general');
    await client.blockChatUser('user-bad');
    await client.unblockChatUser('user-bad');

    expect(calls).toHaveLength(8);
    for (const call of calls) {
      const headers = call.init?.headers as Record<string, string>;
      expect(headers['Authorization']).toBe('Bearer jwt-token-123');
      expect(headers['Content-Type']).toBeUndefined();
      expect(call.init?.body).toBeUndefined();
    }

    expect(calls[0]!.url).toBe('https://api.squadlogic.io/onboarding/status');
    expect(calls[1]!.url).toBe('https://api.squadlogic.io/me/devices/dev-1');
    expect(calls[2]!.url).toBe(
      'https://api.squadlogic.io/teams/team-1/chat/channels/general/messages/msg-1',
    );
    expect(calls[3]!.url).toBe(
      'https://api.squadlogic.io/teams/team-1/chat/channels/ch-1/members/user-2',
    );
    expect(calls[4]!.url).toBe('https://api.squadlogic.io/me/chat-mutes/general');
    expect(calls[5]!.url).toBe('https://api.squadlogic.io/me/chat-mutes/general');
    expect(calls[6]!.url).toBe('https://api.squadlogic.io/me/chat-blocks/user-bad');
    expect(calls[7]!.url).toBe('https://api.squadlogic.io/me/chat-blocks/user-bad');
  });

  it('sets Content-Type: application/json when body is present including DELETE /me/account', async () => {
    trace("FR-030-AC-1");

    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      calls.push({ url: String(input), init });
      return jsonResponse({ deleted: true });
    });

    const client = new SquadLogicApiClient({
      baseUrl: 'https://api.squadlogic.io',
      getAccessToken: async () => 'jwt-abc',
      fetchImpl: fetchMock,
    });

    const res = await client.deleteOwnAccount();
    expect(res).toEqual({ deleted: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe('https://api.squadlogic.io/me/account');
    expect(calls[0]!.init?.method).toBe('DELETE');
    expect((calls[0]!.init?.headers as Record<string, string>)['Content-Type']).toBe(
      'application/json',
    );
    expect(calls[0]!.init?.body).toBe(JSON.stringify({ confirmation: 'DELETE' }));
  });

  it('invokes onUnauthorized on 401 and throws typed ApiClientError with status and code', async () => {
    trace("FR-030-AC-1");

    const onUnauthorized = vi.fn();
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse(
          { message: 'Session expired', code: 'TOKEN_EXPIRED' },
          401,
        ),
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            message: 'Supervised threads require at least two adults.',
            code: 'SAFESPORT_SUPERVISION_REQUIRED',
          },
          422,
        ),
      );

    const client = new SquadLogicApiClient({
      baseUrl: 'https://api.squadlogic.io',
      getAccessToken: async () => 'expired-token',
      fetchImpl: fetchMock,
      onUnauthorized,
    });

    await expect(client.listTeams()).rejects.toMatchObject({
      name: 'ApiClientError',
      message: 'Session expired',
      status: 401,
      code: 'TOKEN_EXPIRED',
    });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);

    try {
      await client.createSupervisedThread('team-1', { athleteId: 'ath-1' });
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiClientError);
      const apiErr = err as ApiClientError;
      expect(apiErr.status).toBe(422);
      expect(apiErr.code).toBe('SAFESPORT_SUPERVISION_REQUIRED');
    }
  });

  it('routes all onboarding, teams, chat, schedule, trailhead, lap-tapper, and device endpoints accurately', async () => {
    trace("FR-030-AC-1");
    trace("FR-027-AC-6");

    const calls: Array<{ method: string; url: string; body?: unknown }> = [];
    const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
      calls.push({
        method: init?.method ?? 'GET',
        url: String(input),
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      return jsonResponse({ items: [] });
    });

    const client = new SquadLogicApiClient({
      baseUrl: 'https://api.squadlogic.io',
      getAccessToken: async () => null,
      fetchImpl: fetchMock,
    });

    await client.joinInvitation({ code: 'ABCD-1234' });
    await client.listTeams({ limit: 25 });
    await client.listMyAthletes();
    await client.listChatChannels('team-1');
    await client.createChatChannel('team-1', {
      type: 'ride_group',
      name: 'Varsity',
      participantUserIds: ['coach-1', 'rider-1'],
    });
    await client.addChatChannelMember('team-1', 'ch-1', 'rider-2');
    await client.removeChatChannelMember('team-1', 'ch-1', 'rider-1');
    await client.listChatMessages('team-1', 'general', { after: 'm1', limit: 50 });
    await client.listChatReplies('team-1', 'general', 'm1');
    await client.postChatMessage('team-1', 'general', {
      body: 'Meet at Corner Canyon',
      parentMessageId: 'm1',
    });
    await client.createSupervisedThread('team-1', {
      athleteId: 'ath-1',
      additionalAdultUserIds: ['coach-2'],
      name: 'Bike Fit Check',
    });
    await client.reportChatMessage('team-1', 'general', 'm2', 'Inappropriate');
    await client.markChatChannelRead('team-1', 'general', 'm2');
    await client.listTeamEvents('team-1');
    await client.listRaceEvents('team-1', { seasonYear: 2026 });
    await client.getTrailheadPack('team-1', 'ev-1');
    await client.submitAttendance('team-1', 'ev-1', {
      records: [
        {
          athleteId: 'ath-1',
          abcdePassed: true,
          checkedInAt: '2026-08-10T17:00:00.000Z',
          clientMutationId: 'mut-1',
        },
      ],
    });
    await client.submitRaceLap('team-1', 'race-1', {
      raceName: 'Soldier Hollow',
      raceDate: '2026-09-12',
      seasonYear: 2026,
      seriesStage: 'region_1',
      laps: [
        {
          athleteId: 'ath-1',
          lapSplitsSeconds: [912.5],
          clientMutationId: 'lap-1',
        },
      ],
    });
    await client.listDevices();
    await client.registerDevice({
      deviceId: 'ios-1',
      platform: 'ios',
      provider: 'expo',
      pushToken: 'ExponentPushToken[abc]',
    });
    await client.getNotificationPreferences();
    await client.updateNotificationPreferences({ chatMessages: false });

    expect(calls).toEqual([
      {
        method: 'POST',
        url: 'https://api.squadlogic.io/onboarding/join',
        body: { code: 'ABCD-1234' },
      },
      {
        method: 'GET',
        url: 'https://api.squadlogic.io/teams?limit=25',
        body: undefined,
      },
      {
        method: 'GET',
        url: 'https://api.squadlogic.io/me/athletes',
        body: undefined,
      },
      {
        method: 'GET',
        url: 'https://api.squadlogic.io/teams/team-1/chat/channels',
        body: undefined,
      },
      {
        method: 'POST',
        url: 'https://api.squadlogic.io/teams/team-1/chat/channels',
        body: {
          type: 'ride_group',
          name: 'Varsity',
          participantUserIds: ['coach-1', 'rider-1'],
        },
      },
      {
        method: 'POST',
        url: 'https://api.squadlogic.io/teams/team-1/chat/channels/ch-1/members',
        body: { userId: 'rider-2' },
      },
      {
        method: 'DELETE',
        url: 'https://api.squadlogic.io/teams/team-1/chat/channels/ch-1/members/rider-1',
        body: undefined,
      },
      {
        method: 'GET',
        url: 'https://api.squadlogic.io/teams/team-1/chat/channels/general/messages?after=m1&limit=50',
        body: undefined,
      },
      {
        method: 'GET',
        url: 'https://api.squadlogic.io/teams/team-1/chat/channels/general/messages/m1/replies',
        body: undefined,
      },
      {
        method: 'POST',
        url: 'https://api.squadlogic.io/teams/team-1/chat/channels/general/messages',
        body: { body: 'Meet at Corner Canyon', parentMessageId: 'm1' },
      },
      {
        method: 'POST',
        url: 'https://api.squadlogic.io/teams/team-1/chat/supervised-threads',
        body: {
          athleteId: 'ath-1',
          additionalAdultUserIds: ['coach-2'],
          name: 'Bike Fit Check',
        },
      },
      {
        method: 'POST',
        url: 'https://api.squadlogic.io/teams/team-1/chat/channels/general/messages/m2/report',
        body: { reason: 'Inappropriate' },
      },
      {
        method: 'PUT',
        url: 'https://api.squadlogic.io/teams/team-1/chat/channels/general/read',
        body: { lastReadMessageId: 'm2' },
      },
      {
        method: 'GET',
        url: 'https://api.squadlogic.io/teams/team-1/events',
        body: undefined,
      },
      {
        method: 'GET',
        url: 'https://api.squadlogic.io/teams/team-1/race-results?seasonYear=2026',
        body: undefined,
      },
      {
        method: 'GET',
        url: 'https://api.squadlogic.io/events/ev-1/trailhead-pack',
        body: undefined,
      },
      {
        method: 'POST',
        url: 'https://api.squadlogic.io/events/ev-1/attendance/batch',
        body: {
          records: [
            {
              athleteId: 'ath-1',
              abcdePassed: true,
              checkedInAt: '2026-08-10T17:00:00.000Z',
              clientMutationId: 'mut-1',
            },
          ],
        },
      },
      {
        method: 'POST',
        url: 'https://api.squadlogic.io/teams/team-1/race-results/lap-tapper/sync',
        body: {
          raceId: 'race-1',
          raceName: 'Soldier Hollow',
          raceDate: '2026-09-12',
          seasonYear: 2026,
          seriesStage: 'region_1',
          laps: [
            {
              athleteId: 'ath-1',
              lapSplitsSeconds: [912.5],
              clientMutationId: 'lap-1',
            },
          ],
        },
      },
      {
        method: 'GET',
        url: 'https://api.squadlogic.io/me/devices',
        body: undefined,
      },
      {
        method: 'POST',
        url: 'https://api.squadlogic.io/me/devices',
        body: {
          deviceId: 'ios-1',
          platform: 'ios',
          provider: 'expo',
          pushToken: 'ExponentPushToken[abc]',
        },
      },
      {
        method: 'GET',
        url: 'https://api.squadlogic.io/me/notification-preferences',
        body: undefined,
      },
      {
        method: 'PUT',
        url: 'https://api.squadlogic.io/me/notification-preferences',
        body: { chatMessages: false },
      },
    ]);
  });
});

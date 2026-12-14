import { describe, expect, it } from 'vitest';
import { parseDeepLinkUrl, parsePushDeepLink } from '../index.js';
import { trace } from '../test-utils/trace.js';

describe('parsePushDeepLink & parseDeepLinkUrl', () => {
  it('resolves structured push notification payloads for chat, announcements, schedule, trailhead, and lap-tapper', () => {
    trace("FR-030-AC-1");

    expect(
      parsePushDeepLink({
        teamId: 'team-wasatch',
        route: '/teams/team-wasatch/chat?channelId=general',
        channelId: 'general',
        messageId: 'msg-42',
      }),
    ).toEqual({
      screen: 'chat',
      params: {
        teamId: 'team-wasatch',
        channelId: 'general',
        messageId: 'msg-42',
      },
    });

    expect(
      parsePushDeepLink({
        teamId: 'team-wasatch',
        route: '/teams/team-wasatch/announcements',
      }),
    ).toEqual({
      screen: 'chat',
      params: {
        teamId: 'team-wasatch',
        channelId: 'announcements',
      },
    });

    expect(
      parsePushDeepLink({
        teamId: 'team-wasatch',
        route: '/teams/team-wasatch/practices',
        eventId: 'ev-99',
      }),
    ).toEqual({
      screen: 'schedule',
      params: {
        teamId: 'team-wasatch',
        eventId: 'ev-99',
      },
    });

    expect(
      parsePushDeepLink({
        teamId: 'team-wasatch',
        route: '/teams/team-wasatch/trailhead?eventId=ev-7',
      }),
    ).toEqual({
      screen: 'trailhead',
      params: {
        teamId: 'team-wasatch',
        eventId: 'ev-7',
      },
    });

    expect(
      parsePushDeepLink({
        teamId: 'team-wasatch',
        route: '/teams/team-wasatch/race-day/lap-tapper?eventId=race-2',
      }),
    ).toEqual({
      screen: 'lap-tapper',
      params: {
        teamId: 'team-wasatch',
        eventId: 'race-2',
      },
    });

    expect(
      parsePushDeepLink({
        route: '/settings/account',
      }),
    ).toEqual({
      screen: 'account',
      params: {},
    });

    expect(
      parsePushDeepLink({
        route: '/onboarding?invite=ABCD-1234',
      }),
    ).toEqual({
      screen: 'onboarding',
      params: { code: 'ABCD-1234' },
    });
  });

  it('resolves squadlogic:// custom scheme URLs and trusted https://squadlogic.io universal links', () => {
    trace("FR-030-AC-1");

    expect(
      parseDeepLinkUrl(
        'squadlogic://teams/team-uinta/chat?channelId=ride-group-1&messageId=m-9',
      ),
    ).toEqual({
      screen: 'chat',
      params: {
        teamId: 'team-uinta',
        channelId: 'ride-group-1',
        messageId: 'm-9',
      },
    });

    expect(
      parseDeepLinkUrl(
        'https://squadlogic.io/teams/team-uinta/trailhead?eventId=ev-55',
      ),
    ).toEqual({
      screen: 'trailhead',
      params: {
        teamId: 'team-uinta',
        eventId: 'ev-55',
      },
    });

    expect(
      parsePushDeepLink({
        url: 'https://app.squadlogic.io/teams/team-uinta/lap-tapper?raceEventId=race-5',
      }),
    ).toEqual({
      screen: 'lap-tapper',
      params: {
        teamId: 'team-uinta',
        eventId: 'race-5',
      },
    });
  });

  it('fails safely to schedule on untrusted hosts, invalid protocols, path traversal, or malformed payloads', () => {
    trace("FR-030-AC-1");

    const fallback = { screen: 'schedule', params: {} };

    expect(parsePushDeepLink(null)).toEqual(fallback);
    expect(parsePushDeepLink(undefined)).toEqual(fallback);
    expect(parsePushDeepLink({})).toEqual(fallback);
    expect(
      parsePushDeepLink({ route: 'https://evil.example/teams/t1/chat' }),
    ).toEqual(fallback);
    expect(
      parsePushDeepLink({ route: 'http://squadlogic.io/teams/t1/chat' }),
    ).toEqual(fallback);
    expect(parsePushDeepLink({ route: 'javascript:alert(1)' })).toEqual(fallback);
    expect(
      parsePushDeepLink({ route: '//evil.example/teams/t1/chat' }),
    ).toEqual(fallback);
    expect(
      parsePushDeepLink({ route: '/teams/../../etc/passwd' }),
    ).toEqual(fallback);
    expect(
      parsePushDeepLink({ route: '/teams/t1/unknown-screen' }),
    ).toEqual(fallback);
    expect(parseDeepLinkUrl('not a valid url')).toEqual(fallback);
  });
});

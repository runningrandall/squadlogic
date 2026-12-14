/**
 * Safe push-notification and custom URL deep-link router for SquadLogic mobile.
 *
 * Resolves push `data` payloads (`{ teamId, route, channelId?, messageId?, eventId? }`),
 * custom scheme links (`squadlogic://teams/:teamId/...`), and trusted HTTPS universal
 * links (`https://squadlogic.io/teams/:teamId/...`) into normalized mobile navigation
 * targets, failing safely to `{ screen: 'schedule', params: {} }` on untrusted or
 * malformed input.
 */

export type MobileDeepLinkScreen =
  | 'chat'
  | 'schedule'
  | 'trailhead'
  | 'lap-tapper'
  | 'account'
  | 'onboarding';

export interface MobileDeepLinkTarget {
  screen: MobileDeepLinkScreen;
  params: Record<string, string>;
}

export const SQUADLOGIC_DEEP_LINK_SCHEME = 'squadlogic';

export const TRUSTED_DEEP_LINK_HOSTS: ReadonlySet<string> = new Set([
  'squadlogic.io',
  'www.squadlogic.io',
  'app.squadlogic.io',
]);

const SAFE_FALLBACK: MobileDeepLinkTarget = {
  screen: 'schedule',
  params: {},
};

const MAX_VALUE_LENGTH = 200;
const UNSAFE_CHARS_RE = /[\u0000-\u001F\u007F<>\\]/;
const SAFE_SEGMENT_RE = /^[A-Za-z0-9._-]+$/;

function fallbackTarget(): MobileDeepLinkTarget {
  return { screen: SAFE_FALLBACK.screen, params: {} };
}

function sanitizeParamValue(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  if (
    !trimmed ||
    trimmed.length > MAX_VALUE_LENGTH ||
    UNSAFE_CHARS_RE.test(trimmed) ||
    trimmed.includes('..') ||
    trimmed.includes('/') ||
    trimmed.includes('?') ||
    trimmed.includes('#')
  ) {
    return undefined;
  }
  return SAFE_SEGMENT_RE.test(trimmed) ? trimmed : undefined;
}

interface ParsedRoutePath {
  segments: string[];
  query: URLSearchParams;
}

function parseTrustedRouteInput(raw: string): ParsedRoutePath | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048 || UNSAFE_CHARS_RE.test(trimmed)) {
    return null;
  }

  let pathname: string;
  let searchParams: URLSearchParams;

  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) {
      // Reject protocol-relative URLs like //evil.example/teams/t1/chat
      return null;
    }
    try {
      const parsed = new URL(trimmed, 'https://squadlogic.io');
      pathname = parsed.pathname;
      searchParams = parsed.searchParams;
    } catch {
      return null;
    }
  } else {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      return null;
    }

    const protocol = parsed.protocol.toLowerCase();
    if (protocol === `${SQUADLOGIC_DEEP_LINK_SCHEME}:`) {
      // Support both `squadlogic://teams/t1/chat` (host='teams') and
      // `squadlogic:///teams/t1/chat` (host='').
      const hostPart = parsed.hostname ? `/${parsed.hostname}` : '';
      pathname = `${hostPart}${parsed.pathname}`;
      searchParams = parsed.searchParams;
    } else if (protocol === 'https:') {
      if (!TRUSTED_DEEP_LINK_HOSTS.has(parsed.hostname.toLowerCase())) {
        return null;
      }
      pathname = parsed.pathname;
      searchParams = parsed.searchParams;
    } else {
      // Reject http:, javascript:, data:, file:, tel:, etc.
      return null;
    }
  }

  const rawSegments = pathname.split('/').filter((s) => s.length > 0);
  const segments: string[] = [];
  for (const seg of rawSegments) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(seg);
    } catch {
      return null;
    }
    if (decoded === '.' || decoded === '..' || !SAFE_SEGMENT_RE.test(decoded)) {
      return null;
    }
    segments.push(decoded);
  }

  return { segments, query: searchParams };
}

function resolveRouteTarget(parsed: ParsedRoutePath): MobileDeepLinkTarget | null {
  const { segments, query } = parsed;
  if (segments.length === 0) {
    return null;
  }

  const first = segments[0]!.toLowerCase();

  if (first === 'teams') {
    const teamId = sanitizeParamValue(segments[1]);
    if (!teamId) {
      return null;
    }
    const section = segments[2]?.toLowerCase();
    const subSection = segments[3]?.toLowerCase();

    const channelId = sanitizeParamValue(query.get('channelId'));
    const messageId = sanitizeParamValue(query.get('messageId'));
    const eventId = sanitizeParamValue(query.get('eventId'));
    const raceEventId = sanitizeParamValue(query.get('raceEventId'));

    if (section === 'chat') {
      const routeChannelId =
        segments[3] === 'channels' ? sanitizeParamValue(segments[4]) : undefined;
      const resolvedChannelId = channelId ?? routeChannelId;
      return {
        screen: 'chat',
        params: {
          teamId,
          ...(resolvedChannelId ? { channelId: resolvedChannelId } : {}),
          ...(messageId ? { messageId } : {}),
        },
      };
    }

    if (section === 'announcements') {
      return {
        screen: 'chat',
        params: {
          teamId,
          channelId: channelId ?? 'announcements',
          ...(messageId ? { messageId } : {}),
        },
      };
    }

    if (section === 'trailhead') {
      const resolvedEventId = eventId ?? sanitizeParamValue(segments[3]);
      return {
        screen: 'trailhead',
        params: {
          teamId,
          ...(resolvedEventId ? { eventId: resolvedEventId } : {}),
        },
      };
    }

    if (
      section === 'lap-tapper' ||
      (section === 'race-day' &&
        (subSection === undefined || subSection === 'lap-tapper'))
    ) {
      const resolvedEventId = raceEventId ?? eventId;
      return {
        screen: 'lap-tapper',
        params: {
          teamId,
          ...(resolvedEventId ? { eventId: resolvedEventId } : {}),
        },
      };
    }

    if (
      section === undefined ||
      section === 'schedule' ||
      section === 'practices' ||
      section === 'events'
    ) {
      const resolvedEventId = eventId ?? sanitizeParamValue(segments[3]);
      return {
        screen: 'schedule',
        params: {
          teamId,
          ...(resolvedEventId ? { eventId: resolvedEventId } : {}),
        },
      };
    }

    return null;
  }

  if (
    first === 'account' ||
    (first === 'settings' &&
      (segments[1] === undefined || segments[1].toLowerCase() === 'account'))
  ) {
    return {
      screen: 'account',
      params: {},
    };
  }

  if (first === 'onboarding' || first === 'join') {
    const code = sanitizeParamValue(query.get('code') ?? query.get('invite'));
    return {
      screen: 'onboarding',
      params: {
        ...(code ? { code } : {}),
      },
    };
  }

  if (first === 'schedule') {
    const teamId = sanitizeParamValue(query.get('teamId'));
    return {
      screen: 'schedule',
      params: {
        ...(teamId ? { teamId } : {}),
      },
    };
  }

  return null;
}

export function parseDeepLinkUrl(url: string): MobileDeepLinkTarget {
  const parsed = parseTrustedRouteInput(url);
  if (!parsed) {
    return fallbackTarget();
  }
  return resolveRouteTarget(parsed) ?? fallbackTarget();
}

export function parsePushDeepLink(
  data: Record<string, unknown> | string | null | undefined,
): MobileDeepLinkTarget {
  if (data === null || data === undefined) {
    return fallbackTarget();
  }

  if (typeof data === 'string') {
    return parseDeepLinkUrl(data);
  }

  if (typeof data !== 'object' || Array.isArray(data)) {
    return fallbackTarget();
  }

  const rawRoute =
    typeof data.route === 'string'
      ? data.route
      : typeof data.url === 'string'
        ? data.url
        : undefined;

  const teamId = sanitizeParamValue(data.teamId);
  const channelId = sanitizeParamValue(data.channelId);
  const messageId = sanitizeParamValue(data.messageId);
  const eventId = sanitizeParamValue(data.eventId ?? data.raceEventId);
  const code = sanitizeParamValue(data.code);

  if (rawRoute !== undefined) {
    const parsed = parseTrustedRouteInput(rawRoute);
    if (!parsed) {
      return fallbackTarget();
    }
    const target = resolveRouteTarget(parsed);
    if (!target) {
      return fallbackTarget();
    }

    const params: Record<string, string> = { ...target.params };
    if (teamId && !params.teamId) {
      params.teamId = teamId;
    }
    if (target.screen === 'chat') {
      if (channelId && !params.channelId) {
        params.channelId = channelId;
      }
      if (messageId && !params.messageId) {
        params.messageId = messageId;
      }
    } else if (
      target.screen === 'schedule' ||
      target.screen === 'trailhead' ||
      target.screen === 'lap-tapper'
    ) {
      if (eventId && !params.eventId) {
        params.eventId = eventId;
      }
    } else if (target.screen === 'onboarding') {
      if (code && !params.code) {
        params.code = code;
      }
    }

    return { screen: target.screen, params };
  }

  // Fallback structured payload inference when `route` / `url` is omitted.
  if (teamId && channelId) {
    return {
      screen: 'chat',
      params: {
        teamId,
        channelId,
        ...(messageId ? { messageId } : {}),
      },
    };
  }

  if (teamId) {
    return {
      screen: 'schedule',
      params: {
        teamId,
        ...(eventId ? { eventId } : {}),
      },
    };
  }

  return fallbackTarget();
}

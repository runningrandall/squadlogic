import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { trace } from '@/lib/quoin-trace';
import TeamStravaSyncPage from '../strava/page';
import TeamTrailheadPage from '../trailhead/page';
import TeamSchedulePage from '../schedule/page';
import TeamCommunicationsPage from '../communications/page';
import TeamLapTapperPage from '../race-day/lap-tapper/page';

let mockTeamId = 'team-a';

vi.mock('next/navigation', () => ({
  useParams: () => ({ teamId: mockTeamId }),
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

vi.mock('next/link', () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    user: {
      userId: 'user-1',
      email: 'coach@squadlogic.io',
      role: 'TeamAdmin',
      organizationId: 'org-1',
    },
    organizationId: 'org-1',
    getEffectiveRole: () => 'TeamAdmin',
    signOut: vi.fn(),
  }),
}));

// Deliberately set selectedTeam to team-b and teams[0] to team-z so any
// non-route fallback would immediately fail our isolation assertions!
vi.mock('@/lib/nav-context', () => ({
  useNav: () => ({
    teams: [
      { teamId: 'team-z', name: 'Decoy First Team', sport: 'mtb' },
      { teamId: 'team-a', name: 'Team Alpha', sport: 'mtb' },
      { teamId: 'team-b', name: 'Team Bravo', sport: 'mtb' },
    ],
    selectedTeam: { teamId: 'team-b', name: 'Team Bravo', sport: 'mtb' },
    selectTeam: vi.fn(),
  }),
}));

const mockApi = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  delete: vi.fn(),
}));

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return {
    ...actual,
    api: mockApi,
  };
});

const mockTrailheadDb = vi.hoisted(() => ({
  PACK_TTL_MS: 24 * 60 * 60 * 1000,
  saveTrailheadPack: vi.fn().mockResolvedValue(undefined),
  loadTrailheadPack: vi.fn(),
  listCachedTrailheadPacks: vi.fn().mockResolvedValue([]),
  purgeExpiredTrailheadPacks: vi.fn().mockResolvedValue(0),
  enqueueMutation: vi.fn().mockResolvedValue(undefined),
  listPendingMutations: vi.fn().mockResolvedValue([]),
  listQuarantinedMutations: vi.fn().mockResolvedValue([]),
  dismissQuarantinedMutations: vi.fn().mockResolvedValue(undefined),
  flushPendingMutations: vi.fn().mockResolvedValue({
    syncedCount: 0,
    failedCount: 0,
    quarantinedCount: 0,
    remainingCount: 0,
    quarantined: [],
  }),
}));

vi.mock('@/lib/trailhead-offline-db', () => mockTrailheadDb);

const mockLapTapperDb = vi.hoisted(() => ({
  computeLapSplitFromClock: vi.fn(() => ({ splitSeconds: 600, totalSeconds: 600 })),
  dismissQuarantinedLapTapperMutations: vi.fn().mockResolvedValue(undefined),
  enqueueLapTapperMutation: vi.fn().mockResolvedValue(undefined),
  flushLapTapperOutbox: vi.fn().mockResolvedValue({
    syncedCount: 0,
    failedCount: 0,
    quarantinedCount: 0,
    remainingCount: 0,
    quarantined: [],
  }),
  formatRaceClock: (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`,
  generateLapMutationId: () => 'lap-mut-1',
  listLapTapperSessions: vi.fn().mockResolvedValue([]),
  listPendingLapTapperMutations: vi.fn().mockResolvedValue([]),
  listQuarantinedLapTapperMutations: vi.fn().mockResolvedValue([]),
  makeLapTapperSessionId: (
    scope: { userId: string; organizationId: string; teamId: string },
    raceId: string,
  ) => `${scope.userId}::${scope.organizationId}::${scope.teamId}::${raceId}`,
  purgeExpiredLapTapperSessions: vi.fn().mockResolvedValue(0),
  saveLapTapperSession: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/lap-tapper-offline-db', () => mockLapTapperDb);

describe('Team-scoped operational pages strict isolation & state reset', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTeamId = 'team-a';
    mockTrailheadDb.loadTrailheadPack.mockResolvedValue(null);
    mockTrailheadDb.listCachedTrailheadPacks.mockResolvedValue([]);
    mockTrailheadDb.listPendingMutations.mockResolvedValue([]);
    mockTrailheadDb.listQuarantinedMutations.mockResolvedValue([]);
    mockTrailheadDb.flushPendingMutations.mockResolvedValue({
      syncedCount: 0,
      failedCount: 0,
      quarantinedCount: 0,
      remainingCount: 0,
      quarantined: [],
    });
    mockLapTapperDb.listLapTapperSessions.mockResolvedValue([]);
    mockLapTapperDb.listPendingLapTapperMutations.mockResolvedValue([]);
    mockLapTapperDb.listQuarantinedLapTapperMutations.mockResolvedValue([]);
    mockLapTapperDb.flushLapTapperOutbox.mockResolvedValue({
      syncedCount: 0,
      failedCount: 0,
      quarantinedCount: 0,
      remainingCount: 0,
      quarantined: [],
    });
  });

  it('binds Strava, Trailhead, Schedule, and Communications strictly to route team-a with zero requests for team-b or team-z', async () => {
    trace("FR-017-AC-1");
    mockApi.get.mockImplementation((path: string) => {
      if (path === '/teams/team-a/strava/config') {
        return Promise.resolve({
          enabled: true,
          hasClientSecret: true,
          hasWebhookVerifyToken: false,
          connectedRiderCount: 0,
        });
      }
      if (path === '/teams/team-a/strava/summary') {
        return Promise.resolve({
          teamId: 'team-a',
          connectedRiders: 0,
          totalMiles7d: 0,
          totalElevationFeet7d: 0,
          totalMiles30d: 0,
          totalElevationFeet30d: 0,
          riders: [],
        });
      }
      if (path.startsWith('/teams/team-a/strava/watchlist')) {
        return Promise.resolve({
          teamId: 'team-a',
          seasonStart: '2026-01-01',
          seasonEnd: '2026-12-31',
          flaggedCount: 0,
          connectedCount: 0,
          flaggedRiders: [],
          riders: [],
        });
      }
      if (path.startsWith('/teams/team-a/events')) {
        return Promise.resolve({ items: [] });
      }
      if (path === '/practice-templates') {
        return Promise.resolve({ items: [] });
      }
      if (path.startsWith('/teams/team-a/turnout-forecast')) {
        return Promise.resolve(null);
      }
      if (path === '/teams/team-a/calendar-token') {
        return Promise.resolve({
          calendarToken: 'tok-a',
          calendarFeedPath: '/public/calendars/tok-a.ics',
          createdAt: '2026-01-01T00:00:00.000Z',
        });
      }
      if (path === '/teams/team-a/integrations') {
        return Promise.resolve({
          teamId: 'team-a',
          msTeams: {
            enabled: false,
            inviteMode: 'guardians_and_riders',
            clientSecretConfigured: false,
            hasClientSecret: false,
            configured: false,
            inheritedFromOrg: false,
            webhooks: {
              announcements: { configured: false },
              practices: { configured: false },
              races: { configured: false },
              coaches: { configured: false },
            },
          },
          slack: {
            enabled: false,
            botTokenConfigured: false,
            configured: false,
            webhooks: {
              announcements: { configured: false },
              practices: { configured: false },
              races: { configured: false },
              coaches: { configured: false },
            },
          },
          sesEmail: {
            enabled: false,
            audienceMode: 'guardians_and_riders',
            configured: false,
          },
        });
      }
      if (path.startsWith('/teams/team-a/teams-sync/logs')) {
        return Promise.resolve({ items: [] });
      }
      return Promise.resolve({});
    });

    // 1. Strava
    const s = render(<TeamStravaSyncPage />);
    await waitFor(() => expect(mockApi.get).toHaveBeenCalledWith('/teams/team-a/strava/summary'));
    s.unmount();

    // 2. Trailhead
    const t = render(<TeamTrailheadPage />);
    await waitFor(() =>
      expect(mockApi.get).toHaveBeenCalledWith('/teams/team-a/events?limit=50'),
    );
    t.unmount();

    // 3. Schedule
    const sc = render(<TeamSchedulePage />);
    await waitFor(() =>
      expect(mockApi.get).toHaveBeenCalledWith('/teams/team-a/events?limit=100'),
    );
    sc.unmount();

    // 4. Communications (and zero inline team dropdown)
    const c = render(<TeamCommunicationsPage />);
    await waitFor(() =>
      expect(mockApi.get).toHaveBeenCalledWith('/teams/team-a/integrations'),
    );
    expect(screen.queryByLabelText('Team')).not.toBeInTheDocument();
    c.unmount();

    // Assert zero calls ever targeted team-b (selectedTeam) or team-z (teams[0])
    const allGetUrls = mockApi.get.mock.calls.map((call) => String(call[0]));
    expect(allGetUrls.some((url) => url.includes('team-b'))).toBe(false);
    expect(allGetUrls.some((url) => url.includes('team-z'))).toBe(false);
  });

  it('clears in-memory Trailhead medical cards and Lap Tapper sessions when params.teamId changes', async () => {
    trace("FR-017-AC-6");
    // Trailhead: load Team A pack with medical card, then switch route to Team B
    const packA = {
      storageKey: 'user-1::org-1::team-a::ev-a',
      eventId: 'ev-a',
      userId: 'user-1',
      organizationId: 'org-1',
      teamId: 'team-a',
      cachedAt: Date.now(),
      generatedAt: '2026-08-18T22:00:00.000Z',
      event: {
        eventId: 'ev-a',
        teamId: 'team-a',
        title: 'Team Alpha Practice',
        startsAt: '2026-08-18T23:30:00.000Z',
        endsAt: '2026-08-19T01:00:00.000Z',
        locationName: 'Alpha Trailhead',
        weatherStatus: 'clear',
      },
      groups: [{ groupId: 'g-a', name: 'Alpha Varsity' }],
      riders: [
        {
          athleteId: 'ath-a',
          firstName: 'Alice',
          lastName: 'Alpha',
          grade: 11,
          groupId: 'g-a',
          groupName: 'Alpha Varsity',
          emergencyContactName: 'Mom Alpha',
          emergencyContactPhone: '801-555-0100',
          allergies: 'Peanuts',
          medicalConditions: null,
          medications: null,
          dietaryNotes: null,
        },
      ],
      attendance: [],
    };

    mockApi.get.mockImplementation((path: string) => {
      if (path === '/teams/team-a/events?limit=50') {
        return Promise.resolve({
          items: [
            {
              eventId: 'ev-a',
              title: 'Team Alpha Practice',
              startsAt: '2026-08-18T23:30:00.000Z',
              locationName: 'Alpha Trailhead',
            },
          ],
        });
      }
      if (path === '/events/ev-a/trailhead-pack') {
        return Promise.resolve(packA);
      }
      if (path === '/teams/team-b/events?limit=50') {
        return Promise.resolve({ items: [] });
      }
      return Promise.resolve({ items: [] });
    });
    mockTrailheadDb.loadTrailheadPack.mockImplementation(
      async (scope: { teamId: string }, eventId: string) =>
        scope.teamId === 'team-a' && eventId === 'ev-a' ? packA : null,
    );

    const { rerender, unmount } = render(<TeamTrailheadPage />);

    await waitFor(() => {
      expect(screen.getByText('Alice Alpha')).toBeInTheDocument();
    });

    // Open medical card modal for Alice Alpha
    fireEvent.click(screen.getByRole('button', { name: 'Medical' }));
    expect(screen.getByText(/Emergency & Medical Card — Alice Alpha/)).toBeInTheDocument();

    // Switch route param to team-b
    mockTeamId = 'team-b';
    rerender(<TeamTrailheadPage />);

    await waitFor(() => {
      expect(screen.queryByText('Alice Alpha')).not.toBeInTheDocument();
      expect(
        screen.queryByText(/Emergency & Medical Card — Alice Alpha/),
      ).not.toBeInTheDocument();
    });
    unmount();

    // Lap Tapper: load cached Team A session, then switch route to Team B
    mockTeamId = 'team-a';
    mockLapTapperDb.listLapTapperSessions.mockImplementation(
      async (scope: { teamId: string }) =>
        scope.teamId === 'team-a'
          ? [
              {
                sessionId: 'user-1::org-1::team-a::race-a',
                userId: 'user-1',
                organizationId: 'org-1',
                teamId: 'team-a',
                raceId: 'race-a',
                raceName: 'Alpha Region 1',
                raceDate: '2026-09-01',
                seasonYear: 2026,
                seriesStage: 'region_1',
                clockStartedAtMs: null,
                riders: [
                  {
                    athleteId: 'ath-a',
                    athleteName: 'Alice Alpha',
                    category: 'Varsity',
                    bibNumber: '11',
                  },
                ],
                riderState: {},
                updatedAt: Date.now(),
              },
            ]
          : [],
    );

    const lapRender = render(<TeamLapTapperPage />);
    await waitFor(() => {
      expect(screen.getByText('Alpha Region 1')).toBeInTheDocument();
      expect(screen.getByText('Alice Alpha')).toBeInTheDocument();
    });

    mockTeamId = 'team-b';
    lapRender.rerender(<TeamLapTapperPage />);
    await waitFor(() => {
      expect(screen.queryByText('Alpha Region 1')).not.toBeInTheDocument();
      expect(screen.queryByText('Alice Alpha')).not.toBeInTheDocument();
    });
    lapRender.unmount();
  });

  it('surfaces quarantined HTTP 403 outbox warnings on Trailhead and Lap Tapper and allows dismissing them', async () => {
    trace("FR-017-AC-7");
    mockApi.get.mockResolvedValue({ items: [] });
    mockTrailheadDb.listQuarantinedMutations.mockResolvedValue([
      {
        mutationId: 'q-1',
        kind: 'attendance',
        userId: 'user-1',
        organizationId: 'org-1',
        teamId: 'team-a',
        eventId: 'ev-1',
        statusCode: 403,
        reason: 'Permission denied for team-a (HTTP 403 Forbidden).',
        quarantinedAt: Date.now(),
      },
    ]);

    const t = render(<TeamTrailheadPage />);
    await waitFor(() => {
      expect(
        screen.getByText(/1 offline update\(s\) could not be synced due to an authorization/i),
      ).toBeInTheDocument();
      expect(screen.getByText(/\[403\] attendance/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => {
      expect(mockTrailheadDb.dismissQuarantinedMutations).toHaveBeenCalledWith(['q-1']);
    });
    t.unmount();

    mockLapTapperDb.listQuarantinedLapTapperMutations.mockResolvedValue([
      {
        mutationId: 'lq-1',
        userId: 'user-1',
        organizationId: 'org-1',
        teamId: 'team-a',
        raceId: 'race-1',
        raceName: 'Region 1',
        athleteId: 'ath-1',
        statusCode: 403,
        reason: 'Permission denied for this team (HTTP 403 Forbidden).',
        quarantinedAt: Date.now(),
      },
    ]);

    const l = render(<TeamLapTapperPage />);
    await waitFor(() => {
      expect(
        screen.getByText(/1 lap sync update\(s\) were rejected due to an authorization/i),
      ).toBeInTheDocument();
      expect(screen.getByText(/\[403\] Region 1/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    await waitFor(() => {
      expect(mockLapTapperDb.dismissQuarantinedLapTapperMutations).toHaveBeenCalledWith(['lq-1']);
    });
    l.unmount();
  });
});

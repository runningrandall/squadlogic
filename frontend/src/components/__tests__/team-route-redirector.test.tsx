import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { trace } from '@/lib/quoin-trace';
import { getLastSelectedTeamStorageKey } from '@/lib/team-selection-storage';
import type { Team } from '@/lib/nav-context';

const mockReplace = vi.fn();
const mockSelectTeam = vi.fn();
const mockApiGet = vi.fn();

const mockAuthState: {
  user: { userId: string; email: string; organizationId?: string; role: string; groups: string[] } | null;
  isLoading: boolean;
  organizationId: string | null;
  hasOrganization: boolean;
  onboardingStatusLoaded: boolean;
  membershipLoading: boolean;
} = {
  user: {
    userId: 'user-1',
    email: 'coach@squadlogic.io',
    organizationId: 'org-1',
    role: 'TeamAdmin',
    groups: ['TeamAdmin'],
  },
  isLoading: false,
  organizationId: 'org-1',
  hasOrganization: true,
  onboardingStatusLoaded: true,
  membershipLoading: false,
};

const mockNavState: {
  teams: Team[];
  selectedTeam: Team | null;
  lastSelectedTeamId: string | null;
  selectTeam: (team: Team | null) => void;
  setSelectedTeam: (team: Team | null) => void;
  isLoadingTeams: boolean;
  teamsLoaded: boolean;
  teamsLoadError: boolean;
  refreshTeams: () => Promise<void>;
} = {
  teams: [],
  selectedTeam: null,
  lastSelectedTeamId: null,
  selectTeam: mockSelectTeam,
  setSelectedTeam: mockSelectTeam,
  isLoadingTeams: false,
  teamsLoaded: true,
  teamsLoadError: false,
  refreshTeams: vi.fn().mockResolvedValue(undefined),
};

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace }),
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => mockAuthState,
}));

vi.mock('@/lib/nav-context', () => ({
  useNav: () => mockNavState,
}));

vi.mock('@/lib/api', () => ({
  api: {
    get: (...args: unknown[]) => mockApiGet(...args),
  },
}));

import { TeamRouteRedirector } from '@/components/team-route-redirector';

describe('TeamRouteRedirector (FR-016-AC-3, FR-016-AC-4, FR-016-AC-5, FR-017-AC-8)', () => {
  const originalNavigatorOnLine = Object.getOwnPropertyDescriptor(
    window.navigator,
    'onLine',
  );

  beforeEach(() => {
    window.localStorage.clear();
    mockReplace.mockReset();
    mockSelectTeam.mockReset();
    mockApiGet.mockReset();

    mockAuthState.user = {
      userId: 'user-1',
      email: 'coach@squadlogic.io',
      organizationId: 'org-1',
      role: 'TeamAdmin',
      groups: ['TeamAdmin'],
    };
    mockAuthState.isLoading = false;
    mockAuthState.organizationId = 'org-1';
    mockAuthState.hasOrganization = true;
    mockAuthState.onboardingStatusLoaded = true;
    mockAuthState.membershipLoading = false;

    mockNavState.teams = [];
    mockNavState.selectedTeam = null;
    mockNavState.lastSelectedTeamId = null;
    mockNavState.isLoadingTeams = false;
    mockNavState.teamsLoaded = true;
    mockNavState.teamsLoadError = false;

    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value: true,
    });
  });

  afterEach(() => {
    window.localStorage.clear();
    if (originalNavigatorOnLine) {
      Object.defineProperty(window.navigator, 'onLine', originalNavigatorOnLine);
    }
    vi.clearAllMocks();
  });

  it('renders an explicit team chooser with zero teams[0] API calls when user has >= 2 teams and no active selection', async () => {
    trace("FR-016-AC-3");
    mockNavState.teams = [
      { teamId: 'team-a', name: 'Lehi Varsity', sport: 'Mountain Biking' },
      { teamId: 'team-b', name: 'Lehi Devo', sport: 'Mountain Biking' },
    ];
    mockNavState.selectedTeam = null;

    render(
      <TeamRouteRedirector
        targetSection="strava"
        title="Open Strava Sync"
        description="Choose a team to view Strava Sync."
      />,
    );

    expect(screen.getByText('Open Strava Sync')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Lehi Varsity/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Lehi Devo/i })).toBeInTheDocument();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mockApiGet).not.toHaveBeenCalled();

    await act(async () => {
      screen.getByRole('button', { name: /Lehi Devo/i }).click();
    });

    expect(mockSelectTeam).toHaveBeenCalledWith(mockNavState.teams[1]);
    expect(mockReplace).toHaveBeenCalledWith('/teams/team-b/strava');
  });

  it('automatically redirects single-team users for /trailhead and /race-day/branding -> /branding', async () => {
    trace("FR-016-AC-4");
    mockNavState.teams = [
      { teamId: 'team-only', name: 'Solo Squad', sport: 'Mountain Biking' },
    ];

    const { unmount } = render(<TeamRouteRedirector targetSection="trailhead" />);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/teams/team-only/trailhead');
    });
    expect(mockSelectTeam).toHaveBeenCalledWith(mockNavState.teams[0]);

    unmount();
    mockReplace.mockReset();

    render(<TeamRouteRedirector targetSection="race-day/branding" />);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/teams/team-only/branding');
    });
  });

  it('automatically redirects when an authorized selectedTeam is active among multiple teams', async () => {
    trace("FR-016-AC-4");
    mockNavState.teams = [
      { teamId: 'team-a', name: 'Alpha', sport: 'Mountain Biking' },
      { teamId: 'team-b', name: 'Beta', sport: 'Mountain Biking' },
    ];
    mockNavState.selectedTeam = mockNavState.teams[1];

    render(<TeamRouteRedirector targetSection="race-day/lap-tapper" />);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/teams/team-b/race-day/lap-tapper');
    });
  });

  it('renders an empty-state prompt linking to /teams when user has an org and zero accessible teams', () => {
    trace("FR-016-AC-5");
    mockNavState.teams = [];
    mockNavState.selectedTeam = null;

    render(<TeamRouteRedirector targetSection="strava" />);

    expect(screen.getByText('No Teams Available')).toBeInTheDocument();
    const teamsLink = screen.getByRole('link', { name: 'Go to Teams' });
    expect(teamsLink).toHaveAttribute('href', '/teams');
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mockApiGet).not.toHaveBeenCalled();
  });

  it('redirects to /onboarding when user has no organizationId', async () => {
    trace("FR-016-AC-5");
    mockAuthState.user = {
      userId: 'user-new',
      email: 'new@squadlogic.io',
      role: 'Athlete',
      groups: [],
    };
    mockAuthState.organizationId = null;
    mockAuthState.hasOrganization = false;
    mockNavState.teams = [];

    render(<TeamRouteRedirector targetSection="strava" />);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/onboarding');
    });
    expect(mockApiGet).not.toHaveBeenCalled();
  });

  it('redirects immediately offline using cached lastSelectedTeamId without waiting for online GET /teams', async () => {
    trace("FR-017-AC-8");
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value: false,
    });
    const storageKey = getLastSelectedTeamStorageKey('user-1', 'org-1');
    window.localStorage.setItem(storageKey, 'team-a');

    mockNavState.teams = [];
    mockNavState.selectedTeam = null;
    mockNavState.lastSelectedTeamId = 'team-a';
    mockNavState.teamsLoaded = false;
    mockNavState.isLoadingTeams = true;

    render(<TeamRouteRedirector targetSection="trailhead" />);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/teams/team-a/trailhead');
    });
    expect(mockApiGet).not.toHaveBeenCalled();
  });

  it('falls back to cached lastSelectedTeamId when GET /teams fails due to network error', async () => {
    trace("FR-017-AC-8");
    mockNavState.teams = [];
    mockNavState.selectedTeam = null;
    mockNavState.lastSelectedTeamId = 'team-b';
    mockNavState.teamsLoaded = true;
    mockNavState.teamsLoadError = true;

    render(<TeamRouteRedirector targetSection="trailhead" />);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/teams/team-b/trailhead');
    });
  });
});

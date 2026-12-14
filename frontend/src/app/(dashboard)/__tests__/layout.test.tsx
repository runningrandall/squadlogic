import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { trace } from '@/lib/quoin-trace';
import DashboardLayout from '../layout';
import { resolveTeamSwitchPath } from '@/lib/team-navigation';
import LegacyScheduleRedirectPage from '../schedule/page';
import LegacyTrailheadRedirectPage from '../trailhead/page';
import LegacyStravaRedirectPage from '../strava/page';
import LegacyCommunicationsRedirectPage from '../communications/page';
import LegacyRaceDayRedirectPage from '../race-day/page';
import LegacyLapTapperRedirectPage from '../race-day/lap-tapper/page';
import LegacyRaceResultsRedirectPage from '../race-day/results/page';
import LegacyRaceDayBrandingRedirectPage from '../race-day/branding/page';

const mockPush = vi.fn();
const mockReplace = vi.fn();
let mockPathname = '/teams/team-a/strava';

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
}));

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    onClick,
    className,
  }: {
    children: React.ReactNode;
    href: string;
    onClick?: () => void;
    className?: string;
  }) => (
    <a href={href} onClick={onClick} className={className}>
      {children}
    </a>
  ),
}));

vi.mock('@/components/auth-guard', () => ({
  AuthGuard: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('@/lib/brand-theme-context', () => ({
  TeamBrandProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useTeamBrand: () => ({ brandProfile: null, cssVariables: {} }),
}));

const mockSignOut = vi.fn();
const mockSelectTeam = vi.fn();

const TEAM_A = { teamId: 'team-a', name: 'Team Alpha', sport: 'Mountain Biking' };
const TEAM_B = { teamId: 'team-b', name: 'Team Bravo', sport: 'Mountain Biking' };

let mockNavState: {
  teams: typeof TEAM_A[];
  selectedTeam: typeof TEAM_A | null;
  lastSelectedTeamId: string | null;
  selectTeam: typeof mockSelectTeam;
  setSelectedTeam: typeof mockSelectTeam;
  isLoadingTeams: boolean;
  teamsLoaded: boolean;
  teamsLoadError: boolean;
  refreshTeams: ReturnType<typeof vi.fn>;
};

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    user: {
      userId: 'user-1',
      email: 'coach@squadlogic.io',
      role: 'TeamAdmin',
      organizationId: 'org-1',
    },
    isLoading: false,
    organizationId: 'org-1',
    hasOrganization: true,
    onboardingStatusLoaded: true,
    membershipLoading: false,
    signOut: mockSignOut,
  }),
}));

vi.mock('@/lib/nav-context', () => ({
  NavProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useNav: () => mockNavState,
}));

describe('DashboardLayout segmented navigation & legacy route cutover', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPathname = '/teams/team-a/strava';
    mockNavState = {
      teams: [TEAM_A, TEAM_B],
      selectedTeam: TEAM_A,
      lastSelectedTeamId: 'team-a',
      selectTeam: mockSelectTeam,
      setSelectedTeam: mockSelectTeam,
      isLoadingTeams: false,
      teamsLoaded: true,
      teamsLoadError: false,
      refreshTeams: vi.fn(),
    };
  });

  it('partitions sidebar into Organization and Team Workspace with all 18 team-scoped links and no operational links under Organization', () => {
    trace("FR-016-AC-1");
    render(
      <DashboardLayout>
        <div>Content</div>
      </DashboardLayout>,
    );

    const orgSection = screen.getByRole('region', { name: 'Organization' });
    const teamSection = screen.getByRole('region', { name: 'Team Workspace' });

    // Organization section links
    expect(within(orgSection).getByRole('link', { name: 'Dashboard' })).toHaveAttribute(
      'href',
      '/dashboard',
    );
    expect(within(orgSection).getByRole('link', { name: 'Teams' })).toHaveAttribute(
      'href',
      '/teams',
    );
    expect(within(orgSection).getByRole('link', { name: 'All Athletes' })).toHaveAttribute(
      'href',
      '/athletes',
    );
    expect(
      within(orgSection).getByRole('link', { name: 'All Coaches & Invites' }),
    ).toHaveAttribute('href', '/coaches');

    // Operational tools must NOT appear in Organization section
    expect(within(orgSection).queryByText('Strava Sync')).not.toBeInTheDocument();
    expect(within(orgSection).queryByText('Trailhead Check-In')).not.toBeInTheDocument();
    expect(within(orgSection).queryByText('Schedule & Plans')).not.toBeInTheDocument();
    expect(within(orgSection).queryByText('Communications')).not.toBeInTheDocument();
    expect(within(orgSection).queryByText('Race Day')).not.toBeInTheDocument();

    // Team Workspace section renders all 18 team-scoped links under /teams/team-a/*
    const expectedTeamLinks: [string, string][] = [
      ['Overview', '/teams/team-a'],
      ['Roster', '/teams/team-a/roster'],
      ['Coaches', '/teams/team-a/coaches'],
      ['Schedule & Plans', '/teams/team-a/schedule'],
      ['Practice Plans', '/teams/team-a/practice-plans'],
      ['Trailhead Check-In', '/teams/team-a/trailhead'],
      ['Strava Sync', '/teams/team-a/strava'],
      ['Chat', '/teams/team-a/chat'],
      ['Communications', '/teams/team-a/communications'],
      ['Race Day', '/teams/team-a/race-day'],
      ['Squads', '/teams/team-a/groups'],
      ['Ride Groups', '/teams/team-a/ride-groups'],
      ['Time Trials', '/teams/team-a/time-trials'],
      ['Skills', '/teams/team-a/skills'],
      ['Challenges', '/teams/team-a/challenges'],
      ['Petitions', '/teams/team-a/petitions'],
      ['League Rulesets', '/teams/team-a/rulesets'],
      ['Branding & Hub', '/teams/team-a/branding'],
    ];

    for (const [label, href] of expectedTeamLinks) {
      expect(within(teamSection).getByRole('link', { name: label })).toHaveAttribute('href', href);
    }
  });

  it('preserves team section routes and collapses entity-detail routes to parent collection on team switch', () => {
    trace("FR-016-AC-2");
    expect(resolveTeamSwitchPath('/teams/team-a/strava', 'team-b')).toBe('/teams/team-b/strava');
    expect(resolveTeamSwitchPath('/teams/team-a/chat', 'team-b')).toBe('/teams/team-b/chat');
    expect(resolveTeamSwitchPath('/teams/team-a/race-day/lap-tapper', 'team-b')).toBe(
      '/teams/team-b/race-day/lap-tapper',
    );
    expect(resolveTeamSwitchPath('/teams/team-a/race-day/results', 'team-b')).toBe(
      '/teams/team-b/race-day/results',
    );
    expect(resolveTeamSwitchPath('/teams/team-a/groups/grp-1', 'team-b')).toBe(
      '/teams/team-b/groups',
    );
    expect(resolveTeamSwitchPath('/teams/team-a/challenges/ch-9', 'team-b')).toBe(
      '/teams/team-b/challenges',
    );
    expect(resolveTeamSwitchPath('/dashboard', 'team-b')).toBe('/teams/team-b');

    // Interactive team switch from /teams/team-a/strava navigates to /teams/team-b/strava
    mockPathname = '/teams/team-a/strava';
    const { unmount } = render(
      <DashboardLayout>
        <div>Strava</div>
      </DashboardLayout>,
    );
    fireEvent.change(screen.getByLabelText('Select team'), { target: { value: 'team-b' } });
    expect(mockSelectTeam).toHaveBeenCalledWith(TEAM_B);
    expect(mockPush).toHaveBeenCalledWith('/teams/team-b/strava');
    unmount();

    // Interactive team switch from /teams/team-a/groups/grp-1 navigates to /teams/team-b/groups
    vi.clearAllMocks();
    mockPathname = '/teams/team-a/groups/grp-1';
    render(
      <DashboardLayout>
        <div>Group detail</div>
      </DashboardLayout>,
    );
    fireEvent.change(screen.getByLabelText('Select team'), { target: { value: 'team-b' } });
    expect(mockPush).toHaveBeenCalledWith('/teams/team-b/groups');
  });

  it('routes mobile header brand logo and Trailhead quick-action button to /teams/<selectedTeamId>/trailhead when a team is selected and /trailhead otherwise', () => {
    trace("FR-016-AC-7");
    const { unmount } = render(
      <DashboardLayout>
        <div>Mobile view</div>
      </DashboardLayout>,
    );

    const header = screen.getByRole('banner');
    const links = within(header).getAllByRole('link');
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAttribute('href', '/teams/team-a/trailhead');
    expect(links[1]).toHaveAttribute('href', '/teams/team-a/trailhead');
    unmount();

    // When no team is selected, both mobile header links route to /trailhead
    mockNavState = { ...mockNavState, selectedTeam: null, lastSelectedTeamId: null };
    render(
      <DashboardLayout>
        <div>Mobile view</div>
      </DashboardLayout>,
    );

    const headerNoTeam = screen.getByRole('banner');
    const linksNoTeam = within(headerNoTeam).getAllByRole('link');
    expect(linksNoTeam[0]).toHaveAttribute('href', '/trailhead');
    expect(linksNoTeam[1]).toHaveAttribute('href', '/trailhead');
  });

  it('redirects every legacy top-level operational page via TeamRouteRedirector', () => {
    const legacyCases: Array<[React.ComponentType, string]> = [
      [LegacyScheduleRedirectPage, '/teams/team-a/schedule'],
      [LegacyTrailheadRedirectPage, '/teams/team-a/trailhead'],
      [LegacyStravaRedirectPage, '/teams/team-a/strava'],
      [LegacyCommunicationsRedirectPage, '/teams/team-a/communications'],
      [LegacyRaceDayRedirectPage, '/teams/team-a/race-day'],
      [LegacyLapTapperRedirectPage, '/teams/team-a/race-day/lap-tapper'],
      [LegacyRaceResultsRedirectPage, '/teams/team-a/race-day/results'],
      [LegacyRaceDayBrandingRedirectPage, '/teams/team-a/branding'],
    ];

    for (const [Component, expectedTarget] of legacyCases) {
      mockReplace.mockClear();
      const { unmount } = render(<Component />);
      expect(mockReplace).toHaveBeenCalledWith(expectedTarget);
      unmount();
    }
  });
});

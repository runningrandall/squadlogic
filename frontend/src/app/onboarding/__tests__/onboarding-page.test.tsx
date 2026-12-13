import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { trace } from '@/lib/quoin-trace';

const mockReplace = vi.fn();
const mockApiGet = vi.fn();
const mockApiPost = vi.fn();
const mockRefreshSession = vi.fn();
const mockRefreshMemberships = vi.fn();
const mockRefreshTeams = vi.fn();
const mockSignOut = vi.fn();

let mockSearchQuery: Record<string, string> = {};
let mockAuthState = {
  user: {
    userId: 'user-maya',
    email: 'maya@example.com',
    name: 'Maya Coach',
    organizationId: undefined as string | undefined,
    role: 'Athlete',
    groups: [] as string[],
  },
  isAuthenticated: true,
  isLoading: false,
};

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    replace: mockReplace,
    push: vi.fn(),
  }),
  useSearchParams: () => ({
    get: (key: string) => mockSearchQuery[key] ?? null,
  }),
}));

vi.mock('@/lib/api', () => ({
  api: {
    get: (...args: unknown[]) => mockApiGet(...args),
    post: (...args: unknown[]) => mockApiPost(...args),
  },
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    ...mockAuthState,
    refreshSession: mockRefreshSession,
    refreshMemberships: mockRefreshMemberships,
    signOut: mockSignOut,
  }),
}));

vi.mock('@/lib/nav-context', () => ({
  useOptionalNav: () => ({
    refreshTeams: mockRefreshTeams,
  }),
}));

import OnboardingPage from '@/app/onboarding/page';

describe('Onboarding multi-team invite acceptance & confirmation (FR-020-AC-8)', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    mockSearchQuery = {};
    mockAuthState = {
      user: {
        userId: 'user-maya',
        email: 'maya@example.com',
        name: 'Maya Coach',
        organizationId: undefined,
        role: 'Athlete',
        groups: [],
      },
      isAuthenticated: true,
      isLoading: false,
    };
    mockReplace.mockReset();
    mockApiGet.mockReset();
    mockApiPost.mockReset();
    mockRefreshSession.mockReset().mockResolvedValue(null);
    mockRefreshMemberships.mockReset().mockResolvedValue(undefined);
    mockRefreshTeams.mockReset().mockResolvedValue(undefined);
    mockSignOut.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('displays both provisioned team names, per-team roles, and /teams/[teamId] links after POST /onboarding/join', async () => {
    trace("FR-020-AC-8");

    mockSearchQuery = { invite: 'JOIN-2222' };
    mockApiGet.mockResolvedValue({
      hasOrganization: false,
      role: 'Athlete',
      email: 'maya@example.com',
      pendingInvitations: [],
    });
    mockApiPost.mockResolvedValue({
      organizationId: 'org-1',
      organizationName: 'Lehi MTB Club',
      orgRole: 'OrgUser',
      role: 'TeamAdmin',
      teamAssignments: [
        { teamId: 'team-a', teamName: 'Team Alpha', role: 'TeamAdmin' },
        { teamId: 'team-b', teamName: 'Team Beta', role: 'RideLeader' },
      ],
    });

    render(<OnboardingPage />);

    const codeInput = (await screen.findByLabelText(
      /Team Invite Code/i,
    )) as HTMLInputElement;
    expect(codeInput.value).toBe('JOIN-2222');

    fireEvent.click(screen.getByRole('button', { name: 'Join Team' }));

    await waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith('/onboarding/join', {
        code: 'JOIN-2222',
      });
    });

    // Refreshes memberships and teams without auto-redirecting away from confirmation
    await waitFor(() => {
      expect(mockRefreshMemberships).toHaveBeenCalled();
      expect(mockRefreshTeams).toHaveBeenCalled();
    });
    expect(mockReplace).not.toHaveBeenCalled();

    // Renders both provisioned teams, roles, orgRole, and direct /teams/[teamId] links
    expect(await screen.findByText('Welcome to Lehi MTB Club')).toBeInTheDocument();
    expect(screen.getByText('OrgUser')).toBeInTheDocument();

    const teamALink = screen.getByRole('link', { name: /Team Alpha/i });
    const teamBLink = screen.getByRole('link', { name: /Team Beta/i });
    expect(teamALink).toHaveAttribute('href', '/teams/team-a');
    expect(teamBLink).toHaveAttribute('href', '/teams/team-b');
    expect(screen.getByText('TeamAdmin')).toBeInTheDocument();
    expect(screen.getByText('RideLeader')).toBeInTheDocument();

    const dashboardLink = screen.getByRole('link', { name: 'Go to Dashboard' });
    expect(dashboardLink).toHaveAttribute('href', '/dashboard');
  });

  it('keeps already-onboarded same-org users on /onboarding when ?invite or pending invites are present', async () => {
    trace("FR-020-AC-8");

    mockAuthState.user.organizationId = 'org-1';
    mockAuthState.user.role = 'TeamAdmin';
    mockApiGet.mockResolvedValue({
      hasOrganization: true,
      organizationId: 'org-1',
      organizationName: 'Lehi MTB Club',
      role: 'TeamAdmin',
      email: 'maya@example.com',
      pendingInvitations: [
        {
          invitationId: 'inv-same-org',
          organizationId: 'org-1',
          organizationName: 'Lehi MTB Club',
          code: 'SAME-9999',
          role: 'TeamManager',
          expiresAt: '2027-07-01T00:00:00.000Z',
          teamAssignments: [
            { teamId: 'team-b', teamName: 'Team Beta', role: 'TeamManager' },
          ],
        },
      ],
    });
    mockApiPost.mockResolvedValue({
      organizationId: 'org-1',
      organizationName: 'Lehi MTB Club',
      role: 'TeamManager',
      teamAssignments: [
        { teamId: 'team-b', teamName: 'Team Beta', role: 'TeamManager' },
      ],
    });

    render(<OnboardingPage />);

    // Stays on /onboarding and renders pending invite with team-role badge
    expect(await screen.findByText('Accept Team Invitation')).toBeInTheDocument();
    expect(screen.getByText('Team Beta · TeamManager')).toBeInTheDocument();
    expect(mockReplace).not.toHaveBeenCalled();

    // Does not show "Start a New Team" tab for already-onboarded users
    expect(screen.queryByRole('tab', { name: 'Start a New Team' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Accept & Join' }));

    await waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith('/onboarding/join', {
        invitationId: 'inv-same-org',
      });
    });

    const teamBLink = await screen.findByRole('link', { name: /Team Beta/i });
    expect(teamBLink).toHaveAttribute('href', '/teams/team-b');
  });

  it('redirects already-onboarded users with no ?invite param and no pending invites to /dashboard', async () => {
    trace("FR-020-AC-8");

    mockAuthState.user.organizationId = 'org-1';
    mockAuthState.user.role = 'OrgAdmin';
    mockApiGet.mockResolvedValue({
      hasOrganization: true,
      organizationId: 'org-1',
      organizationName: 'Lehi MTB Club',
      role: 'OrgAdmin',
      email: 'maya@example.com',
      pendingInvitations: [],
    });

    render(<OnboardingPage />);

    await waitFor(() => {
      expect(mockReplace).toHaveBeenCalledWith('/dashboard');
    });
  });
});

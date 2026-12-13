import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { trace } from '@/lib/quoin-trace';
import type { OrgRole, UserRole } from '@/lib/auth-context';
import type { Team } from '@/lib/nav-context';

const mockApiGet = vi.fn();
const mockApiPost = vi.fn();
const mockApiDelete = vi.fn();
const mockPush = vi.fn();

let mockParams: Record<string, string> = {};
let mockOrgRole: OrgRole | null = 'OrgAdmin';
let mockTeamRoleMap: Record<string, UserRole> = {};
let mockNavTeams: Team[] = [];

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush }),
  useParams: () => mockParams,
}));

vi.mock('@/lib/api', () => ({
  api: {
    get: (...args: unknown[]) => mockApiGet(...args),
    post: (...args: unknown[]) => mockApiPost(...args),
    delete: (...args: unknown[]) => mockApiDelete(...args),
    getBlob: vi.fn(),
  },
}));

vi.mock('@/lib/auth-context', async () => {
  const actual = await vi.importActual<typeof import('@/lib/auth-context')>(
    '@/lib/auth-context',
  );
  return {
    ...actual,
    useAuth: () => ({
      user: {
        userId: 'user-1',
        email: 'admin@squadlogic.io',
        organizationId: 'org-1',
        role: mockOrgRole ?? 'TeamAdmin',
        groups: mockOrgRole ? [mockOrgRole] : ['TeamAdmin'],
      },
      orgRole: mockOrgRole,
      getEffectiveRole: (teamId?: string | null) => {
        if (!teamId) return mockOrgRole ?? 'TeamAdmin';
        return actual.resolveEffectiveTeamRole(
          mockOrgRole,
          mockTeamRoleMap[teamId] ?? null,
        );
      },
    }),
  };
});

vi.mock('@/lib/nav-context', () => ({
  useOptionalNav: () => ({
    teams: mockNavTeams,
    selectedTeam: null,
    lastSelectedTeamId: null,
    selectTeam: vi.fn(),
    setSelectedTeam: vi.fn(),
    isLoadingTeams: false,
    teamsLoaded: true,
    teamsLoadError: false,
    refreshTeams: vi.fn(),
  }),
}));

import AthletesPage from '@/app/(dashboard)/athletes/page';
import CoachesPage from '@/app/(dashboard)/coaches/page';
import RosterPage from '@/app/(dashboard)/teams/[teamId]/roster/page';
import TeamCoachesPage from '@/app/(dashboard)/teams/[teamId]/coaches/page';

describe('Organization directories and team roster/coaches views (FR-018-AC-6)', () => {
  beforeEach(() => {
    mockParams = {};
    mockOrgRole = 'OrgAdmin';
    mockTeamRoleMap = {};
    mockNavTeams = [
      { teamId: 'team-a', name: 'Team Alpha', sport: 'Mountain Biking' },
      { teamId: 'team-b', name: 'Team Beta', sport: 'Mountain Biking' },
    ];
    mockApiGet.mockReset();
    mockApiPost.mockReset().mockResolvedValue({});
    mockApiDelete.mockReset().mockResolvedValue(undefined);
    mockPush.mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('renders /athletes Organization Directory header, multi-team badges, Unassigned badge, and team filter', async () => {
    trace("FR-018-AC-6");

    mockApiGet.mockImplementation((path: string) => {
      if (path === '/athletes?limit=100') {
        return Promise.resolve({
          items: [
            {
              athleteId: 'ath-1',
              firstName: 'Liam',
              lastName: 'Rider',
              email: 'liam@example.com',
              grade: 10,
              positions: [],
              status: 'active',
              pitzoneStatus: 'verified',
              duesStatus: 'paid',
              teamMemberships: [
                {
                  teamId: 'team-a',
                  teamName: 'Team Alpha',
                  role: 'player',
                  status: 'active',
                },
                {
                  teamId: 'team-b',
                  teamName: 'Team Beta',
                  role: 'captain',
                  status: 'active',
                },
              ],
            },
            {
              athleteId: 'ath-2',
              firstName: 'Nora',
              lastName: 'Unassigned',
              email: 'nora@example.com',
              grade: 9,
              positions: [],
              status: 'active',
              teamMemberships: [],
            },
          ],
        });
      }
      if (path === '/athletes?limit=100&teamId=team-a') {
        return Promise.resolve({
          items: [
            {
              athleteId: 'ath-1',
              firstName: 'Liam',
              lastName: 'Rider',
              email: 'liam@example.com',
              grade: 10,
              positions: [],
              status: 'active',
              teamMemberships: [
                {
                  teamId: 'team-a',
                  teamName: 'Team Alpha',
                  role: 'player',
                  status: 'active',
                },
              ],
            },
          ],
        });
      }
      if (path.startsWith('/obligations')) {
        return Promise.resolve({ items: [] });
      }
      return Promise.resolve({ items: [] });
    });

    render(<AthletesPage />);

    expect(
      await screen.findByRole('heading', { name: 'All Athletes' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Organization Directory')).toBeInTheDocument();

    // Multi-team badges and Unassigned badge
    expect(screen.getByText('Team Alpha · player')).toBeInTheDocument();
    expect(screen.getByText('Team Beta · captain')).toBeInTheDocument();
    expect(screen.getByText('Unassigned', { selector: 'span' })).toBeInTheDocument();

    // OrgAdmin sees Unassigned option in filter dropdown
    const teamFilter = screen.getByLabelText(
      'Filter by team',
    ) as HTMLSelectElement;
    const optionValues = Array.from(teamFilter.options).map((o) => o.value);
    expect(optionValues).toEqual(['all', 'team-a', 'team-b', 'unassigned']);

    // Selecting Team Alpha filters directory via backend teamId query param
    fireEvent.change(teamFilter, { target: { value: 'team-a' } });

    await waitFor(() => {
      expect(mockApiGet).toHaveBeenCalledWith(
        '/athletes?limit=100&teamId=team-a',
      );
    });
    expect(await screen.findByText('Liam Rider')).toBeInTheDocument();
    expect(screen.queryByText('Nora Unassigned')).not.toBeInTheDocument();
  });

  it('renders /coaches Organization Directory badges, hides Unassigned filter for team-scoped roles, and filters by team', async () => {
    trace("FR-018-AC-6");

    mockOrgRole = null;
    mockTeamRoleMap = { 'team-a': 'TeamAdmin' };
    mockNavTeams = [
      { teamId: 'team-a', name: 'Team Alpha', sport: 'Mountain Biking' },
    ];

    mockApiGet.mockImplementation((path: string) => {
      if (path === '/coaches?limit=100') {
        return Promise.resolve({
          items: [
            {
              coachId: 'coach-1',
              firstName: 'Maya',
              lastName: 'Trail',
              email: 'maya@example.com',
              roleType: 'head_coach',
              certifications: [],
              status: 'active',
              teamMemberships: [
                {
                  teamId: 'team-a',
                  teamName: 'Team Alpha',
                  role: 'head_coach',
                  status: 'active',
                },
                {
                  teamId: 'team-b',
                  teamName: 'Team Beta',
                  role: 'assistant_coach',
                  status: 'active',
                },
              ],
            },
          ],
        });
      }
      if (path === '/coaches?limit=100&teamId=team-a') {
        return Promise.resolve({
          items: [
            {
              coachId: 'coach-1',
              firstName: 'Maya',
              lastName: 'Trail',
              email: 'maya@example.com',
              roleType: 'head_coach',
              certifications: [],
              status: 'active',
              teamMemberships: [
                {
                  teamId: 'team-a',
                  teamName: 'Team Alpha',
                  role: 'head_coach',
                  status: 'active',
                },
              ],
            },
          ],
        });
      }
      if (path === '/invitations') {
        return Promise.resolve({ items: [] });
      }
      return Promise.resolve({ items: [] });
    });

    render(<CoachesPage />);

    expect(
      await screen.findByRole('heading', { name: 'All Coaches & Invites' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Organization Directory')).toBeInTheDocument();
    expect(screen.getByText('Team Alpha · head_coach')).toBeInTheDocument();
    expect(
      screen.getByText('Team Beta · assistant_coach'),
    ).toBeInTheDocument();

    // Team-scoped user must NOT see the Unassigned filter option
    const teamFilter = screen.getByLabelText(
      'Filter by team',
    ) as HTMLSelectElement;
    const optionValues = Array.from(teamFilter.options).map((o) => o.value);
    expect(optionValues).toEqual(['all', 'team-a']);
    expect(optionValues).not.toContain('unassigned');

    fireEvent.change(teamFilter, { target: { value: 'team-a' } });

    await waitFor(() => {
      expect(mockApiGet).toHaveBeenCalledWith(
        '/coaches?limit=100&teamId=team-a',
      );
    });
  });

  it('scopes /teams/[teamId]/roster and /teams/[teamId]/coaches to active team members and gates actions by per-team role', async () => {
    trace("FR-018-AC-6");

    mockOrgRole = null;
    mockTeamRoleMap = {
      'team-a': 'TeamAdmin',
      'team-b': 'RideLeader',
    };

    mockApiGet.mockImplementation((path: string) => {
      if (path === '/teams/team-a/members') {
        return Promise.resolve({
          items: [
            {
              teamMemberId: 'tm-1',
              teamId: 'team-a',
              memberId: 'coach-1',
              memberType: 'coach',
              role: 'head_coach',
              status: 'active',
            },
            {
              teamMemberId: 'tm-inactive',
              teamId: 'team-a',
              memberId: 'coach-2',
              memberType: 'coach',
              role: 'assistant_coach',
              status: 'inactive',
            },
          ],
        });
      }
      if (path === '/teams/team-b/members') {
        return Promise.resolve({
          items: [
            {
              teamMemberId: 'tm-b-1',
              teamId: 'team-b',
              memberId: 'ath-b-1',
              memberType: 'athlete',
              role: 'player',
              status: 'active',
            },
          ],
        });
      }
      if (path === '/coaches?teamId=team-a&limit=200') {
        return Promise.resolve({
          items: [
            {
              coachId: 'coach-1',
              firstName: 'Maya',
              lastName: 'Trail',
              email: 'maya@example.com',
              certifications: ['NICA L3'],
            },
          ],
        });
      }
      if (path === '/athletes?teamId=team-b&limit=200') {
        return Promise.resolve({
          items: [
            {
              athleteId: 'ath-b-1',
              firstName: 'Sam',
              lastName: 'Pedal',
              email: 'sam@example.com',
            },
          ],
        });
      }
      if (path === '/invitations') {
        return Promise.resolve({ items: [] });
      }
      return Promise.resolve({ items: [] });
    });

    // 1. On /teams/team-a/coaches (user is TeamAdmin on team-a):
    //    Active coach shown, inactive excluded, Add Existing Member + Invite Staff + TeamInvitationsPanel (pre-checked team-a) shown
    mockParams = { teamId: 'team-a' };
    const { unmount } = render(<TeamCoachesPage />);

    expect(await screen.findByText('Maya Trail')).toBeInTheDocument();
    expect(screen.queryByText('Unknown')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Add Existing Member' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Invite Staff' }),
    ).toBeInTheDocument();

    // Mounted TeamInvitationsPanel pre-checks Team Alpha (defaultTeamId="team-a")
    const inviteSection = screen
      .getByRole('heading', { name: /Invite Coaches/i })
      .closest('section')!;
    await waitFor(() => {
      const alphaCheckbox = within(inviteSection).getByLabelText(
        'Team Alpha',
      ) as HTMLInputElement;
      expect(alphaCheckbox.checked).toBe(true);
    });
    unmount();

    // 2. On /teams/team-b/roster (user is RideLeader on team-b):
    //    Active athlete shown, management buttons hidden by per-team RoleGuard!
    mockParams = { teamId: 'team-b' };
    render(<RosterPage />);

    expect(await screen.findByText('Sam Pedal')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Add Existing Member' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Invite Staff' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Remove' }),
    ).not.toBeInTheDocument();
  });

  it('allows OrgAdmin to add and remove team memberships across multiple teams without duplicating profiles', async () => {
    trace("FR-018-AC-6");

    mockOrgRole = 'OrgAdmin';
    mockApiGet.mockImplementation((path: string) => {
      if (path === '/athletes?limit=100') {
        return Promise.resolve({
          items: [
            {
              athleteId: 'ath-1',
              firstName: 'Liam',
              lastName: 'Rider',
              email: 'liam@example.com',
              grade: 10,
              positions: [],
              status: 'active',
              teamMemberships: [
                {
                  teamId: 'team-a',
                  teamName: 'Team Alpha',
                  role: 'player',
                  status: 'active',
                },
              ],
            },
          ],
        });
      }
      if (path === '/teams/team-a/members') {
        return Promise.resolve({
          items: [
            {
              teamMemberId: 'tm-a-1',
              teamId: 'team-a',
              memberId: 'ath-1',
              memberType: 'athlete',
              role: 'player',
              status: 'active',
            },
          ],
        });
      }
      if (path === '/teams/team-b/members') {
        return Promise.resolve({ items: [] });
      }
      return Promise.resolve({ items: [] });
    });

    render(<AthletesPage />);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Manage Teams' }),
    );

    const dialog = await screen.findByRole('dialog', {
      name: /Manage teams for Liam Rider/i,
    });
    expect(within(dialog).getByText('Team Alpha')).toBeInTheDocument();

    // Assign Liam to Team Beta without creating a duplicate athlete profile
    fireEvent.change(within(dialog).getByLabelText('Add to Team'), {
      target: { value: 'team-b' },
    });
    fireEvent.change(within(dialog).getByLabelText('Team Role'), {
      target: { value: 'captain' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Assign' }));

    await waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith('/teams/team-b/members', {
        memberId: 'ath-1',
        memberType: 'athlete',
        role: 'captain',
      });
    });

    // Remove Liam from Team Alpha via DELETE /team-members/:teamMemberId
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));

    await waitFor(() => {
      expect(mockApiDelete).toHaveBeenCalledWith('/team-members/tm-a-1');
    });
  });
});

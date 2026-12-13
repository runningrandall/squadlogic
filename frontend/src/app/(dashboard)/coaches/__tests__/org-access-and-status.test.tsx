import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import '@testing-library/jest-dom';
import { trace } from '@/lib/quoin-trace';
import type { OrgRole, UserRole } from '@/lib/auth-context';
import type { Team } from '@/lib/nav-context';

const mockApiGet = vi.fn();
const mockApiPost = vi.fn();
const mockApiPut = vi.fn();
const mockApiDelete = vi.fn();
const mockPush = vi.fn();

let mockParams: Record<string, string> = {};
let mockUserId = 'user-admin-self';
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
    put: (...args: unknown[]) => mockApiPut(...args),
    delete: (...args: unknown[]) => mockApiDelete(...args),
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
        userId: mockUserId,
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

import CoachesPage from '@/app/(dashboard)/coaches/page';
import CoachDetailPage from '@/app/(dashboard)/coaches/[coachId]/page';
import TeamCoachesPage from '@/app/(dashboard)/teams/[teamId]/coaches/page';

describe('FR-024-AC-6: Org access management, coach account/invite status, and resend flows', () => {
  beforeEach(() => {
    mockParams = {};
    mockUserId = 'user-admin-self';
    mockOrgRole = 'OrgAdmin';
    mockTeamRoleMap = {};
    mockNavTeams = [
      { teamId: 'team-a', name: 'Team Alpha', sport: 'Mountain Biking' },
      { teamId: 'team-b', name: 'Team Beta', sport: 'Mountain Biking' },
    ];
    mockApiGet.mockReset();
    mockApiPost.mockReset();
    mockApiPut.mockReset();
    mockApiDelete.mockReset();
    mockPush.mockReset();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('displays coach account/invite statuses, updates and revokes org roles, prefills invites, and shows unmatched org accounts on /coaches', async () => {
    trace("FR-024-AC-6");

    mockApiGet.mockImplementation((path: string) => {
      if (path.startsWith('/coaches')) {
        return Promise.resolve({
          items: [
            {
              coachId: 'coach-self',
              userId: 'user-admin-self',
              firstName: 'Alex',
              lastName: 'Admin',
              email: 'admin@squadlogic.io',
              roleType: 'head_coach',
              certifications: [],
              status: 'active',
              teamMemberships: [],
            },
            {
              coachId: 'coach-active',
              userId: 'user-mgr-2',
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
            {
              coachId: 'coach-pending',
              firstName: 'Sam',
              lastName: 'Pending',
              email: 'sam@example.com',
              roleType: 'assistant_coach',
              certifications: [],
              status: 'active',
              teamMemberships: [],
            },
            {
              coachId: 'coach-uninvited',
              firstName: 'Nora',
              lastName: 'New',
              email: 'nora@example.com',
              roleType: 'ride_leader',
              certifications: [],
              status: 'active',
              teamMemberships: [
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
      if (path === '/org-access') {
        return Promise.resolve({
          items: [
            {
              userId: 'user-admin-self',
              username: 'admin@squadlogic.io',
              email: 'admin@squadlogic.io',
              enabled: true,
              orgRole: 'OrgAdmin',
              coachId: 'coach-self',
              coachName: 'Alex Admin',
              teamRoles: {},
            },
            {
              userId: 'user-mgr-2',
              username: 'maya@example.com',
              email: 'maya@example.com',
              enabled: true,
              orgRole: 'OrgManager',
              coachId: 'coach-active',
              coachName: 'Maya Trail',
              teamRoles: { 'team-a': 'TeamAdmin' },
            },
            {
              userId: 'user-org-only',
              username: 'director@squadlogic.io',
              email: 'director@squadlogic.io',
              enabled: true,
              orgRole: 'OrgAdmin',
              teamRoles: {},
            },
          ],
        });
      }
      if (path === '/invitations') {
        return Promise.resolve({
          items: [
            {
              invitationId: 'inv-sam',
              code: 'SAMI-4321',
              email: 'sam@example.com',
              role: 'RideLeader',
              status: 'pending',
              maxUses: 1,
              useCount: 0,
              expiresAt: '2027-06-01T00:00:00.000Z',
              teamAssignments: [
                {
                  teamId: 'team-a',
                  teamName: 'Team Alpha',
                  role: 'RideLeader',
                },
              ],
            },
          ],
        });
      }
      return Promise.resolve({ items: [] });
    });

    render(<CoachesPage />);

    // Self row has Account Active + (You) + disabled self-protection controls
    const selfRow = (await screen.findByText('Alex Admin')).closest('tr')!;
    expect(within(selfRow).getByText('Account Active')).toBeInTheDocument();
    expect(within(selfRow).getByText('(You)')).toBeInTheDocument();
    expect(
      within(selfRow).getByLabelText('Org role for Alex Admin'),
    ).toBeDisabled();
    expect(
      within(selfRow).getByRole('button', { name: 'Revoke Org' }),
    ).toBeDisabled();

    // Active coach row: update org role via select and revoke via Revoke Org button
    const mayaRow = screen.getByText('Maya Trail').closest('tr')!;
    expect(within(mayaRow).getByText('Account Active')).toBeInTheDocument();

    mockApiPut.mockResolvedValueOnce({
      userId: 'user-mgr-2',
      username: 'maya@example.com',
      email: 'maya@example.com',
      enabled: true,
      orgRole: 'OrgUser',
      coachId: 'coach-active',
      coachName: 'Maya Trail',
      teamRoles: { 'team-a': 'TeamAdmin' },
    });

    fireEvent.change(within(mayaRow).getByLabelText('Org role for Maya Trail'), {
      target: { value: 'OrgUser' },
    });

    await waitFor(() => {
      expect(mockApiPut).toHaveBeenCalledWith('/org-access/user-mgr-2', {
        orgRole: 'OrgUser',
      });
    });

    mockApiPut.mockResolvedValueOnce({
      userId: 'user-mgr-2',
      username: 'maya@example.com',
      email: 'maya@example.com',
      enabled: true,
      orgRole: null,
      coachId: 'coach-active',
      coachName: 'Maya Trail',
      teamRoles: { 'team-a': 'TeamAdmin' },
    });

    fireEvent.click(
      within(mayaRow).getByRole('button', { name: 'Revoke Org' }),
    );

    await waitFor(() => {
      expect(mockApiPut).toHaveBeenCalledWith('/org-access/user-mgr-2', {
        orgRole: null,
      });
    });
    expect(await within(mayaRow).findByText('Team-Only')).toBeInTheDocument();

    // Pending invite coach row: shows Invite Pending + inline Resend Email
    const samRow = screen.getByText('Sam Pending').closest('tr')!;
    expect(within(samRow).getByText('Invite Pending')).toBeInTheDocument();
    expect(
      within(samRow).getByRole('button', { name: 'Copy Link' }),
    ).toBeInTheDocument();

    mockApiPost.mockResolvedValueOnce({
      invitationId: 'inv-sam',
      email: 'sam@example.com',
      emailSent: true,
    });
    fireEvent.click(
      within(samRow).getByRole('button', { name: 'Resend Email' }),
    );

    await waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith('/invitations/inv-sam/resend');
    });
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Invite email resent to sam@example.com.',
    );

    // Uninvited coach row: shows Not Invited + Invite button that prefills TeamInvitationsPanel
    const noraRow = screen.getByText('Nora New').closest('tr')!;
    expect(within(noraRow).getByText('Not Invited')).toBeInTheDocument();
    fireEvent.click(within(noraRow).getByRole('button', { name: 'Invite' }));

    const inviteSection = screen
      .getByRole('heading', { name: /Invite Coaches/i })
      .closest('section')!;
    await waitFor(() => {
      expect(
        (
          within(inviteSection).getByLabelText(
            /Staff Email/i,
          ) as HTMLInputElement
        ).value,
      ).toBe('nora@example.com');
    });
    expect(
      (within(inviteSection).getByLabelText('Team Beta') as HTMLInputElement)
        .checked,
    ).toBe(true);

    // Unmatched Cognito org account appears in Other Organization Accounts card and supports revocation
    const otherAccountsSection = screen
      .getByRole('heading', { name: 'Other Organization Accounts' })
      .closest('section')!;
    expect(
      within(otherAccountsSection).getByText('director@squadlogic.io'),
    ).toBeInTheDocument();

    mockApiPut.mockRejectedValueOnce(
      new Error('Cannot revoke the last remaining OrgAdmin in the organization'),
    );
    fireEvent.click(
      within(otherAccountsSection).getByRole('button', { name: 'Revoke Org' }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Cannot revoke the last remaining OrgAdmin in the organization',
    );
  });

  it('renders Account & Organization Access card on /coaches/[coachId] for active accounts and pending invites', async () => {
    trace("FR-024-AC-6");

    mockParams = { coachId: 'coach-active' };
    mockApiGet.mockImplementation((path: string) => {
      if (path === '/coaches/coach-active') {
        return Promise.resolve({
          coachId: 'coach-active',
          userId: 'user-mgr-2',
          firstName: 'Maya',
          lastName: 'Trail',
          email: 'maya@example.com',
          phone: '555-0100',
          certifications: [],
          specialties: [],
          status: 'active',
        });
      }
      if (path === '/org-access') {
        return Promise.resolve({
          items: [
            {
              userId: 'user-mgr-2',
              username: 'maya@example.com',
              email: 'maya@example.com',
              enabled: true,
              orgRole: 'OrgManager',
              coachId: 'coach-active',
              coachName: 'Maya Trail',
              teamRoles: {},
            },
          ],
        });
      }
      if (path === '/invitations') {
        return Promise.resolve({ items: [] });
      }
      return Promise.resolve({ items: [] });
    });

    const { unmount } = render(<CoachDetailPage />);

    const accessHeading = await screen.findByRole('heading', {
      name: 'Account & Organization Access',
    });
    const accessCard = accessHeading.closest('div')!;
    expect(within(accessCard).getByText('Account Active')).toBeInTheDocument();
    expect(
      within(accessCard).getByLabelText('Organization Role'),
    ).toHaveValue('OrgManager');

    mockApiPut.mockResolvedValueOnce({
      userId: 'user-mgr-2',
      username: 'maya@example.com',
      email: 'maya@example.com',
      enabled: true,
      orgRole: 'OrgAdmin',
      coachId: 'coach-active',
      coachName: 'Maya Trail',
      teamRoles: {},
    });

    fireEvent.change(within(accessCard).getByLabelText('Organization Role'), {
      target: { value: 'OrgAdmin' },
    });
    fireEvent.click(
      within(accessCard).getByRole('button', { name: 'Update Org Role' }),
    );

    await waitFor(() => {
      expect(mockApiPut).toHaveBeenCalledWith('/org-access/user-mgr-2', {
        orgRole: 'OrgAdmin',
      });
    });
    expect(await within(accessCard).findByRole('status')).toHaveTextContent(
      'Organization role updated to OrgAdmin.',
    );

    mockApiPut.mockResolvedValueOnce({
      userId: 'user-mgr-2',
      username: 'maya@example.com',
      email: 'maya@example.com',
      enabled: true,
      orgRole: null,
      coachId: 'coach-active',
      coachName: 'Maya Trail',
      teamRoles: {},
    });

    fireEvent.click(
      within(accessCard).getByRole('button', { name: 'Revoke Org Access' }),
    );

    await waitFor(() => {
      expect(mockApiPut).toHaveBeenCalledWith('/org-access/user-mgr-2', {
        orgRole: null,
      });
    });
    expect(await within(accessCard).findByText('Team-Only')).toBeInTheDocument();
    unmount();

    // Pending invite state on /coaches/[coachId]
    mockParams = { coachId: 'coach-pending' };
    mockApiGet.mockImplementation((path: string) => {
      if (path === '/coaches/coach-pending') {
        return Promise.resolve({
          coachId: 'coach-pending',
          firstName: 'Sam',
          lastName: 'Pending',
          email: 'sam@example.com',
          phone: '',
          certifications: [],
          specialties: [],
          status: 'active',
        });
      }
      if (path === '/org-access') {
        return Promise.resolve({ items: [] });
      }
      if (path === '/invitations') {
        return Promise.resolve({
          items: [
            {
              invitationId: 'inv-sam',
              code: 'SAMI-4321',
              email: 'sam@example.com',
              role: 'RideLeader',
              status: 'pending',
              maxUses: 1,
              useCount: 0,
              expiresAt: '2027-06-01T00:00:00.000Z',
            },
          ],
        });
      }
      return Promise.resolve({ items: [] });
    });

    render(<CoachDetailPage />);

    const pendingCard = (
      await screen.findByRole('heading', {
        name: 'Account & Organization Access',
      })
    ).closest('div')!;
    expect(within(pendingCard).getByText('Invite Pending')).toBeInTheDocument();
    expect(within(pendingCard).getByText('SAMI-4321')).toBeInTheDocument();

    mockApiPost.mockResolvedValueOnce({
      invitationId: 'inv-sam',
      email: 'sam@example.com',
      emailSent: true,
    });
    fireEvent.click(
      within(pendingCard).getByRole('button', { name: 'Resend Email' }),
    );

    await waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith('/invitations/inv-sam/resend');
    });
    expect(await within(pendingCard).findByRole('status')).toHaveTextContent(
      'Invite email resent to sam@example.com.',
    );
  });

  it('displays Account / Invite status badges and quick Invite prefill on /teams/[teamId]/coaches', async () => {
    trace("FR-024-AC-6");

    mockParams = { teamId: 'team-a' };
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
              teamMemberId: 'tm-2',
              teamId: 'team-a',
              memberId: 'coach-2',
              memberType: 'coach',
              role: 'assistant_coach',
              status: 'active',
            },
            {
              teamMemberId: 'tm-3',
              teamId: 'team-a',
              memberId: 'coach-3',
              memberType: 'coach',
              role: 'assistant_coach',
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
              userId: 'user-1',
              firstName: 'Maya',
              lastName: 'Active',
              email: 'maya@example.com',
              certifications: [],
            },
            {
              coachId: 'coach-2',
              firstName: 'Sam',
              lastName: 'Pending',
              email: 'sam@example.com',
              certifications: [],
            },
            {
              coachId: 'coach-3',
              firstName: 'Nora',
              lastName: 'Uninvited',
              email: 'nora@example.com',
              certifications: [],
            },
          ],
        });
      }
      if (path === '/invitations') {
        return Promise.resolve({
          items: [
            {
              invitationId: 'inv-sam',
              code: 'SAMI-4321',
              email: 'sam@example.com',
              role: 'RideLeader',
              status: 'pending',
              maxUses: 1,
              useCount: 0,
              expiresAt: '2027-06-01T00:00:00.000Z',
            },
          ],
        });
      }
      return Promise.resolve({ items: [] });
    });

    render(<TeamCoachesPage />);

    const activeRow = (await screen.findByText('Maya Active')).closest('tr')!;
    const pendingRow = screen.getByText('Sam Pending').closest('tr')!;
    const uninvitedRow = screen.getByText('Nora Uninvited').closest('tr')!;

    expect(within(activeRow).getByText('Account Active')).toBeInTheDocument();
    expect(within(pendingRow).getByText('Invite Pending')).toBeInTheDocument();
    expect(within(uninvitedRow).getByText('Not Invited')).toBeInTheDocument();

    fireEvent.click(
      within(uninvitedRow).getByRole('button', { name: 'Invite' }),
    );

    const inviteSection = screen
      .getByRole('heading', { name: /Invite Coaches/i })
      .closest('section')!;
    await waitFor(() => {
      expect(
        (
          within(inviteSection).getByLabelText(
            /Staff Email/i,
          ) as HTMLInputElement
        ).value,
      ).toBe('nora@example.com');
    });
    expect(
      (within(inviteSection).getByLabelText('Team Alpha') as HTMLInputElement)
        .checked,
    ).toBe(true);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { trace } from '@/lib/quoin-trace';
import type { OrgRole, UserRole } from '@/lib/auth-context';
import type { Team } from '@/lib/nav-context';

const mockApiGet = vi.fn();
const mockApiPost = vi.fn();
const mockApiDelete = vi.fn();

let mockOrgRole: OrgRole | null = null;
let mockTeamRoleMap: Record<string, UserRole> = {};
let mockNavTeams: Team[] = [];

vi.mock('@/lib/api', () => ({
  api: {
    get: (...args: unknown[]) => mockApiGet(...args),
    post: (...args: unknown[]) => mockApiPost(...args),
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
        userId: 'user-1',
        email: 'inviter@squadlogic.io',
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

import { TeamInvitationsPanel } from '@/components/team-invitations-panel';

describe('TeamInvitationsPanel multi-team assignment builder (FR-019-AC-7)', () => {
  beforeEach(() => {
    mockOrgRole = null;
    mockTeamRoleMap = {
      'team-a': 'TeamAdmin',
      'team-b': 'TeamManager',
      'team-c': 'RideLeader',
    };
    mockNavTeams = [
      { teamId: 'team-a', name: 'Team Alpha', sport: 'Mountain Biking' },
      { teamId: 'team-b', name: 'Team Beta', sport: 'Mountain Biking' },
      { teamId: 'team-c', name: 'Team Gamma', sport: 'Mountain Biking' },
    ];
    mockApiGet.mockReset().mockResolvedValue({ items: [] });
    mockApiPost.mockReset();
    mockApiDelete.mockReset().mockResolvedValue({});
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('filters per-team role dropdowns to inviter capability on each team, submits exact teamAssignments, and renders team-role badges', async () => {
    trace("FR-019-AC-7");

    mockApiPost.mockResolvedValue({
      invitationId: 'inv-multi-1',
      code: 'ABCD-2345',
      email: 'maya@example.com',
      role: 'TeamAdmin',
      status: 'pending',
      maxUses: 1,
      useCount: 0,
      expiresAt: '2027-06-01T00:00:00.000Z',
      teamAssignments: [
        { teamId: 'team-a', teamName: 'Team Alpha', role: 'TeamAdmin' },
        { teamId: 'team-b', teamName: 'Team Beta', role: 'RideLeader' },
      ],
    });

    render(<TeamInvitationsPanel />);

    await waitFor(() => {
      expect(screen.getByText('Team Alpha')).toBeInTheDocument();
    });

    // Team Gamma (where caller is only RideLeader) must NOT appear as an invitable team
    expect(screen.queryByText('Team Gamma')).not.toBeInTheDocument();

    // Non-org inviter does not see Organization Role dropdown
    expect(screen.queryByLabelText('Organization Role')).not.toBeInTheDocument();

    // Check both Team Alpha and Team Beta
    fireEvent.click(screen.getByLabelText('Team Alpha'));
    fireEvent.click(screen.getByLabelText('Team Beta'));

    const teamASelect = screen.getByLabelText(
      'Role for Team Alpha',
    ) as HTMLSelectElement;
    const teamBSelect = screen.getByLabelText(
      'Role for Team Beta',
    ) as HTMLSelectElement;

    const teamAOptions = Array.from(teamASelect.options).map((o) => o.value);
    const teamBOptions = Array.from(teamBSelect.options).map((o) => o.value);

    // Team Alpha (TeamAdmin): allows TeamAdmin..TeamUser, strictly excludes Athlete
    expect(teamAOptions).toEqual([
      'TeamAdmin',
      'TeamManager',
      'RideLeader',
      'TeamUser',
    ]);
    expect(teamAOptions).not.toContain('Athlete');

    // Team Beta (TeamManager): TeamAdmin is ABSENT, strictly excludes Athlete
    expect(teamBOptions).toEqual(['TeamManager', 'RideLeader', 'TeamUser']);
    expect(teamBOptions).not.toContain('TeamAdmin');
    expect(teamBOptions).not.toContain('Athlete');

    // Select TeamAdmin on team-a and RideLeader on team-b
    fireEvent.change(teamASelect, { target: { value: 'TeamAdmin' } });
    fireEvent.change(teamBSelect, { target: { value: 'RideLeader' } });
    fireEvent.change(screen.getByLabelText(/Staff Email/i), {
      target: { value: 'maya@example.com' },
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'Create Invitation' }),
    );

    await waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith('/invitations', {
        email: 'maya@example.com',
        maxUses: 1,
        teamAssignments: [
          { teamId: 'team-a', role: 'TeamAdmin' },
          { teamId: 'team-b', role: 'RideLeader' },
        ],
      });
    });

    // Badges for both team-role pairs render in the table
    expect(await screen.findByText('Team Alpha · TeamAdmin')).toBeInTheDocument();
    expect(screen.getByText('Team Beta · RideLeader')).toBeInTheDocument();
    expect(screen.getByText('ABCD-2345')).toBeInTheDocument();
  });

  it('pre-checks defaultTeamId and allows adding additional authorized teams', async () => {
    trace("FR-019-AC-7");

    render(<TeamInvitationsPanel defaultTeamId="team-b" />);

    const teamBCheckbox = (await screen.findByLabelText(
      'Team Beta',
    )) as HTMLInputElement;
    const teamACheckbox = screen.getByLabelText(
      'Team Alpha',
    ) as HTMLInputElement;

    expect(teamBCheckbox.checked).toBe(true);
    expect(teamACheckbox.checked).toBe(false);
    expect(screen.getByLabelText('Role for Team Beta')).toBeInTheDocument();

    // Still allows checking Team Alpha
    fireEvent.click(teamACheckbox);
    expect(teamACheckbox.checked).toBe(true);
    expect(screen.getByLabelText('Role for Team Alpha')).toBeInTheDocument();
  });

  it('renders optional orgRole picker for OrgAdmin/OrgManager and displays legacy single-team invitations', async () => {
    trace("FR-019-AC-7");

    mockOrgRole = 'OrgManager';
    mockTeamRoleMap = {};
    mockApiGet.mockResolvedValue({
      items: [
        {
          invitationId: 'inv-legacy-1',
          code: 'LEGA-1111',
          teamId: 'team-a',
          teamName: 'Team Alpha',
          role: 'RideLeader',
          status: 'pending',
          maxUses: 5,
          useCount: 1,
          expiresAt: '2027-06-01T00:00:00.000Z',
        },
      ],
    });
    mockApiPost.mockResolvedValue({
      invitationId: 'inv-org-1',
      code: 'ORGM-2222',
      orgRole: 'OrgManager',
      role: 'OrgManager',
      status: 'pending',
      maxUses: 10,
      useCount: 0,
      expiresAt: '2027-06-01T00:00:00.000Z',
      teamAssignments: [],
    });

    render(<TeamInvitationsPanel />);

    // Legacy single-team invitation renders team-role badge cleanly
    expect(await screen.findByText('Team Alpha · RideLeader')).toBeInTheDocument();

    // OrgManager sees OrgManager and OrgUser, but NOT OrgAdmin
    const orgRoleSelect = screen.getByLabelText(
      'Organization Role',
    ) as HTMLSelectElement;
    const orgOptions = Array.from(orgRoleSelect.options).map((o) => o.value);
    expect(orgOptions).toEqual(['', 'OrgManager', 'OrgUser']);
    expect(orgOptions).not.toContain('OrgAdmin');

    // Can create an orgRole-only invite without checking any team
    fireEvent.change(orgRoleSelect, { target: { value: 'OrgManager' } });
    fireEvent.click(
      screen.getByRole('button', { name: 'Create Invitation' }),
    );

    await waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith('/invitations', {
        maxUses: 10,
        orgRole: 'OrgManager',
      });
    });

    expect(await screen.findByText('Org · OrgManager')).toBeInTheDocument();

    // Revoking legacy invitation updates status to revoked
    const legacyRow = screen.getByText('LEGA-1111').closest('tr')!;
    fireEvent.click(within(legacyRow).getByRole('button', { name: 'Revoke' }));

    await waitFor(() => {
      expect(mockApiDelete).toHaveBeenCalledWith('/invitations/inv-legacy-1');
    });
    expect(within(legacyRow).getByText('revoked')).toBeInTheDocument();

    // Re-inviting a revoked invitation creates a fresh pending invitation with the same assignments
    mockApiPost.mockResolvedValueOnce({
      invitationId: 'inv-reissued-1',
      teamAssignments: [
        { teamId: 'team-a', teamName: 'Team Alpha', role: 'RideLeader' },
      ],
      code: 'REIN-9999',
      role: 'RideLeader',
      status: 'pending',
      maxUses: 5,
      useCount: 0,
      expiresAt: '2027-01-01T00:00:00.000Z',
    });

    fireEvent.click(within(legacyRow).getByRole('button', { name: 'Re-invite' }));

    await waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith('/invitations', {
        maxUses: 5,
        teamAssignments: [{ teamId: 'team-a', role: 'RideLeader' }],
      });
    });
    expect(await screen.findByText('REIN-9999')).toBeInTheDocument();
  });

  it('shows email delivery notices on create, resends pending email-bound invitations, and applies prefill + onInvitationsChange (FR-024-AC-6)', async () => {
    trace("FR-024-AC-6");

    const onInvitationsChange = vi.fn();
    mockApiGet.mockResolvedValue({
      items: [
        {
          invitationId: 'inv-email-pending',
          code: 'MAIL-1234',
          email: 'pending@example.com',
          teamAssignments: [
            { teamId: 'team-a', teamName: 'Team Alpha', role: 'RideLeader' },
          ],
          role: 'RideLeader',
          status: 'pending',
          maxUses: 1,
          useCount: 0,
          expiresAt: '2027-06-01T00:00:00.000Z',
        },
        {
          invitationId: 'inv-shareable-pending',
          code: 'OPEN-5678',
          teamAssignments: [
            { teamId: 'team-a', teamName: 'Team Alpha', role: 'TeamUser' },
          ],
          role: 'TeamUser',
          status: 'pending',
          maxUses: 5,
          useCount: 0,
          expiresAt: '2027-06-01T00:00:00.000Z',
        },
      ],
    });

    const { rerender } = render(
      <TeamInvitationsPanel onInvitationsChange={onInvitationsChange} />,
    );

    const emailRow = (await screen.findByText('MAIL-1234')).closest('tr')!;
    const shareableRow = screen.getByText('OPEN-5678').closest('tr')!;

    await waitFor(() => {
      expect(onInvitationsChange).toHaveBeenCalledWith(
        expect.arrayContaining([
          expect.objectContaining({ invitationId: 'inv-email-pending' }),
        ]),
      );
    });

    // Pending email-bound invitation has Resend Email; shareable code without email does not
    expect(
      within(emailRow).getByRole('button', { name: 'Resend Email' }),
    ).toBeInTheDocument();
    expect(
      within(shareableRow).queryByRole('button', { name: 'Resend Email' }),
    ).not.toBeInTheDocument();

    // Resend email succeeds
    mockApiPost.mockResolvedValueOnce({
      invitationId: 'inv-email-pending',
      email: 'pending@example.com',
      emailSent: true,
      messageId: 'ses-msg-1',
    });
    fireEvent.click(
      within(emailRow).getByRole('button', { name: 'Resend Email' }),
    );

    await waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith(
        '/invitations/inv-email-pending/resend',
      );
    });
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Invite email resent to pending@example.com.',
    );

    // Apply prefill prop: sets email and checks matching authorized teamIds (ignores unauthorized team-c)
    rerender(
      <TeamInvitationsPanel
        prefill={{
          email: 'coach.new@example.com',
          teamIds: ['team-a', 'team-c'],
          nonce: 101,
        }}
        onInvitationsChange={onInvitationsChange}
      />,
    );

    await waitFor(() => {
      expect(
        (screen.getByLabelText(/Staff Email/i) as HTMLInputElement).value,
      ).toBe('coach.new@example.com');
    });
    expect(
      (screen.getByLabelText('Team Alpha') as HTMLInputElement).checked,
    ).toBe(true);
    expect(
      (screen.getByLabelText('Team Beta') as HTMLInputElement).checked,
    ).toBe(false);

    // Creating invite with emailSent: true shows success notice
    mockApiPost.mockResolvedValueOnce({
      invitationId: 'inv-created-sent',
      code: 'SENT-1111',
      email: 'coach.new@example.com',
      role: 'RideLeader',
      status: 'pending',
      maxUses: 1,
      useCount: 0,
      expiresAt: '2027-06-01T00:00:00.000Z',
      teamAssignments: [
        { teamId: 'team-a', teamName: 'Team Alpha', role: 'RideLeader' },
      ],
      emailSent: true,
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'Create Invitation' }),
    );

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Invitation created and email sent to coach.new@example.com.',
    );

    // Creating invite with emailSent: false shows warning notice with emailError
    rerender(
      <TeamInvitationsPanel
        prefill={{
          email: 'fallback@example.com',
          teamIds: ['team-b'],
          nonce: 102,
        }}
        onInvitationsChange={onInvitationsChange}
      />,
    );

    await waitFor(() => {
      expect(
        (screen.getByLabelText(/Staff Email/i) as HTMLInputElement).value,
      ).toBe('fallback@example.com');
    });

    mockApiPost.mockResolvedValueOnce({
      invitationId: 'inv-created-unsent',
      code: 'WARN-2222',
      email: 'fallback@example.com',
      role: 'RideLeader',
      status: 'pending',
      maxUses: 1,
      useCount: 0,
      expiresAt: '2027-06-01T00:00:00.000Z',
      teamAssignments: [
        { teamId: 'team-b', teamName: 'Team Beta', role: 'RideLeader' },
      ],
      emailSent: false,
      emailError: 'SES identity not verified',
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'Create Invitation' }),
    );

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Invitation created. Email was not delivered (SES identity not verified) — copy and share the link below.',
    );
  });
});

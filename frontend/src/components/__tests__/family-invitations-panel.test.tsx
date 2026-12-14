import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { trace } from '@/lib/quoin-trace';
import type { OrgRole, UserRole } from '@/lib/auth-context';
import type { Team } from '@/lib/nav-context';
import {
  computeAgeYearsUtc,
  FamilyInvitationsPanel,
  type RosterAthleteOption,
} from '@/components/family-invitations-panel';

const mockApiGet = vi.fn();
const mockApiPost = vi.fn();
const mockApiDelete = vi.fn();
const mockClipboardWrite = vi.fn();

let mockParams: Record<string, string> = { teamId: 'team-a' };
let mockOrgRole: OrgRole | null = null;
let mockTeamRoleMap: Record<string, UserRole> = { 'team-a': 'TeamManager' };
let mockNavTeams: Team[] = [
  { teamId: 'team-a', name: 'Team Alpha', sport: 'Mountain Biking' },
];

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  useParams: () => mockParams,
}));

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
        email: 'manager@squadlogic.io',
        organizationId: 'org-1',
        role: mockOrgRole ?? mockTeamRoleMap['team-a'] ?? 'Parent',
        groups: [mockOrgRole ?? mockTeamRoleMap['team-a'] ?? 'Parent'],
      },
      orgRole: mockOrgRole,
      getEffectiveRole: (teamId?: string | null) => {
        if (!teamId) return mockOrgRole ?? 'TeamManager';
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

import RosterPage from '@/app/(dashboard)/teams/[teamId]/roster/page';

const currentYear = new Date().getUTCFullYear();
const sampleAthletes: RosterAthleteOption[] = [
  {
    athleteId: 'ath-teen',
    firstName: 'Chloe',
    lastName: 'Climber',
    email: 'chloe@example.com',
    dateOfBirth: `${currentYear - 15}-04-10`,
  },
  {
    athleteId: 'ath-under13',
    firstName: 'Milo',
    lastName: 'Junior',
    email: '',
    dateOfBirth: `${currentYear - 10}-08-20`,
  },
  {
    athleteId: 'ath-nodob',
    firstName: 'Sam',
    lastName: 'MissingDob',
    email: '',
    dateOfBirth: null,
  },
];

describe('FamilyInvitationsPanel & RosterPage family invite UI (FR-026-AC-5)', () => {
  beforeEach(() => {
    mockParams = { teamId: 'team-a' };
    mockOrgRole = null;
    mockTeamRoleMap = { 'team-a': 'TeamManager' };
    mockNavTeams = [
      { teamId: 'team-a', name: 'Team Alpha', sport: 'Mountain Biking' },
    ];
    mockApiGet.mockReset();
    mockApiPost.mockReset();
    mockApiDelete.mockReset();
    mockClipboardWrite.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: mockClipboardWrite },
      configurable: true,
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('computes UTC age fail-closed for COPPA 13+ eligibility checks', () => {
    const now = new Date('2026-12-14T12:00:00.000Z');
    expect(computeAgeYearsUtc('2013-12-14', now)).toBe(13);
    expect(computeAgeYearsUtc('2013-12-15', now)).toBe(12);
    expect(computeAgeYearsUtc('2012-02-30', now)).toBeNull();
    expect(computeAgeYearsUtc('bad', now)).toBeNull();
    expect(computeAgeYearsUtc(null, now)).toBeNull();
  });

  it('allows inviting a Parent linked to multiple athletes (including under-13), displays invite code, email status, and copies invite link', async () => {
    trace("FR-026-AC-5");
    mockApiPost.mockResolvedValueOnce({
      invitationId: 'inv-fam-1',
      teamId: 'team-a',
      teamName: 'Team Alpha',
      email: 'parent@example.com',
      code: 'FAM1-2345',
      role: 'Parent',
      familyRole: 'Parent',
      linkedAthleteIds: ['ath-teen', 'ath-under13'],
      status: 'pending',
      expiresAt: '2027-01-01T00:00:00.000Z',
      emailSent: true,
    });

    render(<FamilyInvitationsPanel teamId="team-a" athletes={sampleAthletes} />);

    expect(
      screen.getByRole('heading', { name: /Invite Parent \/ 13\+ Athlete/i }),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Recipient Email/i), {
      target: { value: 'parent@example.com' },
    });

    // Multi-select checkboxes for Parent role (including under-13 athlete)
    fireEvent.click(screen.getByLabelText(/Chloe Climber/i));
    fireEvent.click(screen.getByLabelText(/Milo Junior/i));

    fireEvent.click(
      screen.getByRole('button', { name: /Send Parent Invitation/i }),
    );

    await waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith(
        '/teams/team-a/family-invitations',
        {
          email: 'parent@example.com',
          familyRole: 'Parent',
          athleteIds: ['ath-teen', 'ath-under13'],
        },
      );
    });

    expect(
      await screen.findByText(/Invitation created and email sent to parent@example.com/i),
    ).toBeInTheDocument();
    expect(screen.getByText('FAM1-2345')).toBeInTheDocument();
    expect(screen.getByText('Email Sent')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Copy Invite Link/i }));
    expect(mockClipboardWrite).toHaveBeenCalledWith(
      expect.stringContaining('/login?invite=FAM1-2345'),
    );
    expect(screen.getByRole('button', { name: 'Copied!' })).toBeInTheDocument();
  });

  it('disables and badges under-13 and missing-DOB athletes for Athlete (13+) invitations and handles email-not-sent and backend errors', async () => {
    trace("FR-026-AC-5");
    mockApiPost
      .mockResolvedValueOnce({
        invitationId: 'inv-ath-1',
        teamId: 'team-a',
        email: 'chloe@example.com',
        code: 'TEEN-9999',
        role: 'Athlete',
        familyRole: 'Athlete',
        linkedAthleteIds: ['ath-teen'],
        status: 'pending',
        expiresAt: '2027-01-01T00:00:00.000Z',
        emailSent: false,
        emailError: 'SES not configured',
      })
      .mockRejectedValueOnce(
        new Error(
          'Athletes under 13 cannot hold direct accounts under COPPA. Invite a Parent/Guardian instead.',
        ),
      );

    render(<FamilyInvitationsPanel teamId="team-a" athletes={sampleAthletes} />);

    // Select an under-13 athlete first while in Parent mode, then switch to Athlete (13+)
    fireEvent.click(screen.getByLabelText(/Milo Junior/i));
    fireEvent.change(screen.getByLabelText(/Account Role/i), {
      target: { value: 'Athlete' },
    });

    const teenRadio = screen.getByLabelText(/Chloe Climber/i) as HTMLInputElement;
    const under13Radio = screen.getByLabelText(/Milo Junior/i) as HTMLInputElement;
    const noDobRadio = screen.getByLabelText(/Sam MissingDob/i) as HTMLInputElement;

    expect(teenRadio.type).toBe('radio');
    expect(teenRadio).not.toBeDisabled();
    expect(under13Radio).toBeDisabled();
    expect(under13Radio.checked).toBe(false);
    expect(noDobRadio).toBeDisabled();

    expect(screen.getByText('13+ Eligible')).toBeInTheDocument();
    expect(screen.getByText('Under 13 (COPPA)')).toBeInTheDocument();
    expect(screen.getByText('DOB required (13+)')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Recipient Email/i), {
      target: { value: 'chloe@example.com' },
    });
    fireEvent.click(teenRadio);
    fireEvent.click(
      screen.getByRole('button', { name: /Send 13\+ Athlete Invitation/i }),
    );

    await waitFor(() => {
      expect(mockApiPost).toHaveBeenCalledWith(
        '/teams/team-a/family-invitations',
        {
          email: 'chloe@example.com',
          familyRole: 'Athlete',
          athleteIds: ['ath-teen'],
        },
      );
    });

    expect(
      await screen.findByText(/Email was not delivered \(SES not configured\)/i),
    ).toBeInTheDocument();
    expect(screen.getByText('TEEN-9999')).toBeInTheDocument();
    expect(screen.getByText('Share Link Manually')).toBeInTheDocument();

    // Error state displays backend COPPA error message cleanly
    fireEvent.change(screen.getByLabelText(/Recipient Email/i), {
      target: { value: 'chloe2@example.com' },
    });
    fireEvent.click(screen.getByLabelText(/Chloe Climber/i));
    fireEvent.click(
      screen.getByRole('button', { name: /Send 13\+ Athlete Invitation/i }),
    );

    expect(
      await screen.findByText(/Athletes under 13 cannot hold direct accounts under COPPA/i),
    ).toBeInTheDocument();
  });

  it('mounts FamilyInvitationsPanel on /teams/[teamId]/roster gated strictly to TeamManager+', async () => {
    trace("FR-026-AC-5");
    mockApiGet.mockImplementation((path: string) => {
      if (path === '/teams/team-a/members') {
        return Promise.resolve({
          items: [
            {
              teamMemberId: 'tm-1',
              teamId: 'team-a',
              memberId: 'ath-teen',
              memberType: 'athlete',
              role: 'player',
              status: 'active',
            },
          ],
        });
      }
      if (path === '/athletes?teamId=team-a&limit=200') {
        return Promise.resolve({
          items: [sampleAthletes[0]],
        });
      }
      return Promise.resolve({ items: [] });
    });

    // TeamManager on team-a sees the FamilyInvitationsPanel populated with roster athletes
    mockTeamRoleMap = { 'team-a': 'TeamManager' };
    const { unmount } = render(<RosterPage />);

    expect(
      await screen.findByRole('heading', { name: /Invite Parent \/ 13\+ Athlete/i }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Chloe Climber/i)).toBeInTheDocument();
    unmount();

    // Parent role on team-a must NOT see the FamilyInvitationsPanel
    mockTeamRoleMap = { 'team-a': 'Parent' };
    render(<RosterPage />);

    expect(await screen.findByText('Chloe Climber')).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: /Invite Parent \/ 13\+ Athlete/i }),
    ).not.toBeInTheDocument();
  });
});

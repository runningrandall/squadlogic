import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { trace } from '@/lib/quoin-trace';

let mockParams: Record<string, string | string[] | undefined> = {};
const mockGetCurrentUser = vi.fn();
const mockFetchAuthSession = vi.fn();
const mockApiGet = vi.fn();

vi.mock('next/navigation', () => ({
  useParams: () => mockParams,
}));

vi.mock('aws-amplify/auth', () => ({
  signIn: vi.fn(),
  signUp: vi.fn(),
  signOut: vi.fn(),
  signInWithRedirect: vi.fn(),
  confirmSignUp: vi.fn(),
  resendSignUpCode: vi.fn(),
  confirmSignIn: vi.fn(),
  resetPassword: vi.fn(),
  confirmResetPassword: vi.fn(),
  getCurrentUser: (...args: unknown[]) => mockGetCurrentUser(...args),
  fetchAuthSession: (...args: unknown[]) => mockFetchAuthSession(...args),
}));

vi.mock('aws-amplify/utils', () => ({
  Hub: {
    listen: () => () => {},
  },
}));

vi.mock('@/lib/api', () => ({
  api: {
    get: (...args: unknown[]) => mockApiGet(...args),
  },
}));

vi.mock('@/lib/trailhead-offline-db', () => ({
  clearAllOfflineData: vi.fn().mockResolvedValue(undefined),
  purgeUnauthorizedTeamCaches: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/lib/lap-tapper-offline-db', () => ({
  clearLapTapperOfflineData: vi.fn().mockResolvedValue(undefined),
  purgeUnauthorizedTeamCaches: vi.fn().mockResolvedValue(undefined),
}));

import { AuthProvider } from '@/lib/auth-context';
import { RoleGuard } from '@/components/role-guard';

describe('RoleGuard team-aware authorization (FR-021-AC-6)', () => {
  beforeEach(() => {
    mockParams = {};
    mockGetCurrentUser.mockReset().mockResolvedValue({
      userId: 'user-multi',
      signInDetails: { loginId: 'multi@squadlogic.io' },
    });
    mockFetchAuthSession.mockReset().mockResolvedValue({
      tokens: {
        accessToken: {
          payload: {
            'cognito:groups': ['TeamAdmin', 'RideLeader'],
            'custom:organizationId': 'org-1',
          },
        },
        idToken: {
          payload: { email: 'multi@squadlogic.io' },
        },
      },
    });
    mockApiGet.mockReset().mockResolvedValue({
      hasOrganization: true,
      organizationId: 'org-1',
      role: 'TeamAdmin',
      teamMemberships: [
        { teamId: 'team-a', teamName: 'Team A', role: 'TeamAdmin' },
        { teamId: 'team-b', teamName: 'Team B', role: 'RideLeader' },
      ],
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('shows TeamAdmin-only controls on /teams/team-a/* and hides them on /teams/team-b/* for a TeamAdmin(team-a) + RideLeader(team-b) user', async () => {
    trace("FR-021-AC-6");

    // 1. Inside /teams/team-a/strava -> TeamAdmin controls visible
    mockParams = { teamId: 'team-a' };
    const { unmount } = render(
      <AuthProvider>
        <RoleGuard
          allowedRoles={['SuperAdmin', 'OrgAdmin', 'TeamAdmin']}
          fallback={<span data-testid="denied">Access denied</span>}
        >
          <button type="button">Manage Strava Settings</button>
        </RoleGuard>
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Manage Strava Settings' }),
      ).toBeInTheDocument();
    });
    expect(screen.queryByTestId('denied')).not.toBeInTheDocument();
    unmount();

    // 2. Inside /teams/team-b/strava -> TeamAdmin controls hidden, RideLeader controls visible
    mockParams = { teamId: 'team-b' };
    render(
      <AuthProvider>
        <RoleGuard
          allowedRoles={['SuperAdmin', 'OrgAdmin', 'TeamAdmin']}
          fallback={<span data-testid="denied-b">Access denied</span>}
        >
          <button type="button">Manage Strava Settings</button>
        </RoleGuard>
        <RoleGuard
          allowedRoles={['SuperAdmin', 'OrgAdmin', 'TeamAdmin', 'RideLeader']}
        >
          <button type="button">Sync Trailhead</button>
        </RoleGuard>
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Sync Trailhead' }),
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole('button', { name: 'Manage Strava Settings' }),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('denied-b')).toBeInTheDocument();
  });

  it('supports explicit teamId prop overriding route params and denies unauthorized team-c', async () => {
    trace("FR-021-AC-6");
    mockParams = { teamId: 'team-b' };

    render(
      <AuthProvider>
        <RoleGuard
          teamId="team-a"
          allowedRoles={['SuperAdmin', 'OrgAdmin', 'TeamAdmin']}
        >
          <span data-testid="team-a-admin">Team A Admin Action</span>
        </RoleGuard>
        <RoleGuard
          teamId="team-c"
          allowedRoles={['SuperAdmin', 'OrgAdmin', 'TeamAdmin', 'RideLeader', 'TeamUser']}
          fallback={<span data-testid="team-c-denied">No access</span>}
        >
          <span data-testid="team-c-action">Team C Action</span>
        </RoleGuard>
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('team-a-admin')).toBeInTheDocument();
    });
    expect(screen.queryByTestId('team-c-action')).not.toBeInTheDocument();
    expect(screen.getByTestId('team-c-denied')).toBeInTheDocument();
  });

  it('evaluates hybrid OrgUser + TeamAdmin(team-a) accurately across teams and org-level pages', async () => {
    trace("FR-021-AC-6");
    mockFetchAuthSession.mockResolvedValue({
      tokens: {
        accessToken: {
          payload: {
            'cognito:groups': ['OrgUser', 'TeamAdmin'],
            'custom:organizationId': 'org-1',
          },
        },
        idToken: { payload: { email: 'hybrid@squadlogic.io' } },
      },
    });
    mockApiGet.mockResolvedValue({
      hasOrganization: true,
      organizationId: 'org-1',
      role: 'OrgUser',
      orgRole: 'OrgUser',
      teamMemberships: [
        { teamId: 'team-a', teamName: 'Team A', role: 'TeamAdmin' },
      ],
    });

    // No route teamId (org-level page): evaluates org-level OrgUser
    mockParams = {};
    render(
      <AuthProvider>
        <RoleGuard allowedRoles={['SuperAdmin', 'OrgAdmin', 'OrgManager']}>
          <span data-testid="org-admin-only">Org Admin Only</span>
        </RoleGuard>
        <RoleGuard allowedRoles={['OrgUser']}>
          <span data-testid="org-user-read">Org Read Access</span>
        </RoleGuard>
        <RoleGuard teamId="team-a" allowedRoles={['TeamAdmin']}>
          <span data-testid="team-a-write">Team A Write</span>
        </RoleGuard>
        <RoleGuard teamId="team-b" allowedRoles={['TeamAdmin']}>
          <span data-testid="team-b-write">Team B Write</span>
        </RoleGuard>
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('team-a-write')).toBeInTheDocument();
    });
    expect(screen.getByTestId('org-user-read')).toBeInTheDocument();
    expect(screen.queryByTestId('org-admin-only')).not.toBeInTheDocument();
    expect(screen.queryByTestId('team-b-write')).not.toBeInTheDocument();
  });
});

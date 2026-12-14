import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { trace } from '@/lib/quoin-trace';
import { getLastSelectedTeamStorageKey } from '@/lib/team-selection-storage';

const mockGetCurrentUser = vi.fn();
const mockFetchAuthSession = vi.fn();
const mockAmplifySignOut = vi.fn();
const mockApiGet = vi.fn();
const mockClearAllOfflineData = vi.fn();
const mockClearLapTapperOfflineData = vi.fn();
const mockPurgeTrailheadCaches = vi.fn();
const mockPurgeLapTapperCaches = vi.fn();
let hubCallback: ((data: { payload: { event: string } }) => void) | null = null;

vi.mock('aws-amplify/auth', () => ({
  signIn: vi.fn(),
  signUp: vi.fn(),
  signOut: (...args: unknown[]) => mockAmplifySignOut(...args),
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
    listen: (_channel: string, cb: (data: { payload: { event: string } }) => void) => {
      hubCallback = cb;
      return () => {
        hubCallback = null;
      };
    },
  },
}));

vi.mock('@/lib/api', () => ({
  api: {
    get: (...args: unknown[]) => mockApiGet(...args),
  },
}));

vi.mock('@/lib/trailhead-offline-db', () => ({
  clearAllOfflineData: (...args: unknown[]) => mockClearAllOfflineData(...args),
  purgeUnauthorizedTeamCaches: (...args: unknown[]) =>
    mockPurgeTrailheadCaches(...args),
}));

vi.mock('@/lib/lap-tapper-offline-db', () => ({
  clearLapTapperOfflineData: (...args: unknown[]) =>
    mockClearLapTapperOfflineData(...args),
  purgeUnauthorizedTeamCaches: (...args: unknown[]) =>
    mockPurgeLapTapperCaches(...args),
}));

import {
  AuthProvider,
  getHighestRole,
  isUserRole,
  ROLE_PRIORITY,
  TEAM_CAPABILITY_PRIORITY,
  useAuth,
} from '../auth-context';

function TestConsumer() {
  const {
    user,
    isLoading,
    orgRole,
    teamMemberships,
    organizationId,
    hasOrganization,
    onboardingStatusLoaded,
    getEffectiveRole,
    refreshMemberships,
    signOut,
  } = useAuth();
  if (isLoading) return <div>loading</div>;
  return (
    <div>
      <span data-testid="user-email">{user ? user.email : 'signed-out'}</span>
      <span data-testid="org-id">{organizationId ?? 'none'}</span>
      <span data-testid="has-org">{String(hasOrganization)}</span>
      <span data-testid="status-loaded">{String(onboardingStatusLoaded)}</span>
      <span data-testid="org-role">{orgRole ?? 'none'}</span>
      <span data-testid="membership-count">{teamMemberships.length}</span>
      <span data-testid="role-team-a">{getEffectiveRole('team-a') ?? 'none'}</span>
      <span data-testid="role-team-b">{getEffectiveRole('team-b') ?? 'none'}</span>
      <span data-testid="role-team-c">{getEffectiveRole('team-c') ?? 'none'}</span>
      <span data-testid="role-org">{getEffectiveRole() ?? 'none'}</span>
      <button type="button" onClick={() => void refreshMemberships()}>
        Refresh memberships
      </button>
      <button type="button" onClick={() => void signOut()}>
        Sign out
      </button>
    </div>
  );
}

describe('AuthProvider memberships, effective roles, and sign-out cleanup', () => {
  beforeEach(() => {
    hubCallback = null;
    window.localStorage.clear();
    mockClearAllOfflineData.mockReset().mockResolvedValue(undefined);
    mockClearLapTapperOfflineData.mockReset().mockResolvedValue(undefined);
    mockPurgeTrailheadCaches.mockReset().mockResolvedValue(undefined);
    mockPurgeLapTapperCaches.mockReset().mockResolvedValue(undefined);
    mockAmplifySignOut.mockReset().mockResolvedValue(undefined);
    mockApiGet.mockReset().mockResolvedValue({
      hasOrganization: true,
      organizationId: 'org-lehi',
      role: 'RideLeader',
      teamMemberships: [
        { teamId: 'team-a', teamName: 'Team A', role: 'RideLeader' },
      ],
    });
    mockGetCurrentUser.mockReset().mockResolvedValue({
      userId: 'coach-1',
      signInDetails: { loginId: 'coach@lehimtb.com' },
    });
    mockFetchAuthSession.mockReset().mockResolvedValue({
      tokens: {
        accessToken: {
          payload: {
            'cognito:groups': ['RideLeader'],
            'custom:organizationId': 'org-lehi',
          },
        },
        idToken: {
          payload: {
            email: 'coach@lehimtb.com',
            name: 'Coach Alex',
          },
        },
      },
    });
  });

  afterEach(() => {
    window.localStorage.clear();
    vi.clearAllMocks();
  });

  it('wipes IndexedDB offline medical and lap-tapper data and lastSelectedTeamId before calling amplifySignOut on signOut()', async () => {
    trace("FR-016-AC-6", "FR-017-AC-6");
    const storageKey = getLastSelectedTeamStorageKey('coach-1', 'org-lehi');
    window.localStorage.setItem(storageKey, 'team-a');

    const callOrder: string[] = [];
    mockClearAllOfflineData.mockImplementation(async () => {
      callOrder.push('clearAllOfflineData');
    });
    mockClearLapTapperOfflineData.mockImplementation(async () => {
      callOrder.push('clearLapTapperOfflineData');
    });
    mockAmplifySignOut.mockImplementation(async () => {
      callOrder.push('amplifySignOut');
    });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('user-email')).toHaveTextContent('coach@lehimtb.com');
    });

    await act(async () => {
      screen.getByRole('button', { name: 'Sign out' }).click();
    });

    await waitFor(() => {
      expect(screen.getByTestId('user-email')).toHaveTextContent('signed-out');
    });

    expect(callOrder).toEqual([
      'clearAllOfflineData',
      'clearLapTapperOfflineData',
      'amplifySignOut',
    ]);
    expect(window.localStorage.getItem(storageKey)).toBeNull();
  });

  it('still wipes IndexedDB, clears lastSelectedTeamId, and clears local user when amplifySignOut fails offline', async () => {
    trace("FR-016-AC-6");
    const storageKey = getLastSelectedTeamStorageKey('coach-1', 'org-lehi');
    window.localStorage.setItem(storageKey, 'team-a');
    mockAmplifySignOut.mockRejectedValue(new Error('Offline'));

    let caughtError: unknown = null;
    function OfflineSignOutConsumer() {
      const { user, isLoading, signOut } = useAuth();
      if (isLoading) return <div>loading</div>;
      return (
        <div>
          <span data-testid="user-email">{user ? user.email : 'signed-out'}</span>
          <button
            type="button"
            onClick={() => {
              signOut().catch((err) => {
                caughtError = err;
              });
            }}
          >
            Sign out
          </button>
        </div>
      );
    }

    render(
      <AuthProvider>
        <OfflineSignOutConsumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('user-email')).toHaveTextContent('coach@lehimtb.com');
    });

    await act(async () => {
      screen.getByRole('button', { name: 'Sign out' }).click();
    });

    await waitFor(() => {
      expect(screen.getByTestId('user-email')).toHaveTextContent('signed-out');
    });

    expect(mockClearAllOfflineData).toHaveBeenCalledTimes(1);
    expect(mockClearLapTapperOfflineData).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(storageKey)).toBeNull();
    expect(caughtError).toBeInstanceOf(Error);
  });

  it('wipes IndexedDB offline medical data and lastSelectedTeamId when Amplify Hub emits signedOut', async () => {
    trace("FR-016-AC-6");
    const storageKey = getLastSelectedTeamStorageKey('coach-1', 'org-lehi');
    window.localStorage.setItem(storageKey, 'team-a');

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('user-email')).toHaveTextContent('coach@lehimtb.com');
    });

    expect(hubCallback).not.toBeNull();
    await act(async () => {
      hubCallback?.({ payload: { event: 'signedOut' } });
    });

    await waitFor(() => {
      expect(screen.getByTestId('user-email')).toHaveTextContent('signed-out');
    });
    expect(mockClearAllOfflineData).toHaveBeenCalledTimes(1);
    expect(mockClearLapTapperOfflineData).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(storageKey)).toBeNull();
  });

  it('hydrates teamMemberships from GET /onboarding/status and computes per-team getEffectiveRole()', async () => {
    trace("FR-021-AC-6");
    mockFetchAuthSession.mockResolvedValue({
      tokens: {
        accessToken: {
          payload: {
            'cognito:groups': ['TeamAdmin', 'RideLeader'],
            'custom:organizationId': 'org-lehi',
          },
        },
        idToken: { payload: { email: 'coach@lehimtb.com' } },
      },
    });
    mockApiGet.mockResolvedValue({
      hasOrganization: true,
      organizationId: 'org-lehi',
      role: 'TeamAdmin',
      teamMemberships: [
        { teamId: 'team-a', teamName: 'Varsity A', role: 'TeamAdmin' },
        { teamId: 'team-b', teamName: 'Devo B', role: 'RideLeader' },
      ],
    });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('status-loaded')).toHaveTextContent('true');
    });

    expect(mockApiGet).toHaveBeenCalledWith('/onboarding/status');
    expect(screen.getByTestId('org-role')).toHaveTextContent('none');
    expect(screen.getByTestId('membership-count')).toHaveTextContent('2');
    expect(screen.getByTestId('role-team-a')).toHaveTextContent('TeamAdmin');
    expect(screen.getByTestId('role-team-b')).toHaveTextContent('RideLeader');
    expect(screen.getByTestId('role-team-c')).toHaveTextContent('none');
    expect(screen.getByTestId('role-org')).toHaveTextContent('TeamAdmin');
  });

  it('resolves maxRank(orgRole, teamRole) for hybrid OrgUser + TeamAdmin callers', async () => {
    trace("FR-021-AC-6");
    mockFetchAuthSession.mockResolvedValue({
      tokens: {
        accessToken: {
          payload: {
            'cognito:groups': ['OrgUser', 'TeamAdmin'],
            'custom:organizationId': 'org-lehi',
          },
        },
        idToken: { payload: { email: 'hybrid@lehimtb.com' } },
      },
    });
    mockApiGet.mockResolvedValue({
      hasOrganization: true,
      organizationId: 'org-lehi',
      role: 'OrgUser',
      orgRole: 'OrgUser',
      teamMemberships: [
        { teamId: 'team-a', teamName: 'Varsity A', role: 'TeamAdmin' },
      ],
    });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('status-loaded')).toHaveTextContent('true');
    });

    expect(screen.getByTestId('org-role')).toHaveTextContent('OrgUser');
    expect(screen.getByTestId('role-team-a')).toHaveTextContent('TeamAdmin');
    expect(screen.getByTestId('role-team-b')).toHaveTextContent('OrgUser');
    expect(screen.getByTestId('role-org')).toHaveTextContent('OrgUser');
  });

  it('purges unauthorized IndexedDB caches on membership refresh and preserves org-wide caches for OrgAdmin', async () => {
    trace("FR-017-AC-6");
    mockApiGet
      .mockResolvedValueOnce({
        hasOrganization: true,
        organizationId: 'org-lehi',
        role: 'TeamAdmin',
        teamMemberships: [
          { teamId: 'team-a', teamName: 'Team A', role: 'TeamAdmin' },
          { teamId: 'team-b', teamName: 'Team B', role: 'RideLeader' },
        ],
      })
      .mockResolvedValueOnce({
        hasOrganization: true,
        organizationId: 'org-lehi',
        role: 'RideLeader',
        teamMemberships: [
          { teamId: 'team-b', teamName: 'Team B', role: 'RideLeader' },
        ],
      });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('membership-count')).toHaveTextContent('2');
    });

    expect(mockPurgeTrailheadCaches).toHaveBeenCalledWith(
      'coach-1',
      'org-lehi',
      ['team-a', 'team-b'],
      { allowAllOrgTeams: false },
    );
    expect(mockPurgeLapTapperCaches).toHaveBeenCalledWith(
      'coach-1',
      'org-lehi',
      ['team-a', 'team-b'],
      { allowAllOrgTeams: false },
    );

    // Revoke team-a and refresh memberships
    await act(async () => {
      screen.getByRole('button', { name: 'Refresh memberships' }).click();
    });

    await waitFor(() => {
      expect(screen.getByTestId('membership-count')).toHaveTextContent('1');
    });

    expect(mockPurgeTrailheadCaches).toHaveBeenLastCalledWith(
      'coach-1',
      'org-lehi',
      ['team-b'],
      { allowAllOrgTeams: false },
    );
    expect(mockPurgeLapTapperCaches).toHaveBeenLastCalledWith(
      'coach-1',
      'org-lehi',
      ['team-b'],
      { allowAllOrgTeams: false },
    );
    expect(screen.getByTestId('role-team-a')).toHaveTextContent('none');
    expect(screen.getByTestId('role-team-b')).toHaveTextContent('RideLeader');
  });

  it('passes allowAllOrgTeams=true when purging caches for OrgAdmin with empty teamMemberships', async () => {
    trace("FR-017-AC-6");
    mockFetchAuthSession.mockResolvedValue({
      tokens: {
        accessToken: {
          payload: {
            'cognito:groups': ['OrgAdmin'],
            'custom:organizationId': 'org-lehi',
          },
        },
        idToken: { payload: { email: 'admin@lehimtb.com' } },
      },
    });
    mockApiGet.mockResolvedValue({
      hasOrganization: true,
      organizationId: 'org-lehi',
      role: 'OrgAdmin',
      orgRole: 'OrgAdmin',
      teamMemberships: [],
    });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('org-role')).toHaveTextContent('OrgAdmin');
    });

    expect(mockPurgeTrailheadCaches).toHaveBeenCalledWith(
      'coach-1',
      'org-lehi',
      [],
      { allowAllOrgTeams: true },
    );
    expect(mockPurgeLapTapperCaches).toHaveBeenCalledWith(
      'coach-1',
      'org-lehi',
      [],
      { allowAllOrgTeams: true },
    );
  });

  it('recognizes Parent role in ROLE_PRIORITY, TEAM_CAPABILITY_PRIORITY, and teamMemberships hydration', async () => {
    trace("FR-026-AC-1");
    expect(ROLE_PRIORITY).toEqual([
      'SuperAdmin',
      'OrgAdmin',
      'OrgManager',
      'OrgUser',
      'TeamAdmin',
      'TeamManager',
      'RideLeader',
      'TeamUser',
      'Parent',
      'Athlete',
    ]);
    expect(TEAM_CAPABILITY_PRIORITY).toEqual([
      'SuperAdmin',
      'OrgAdmin',
      'TeamAdmin',
      'OrgManager',
      'TeamManager',
      'RideLeader',
      'OrgUser',
      'TeamUser',
      'Parent',
      'Athlete',
    ]);
    expect(isUserRole('Parent')).toBe(true);
    expect(getHighestRole(['Athlete', 'Parent'])).toBe('Parent');
    expect(getHighestRole(['Parent', 'TeamUser'])).toBe('TeamUser');

    mockFetchAuthSession.mockResolvedValue({
      tokens: {
        accessToken: {
          payload: {
            'cognito:groups': ['Parent'],
            'custom:organizationId': 'org-lehi',
          },
        },
        idToken: { payload: { email: 'parent@lehimtb.com' } },
      },
    });
    mockApiGet.mockResolvedValue({
      hasOrganization: true,
      organizationId: 'org-lehi',
      role: 'Parent',
      teamMemberships: [
        { teamId: 'team-a', teamName: 'Varsity A', role: 'Parent' },
      ],
    });

    render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('status-loaded')).toHaveTextContent('true');
    });

    expect(screen.getByTestId('org-role')).toHaveTextContent('none');
    expect(screen.getByTestId('membership-count')).toHaveTextContent('1');
    expect(screen.getByTestId('role-team-a')).toHaveTextContent('Parent');
    expect(screen.getByTestId('role-team-b')).toHaveTextContent('none');
    expect(screen.getByTestId('role-org')).toHaveTextContent('Parent');
  });
});

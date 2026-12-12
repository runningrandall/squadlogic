import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';

const mockGetCurrentUser = vi.fn();
const mockFetchAuthSession = vi.fn();
const mockAmplifySignOut = vi.fn();
const mockClearAllOfflineData = vi.fn();
const mockClearLapTapperOfflineData = vi.fn();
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

vi.mock('@/lib/trailhead-offline-db', () => ({
  clearAllOfflineData: (...args: unknown[]) => mockClearAllOfflineData(...args),
}));

vi.mock('@/lib/lap-tapper-offline-db', () => ({
  clearLapTapperOfflineData: (...args: unknown[]) => mockClearLapTapperOfflineData(...args),
}));

import { AuthProvider, useAuth } from '../auth-context';

function TestConsumer() {
  const { user, isLoading, signOut } = useAuth();
  if (isLoading) return <div>loading</div>;
  return (
    <div>
      <span data-testid="user-email">{user ? user.email : 'signed-out'}</span>
      <button type="button" onClick={() => void signOut()}>
        Sign out
      </button>
    </div>
  );
}

describe('AuthProvider sign-out offline medical card wipe', () => {
  beforeEach(() => {
    hubCallback = null;
    mockClearAllOfflineData.mockReset().mockResolvedValue(undefined);
    mockClearLapTapperOfflineData.mockReset().mockResolvedValue(undefined);
    mockAmplifySignOut.mockReset().mockResolvedValue(undefined);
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
    vi.clearAllMocks();
  });

  it('wipes IndexedDB offline medical and lap-tapper data before calling amplifySignOut on signOut()', async () => {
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
  });

  it('still wipes IndexedDB and clears local user when amplifySignOut fails offline', async () => {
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
    expect(caughtError).toBeInstanceOf(Error);
  });

  it('wipes IndexedDB offline medical data when Amplify Hub emits signedOut', async () => {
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
  });
});

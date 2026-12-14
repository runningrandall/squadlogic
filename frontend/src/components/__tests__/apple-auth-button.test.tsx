import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { trace } from '@/lib/quoin-trace';

const mockSignInWithRedirect = vi.fn();
const mockGetCurrentUser = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    className,
  }: {
    children: ReactNode;
    href: string;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

vi.mock('aws-amplify/auth', () => ({
  signIn: vi.fn(),
  signUp: vi.fn(),
  signOut: vi.fn(),
  signInWithRedirect: (...args: unknown[]) => mockSignInWithRedirect(...args),
  confirmSignUp: vi.fn(),
  resendSignUpCode: vi.fn(),
  confirmSignIn: vi.fn(),
  resetPassword: vi.fn(),
  confirmResetPassword: vi.fn(),
  getCurrentUser: (...args: unknown[]) => mockGetCurrentUser(...args),
  fetchAuthSession: vi.fn(),
}));

vi.mock('aws-amplify/utils', () => ({
  Hub: {
    listen: () => () => {},
  },
}));

vi.mock('@/lib/api', () => ({
  api: {
    get: vi.fn(),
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
import { AppleAuthButton } from '@/components/apple-auth-button';
import { PENDING_INVITE_STORAGE_KEY } from '@/components/google-auth-button';
import LoginPage from '@/app/(auth)/login/page';

describe('AppleAuthButton and /login Sign in with Apple integration (FR-029-AC-4)', () => {
  const originalAppleAuthEnabled = process.env.NEXT_PUBLIC_APPLE_AUTH_ENABLED;

  beforeEach(() => {
    mockSignInWithRedirect.mockReset().mockResolvedValue(undefined);
    mockGetCurrentUser.mockReset().mockRejectedValue(new Error('Unauthenticated'));
    window.sessionStorage.clear();
    delete process.env.NEXT_PUBLIC_APPLE_AUTH_ENABLED;
  });

  afterEach(() => {
    if (originalAppleAuthEnabled === undefined) {
      delete process.env.NEXT_PUBLIC_APPLE_AUTH_ENABLED;
    } else {
      process.env.NEXT_PUBLIC_APPLE_AUTH_ENABLED = originalAppleAuthEnabled;
    }
  });

  it('invokes Cognito Apple signInWithRedirect and preserves pending invite code on click', async () => {
    trace("FR-029-AC-4");

    render(
      <AuthProvider>
        <AppleAuthButton inviteCode=" abcd12 " />
      </AuthProvider>,
    );

    const button = screen.getByRole('button', { name: 'Continue with Apple' });
    expect(button).toBeInTheDocument();
    expect(button.className).toContain('min-h-[44px]');

    fireEvent.click(button);

    await waitFor(() => {
      expect(mockSignInWithRedirect).toHaveBeenCalledWith({ provider: 'Apple' });
    });
    expect(window.sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY)).toBe('ABCD12');
  });

  it('surfaces errors via onError and re-enables the button if redirect fails', async () => {
    trace("FR-029-AC-4");

    mockSignInWithRedirect.mockRejectedValueOnce(new Error('Apple OAuth unavailable'));
    const onError = vi.fn();

    render(
      <AuthProvider>
        <AppleAuthButton onError={onError} />
      </AuthProvider>,
    );

    const button = screen.getByRole('button', { name: 'Continue with Apple' });
    fireEvent.click(button);

    await waitFor(() => {
      expect(onError).toHaveBeenCalledWith('Apple OAuth unavailable');
    });
    expect(button).not.toBeDisabled();
  });

  it('renders AppleAuthButton alongside GoogleAuthButton on /login when NEXT_PUBLIC_APPLE_AUTH_ENABLED is true and hides it otherwise', async () => {
    trace("FR-029-AC-4");

    // Disabled by default
    const { unmount } = render(
      <AuthProvider>
        <LoginPage />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Continue with Google' }),
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole('button', { name: 'Continue with Apple' }),
    ).not.toBeInTheDocument();

    unmount();

    // Enabled via env flag
    process.env.NEXT_PUBLIC_APPLE_AUTH_ENABLED = 'true';

    render(
      <AuthProvider>
        <LoginPage />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Continue with Google' }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Continue with Apple' }),
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Continue with Apple' }));
    await waitFor(() => {
      expect(mockSignInWithRedirect).toHaveBeenCalledWith({ provider: 'Apple' });
    });
  });
});

'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Hub } from 'aws-amplify/utils';
import { useAuth } from '@/lib/auth-context';
import { PENDING_INVITE_STORAGE_KEY } from '@/components/google-auth-button';

function AuthCallbackContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isAuthenticated, isLoading, refreshSession } = useAuth();
  const [oauthError, setOauthError] = useState<string | null>(() => {
    const errParam = searchParams.get('error_description') || searchParams.get('error');
    return errParam ? decodeURIComponent(errParam.replace(/\+/g, ' ')) : null;
  });

  useEffect(() => {
    const unsubscribe = Hub.listen('auth', ({ payload }) => {
      if (payload.event === 'signInWithRedirect') {
        void refreshSession();
      } else if (payload.event === 'signInWithRedirect_failure') {
        const err = payload.data as { error?: { message?: string } } | undefined;
        setOauthError(
          err?.error?.message || 'Google sign-in could not be completed. Please try again.',
        );
      }
    });
    return unsubscribe;
  }, [refreshSession]);

  useEffect(() => {
    if (oauthError || isLoading) return;

    if (isAuthenticated && user) {
      const pendingInvite =
        typeof window !== 'undefined'
          ? window.sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY)
          : null;

      if (user.organizationId || user.role === 'SuperAdmin') {
        if (typeof window !== 'undefined') {
          window.sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
        }
        router.replace('/dashboard');
      } else {
        const dest = pendingInvite
          ? `/onboarding?invite=${encodeURIComponent(pendingInvite)}`
          : '/onboarding';
        router.replace(dest);
      }
      return;
    }

    // If no authorization code is present and user isn't signed in, bounce back to login
    const hasCode = Boolean(searchParams.get('code'));
    if (!hasCode) {
      router.replace('/login');
    }
  }, [isAuthenticated, isLoading, oauthError, router, searchParams, user]);

  if (oauthError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-sl-bg p-4">
        <div className="w-full max-w-md rounded-xl bg-sl-surface border border-sl-border p-8 shadow-lg text-center space-y-4">
          <h1 className="text-xl font-bold text-sl-ink">Sign-in interrupted</h1>
          <p className="text-sm text-red-800 dark:text-red-200 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-lg p-3">
            {oauthError}
          </p>
          <Link
            href="/login"
            className="inline-block w-full py-2.5 px-4 bg-sl-pine text-sl-on-pine rounded-lg hover:bg-sl-pine-hover font-medium"
          >
            Back to Sign In
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-sl-bg p-4">
      <div className="w-full max-w-md rounded-xl bg-sl-surface border border-sl-border p-8 shadow-lg text-center space-y-3">
        <div className="mx-auto h-8 w-8 animate-spin rounded-full border-4 border-sl-pine border-t-transparent" />
        <h1 className="text-lg font-semibold text-sl-ink">Completing sign-in...</h1>
        <p className="text-sm text-sl-ink-muted">
          Setting up your SquadLogic session.
        </p>
      </div>
    </div>
  );
}

export default function AuthCallbackPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-sl-bg">
          <div className="text-sl-ink-muted">Completing sign-in...</div>
        </div>
      }
    >
      <AuthCallbackContent />
    </Suspense>
  );
}

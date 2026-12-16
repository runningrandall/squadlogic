'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { GoogleAuthButton } from '@/components/google-auth-button';

export default function Home() {
  const router = useRouter();
  const { user, isAuthenticated, isLoading } = useAuth();
  const [error, setError] = useState('');

  // Handle legacy OAuth redirect landing on "/" cleanly
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.has('code') || params.has('error')) {
      router.replace(`/auth/callback${window.location.search}`);
    }
  }, [router]);

  const dashboardHref =
    user && !user.organizationId && user.role !== 'SuperAdmin'
      ? '/onboarding'
      : '/dashboard';

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-sl-bg px-6">
      <div className="text-center max-w-2xl">
        <h1 className="text-5xl sm:text-6xl font-bold text-sl-ink mb-4">
          SquadLogic
        </h1>
        <p className="text-lg sm:text-xl text-sl-ink-muted mb-8">
          The all-in-one platform for managing your cycling and sports teams.
          Organize rosters, ride groups, training progression, and race day logistics.
        </p>

        {error && (
          <div className="mb-6 max-w-sm mx-auto p-3 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 rounded-lg text-sm">
            {error}
          </div>
        )}

        {!isLoading && isAuthenticated ? (
          <div className="flex justify-center">
            <Link
              href={dashboardHref}
              className="rounded-lg bg-sl-pine px-8 py-3 text-sl-on-pine font-semibold hover:bg-sl-pine-hover transition-colors"
            >
              {dashboardHref === '/onboarding' ? 'Finish Team Setup' : 'Open Dashboard'}
            </Link>
          </div>
        ) : (
          <div className="max-w-xs mx-auto space-y-3">
            <GoogleAuthButton label="Continue with Google" onError={setError} />
            <div className="flex gap-3">
              <Link
                href="/login"
                className="flex-1 rounded-lg bg-sl-pine px-4 py-2.5 text-sl-on-pine font-semibold hover:bg-sl-pine-hover transition-colors text-center"
              >
                Sign In
              </Link>
              <Link
                href="/signup"
                className="flex-1 rounded-lg border border-sl-border-strong bg-sl-surface px-4 py-2.5 text-sl-ink font-semibold hover:bg-sl-surface-subtle transition-colors text-center"
              >
                Create Account
              </Link>
            </div>
          </div>
        )}
      </div>
    </main>
  );
}

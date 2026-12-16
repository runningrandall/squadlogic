'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated, isLoading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  const needsOnboarding =
    isAuthenticated &&
    user &&
    !user.organizationId &&
    user.role !== 'SuperAdmin' &&
    pathname !== '/onboarding';

  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      router.replace('/login');
    } else if (needsOnboarding) {
      router.replace('/onboarding');
    }
  }, [isLoading, isAuthenticated, needsOnboarding, router]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-sl-bg">
        <div className="text-sl-ink-muted">Loading...</div>
      </div>
    );
  }

  if (!isAuthenticated || needsOnboarding) return null;

  return <>{children}</>;
}

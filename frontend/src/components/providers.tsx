'use client';

import { useEffect, type ReactNode } from 'react';
import { Amplify } from 'aws-amplify';
import { amplifyConfig } from '@/lib/amplify-config';
import { AuthProvider } from '@/lib/auth-context';

Amplify.configure(amplifyConfig, { ssr: true });

export function Providers({ children }: { children: ReactNode }) {
  useEffect(() => {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
  }, []);

  return <AuthProvider>{children}</AuthProvider>;
}

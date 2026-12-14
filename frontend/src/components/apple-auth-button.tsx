'use client';

import { useState } from 'react';
import { useAuth } from '@/lib/auth-context';
import { PENDING_INVITE_STORAGE_KEY } from '@/components/google-auth-button';

interface AppleAuthButtonProps {
  label?: string;
  inviteCode?: string | null;
  onError?: (message: string) => void;
}

export function AppleAuthButton({
  label = 'Continue with Apple',
  inviteCode,
  onError,
}: AppleAuthButtonProps) {
  const { signInWithApple } = useAuth();
  const [isRedirecting, setIsRedirecting] = useState(false);

  async function handleClick() {
    setIsRedirecting(true);
    try {
      if (inviteCode && typeof window !== 'undefined') {
        window.sessionStorage.setItem(
          PENDING_INVITE_STORAGE_KEY,
          inviteCode.trim().toUpperCase(),
        );
      }
      await signInWithApple();
    } catch (err) {
      setIsRedirecting(false);
      onError?.(
        err instanceof Error
          ? err.message
          : 'Unable to start Sign in with Apple. Please try again.',
      );
    }
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={isRedirecting}
      className="w-full min-h-[44px] flex items-center justify-center gap-3 py-2.5 px-4 bg-black text-white border border-black rounded-lg hover:bg-neutral-900 active:bg-neutral-800 dark:bg-white dark:text-black dark:border-white dark:hover:bg-neutral-100 dark:active:bg-neutral-200 disabled:opacity-60 font-medium shadow-xs transition-colors cursor-pointer"
    >
      <svg
        className="w-5 h-5 shrink-0 fill-current"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <path d="M17.05 20.28c-.98.95-2.05.8-3.08.35-1.09-.46-2.09-.48-3.24 0-1.44.62-2.2.44-3.06-.35C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
      </svg>
      <span>{isRedirecting ? 'Connecting to Apple...' : label}</span>
    </button>
  );
}

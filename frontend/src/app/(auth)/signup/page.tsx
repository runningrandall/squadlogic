'use client';

import { Suspense, useEffect, useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';
import {
  GoogleAuthButton,
  PENDING_INVITE_STORAGE_KEY,
} from '@/components/google-auth-button';

const PASSWORD_PATTERN = '(?=.*\\d)(?=.*[a-z])(?=.*[A-Z])(?=.*[\\W_]).{8,}';

function SignUpForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const inviteCode = searchParams.get('invite');
  const { user, signUp, isAuthenticated, isLoading } = useAuth();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (inviteCode && typeof window !== 'undefined') {
      window.sessionStorage.setItem(
        PENDING_INVITE_STORAGE_KEY,
        inviteCode.trim().toUpperCase(),
      );
    }
  }, [inviteCode]);

  useEffect(() => {
    if (!isLoading && isAuthenticated && user) {
      if (user.organizationId || user.role === 'SuperAdmin') {
        router.replace('/dashboard');
      } else {
        const dest = inviteCode
          ? `/onboarding?invite=${encodeURIComponent(inviteCode)}`
          : '/onboarding';
        router.replace(dest);
      }
    }
  }, [inviteCode, isLoading, isAuthenticated, router, user]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setIsSubmitting(true);

    try {
      await signUp(email.trim(), password, fullName.trim());
      const q = new URLSearchParams({ email: email.trim() });
      if (inviteCode) q.set('invite', inviteCode);
      router.push(`/confirm?${q.toString()}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign up failed';
      setError(
        msg.includes('UsernameExistsException')
          ? 'An account with this email already exists. Try signing in instead.'
          : msg,
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  if (isLoading || isAuthenticated) {
    return <div className="text-center text-sl-ink-muted py-8">Loading...</div>;
  }

  const loginHref = inviteCode
    ? `/login?invite=${encodeURIComponent(inviteCode)}`
    : '/login';

  return (
    <div>
      <h1 className="text-2xl font-bold text-center text-sl-ink mb-1">
        Create your account
      </h1>
      <p className="text-center text-sm text-sl-ink-muted mb-6">
        Fastest way: continue with Google — no password required
      </p>

      {error && (
        <div role="alert" className="mb-4 p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200 rounded-lg text-sm">
          {error}
        </div>
      )}

      <GoogleAuthButton
        label="Continue with Google"
        inviteCode={inviteCode}
        onError={setError}
      />

      <div className="my-6 relative">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-sl-border" />
        </div>
        <div className="relative flex justify-center text-xs uppercase tracking-wide">
          <span className="bg-sl-surface px-3 text-sl-ink-muted">or create with email</span>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="auth-field">
          <label htmlFor="full-name" className="block text-sm font-medium text-sl-ink mb-1">
            Full Name
          </label>
          <input
            id="full-name"
            name="full-name"
            type="text"
            autoComplete="name"
            enterKeyHint="next"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="w-full px-3 py-2 border border-sl-border-strong bg-sl-surface text-sl-ink placeholder:text-sl-ink-muted rounded-lg focus:ring-2 focus:ring-sl-pine focus:border-sl-pine"
            placeholder="Alex Rivera"
          />
          <p className="field-error">Please enter your name.</p>
        </div>

        <div className="auth-field">
          <label htmlFor="email" className="block text-sm font-medium text-sl-ink mb-1">
            Email
          </label>
          <span id="signup-email-hint" className="block text-xs text-sl-ink-muted mb-1">
            Format: you@example.com
          </span>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="username"
            spellCheck={false}
            enterKeyHint="next"
            required
            aria-describedby="signup-email-hint"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full px-3 py-2 border border-sl-border-strong bg-sl-surface text-sl-ink placeholder:text-sl-ink-muted rounded-lg focus:ring-2 focus:ring-sl-pine focus:border-sl-pine"
            placeholder="you@example.com"
          />
          <p className="field-error">
            Enter an email address in the format you@example.com.
          </p>
        </div>

        <div className="auth-field">
          <label htmlFor="new-password" className="block text-sm font-medium text-sl-ink mb-1">
            Password
          </label>
          <ul
            id="signup-password-rules"
            className="rules-list text-xs text-sl-ink-muted list-disc pl-4 mb-1.5 space-y-0.5"
          >
            <li>At least 8 characters</li>
            <li>One uppercase letter, one lowercase letter, one number, and one symbol</li>
          </ul>
          <div className="relative">
            <input
              id="new-password"
              name="new-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              enterKeyHint="done"
              required
              minLength={8}
              pattern={PASSWORD_PATTERN}
              aria-describedby="signup-password-rules"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3 py-2 pr-16 border border-sl-border-strong bg-sl-surface text-sl-ink rounded-lg focus:ring-2 focus:ring-sl-pine focus:border-sl-pine"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute inset-y-0 right-2 px-2 text-xs font-medium text-sl-ink-muted hover:text-sl-ink"
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
          <p className="field-error">
            Password doesn&apos;t meet all the requirements listed above.
          </p>
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full py-2.5 px-4 bg-sl-pine text-sl-on-pine rounded-lg hover:bg-sl-pine-hover disabled:opacity-50 font-medium transition-colors"
        >
          {isSubmitting ? 'Creating account...' : 'Create Account'}
        </button>
      </form>

      <p className="mt-5 text-center text-sm text-sl-ink-muted">
        Already have an account?{' '}
        <Link href={loginHref} className="text-sl-pine font-medium hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}

export default function SignUpPage() {
  return (
    <Suspense fallback={<div className="text-center text-sl-ink-muted py-8">Loading...</div>}>
      <SignUpForm />
    </Suspense>
  );
}

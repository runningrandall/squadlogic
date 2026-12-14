'use client';

import { Suspense, useState, useEffect, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { signOut as amplifySignOut } from 'aws-amplify/auth';
import { useAuth } from '@/lib/auth-context';
import {
  GoogleAuthButton,
  PENDING_INVITE_STORAGE_KEY,
} from '@/components/google-auth-button';
import { AppleAuthButton } from '@/components/apple-auth-button';
import { Alert, BrandMark, Button } from '@/components/ui';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const inviteCode = searchParams.get('invite');
  const { user, signIn, confirmNewPassword, isAuthenticated, isLoading } = useAuth();

  const [step, setStep] = useState<'signin' | 'newPassword'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [touched, setTouched] = useState<{ email?: boolean; password?: boolean }>({});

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
      if (inviteCode) {
        router.replace(`/onboarding?invite=${encodeURIComponent(inviteCode)}`);
      } else if (user.organizationId || user.role === 'SuperAdmin') {
        router.replace('/dashboard');
      } else {
        router.replace('/onboarding');
      }
    }
  }, [inviteCode, isLoading, isAuthenticated, router, user]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setIsSubmitting(true);

    try {
      const result = await signIn(email.trim(), password);

      if (result.nextStep === 'DONE') {
        const dest = inviteCode
          ? `/onboarding?invite=${encodeURIComponent(inviteCode)}`
          : '/dashboard';
        router.push(dest);
      } else if (result.nextStep === 'CONFIRM_SIGN_UP') {
        const q = new URLSearchParams({ email: email.trim() });
        if (inviteCode) q.set('invite', inviteCode);
        router.push(`/confirm?${q.toString()}`);
      } else if (result.nextStep === 'CONFIRM_SIGN_IN_WITH_NEW_PASSWORD_REQUIRED') {
        setStep('newPassword');
      } else {
        setError('Unable to sign in. Please contact support.');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Sign in failed';

      if (message.includes('UserNotConfirmedException')) {
        const q = new URLSearchParams({ email: email.trim() });
        if (inviteCode) q.set('invite', inviteCode);
        router.push(`/confirm?${q.toString()}`);
        return;
      }

      if (message.includes('already a signed in user')) {
        await amplifySignOut();
        setError('Previous session cleared. Please sign in again.');
        setIsSubmitting(false);
        return;
      }

      setError(
        message.includes('NotAuthorizedException')
          ? 'Incorrect email or password'
          : message.includes('UserNotFoundException')
            ? 'No account found with that email'
            : message,
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleNewPasswordSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setIsSubmitting(true);

    try {
      const result = await confirmNewPassword(newPassword);
      if (result.nextStep === 'DONE') {
        router.push('/dashboard');
      } else {
        setError('Unable to set new password. Please contact support.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to set new password');
    } finally {
      setIsSubmitting(false);
    }
  }

  if (isLoading || isAuthenticated) {
    return <div className="text-center text-[var(--sl-ink-muted)] py-8">Loading...</div>;
  }

  if (step === 'newPassword') {
    return (
      <div>
        <div className="flex justify-center mb-5">
          <BrandMark size="lg" />
        </div>
        <h1 className="font-display text-2xl font-bold text-center text-[var(--sl-ink)] mb-2">
          Set a new password
        </h1>
        <p className="text-center text-sm text-[var(--sl-ink-muted)] mb-6">
          Your account was created with a temporary password. Choose a permanent password to continue.
        </p>

        {error && (
          <Alert variant="danger" className="mb-4">
            {error}
          </Alert>
        )}

        <form onSubmit={handleNewPasswordSubmit} className="space-y-4">
          <div className="auth-field">
            <label
              htmlFor="new-password"
              className="block text-sm font-medium text-[var(--sl-ink)] mb-1"
            >
              New Password
            </label>
            <ul
              id="new-password-rules"
              className="rules-list text-xs text-[var(--sl-ink-muted)] list-disc pl-4 mb-1.5 space-y-0.5"
            >
              <li>At least 8 characters with uppercase, lowercase, number, and symbol</li>
            </ul>
            <div className="relative">
              <input
                id="new-password"
                name="new-password"
                type={showNewPassword ? 'text' : 'password'}
                autoComplete="new-password"
                enterKeyHint="done"
                required
                minLength={8}
                pattern="(?=.*\d)(?=.*[a-z])(?=.*[A-Z])(?=.*[\W_]).{8,}"
                aria-describedby="new-password-rules"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 pr-16 border border-[var(--sl-border-strong)] bg-[var(--sl-surface)] text-[var(--sl-ink)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--sl-pine)] focus:border-[var(--sl-pine)]"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((v) => !v)}
                className="absolute inset-y-0 right-2 px-2 text-xs font-medium text-[var(--sl-ink-muted)] hover:text-[var(--sl-ink)]"
              >
                {showNewPassword ? 'Hide' : 'Show'}
              </button>
            </div>
            <p className="field-error">
              Password must be 8+ characters with uppercase, lowercase, a number, and a symbol.
            </p>
          </div>

          <Button type="submit" variant="primary" fullWidth disabled={isSubmitting}>
            {isSubmitting ? 'Setting password...' : 'Set Password'}
          </Button>
        </form>
      </div>
    );
  }

  const showAppleAuth = process.env.NEXT_PUBLIC_APPLE_AUTH_ENABLED === 'true';

  const signupHref = inviteCode
    ? `/signup?invite=${encodeURIComponent(inviteCode)}`
    : '/signup';

  return (
    <div>
      <div className="flex justify-center mb-5">
        <BrandMark size="lg" />
      </div>
      <h1 className="font-display text-2xl font-bold text-center text-[var(--sl-ink)] mb-1">
        Sign in to SquadLogic
      </h1>
      <p className="text-center text-sm text-[var(--sl-ink-muted)] mb-6">
        {inviteCode
          ? showAppleAuth
            ? `Sign in with Google, Apple, or email to accept invite ${inviteCode.toUpperCase()}`
            : `Sign in with Google or email to accept invite ${inviteCode.toUpperCase()}`
          : showAppleAuth
            ? 'Continue with Google, Apple, or your email'
            : 'One-click Google sign-in or use your email'}
      </p>

      {error && (
        <Alert variant="danger" className="mb-4">
          {error}
        </Alert>
      )}

      <div className="space-y-3">
        <GoogleAuthButton
          label="Continue with Google"
          inviteCode={inviteCode}
          onError={setError}
        />
        {showAppleAuth && (
          <AppleAuthButton
            label="Continue with Apple"
            inviteCode={inviteCode}
            onError={setError}
          />
        )}
      </div>

      <div className="my-6 relative">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-[var(--sl-border)]" />
        </div>
        <div className="relative flex justify-center text-xs uppercase tracking-wide">
          <span className="bg-[var(--sl-surface)] px-3 text-[var(--sl-ink-muted)]">
            or sign in with email
          </span>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="auth-field">
          <label
            htmlFor="email"
            className="block text-sm font-medium text-[var(--sl-ink)] mb-1"
          >
            Email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="username"
            spellCheck={false}
            enterKeyHint="next"
            required
            aria-invalid={touched.email && !email.includes('@') ? 'true' : 'false'}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            onBlur={() => setTouched((t) => ({ ...t, email: true }))}
            className="w-full min-h-[44px] px-3 py-2 border border-[var(--sl-border-strong)] bg-[var(--sl-surface)] text-[var(--sl-ink)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--sl-pine)] focus:border-[var(--sl-pine)]"
            placeholder="you@example.com"
          />
          <p id="email-error" className="field-error">
            Enter a valid email address in the format you@example.com.
          </p>
        </div>

        <div className="auth-field">
          <div className="flex items-center justify-between mb-1">
            <label
              htmlFor="password"
              className="block text-sm font-medium text-[var(--sl-ink)]"
            >
              Password
            </label>
            <Link
              href="/forgot-password"
              className="text-xs font-medium text-[var(--sl-pine)] hover:underline"
            >
              Forgot password?
            </Link>
          </div>
          <div className="relative">
            <input
              id="password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              enterKeyHint="done"
              required
              aria-invalid={touched.password && password.length === 0 ? 'true' : 'false'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onBlur={() => setTouched((t) => ({ ...t, password: true }))}
              className="w-full min-h-[44px] px-3 py-2 pr-16 border border-[var(--sl-border-strong)] bg-[var(--sl-surface)] text-[var(--sl-ink)] rounded-lg focus:outline-none focus:ring-2 focus:ring-[var(--sl-pine)] focus:border-[var(--sl-pine)]"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute inset-y-0 right-2 px-2 text-xs font-medium text-[var(--sl-ink-muted)] hover:text-[var(--sl-ink)]"
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
          <p id="password-error" className="field-error">
            Please enter your password.
          </p>
        </div>

        <Button type="submit" variant="primary" fullWidth disabled={isSubmitting}>
          {isSubmitting ? 'Signing in...' : 'Sign In'}
        </Button>
      </form>

      <p className="mt-5 text-center text-sm text-[var(--sl-ink-muted)]">
        New to SquadLogic?{' '}
        <Link
          href={signupHref}
          className="text-[var(--sl-pine)] font-semibold hover:underline"
        >
          Create an account
        </Link>
      </p>

      <footer className="mt-6 pt-4 border-t border-[var(--sl-border)] flex items-center justify-center gap-4 text-xs text-[var(--sl-ink-muted)]">
        <Link href="/privacy" className="hover:text-[var(--sl-pine)] hover:underline">
          Privacy Policy
        </Link>
        <span aria-hidden="true">&middot;</span>
        <Link href="/terms" className="hover:text-[var(--sl-pine)] hover:underline">
          Terms of Service
        </Link>
      </footer>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="text-center text-[var(--sl-ink-muted)] py-8">Loading...</div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}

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
    return <div className="text-center text-gray-500 py-8">Loading...</div>;
  }

  if (step === 'newPassword') {
    return (
      <div>
        <h1 className="text-2xl font-bold text-center mb-2">Set a new password</h1>
        <p className="text-center text-sm text-gray-600 mb-6">
          Your account was created with a temporary password. Choose a permanent password to continue.
        </p>

        {error && (
          <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">
            {error}
          </div>
        )}

        <form onSubmit={handleNewPasswordSubmit} className="space-y-4">
          <div className="auth-field">
            <label htmlFor="new-password" className="block text-sm font-medium text-gray-700 mb-1">
              New Password
            </label>
            <ul id="new-password-rules" className="rules-list text-xs text-gray-500 list-disc pl-4 mb-1.5 space-y-0.5">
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
                className="w-full px-3 py-2 pr-16 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((v) => !v)}
                className="absolute inset-y-0 right-2 px-2 text-xs font-medium text-gray-600 hover:text-gray-900"
              >
                {showNewPassword ? 'Hide' : 'Show'}
              </button>
            </div>
            <p className="field-error">
              Password must be 8+ characters with uppercase, lowercase, a number, and a symbol.
            </p>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full py-2.5 px-4 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 font-medium"
          >
            {isSubmitting ? 'Setting password...' : 'Set Password'}
          </button>
        </form>
      </div>
    );
  }

  const signupHref = inviteCode
    ? `/signup?invite=${encodeURIComponent(inviteCode)}`
    : '/signup';

  return (
    <div>
      <h1 className="text-2xl font-bold text-center text-gray-900 mb-1">
        Sign in to SquadLogic
      </h1>
      <p className="text-center text-sm text-gray-500 mb-6">
        {inviteCode
          ? `Sign in with Google or email to accept invite ${inviteCode.toUpperCase()}`
          : 'One-click Google sign-in or use your email'}
      </p>

      {error && (
        <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">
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
          <div className="w-full border-t border-gray-200" />
        </div>
        <div className="relative flex justify-center text-xs uppercase tracking-wide">
          <span className="bg-white px-3 text-gray-400">or sign in with email</span>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="auth-field">
          <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-1">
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
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            placeholder="you@example.com"
          />
          <p id="email-error" className="field-error">
            Enter a valid email address in the format you@example.com.
          </p>
        </div>

        <div className="auth-field">
          <div className="flex items-center justify-between mb-1">
            <label htmlFor="password" className="block text-sm font-medium text-gray-700">
              Password
            </label>
            <Link href="/forgot-password" className="text-xs text-blue-600 hover:underline">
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
              className="w-full px-3 py-2 pr-16 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute inset-y-0 right-2 px-2 text-xs font-medium text-gray-600 hover:text-gray-900"
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
          <p id="password-error" className="field-error">
            Please enter your password.
          </p>
        </div>

        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full py-2.5 px-4 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed font-medium transition-colors"
        >
          {isSubmitting ? 'Signing in...' : 'Sign In'}
        </button>
      </form>

      <p className="mt-5 text-center text-sm text-gray-600">
        New to SquadLogic?{' '}
        <Link href={signupHref} className="text-blue-600 font-medium hover:underline">
          Create an account
        </Link>
      </p>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="text-center text-gray-500 py-8">Loading...</div>}>
      <LoginForm />
    </Suspense>
  );
}

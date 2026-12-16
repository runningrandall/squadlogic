'use client';

import { useState, useEffect, type FormEvent, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';

function ConfirmForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const inviteCode = searchParams.get('invite');
  const { confirmSignUp, resendSignUpCode } = useAuth();

  const [email, setEmail] = useState(searchParams.get('email') ?? '');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => setResendCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setIsSubmitting(true);

    try {
      await confirmSignUp(email.trim(), code.trim());
      const dest = inviteCode
        ? `/login?invite=${encodeURIComponent(inviteCode)}`
        : '/login';
      router.push(dest);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Confirmation failed');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleResend() {
    if (!email.trim()) {
      setError('Enter your email address first to resend the code.');
      return;
    }
    setError('');
    setNotice('');
    try {
      await resendSignUpCode(email.trim());
      setNotice('A new verification code has been sent to your email.');
      setResendCooldown(30);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to resend code');
    }
  }

  return (
    <div>
      <h1 className="text-2xl font-bold text-center text-sl-ink mb-2">Confirm your email</h1>
      <p className="text-center text-sl-ink-muted mb-6 text-sm">
        Enter the 6-digit verification code we sent to your inbox.
      </p>

      {error && (
        <div role="alert" className="mb-4 p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200 rounded-lg text-sm">
          {error}
        </div>
      )}

      {notice && (
        <div className="mb-4 p-3 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 rounded-lg text-sm">
          {notice}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="auth-field">
          <label htmlFor="email" className="block text-sm font-medium text-sl-ink mb-1">
            Email
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="username"
            spellCheck={false}
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full px-3 py-2 border border-sl-border-strong bg-sl-surface text-sl-ink rounded-lg focus:ring-2 focus:ring-sl-pine focus:border-sl-pine"
          />
        </div>
        <div className="auth-field">
          <label htmlFor="code" className="block text-sm font-medium text-sl-ink mb-1">
            Verification Code
          </label>
          <input
            id="code"
            name="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            enterKeyHint="done"
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className="w-full px-3 py-2 border border-sl-border-strong bg-sl-surface text-sl-ink placeholder:text-sl-ink-muted rounded-lg focus:ring-2 focus:ring-sl-pine focus:border-sl-pine tracking-widest"
            placeholder="123456"
          />
        </div>
        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full py-2.5 px-4 bg-sl-pine text-sl-on-pine rounded-lg hover:bg-sl-pine-hover disabled:opacity-50 font-medium"
        >
          {isSubmitting ? 'Confirming...' : 'Confirm Account'}
        </button>
      </form>

      <div className="mt-4 flex items-center justify-between text-sm">
        <button
          type="button"
          onClick={handleResend}
          disabled={resendCooldown > 0}
          className="text-sl-pine hover:underline disabled:text-sl-ink-muted disabled:no-underline"
        >
          {resendCooldown > 0 ? `Resend code (${resendCooldown}s)` : 'Resend code'}
        </button>
        <Link href="/login" className="text-sl-ink-muted hover:text-sl-ink hover:underline">
          Back to sign in
        </Link>
      </div>
    </div>
  );
}

export default function ConfirmPage() {
  return (
    <Suspense fallback={<div className="text-center text-sl-ink-muted">Loading...</div>}>
      <ConfirmForm />
    </Suspense>
  );
}

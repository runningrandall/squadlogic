'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/lib/auth-context';

const PASSWORD_PATTERN = '(?=.*\\d)(?=.*[a-z])(?=.*[A-Z])(?=.*[\\W_]).{8,}';

export default function ForgotPasswordPage() {
  const router = useRouter();
  const { resetPassword, confirmResetPassword } = useAuth();
  const [step, setStep] = useState<'request' | 'confirm'>('request');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleRequestReset(e: FormEvent) {
    e.preventDefault();
    setError('');
    setIsSubmitting(true);

    try {
      await resetPassword(email.trim());
      setStep('confirm');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send reset code');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleConfirmReset(e: FormEvent) {
    e.preventDefault();
    setError('');
    setIsSubmitting(true);

    try {
      await confirmResetPassword(email.trim(), code.trim(), newPassword);
      router.push('/login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset password');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div>
      <h1 className="text-2xl font-bold text-center text-sl-ink mb-2">
        {step === 'request' ? 'Reset your password' : 'Choose a new password'}
      </h1>
      <p className="text-center text-sm text-sl-ink-muted mb-6">
        {step === 'request'
          ? 'Enter your email and we will send you a reset code.'
          : `Enter the code sent to ${email} and your new password.`}
      </p>

      {error && (
        <div role="alert" className="mb-4 p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-200 rounded-lg text-sm">
          {error}
        </div>
      )}

      {step === 'request' ? (
        <form onSubmit={handleRequestReset} className="space-y-4">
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
              enterKeyHint="done"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3 py-2 border border-sl-border-strong bg-sl-surface text-sl-ink placeholder:text-sl-ink-muted rounded-lg focus:ring-2 focus:ring-sl-pine focus:border-sl-pine"
              placeholder="you@example.com"
            />
            <p className="field-error">Enter a valid email address.</p>
          </div>
          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full py-2.5 px-4 bg-sl-pine text-sl-on-pine rounded-lg hover:bg-sl-pine-hover disabled:opacity-50 font-medium"
          >
            {isSubmitting ? 'Sending code...' : 'Send Reset Code'}
          </button>
        </form>
      ) : (
        <form onSubmit={handleConfirmReset} className="space-y-4">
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
              enterKeyHint="next"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="w-full px-3 py-2 border border-sl-border-strong bg-sl-surface text-sl-ink placeholder:text-sl-ink-muted rounded-lg focus:ring-2 focus:ring-sl-pine focus:border-sl-pine tracking-widest"
              placeholder="123456"
            />
          </div>
          <div className="auth-field">
            <label htmlFor="new-password" className="block text-sm font-medium text-sl-ink mb-1">
              New Password
            </label>
            <ul
              id="reset-password-rules"
              className="rules-list text-xs text-sl-ink-muted list-disc pl-4 mb-1.5 space-y-0.5"
            >
              <li>At least 8 characters with uppercase, lowercase, number, and symbol</li>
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
                aria-describedby="reset-password-rules"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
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
            className="w-full py-2.5 px-4 bg-sl-pine text-sl-on-pine rounded-lg hover:bg-sl-pine-hover disabled:opacity-50 font-medium"
          >
            {isSubmitting ? 'Resetting...' : 'Reset Password'}
          </button>
        </form>
      )}

      <p className="mt-4 text-center text-sm text-sl-ink-muted">
        <Link href="/login" className="text-sl-pine hover:underline">
          Back to sign in
        </Link>
      </p>
    </div>
  );
}

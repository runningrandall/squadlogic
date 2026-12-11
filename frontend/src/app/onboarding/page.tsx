'use client';

import { Suspense, useEffect, useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { PENDING_INVITE_STORAGE_KEY } from '@/components/google-auth-button';

interface PendingInvitation {
  invitationId: string;
  organizationId: string;
  organizationName: string;
  teamId?: string;
  teamName?: string;
  code: string;
  role: string;
  expiresAt: string;
}

interface OnboardingStatusResponse {
  hasOrganization: boolean;
  organizationId?: string;
  organizationName?: string;
  teamId?: string;
  role: string;
  email: string;
  pendingInvitations: PendingInvitation[];
}

function OnboardingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, isAuthenticated, isLoading, refreshSession, signOut } = useAuth();

  const [tab, setTab] = useState<'join' | 'create'>('join');
  const [statusLoading, setStatusLoading] = useState(true);
  const [pendingInvitations, setPendingInvitations] = useState<PendingInvitation[]>([]);

  // Join form
  const [inviteCode, setInviteCode] = useState('');

  // Create org form
  const [organizationName, setOrganizationName] = useState('');
  const [teamName, setTeamName] = useState('');
  const [sport, setSport] = useState('Mountain Biking');
  const [season, setSeason] = useState('2027');
  const [timezone, setTimezone] = useState('America/Denver');

  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Pre-fill invite code from URL or sessionStorage
  useEffect(() => {
    const queryInvite = searchParams.get('invite');
    const storedInvite =
      typeof window !== 'undefined'
        ? window.sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY)
        : null;
    const code = queryInvite || storedInvite;
    if (code) {
      setInviteCode(code.trim().toUpperCase());
      setTab('join');
    }
  }, [searchParams]);

  // Redirect unauthenticated users to /login, or already-onboarded users to /dashboard
  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      router.replace('/login');
      return;
    }
    if (user?.organizationId || user?.role === 'SuperAdmin') {
      router.replace('/dashboard');
      return;
    }

    let cancelled = false;
    async function loadStatus() {
      try {
        const res = await api.get<OnboardingStatusResponse>('/onboarding/status');
        if (cancelled) return;
        if (res.hasOrganization) {
          await refreshSession();
          router.replace('/dashboard');
          return;
        }
        setPendingInvitations(res.pendingInvitations ?? []);
        // If no invite code and no email-matched invites, default cleanly to Join or Create
        if (
          (res.pendingInvitations?.length ?? 0) === 0 &&
          !searchParams.get('invite') &&
          !(
            typeof window !== 'undefined' &&
            window.sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY)
          )
        ) {
          setTab('join');
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Unable to check your invitations right now.',
          );
        }
      } finally {
        if (!cancelled) setStatusLoading(false);
      }
    }

    loadStatus();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, isLoading, refreshSession, router, searchParams, user]);

  async function completeAndRedirect(destination = '/dashboard') {
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
    }
    await refreshSession();
    router.replace(destination);
  }

  async function handleAcceptEmailInvite(invitationId: string) {
    setError('');
    setIsSubmitting(true);
    try {
      await api.post('/onboarding/join', { invitationId });
      await completeAndRedirect();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to accept invitation');
      setIsSubmitting(false);
    }
  }

  async function handleJoinByCode(e: FormEvent) {
    e.preventDefault();
    setError('');
    setIsSubmitting(true);
    try {
      await api.post('/onboarding/join', { code: inviteCode.trim().toUpperCase() });
      await completeAndRedirect();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid or expired invite code');
      setIsSubmitting(false);
    }
  }

  async function handleCreateOrg(e: FormEvent) {
    e.preventDefault();
    setError('');
    setIsSubmitting(true);
    try {
      await api.post('/onboarding/create-org', {
        organizationName: organizationName.trim(),
        teamName: teamName.trim(),
        sport: sport.trim(),
        season: season.trim(),
        timezone,
      });
      await completeAndRedirect('/dashboard?welcome=1');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create organization');
      setIsSubmitting(false);
    }
  }

  if (isLoading || statusLoading || !isAuthenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <div className="text-gray-500">Preparing your SquadLogic workspace...</div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gray-50 px-4 py-10">
      <div className="w-full max-w-lg rounded-2xl bg-white p-8 shadow-lg border border-gray-100">
        <div className="flex items-start justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">
              Welcome{user?.name ? `, ${user.name}` : ''}!
            </h1>
            <p className="text-sm text-gray-500 mt-1">
              Signed in as <span className="font-medium text-gray-700">{user?.email}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => signOut().then(() => router.replace('/login'))}
            className="text-xs text-gray-500 hover:text-gray-800 underline shrink-0"
          >
            Sign out
          </button>
        </div>

        {error && (
          <div role="alert" className="mb-5 p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">
            {error}
          </div>
        )}

        {/* Email-matched pending invitations */}
        {pendingInvitations.length > 0 && (
          <div className="mb-6 rounded-xl bg-blue-50 border border-blue-200 p-4 space-y-3">
            <div className="text-sm font-semibold text-blue-900">
              You have {pendingInvitations.length === 1 ? 'a team invite' : `${pendingInvitations.length} team invites`} waiting!
            </div>
            {pendingInvitations.map((inv) => (
              <div
                key={inv.invitationId}
                className="flex items-center justify-between gap-3 rounded-lg bg-white p-3 border border-blue-100"
              >
                <div>
                  <div className="font-semibold text-gray-900 text-sm">
                    {inv.teamName ? `${inv.teamName} (${inv.organizationName})` : inv.organizationName}
                  </div>
                  <div className="text-xs text-gray-500">
                    Role: <span className="font-medium text-gray-700">{inv.role}</span>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => handleAcceptEmailInvite(inv.invitationId)}
                  className="rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 shrink-0"
                >
                  {isSubmitting ? 'Joining...' : 'Accept & Join'}
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Dual-path tabs: Join Existing Team vs Start New Organization */}
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-gray-100 p-1 mb-6" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'join'}
            onClick={() => {
              setError('');
              setTab('join');
            }}
            className={`rounded-md py-2 text-sm font-medium transition-colors ${
              tab === 'join'
                ? 'bg-white text-gray-900 shadow-xs'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            Join with Invite Code
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'create'}
            onClick={() => {
              setError('');
              setTab('create');
            }}
            className={`rounded-md py-2 text-sm font-medium transition-colors ${
              tab === 'create'
                ? 'bg-white text-gray-900 shadow-xs'
                : 'text-gray-600 hover:text-gray-900'
            }`}
          >
            Start a New Team
          </button>
        </div>

        {tab === 'join' ? (
          <form onSubmit={handleJoinByCode} className="space-y-4">
            <div className="auth-field">
              <label htmlFor="invite-code" className="block text-sm font-medium text-gray-700 mb-1">
                Team Invite Code
              </label>
              <span className="block text-xs text-gray-500 mb-1">
                Ask your Head Coach or Team Admin for your 8-character code (e.g. ABCD-2345).
              </span>
              <input
                id="invite-code"
                name="invite-code"
                type="text"
                required
                spellCheck={false}
                enterKeyHint="done"
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                placeholder="ABCD-2345"
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 font-mono uppercase tracking-wider"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting || inviteCode.trim().length < 4}
              className="w-full py-2.5 px-4 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 font-medium"
            >
              {isSubmitting ? 'Joining team...' : 'Join Team'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleCreateOrg} className="space-y-4">
            <div className="auth-field">
              <label htmlFor="org-name" className="block text-sm font-medium text-gray-700 mb-1">
                Organization / Club Name
              </label>
              <input
                id="org-name"
                name="org-name"
                type="text"
                required
                minLength={2}
                enterKeyHint="next"
                value={organizationName}
                onChange={(e) => setOrganizationName(e.target.value)}
                placeholder="Lehi MTB"
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              />
            </div>

            <div className="auth-field">
              <label htmlFor="team-name" className="block text-sm font-medium text-gray-700 mb-1">
                First Team Name
              </label>
              <input
                id="team-name"
                name="team-name"
                type="text"
                required
                minLength={2}
                enterKeyHint="next"
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                placeholder="Lehi High Pioneers"
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="sport" className="block text-sm font-medium text-gray-700 mb-1">
                  Sport
                </label>
                <input
                  id="sport"
                  name="sport"
                  type="text"
                  required
                  value={sport}
                  onChange={(e) => setSport(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
              </div>
              <div>
                <label htmlFor="season" className="block text-sm font-medium text-gray-700 mb-1">
                  Season
                </label>
                <input
                  id="season"
                  name="season"
                  type="text"
                  required
                  value={season}
                  onChange={(e) => setSeason(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                />
              </div>
            </div>

            <div>
              <label htmlFor="timezone" className="block text-sm font-medium text-gray-700 mb-1">
                Time Zone
              </label>
              <select
                id="timezone"
                name="timezone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-white"
              >
                <option value="America/Denver">Mountain Time (America/Denver)</option>
                <option value="America/Los_Angeles">Pacific Time (America/Los_Angeles)</option>
                <option value="America/Chicago">Central Time (America/Chicago)</option>
                <option value="America/New_York">Eastern Time (America/New_York)</option>
              </select>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-2.5 px-4 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 font-medium"
            >
              {isSubmitting ? 'Creating workspace...' : 'Create Organization & Team'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

export default function OnboardingPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-gray-50">
          <div className="text-gray-500">Loading...</div>
        </div>
      }
    >
      <OnboardingContent />
    </Suspense>
  );
}

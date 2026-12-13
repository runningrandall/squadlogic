'use client';

import {
  Suspense,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useOptionalNav } from '@/lib/nav-context';
import { PENDING_INVITE_STORAGE_KEY } from '@/components/google-auth-button';

interface ProvisionedTeamAssignment {
  teamId: string;
  teamName: string;
  role: string;
}

interface PendingInvitation {
  invitationId: string;
  organizationId: string;
  organizationName: string;
  teamId?: string;
  teamName?: string;
  orgRole?: string;
  teamAssignments?: ProvisionedTeamAssignment[];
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
  orgRole?: string;
  email: string;
  pendingInvitations: PendingInvitation[];
}

interface JoinOrgResult {
  organizationId: string;
  organizationName: string;
  orgRole?: string;
  teamId?: string;
  teamName?: string;
  role: string;
  teamAssignments?: ProvisionedTeamAssignment[];
}

function resolveAssignments(item: {
  teamAssignments?: ProvisionedTeamAssignment[];
  teamId?: string;
  teamName?: string;
  role?: string;
}): ProvisionedTeamAssignment[] {
  if (Array.isArray(item.teamAssignments) && item.teamAssignments.length > 0) {
    return item.teamAssignments;
  }
  if (item.teamId && item.role) {
    return [
      {
        teamId: item.teamId,
        teamName: item.teamName ?? item.teamId,
        role: item.role,
      },
    ];
  }
  return [];
}

function OnboardingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    user,
    isAuthenticated,
    isLoading,
    refreshSession,
    refreshMemberships,
    signOut,
  } = useAuth();
  const nav = useOptionalNav();

  const [tab, setTab] = useState<'join' | 'create'>('join');
  const [statusLoading, setStatusLoading] = useState(true);
  const [alreadyOnboarded, setAlreadyOnboarded] = useState(false);
  const [existingOrgName, setExistingOrgName] = useState<string | undefined>(
    undefined,
  );
  const [pendingInvitations, setPendingInvitations] = useState<
    PendingInvitation[]
  >([]);
  const [acceptedResult, setAcceptedResult] = useState<JoinOrgResult | null>(
    null,
  );
  const acceptedRef = useRef(false);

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

  const queryInvite = searchParams.get('invite');

  // Pre-fill invite code from URL or sessionStorage
  useEffect(() => {
    const storedInvite =
      typeof window !== 'undefined'
        ? window.sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY)
        : null;
    const code = queryInvite || storedInvite;
    if (code) {
      setInviteCode(code.trim().toUpperCase());
      setTab('join');
    }
  }, [queryInvite]);

  // Check onboarding status; keep already-onboarded users on page when ?invite or pending invites exist
  useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      const loginDest = queryInvite
        ? `/login?invite=${encodeURIComponent(queryInvite)}`
        : '/login';
      router.replace(loginDest);
      return;
    }

    // Do not redirect away after an invitation has just been accepted
    if (acceptedRef.current) {
      return;
    }

    const storedInvite =
      typeof window !== 'undefined'
        ? window.sessionStorage.getItem(PENDING_INVITE_STORAGE_KEY)
        : null;
    const hasInviteCodeParam = Boolean(queryInvite || storedInvite);

    let cancelled = false;
    async function loadStatus() {
      try {
        const res = await api.get<OnboardingStatusResponse>(
          '/onboarding/status',
        );
        if (cancelled || acceptedRef.current) return;

        const invites = res.pendingInvitations ?? [];
        setPendingInvitations(invites);

        if (res.hasOrganization || user?.role === 'SuperAdmin') {
          if (!hasInviteCodeParam && invites.length === 0) {
            await refreshSession?.().catch(() => undefined);
            if (!cancelled && !acceptedRef.current) {
              router.replace('/dashboard');
            }
            return;
          }
          setAlreadyOnboarded(true);
          setExistingOrgName(res.organizationName);
          setTab('join');
        } else if (invites.length === 0 && !hasInviteCodeParam) {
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

    void loadStatus();
    return () => {
      cancelled = true;
    };
  }, [
    isAuthenticated,
    isLoading,
    queryInvite,
    refreshSession,
    router,
    user?.role,
  ]);

  async function finalizeJoin(result: JoinOrgResult) {
    acceptedRef.current = true;
    if (typeof window !== 'undefined') {
      window.sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
    }
    setAcceptedResult(result);
    setPendingInvitations((prev) =>
      prev.filter((inv) => inv.organizationId !== result.organizationId),
    );

    await Promise.allSettled([
      refreshSession ? refreshSession() : Promise.resolve(),
      refreshMemberships ? refreshMemberships() : Promise.resolve(),
      nav?.refreshTeams ? nav.refreshTeams() : Promise.resolve(),
    ]);
  }

  async function handleAcceptEmailInvite(invitationId: string) {
    setError('');
    setIsSubmitting(true);
    try {
      const result = await api.post<JoinOrgResult>('/onboarding/join', {
        invitationId,
      });
      await finalizeJoin(result);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to accept invitation',
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleJoinByCode(e: FormEvent) {
    e.preventDefault();
    setError('');
    setIsSubmitting(true);
    try {
      const result = await api.post<JoinOrgResult>('/onboarding/join', {
        code: inviteCode.trim().toUpperCase(),
      });
      await finalizeJoin(result);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Invalid or expired invite code',
      );
    } finally {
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
      if (typeof window !== 'undefined') {
        window.sessionStorage.removeItem(PENDING_INVITE_STORAGE_KEY);
      }
      await Promise.allSettled([
        refreshSession ? refreshSession() : Promise.resolve(),
        refreshMemberships ? refreshMemberships() : Promise.resolve(),
        nav?.refreshTeams ? nav.refreshTeams() : Promise.resolve(),
      ]);
      router.replace('/dashboard?welcome=1');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to create organization',
      );
      setIsSubmitting(false);
    }
  }

  if (isLoading || (statusLoading && !acceptedResult) || !isAuthenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gray-50">
        <div className="text-gray-500">
          Preparing your SquadLogic workspace...
        </div>
      </div>
    );
  }

  // Provisioned multi-team confirmation view (FR-020-AC-8)
  if (acceptedResult) {
    const provisionedTeams = resolveAssignments(acceptedResult);

    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-gray-50 px-4 py-10">
        <div className="w-full max-w-lg rounded-2xl bg-white p-8 shadow-lg border border-gray-100">
          <div className="mb-6">
            <span className="inline-flex items-center rounded-full bg-emerald-100 text-emerald-800 px-3 py-1 text-xs font-semibold mb-3">
              Invitation Accepted
            </span>
            <h1 className="text-2xl font-bold text-gray-900">
              Welcome to {acceptedResult.organizationName}
            </h1>
            <p className="text-sm text-gray-600 mt-1">
              Your staff access has been provisioned. Choose a team below or
              open your dashboard.
            </p>
          </div>

          {acceptedResult.orgRole && (
            <div className="mb-5 rounded-xl bg-purple-50 border border-purple-200 p-4 flex items-center justify-between">
              <span className="text-sm font-medium text-purple-900">
                Organization Access
              </span>
              <span className="inline-flex items-center rounded-full bg-purple-100 text-purple-800 px-2.5 py-0.5 text-xs font-semibold">
                {acceptedResult.orgRole}
              </span>
            </div>
          )}

          {provisionedTeams.length > 0 && (
            <div className="mb-6 space-y-2.5">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                Provisioned Teams ({provisionedTeams.length})
              </h2>
              <ul className="space-y-2">
                {provisionedTeams.map((assignment) => (
                  <li key={assignment.teamId}>
                    <Link
                      href={`/teams/${assignment.teamId}`}
                      className="flex items-center justify-between gap-3 rounded-xl border border-gray-200 p-3.5 hover:border-blue-300 hover:bg-blue-50/40 transition-colors"
                    >
                      <div>
                        <div className="font-semibold text-gray-900 text-sm">
                          {assignment.teamName}
                        </div>
                        <div className="text-xs text-blue-600 mt-0.5">
                          Open team workspace &rarr;
                        </div>
                      </div>
                      <span className="inline-flex items-center rounded-full bg-blue-50 border border-blue-200 text-blue-800 px-2.5 py-0.5 text-xs font-semibold shrink-0">
                        {assignment.role}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3">
            <Link
              href="/dashboard"
              className="flex-1 text-center rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 transition-colors"
            >
              Go to Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gray-50 px-4 py-10">
      <div className="w-full max-w-lg rounded-2xl bg-white p-8 shadow-lg border border-gray-100">
        <div className="flex items-start justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-gray-900">
              {alreadyOnboarded
                ? 'Accept Team Invitation'
                : `Welcome${user?.name ? `, ${user.name}` : ''}!`}
            </h1>
            <p className="text-sm text-gray-500 mt-1">
              Signed in as{' '}
              <span className="font-medium text-gray-700">{user?.email}</span>
              {alreadyOnboarded && existingOrgName
                ? ` · ${existingOrgName}`
                : ''}
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {alreadyOnboarded && (
              <Link
                href="/dashboard"
                className="text-xs text-blue-600 hover:underline font-medium"
              >
                Dashboard
              </Link>
            )}
            <button
              type="button"
              onClick={() => signOut().then(() => router.replace('/login'))}
              className="text-xs text-gray-500 hover:text-gray-800 underline"
            >
              Sign out
            </button>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-5 p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm"
          >
            {error}
          </div>
        )}

        {/* Email-matched pending invitations */}
        {pendingInvitations.length > 0 && (
          <div className="mb-6 rounded-xl bg-blue-50 border border-blue-200 p-4 space-y-3">
            <div className="text-sm font-semibold text-blue-900">
              You have{' '}
              {pendingInvitations.length === 1
                ? 'a team invite'
                : `${pendingInvitations.length} team invites`}{' '}
              waiting!
            </div>
            {pendingInvitations.map((inv) => {
              const assignments = resolveAssignments(inv);
              return (
                <div
                  key={inv.invitationId}
                  className="flex items-center justify-between gap-3 rounded-lg bg-white p-3 border border-blue-100"
                >
                  <div className="space-y-1">
                    <div className="font-semibold text-gray-900 text-sm">
                      {inv.organizationName}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {inv.orgRole && (
                        <span className="inline-flex items-center rounded-full bg-purple-50 text-purple-800 px-2 py-0.5 text-xs font-medium">
                          Org · {inv.orgRole}
                        </span>
                      )}
                      {assignments.map((assignment) => (
                        <span
                          key={`${inv.invitationId}-${assignment.teamId}`}
                          className="inline-flex items-center rounded-full bg-blue-50 text-blue-800 px-2 py-0.5 text-xs font-medium"
                        >
                          {assignment.teamName} · {assignment.role}
                        </span>
                      ))}
                      {!inv.orgRole && assignments.length === 0 && (
                        <span className="text-xs text-gray-500">
                          Role:{' '}
                          <span className="font-medium text-gray-700">
                            {inv.role}
                          </span>
                        </span>
                      )}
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
              );
            })}
          </div>
        )}

        {/* Dual-path tabs for new users; join-only for already-onboarded same-org users */}
        {!alreadyOnboarded && (
          <div
            className="grid grid-cols-2 gap-1 rounded-lg bg-gray-100 p-1 mb-6"
            role="tablist"
          >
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
        )}

        {tab === 'join' || alreadyOnboarded ? (
          <form onSubmit={handleJoinByCode} className="space-y-4">
            <div className="auth-field">
              <label
                htmlFor="invite-code"
                className="block text-sm font-medium text-gray-700 mb-1"
              >
                Team Invite Code
              </label>
              <span className="block text-xs text-gray-500 mb-1">
                Ask your Head Coach or Team Admin for your 8-character code
                (e.g. ABCD-2345).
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
              <label
                htmlFor="org-name"
                className="block text-sm font-medium text-gray-700 mb-1"
              >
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
              <label
                htmlFor="team-name"
                className="block text-sm font-medium text-gray-700 mb-1"
              >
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
                <label
                  htmlFor="sport"
                  className="block text-sm font-medium text-gray-700 mb-1"
                >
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
                <label
                  htmlFor="season"
                  className="block text-sm font-medium text-gray-700 mb-1"
                >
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
              <label
                htmlFor="timezone"
                className="block text-sm font-medium text-gray-700 mb-1"
              >
                Time Zone
              </label>
              <select
                id="timezone"
                name="timezone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 bg-white"
              >
                <option value="America/Denver">
                  Mountain Time (America/Denver)
                </option>
                <option value="America/Los_Angeles">
                  Pacific Time (America/Los_Angeles)
                </option>
                <option value="America/Chicago">
                  Central Time (America/Chicago)
                </option>
                <option value="America/New_York">
                  Eastern Time (America/New_York)
                </option>
              </select>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-2.5 px-4 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 font-medium"
            >
              {isSubmitting
                ? 'Creating workspace...'
                : 'Create Organization & Team'}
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

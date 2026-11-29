'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';

interface ConnectInfo {
  organizationId: string;
  teamId: string;
  athleteId: string;
  athleteFirstName: string;
  ageEligible: boolean;
  minimumAge: number;
  stravaClientId: string;
  alreadyConnected: boolean;
}

const STORAGE_KEY = 'squadlogic_strava_connect_ctx';

function StravaConnectContent() {
  const searchParams = useSearchParams();
  const apiBase = process.env.NEXT_PUBLIC_API_URL ?? '';

  const [info, setInfo] = useState<ConnectInfo | null>(null);
  const [guardianName, setGuardianName] = useState('');
  const [guardianConfirmed, setGuardianConfirmed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [completedCount, setCompletedCount] = useState<number | null>(null);

  useEffect(() => {
    const code = searchParams.get('code');
    const oauthError = searchParams.get('error');
    const urlOrgId = searchParams.get('orgId');
    const urlToken = searchParams.get('token');

    if (oauthError) {
      setError('Strava authorization was cancelled or denied.');
      setLoading(false);
      return;
    }

    // Returning from Strava OAuth callback with ?code=...
    if (code) {
      const savedRaw = typeof window !== 'undefined' ? sessionStorage.getItem(STORAGE_KEY) : null;
      if (!savedRaw) {
        setError('Missing consent session. Please re-open your coach invite link.');
        setLoading(false);
        return;
      }
      const saved = JSON.parse(savedRaw) as {
        organizationId: string;
        token: string;
        guardianName: string;
      };

      setSubmitting(true);
      fetch(`${apiBase}/public/strava/connect-complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          organizationId: saved.organizationId,
          token: saved.token,
          code,
          guardianName: saved.guardianName,
          guardianConfirmed: true,
        }),
      })
        .then(async (res) => {
          const body = await res.json();
          if (!res.ok) {
            throw new Error(body?.message ?? 'Failed to complete Strava connection');
          }
          sessionStorage.removeItem(STORAGE_KEY);
          setCompletedCount(body.activitiesSynced ?? 0);
        })
        .catch((err) => {
          setError(err instanceof Error ? err.message : 'Failed to connect Strava');
        })
        .finally(() => {
          setSubmitting(false);
          setLoading(false);
        });
      return;
    }

    // Initial invite link load
    if (!urlOrgId || !urlToken) {
      setError('This Strava invite link is incomplete. Ask your coach for a fresh link.');
      setLoading(false);
      return;
    }

    fetch(
      `${apiBase}/public/strava/connect-info?orgId=${encodeURIComponent(urlOrgId)}&token=${encodeURIComponent(urlToken)}`,
    )
      .then(async (res) => {
        const body = await res.json();
        if (!res.ok) {
          throw new Error(body?.message ?? 'Invalid or expired connect link');
        }
        setInfo(body as ConnectInfo);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Could not load Strava invite');
      })
      .finally(() => setLoading(false));
  }, [searchParams, apiBase]);

  function handleContinueToStrava(e: React.FormEvent) {
    e.preventDefault();
    if (!info || !guardianConfirmed || guardianName.trim().length < 2) return;

    const token = searchParams.get('token') ?? '';
    sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        organizationId: info.organizationId,
        token,
        guardianName: guardianName.trim(),
      }),
    );

    const redirectUri = `${window.location.origin}/connect/strava`;
    const authUrl = new URL('https://www.strava.com/oauth/authorize');
    authUrl.searchParams.set('client_id', info.stravaClientId);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('approval_prompt', 'auto');
    authUrl.searchParams.set('scope', 'read,activity:read');
    window.location.href = authUrl.toString();
  }

  return (
    <main className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-sm border border-gray-200 p-8 space-y-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-orange-600">
            SquadLogic · Optional Strava Sync
          </p>
          <h1 className="text-2xl font-bold text-gray-900 mt-1">
            Connect Rider Strava Account
          </h1>
        </div>

        {loading || submitting ? (
          <p className="text-sm text-gray-500">
            {submitting ? 'Completing Strava authorization and syncing recent totals...' : 'Verifying invite link...'}
          </p>
        ) : completedCount !== null ? (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-5 space-y-2">
            <h2 className="text-lg font-semibold text-emerald-900">Strava Connected!</h2>
            <p className="text-sm text-emerald-800">
              Your rider&apos;s account is now linked and {completedCount} recent activity total(s)
              were synced. No GPS maps or locations were stored. You can close this page.
            </p>
          </div>
        ) : error ? (
          <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-700">
            {error}
          </div>
        ) : info ? (
          <form onSubmit={handleContinueToStrava} className="space-y-5">
            <div className="rounded-xl bg-blue-50 border border-blue-200 p-4 text-sm text-blue-900 space-y-1">
              <div className="font-semibold">Privacy by Design</div>
              <p className="text-xs leading-relaxed">
                SquadLogic only stores aggregate ride totals for{' '}
                <strong>{info.athleteFirstName}</strong> (date, distance, climbing, and moving
                time). <strong>GPS routes, maps, and start/end locations are never stored.</strong>{' '}
                Coaches can disconnect and purge synced totals anytime.
              </p>
            </div>

            {!info.ageEligible ? (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-sm text-amber-900">
                Strava requires riders to be at least {info.minimumAge} years old. This rider is
                currently under the minimum age requirement.
              </div>
            ) : (
              <>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">
                    Parent / Guardian Full Name
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={guardianName}
                    onChange={(e) => setGuardianName(e.target.value)}
                    placeholder="Jane Doe"
                    className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm"
                  />
                </div>

                <label className="flex items-start gap-2.5 text-sm text-gray-700">
                  <input
                    type="checkbox"
                    required
                    checked={guardianConfirmed}
                    onChange={(e) => setGuardianConfirmed(e.target.checked)}
                    className="mt-1 rounded border-gray-300"
                  />
                  <span>
                    I confirm I am the parent or legal guardian of{' '}
                    <strong>{info.athleteFirstName}</strong> (age {info.minimumAge}+), and I
                    consent to sharing aggregate Strava ride totals (no GPS maps) with their team
                    coaches.
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={!guardianConfirmed || guardianName.trim().length < 2}
                  className="w-full rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50"
                >
                  Continue to Strava Authorization
                </button>
              </>
            )}
          </form>
        ) : null}
      </div>
    </main>
  );
}

export default function PublicStravaConnectPage() {
  return (
    <Suspense
      fallback={
        <main className="min-h-screen bg-gray-50 flex items-center justify-center p-6">
          <p className="text-sm text-gray-500">Loading Strava connect page...</p>
        </main>
      }
    >
      <StravaConnectContent />
    </Suspense>
  );
}

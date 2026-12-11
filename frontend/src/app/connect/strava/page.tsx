'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  getContrastTextColor,
  sanitizeHexColor,
  sanitizeHttpUrl,
  type PublicTeamBrandSummary,
} from '@/lib/brand-theme';

interface ConnectInfo {
  organizationId: string;
  teamId: string;
  athleteId: string;
  athleteFirstName: string;
  ageEligible: boolean;
  minimumAge: number;
  stravaClientId: string;
  alreadyConnected: boolean;
  teamBranding?: PublicTeamBrandSummary | null;
}

interface StoredConsentContext {
  organizationId: string;
  token: string;
  guardianName: string;
  athleteFirstName?: string;
  savedAt: number;
}

const STORAGE_KEY = 'squadlogic_strava_connect_ctx';
const CONSENT_STORAGE_TTL_MS = 30 * 60 * 1000;

function readConsentContext(): StoredConsentContext | null {
  if (typeof window === 'undefined') return null;
  for (const store of [window.sessionStorage, window.localStorage]) {
    try {
      const raw = store.getItem(STORAGE_KEY);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as Partial<StoredConsentContext>;
      if (
        typeof parsed.organizationId === 'string' &&
        typeof parsed.token === 'string' &&
        typeof parsed.guardianName === 'string' &&
        typeof parsed.savedAt === 'number' &&
        Date.now() - parsed.savedAt <= CONSENT_STORAGE_TTL_MS
      ) {
        return parsed as StoredConsentContext;
      }
    } catch {
      // Ignore malformed or restricted storage
    }
  }
  return null;
}

function writeConsentContext(ctx: StoredConsentContext): void {
  if (typeof window === 'undefined') return;
  const serialized = JSON.stringify(ctx);
  for (const store of [window.sessionStorage, window.localStorage]) {
    try {
      store.setItem(STORAGE_KEY, serialized);
    } catch {
      // Ignore quota / private browsing errors
    }
  }
}

function clearConsentContext(): void {
  if (typeof window === 'undefined') return;
  for (const store of [window.sessionStorage, window.localStorage]) {
    try {
      store.removeItem(STORAGE_KEY);
    } catch {
      // Ignore restricted storage errors
    }
  }
}

async function parseJsonSafe(res: Response): Promise<Record<string, unknown> | null> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function StravaConnectContent() {
  const searchParams = useSearchParams();
  const apiBase = process.env.NEXT_PUBLIC_API_URL ?? '';

  const [info, setInfo] = useState<ConnectInfo | null>(null);
  const [guardianName, setGuardianName] = useState('');
  const [guardianConfirmed, setGuardianConfirmed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [redirecting, setRedirecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [completed, setCompleted] = useState<{
    activitiesSynced: number;
    athleteFirstName?: string;
  } | null>(null);

  useEffect(() => {
    const code = searchParams.get('code');
    const oauthError = searchParams.get('error');
    const urlOrgId = searchParams.get('orgId');
    const urlToken = searchParams.get('token');

    if (oauthError) {
      clearConsentContext();
      setError(
        'Strava authorization was cancelled or denied. You can re-open your coach invite link anytime if you change your mind.',
      );
      setLoading(false);
      return;
    }

    // Returning from Strava OAuth callback with ?code=...
    if (code) {
      const saved = readConsentContext();
      if (!saved) {
        clearConsentContext();
        setError(
          'Your consent session expired or opened in a different browser tab. Please re-open your coach invite link in the same browser and try again.',
        );
        setLoading(false);
        return;
      }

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
          const body = await parseJsonSafe(res);
          if (!res.ok) {
            const msg =
              typeof body?.message === 'string'
                ? body.message
                : 'Failed to complete Strava connection. Please re-open your coach invite link.';
            throw new Error(msg);
          }
          clearConsentContext();
          setCompleted({
            activitiesSynced:
              typeof body?.activitiesSynced === 'number' ? body.activitiesSynced : 0,
            athleteFirstName: saved.athleteFirstName,
          });
        })
        .catch((err) => {
          setError(
            err instanceof Error
              ? err.message
              : 'Network error while connecting Strava. Please try again.',
          );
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
        const body = await parseJsonSafe(res);
        if (!res.ok || !body) {
          const msg =
            typeof body?.message === 'string'
              ? body.message
              : 'This invite link is invalid or has expired (links expire after 7 days). Ask your coach for a fresh link.';
          throw new Error(msg);
        }
        setInfo(body as unknown as ConnectInfo);
      })
      .catch((err) => {
        setError(
          err instanceof Error
            ? err.message
            : 'Could not load Strava invite. Check your connection and try again.',
        );
      })
      .finally(() => setLoading(false));
  }, [searchParams, apiBase]);

  function handleContinueToStrava(e: React.FormEvent) {
    e.preventDefault();
    if (!info) return;

    if (!info.stravaClientId) {
      setFormError(
        'Your team has not finished configuring Strava API credentials yet. Please let your coach know.',
      );
      return;
    }

    const trimmedName = guardianName.trim();
    if (trimmedName.length < 2) {
      setFormError('Please enter the parent or legal guardian full name (at least 2 characters).');
      return;
    }

    if (!guardianConfirmed) {
      setFormError('Please check the consent box to confirm parent or legal guardian approval.');
      return;
    }

    setFormError(null);
    setRedirecting(true);

    const token = searchParams.get('token') ?? '';
    writeConsentContext({
      organizationId: info.organizationId,
      token,
      guardianName: trimmedName,
      athleteFirstName: info.athleteFirstName,
      savedAt: Date.now(),
    });

    const redirectUri = `${window.location.origin}/connect/strava`;
    const authUrl = new URL('https://www.strava.com/oauth/authorize');
    authUrl.searchParams.set('client_id', info.stravaClientId);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('approval_prompt', 'auto');
    authUrl.searchParams.set('scope', 'read,activity:read');
    window.location.href = authUrl.toString();
  }

  const teamBrand = info?.teamBranding ?? null;
  const brandPrimary = teamBrand
    ? sanitizeHexColor(teamBrand.primaryColor, '#ea580c')
    : null;
  const brandLogoUrl = sanitizeHttpUrl(teamBrand?.logoUrl);

  return (
    <main className="min-h-screen bg-gray-50 flex items-center justify-center p-4 sm:p-6">
      <div
        className="w-full max-w-lg rounded-2xl bg-white shadow-sm border border-gray-200 overflow-hidden"
        style={brandPrimary ? { accentColor: brandPrimary } : undefined}
      >
        {brandPrimary && (
          <div className="h-2 w-full" style={{ backgroundColor: brandPrimary }} />
        )}
        <div className="p-5 sm:p-8 space-y-6">
          <div className="flex items-center gap-3.5">
            {brandLogoUrl && (
              <img
                src={brandLogoUrl}
                alt={`${teamBrand?.teamDisplayName ?? 'Team'} logo`}
                className="h-12 w-12 rounded-xl object-contain border border-gray-200 bg-gray-50 p-1 shrink-0"
              />
            )}
            <div className="min-w-0">
              <p
                className="text-xs font-semibold uppercase tracking-wide text-orange-600"
                style={brandPrimary ? { color: brandPrimary } : undefined}
              >
                {teamBrand ? `${teamBrand.teamDisplayName} · Optional Strava Sync` : 'SquadLogic · Optional Strava Sync'}
              </p>
              <h1 className="text-xl sm:text-2xl font-bold text-gray-900 mt-1">
                Connect Rider Strava Account
              </h1>
            </div>
          </div>

        {loading || submitting ? (
          <p role="status" className="text-sm text-gray-600">
            {submitting
              ? 'Completing Strava authorization and syncing recent totals...'
              : 'Verifying invite link...'}
          </p>
        ) : completed !== null ? (
          <div
            role="status"
            className="rounded-xl bg-emerald-50 border border-emerald-200 p-5 space-y-2"
          >
            <h2 className="text-lg font-semibold text-emerald-900">Strava Connected!</h2>
            <p className="text-sm text-emerald-800 leading-relaxed">
              {completed.athleteFirstName ? (
                <>
                  <strong>{completed.athleteFirstName}&apos;s</strong> Strava account is now linked
                </>
              ) : (
                <>Your rider&apos;s Strava account is now linked</>
              )}{' '}
              and <strong>{completed.activitiesSynced}</strong> recent activity total(s) were
              synced.
            </p>
            <p className="text-xs text-emerald-800 leading-relaxed">
              <strong>Zero GPS stored:</strong> Only aggregate ride totals (date, distance,
              climbing, moving time) were saved. No maps, routes, or home locations are ever stored.
              You can safely close this page.
            </p>
          </div>
        ) : error ? (
          <div
            role="alert"
            className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-800 space-y-2"
          >
            <div className="font-semibold">Unable to Connect Strava</div>
            <p className="leading-relaxed">{error}</p>
          </div>
        ) : info ? (
          <form onSubmit={handleContinueToStrava} className="space-y-5" noValidate>
            <div className="rounded-xl bg-blue-50 border border-blue-200 p-4 text-sm text-blue-900 space-y-1">
              <div className="font-semibold">Privacy by Design</div>
              <p className="text-xs leading-relaxed">
                SquadLogic only stores aggregate ride totals for{' '}
                <strong>{info.athleteFirstName}</strong> (date, distance, climbing, and moving
                time). <strong>GPS routes, maps, and start/end locations are never stored.</strong>{' '}
                Coaches can disconnect and purge synced totals anytime.
              </p>
            </div>

            {info.alreadyConnected && (
              <div
                role="status"
                className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 text-xs text-emerald-900"
              >
                <strong>Already connected:</strong> {info.athleteFirstName}&apos;s Strava account is
                already linked. Completing this form will refresh the authorization.
              </div>
            )}

            {formError && (
              <div
                role="alert"
                className="rounded-xl bg-red-50 border border-red-200 p-3.5 text-sm text-red-700"
              >
                {formError}
              </div>
            )}

            {!info.ageEligible ? (
              <div
                role="alert"
                className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-sm text-amber-900"
              >
                Strava requires riders to be at least {info.minimumAge} years old.{' '}
                {info.athleteFirstName} is currently under the minimum age requirement, so Strava
                sync is disabled for this rider.
              </div>
            ) : (
              <>
                <div>
                  <label
                    htmlFor="guardian-name"
                    className="block text-sm font-medium text-gray-800 mb-1.5"
                  >
                    Parent / Guardian Full Name <span aria-hidden="true">*</span>
                  </label>
                  <input
                    id="guardian-name"
                    name="guardianName"
                    type="text"
                    required
                    minLength={2}
                    autoComplete="name"
                    enterKeyHint="done"
                    value={guardianName}
                    onChange={(e) => {
                      setGuardianName(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder="Jane Doe"
                    className="min-h-[48px] w-full rounded-lg border border-gray-400 px-3 py-2.5 text-base sm:text-sm text-gray-900 focus:border-orange-600 focus:outline-none focus:ring-2 focus:ring-orange-200"
                  />
                </div>

                <label
                  htmlFor="guardian-confirmed"
                  className="flex items-start gap-3 rounded-xl border border-gray-200 p-3.5 text-sm text-gray-800 cursor-pointer min-h-[48px]"
                >
                  <input
                    id="guardian-confirmed"
                    name="guardianConfirmed"
                    type="checkbox"
                    required
                    checked={guardianConfirmed}
                    onChange={(e) => {
                      setGuardianConfirmed(e.target.checked);
                      if (formError) setFormError(null);
                    }}
                    className="mt-0.5 h-5 w-5 shrink-0 rounded border-gray-400 accent-orange-600"
                  />
                  <span className="leading-relaxed">
                    I confirm I am the parent or legal guardian of{' '}
                    <strong>{info.athleteFirstName}</strong> (age {info.minimumAge}+), and I
                    consent to sharing aggregate Strava ride totals (no GPS maps) with their team
                    coaches.
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={redirecting}
                  className="min-h-[48px] w-full rounded-lg bg-orange-600 px-4 py-3 text-base sm:text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
                  style={
                    brandPrimary
                      ? {
                          backgroundColor: brandPrimary,
                          color: getContrastTextColor(brandPrimary),
                        }
                      : undefined
                  }
                >
                  {redirecting ? 'Opening Strava...' : 'Continue to Strava Authorization'}
                </button>
              </>
            )}
          </form>
        ) : null}
        </div>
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

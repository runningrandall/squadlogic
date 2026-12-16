'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { useNav, type Team } from '@/lib/nav-context';
import { readLastSelectedTeamId } from '@/lib/team-selection-storage';

export interface TeamRouteRedirectorProps {
  targetSection: string;
  title?: string;
  description?: string;
}

export function normalizeTargetSection(targetSection: string): string {
  const trimmed = targetSection.trim().replace(/^\/+|\/+$/g, '');
  if (trimmed === 'race-day/branding') {
    return 'branding';
  }
  return trimmed;
}

export function buildTeamSectionPath(
  teamId: string,
  targetSection: string,
): string {
  const normalized = normalizeTargetSection(targetSection);
  return normalized ? `/teams/${teamId}/${normalized}` : `/teams/${teamId}`;
}

export function TeamRouteRedirector({
  targetSection,
  title = 'Select a Team',
  description = 'Choose which team workspace you want to open.',
}: TeamRouteRedirectorProps) {
  const router = useRouter();
  const auth = useAuth();
  const nav = useNav();

  const {
    user,
    isLoading: authLoading,
    organizationId,
    hasOrganization,
    onboardingStatusLoaded,
    membershipLoading,
  } = auth;

  const {
    teams,
    selectedTeam,
    lastSelectedTeamId,
    selectTeam,
    isLoadingTeams,
    teamsLoaded,
    teamsLoadError,
  } = nav;

  const effectiveOrgId = organizationId ?? user?.organizationId ?? null;
  const userHasOrg = onboardingStatusLoaded
    ? hasOrganization && Boolean(effectiveOrgId)
    : Boolean(effectiveOrgId);

  const isOffline =
    (typeof navigator !== 'undefined' && navigator.onLine === false) ||
    teamsLoadError;

  const cachedOfflineTeamId =
    lastSelectedTeamId ?? readLastSelectedTeamId(user?.userId, effectiveOrgId);

  const validSelectedTeam =
    selectedTeam && teams.some((t) => t.teamId === selectedTeam.teamId)
      ? selectedTeam
      : null;

  const lastRedirectTargetRef = useRef<string | null>(null);

  // Offline launch shortcut (FR-017-AC-8): redirect immediately to cached team
  // without requiring an online GET /teams call.
  const offlineRedirectPath =
    isOffline && cachedOfflineTeamId
      ? buildTeamSectionPath(cachedOfflineTeamId, targetSection)
      : null;

  // Online redirect paths (FR-016-AC-4, FR-016-AC-5)
  const readyForOnlineDecision =
    !isOffline && !authLoading && !membershipLoading;

  const shouldRedirectToOnboarding =
    readyForOnlineDecision && Boolean(user) && !userHasOrg;

  const readyForTeamDecision =
    readyForOnlineDecision &&
    userHasOrg &&
    !isLoadingTeams &&
    teamsLoaded;

  const autoSelectedTeam: Team | null = readyForTeamDecision
    ? validSelectedTeam ?? (teams.length === 1 ? teams[0] : null)
    : null;

  const onlineRedirectPath = shouldRedirectToOnboarding
    ? '/onboarding'
    : autoSelectedTeam
      ? buildTeamSectionPath(autoSelectedTeam.teamId, targetSection)
      : null;

  const redirectPath = offlineRedirectPath ?? onlineRedirectPath;

  useEffect(() => {
    if (!redirectPath) return;
    if (lastRedirectTargetRef.current === redirectPath) return;

    if (!offlineRedirectPath && autoSelectedTeam && !validSelectedTeam) {
      selectTeam(autoSelectedTeam);
    }

    lastRedirectTargetRef.current = redirectPath;
    router.replace(redirectPath);
  }, [
    autoSelectedTeam,
    offlineRedirectPath,
    redirectPath,
    router,
    selectTeam,
    validSelectedTeam,
  ]);

  const handleChooseTeam = (team: Team) => {
    selectTeam(team);
    const destination = buildTeamSectionPath(team.teamId, targetSection);
    lastRedirectTargetRef.current = destination;
    router.replace(destination);
  };

  if (redirectPath || (!isOffline && !readyForTeamDecision)) {
    return (
      <div
        role="status"
        className="flex min-h-[40vh] items-center justify-center p-6 text-sm text-sl-ink-muted"
      >
        Loading team workspace...
      </div>
    );
  }

  if (isOffline && !cachedOfflineTeamId) {
    return (
      <div className="mx-auto max-w-lg rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 p-6 shadow-sm">
        <h1 className="text-lg font-semibold text-amber-900 dark:text-amber-200">
          Offline — No Cached Team Selected
        </h1>
        <p className="mt-2 text-sm text-amber-900 dark:text-amber-200">
          You are currently offline and no previously selected team is saved on
          this device. Reconnect to choose a team workspace.
        </p>
        <div className="mt-4">
          <Link
            href="/teams"
            className="inline-flex items-center rounded-lg bg-sl-pine px-4 py-2 text-sm font-medium text-sl-on-pine hover:bg-sl-pine-hover"
          >
            Go to Teams
          </Link>
        </div>
      </div>
    );
  }

  if (teams.length === 0) {
    return (
      <div className="mx-auto max-w-lg rounded-xl border border-sl-border bg-sl-surface p-6 shadow-sm">
        <h1 className="text-lg font-semibold text-sl-ink">
          No Teams Available
        </h1>
        <p className="mt-2 text-sm text-sl-ink-muted">
          You do not currently have access to any teams in this organization.
          Create a team or ask an administrator to assign you to one.
        </p>
        <div className="mt-4">
          <Link
            href="/teams"
            className="inline-flex items-center rounded-lg bg-sl-pine px-4 py-2 text-sm font-medium text-sl-on-pine hover:bg-sl-pine-hover"
          >
            Go to Teams
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl rounded-xl border border-sl-border bg-sl-surface p-6 shadow-sm">
      <h1 className="text-xl font-semibold text-sl-ink">{title}</h1>
      <p className="mt-1 text-sm text-sl-ink-muted">{description}</p>
      <ul className="mt-5 space-y-2.5" aria-label="Authorized teams">
        {teams.map((team) => (
          <li key={team.teamId}>
            <button
              type="button"
              onClick={() => handleChooseTeam(team)}
              className="flex w-full items-center justify-between rounded-lg border border-sl-border bg-sl-surface-subtle px-4 py-3 text-left transition hover:border-sl-border-strong hover:bg-sl-surface"
            >
              <div>
                <div className="text-sm font-semibold text-sl-ink">
                  {team.name}
                </div>
                {team.sport && (
                  <div className="text-xs text-sl-ink-muted">{team.sport}</div>
                )}
              </div>
              <span className="text-xs font-medium text-sl-pine">
                Open &rarr;
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

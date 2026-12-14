export interface NavLinkItem {
  label: string;
  href: string;
  exact?: boolean;
}

export const ORGANIZATION_NAV_ITEMS: readonly NavLinkItem[] = [
  { label: 'Dashboard', href: '/dashboard', exact: true },
  { label: 'Teams', href: '/teams', exact: true },
  { label: 'All Athletes', href: '/athletes', exact: false },
  { label: 'All Coaches & Invites', href: '/coaches', exact: false },
];

const TEAM_SECTION_SLUGS = new Set([
  'roster',
  'coaches',
  'schedule',
  'practice-plans',
  'trailhead',
  'strava',
  'chat',
  'communications',
  'race-day',
  'groups',
  'ride-groups',
  'time-trials',
  'skills',
  'challenges',
  'petitions',
  'rulesets',
  'branding',
]);

const RACE_DAY_SUBSECTIONS = new Set(['lap-tapper', 'results']);

export function buildTeamWorkspaceNavItems(teamId: string): NavLinkItem[] {
  return [
    { label: 'Overview', href: `/teams/${teamId}`, exact: true },
    { label: 'Roster', href: `/teams/${teamId}/roster`, exact: true },
    { label: 'Coaches', href: `/teams/${teamId}/coaches`, exact: true },
    { label: 'Schedule & Plans', href: `/teams/${teamId}/schedule`, exact: true },
    { label: 'Practice Plans', href: `/teams/${teamId}/practice-plans`, exact: true },
    { label: 'Trailhead Check-In', href: `/teams/${teamId}/trailhead`, exact: true },
    { label: 'Strava Sync', href: `/teams/${teamId}/strava`, exact: true },
    { label: 'Chat', href: `/teams/${teamId}/chat`, exact: true },
    { label: 'Communications', href: `/teams/${teamId}/communications`, exact: true },
    { label: 'Race Day', href: `/teams/${teamId}/race-day`, exact: false },
    { label: 'Squads', href: `/teams/${teamId}/groups`, exact: false },
    { label: 'Ride Groups', href: `/teams/${teamId}/ride-groups`, exact: true },
    { label: 'Time Trials', href: `/teams/${teamId}/time-trials`, exact: true },
    { label: 'Skills', href: `/teams/${teamId}/skills`, exact: true },
    { label: 'Challenges', href: `/teams/${teamId}/challenges`, exact: false },
    { label: 'Petitions', href: `/teams/${teamId}/petitions`, exact: true },
    { label: 'League Rulesets', href: `/teams/${teamId}/rulesets`, exact: true },
    { label: 'Branding & Hub', href: `/teams/${teamId}/branding`, exact: true },
  ];
}

/**
 * Resolves the destination URL when switching from the current pathname to
 * `newTeamId` (FR-016-AC-2):
 * - Preserves team-scoped section routes (`/teams/a/strava` -> `/teams/b/strava`,
 *   `/teams/a/race-day/lap-tapper` -> `/teams/b/race-day/lap-tapper`).
 * - Falls back to the parent collection route when leaving an entity-detail
 *   sub-route (`/teams/a/groups/grp-1` -> `/teams/b/groups`).
 * - Navigates to `/teams/<newTeamId>` when switching from org-level routes.
 */
export function resolveTeamSwitchPath(
  pathname: string | null | undefined,
  newTeamId: string,
): string {
  if (!pathname) {
    return `/teams/${newTeamId}`;
  }

  const match = pathname.match(/^\/teams\/([^/]+)(?:\/(.*))?$/);
  if (!match || !match[1] || match[1] === 'new') {
    return `/teams/${newTeamId}`;
  }

  const remainder = (match[2] ?? '').replace(/^\/+|\/+$/g, '');
  if (!remainder) {
    return `/teams/${newTeamId}`;
  }

  const segments = remainder.split('/').filter(Boolean);
  const section = segments[0];
  if (!section || !TEAM_SECTION_SLUGS.has(section)) {
    return `/teams/${newTeamId}`;
  }

  if (section === 'race-day') {
    const subSection = segments[1];
    if (!subSection) {
      return `/teams/${newTeamId}/race-day`;
    }
    if (subSection === 'branding') {
      return `/teams/${newTeamId}/branding`;
    }
    if (RACE_DAY_SUBSECTIONS.has(subSection)) {
      return `/teams/${newTeamId}/race-day/${subSection}`;
    }
    return `/teams/${newTeamId}/race-day`;
  }

  // Entity-detail sub-routes (e.g. /groups/[groupId], /challenges/[challengeId])
  // collapse back to their parent collection route to avoid 404s.
  return `/teams/${newTeamId}/${section}`;
}

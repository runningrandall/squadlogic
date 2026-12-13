---
id: FR-016
title: "Team-scoped workspace navigation and legacy route redirection"
type: FR
relationships:
  - target: "ix://squadlogic/squadlogic/US-005"
    type: "satisfies"
  - target: "ix://squadlogic/squadlogic/FR-021"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/ADR-004"
    type: "traces_to"
---

# [FR-016] Team-scoped workspace navigation and legacy route redirection

## Description

The frontend shell SHALL partition dashboard navigation into an Organization section (`Dashboard`, `Teams`, `All Athletes`, `All Coaches & Invites`) and a Team Workspace section whose operational routes reside under `/teams/[teamId]/*`, eliminating every silent `teams[0]` fallback across team-specific features.

## Inputs

- Authenticated user's authorized team list from `GET /teams` and per-team membership roles from `GET /onboarding/status` ([FR-021](./FR-021-per-team-authorization-and-scoping.md))
- Current browser pathname and optional stored `lastSelectedTeamId` scoped to `(userId, organizationId)`
- Team selection events from the Team Workspace switcher or mobile navigation drawer

## Outputs

- Segmented desktop sidebar and mobile drawer navigation menus
- Canonical `/teams/[teamId]/*` route transitions when switching teams or following legacy URLs
- Explicit team-chooser prompt when visiting a legacy team route without an unambiguous team context

## Behavior

- The frontend navigation shell SHALL render an **Organization** section containing `Dashboard` (`/dashboard`), `Teams` (`/teams`), `All Athletes` (`/athletes`), and `All Coaches & Invites` (`/coaches`).
- The frontend navigation shell SHALL render a **Team Workspace** section containing the team switcher.
- While a valid team is selected, the frontend navigation shell SHALL render Team Workspace links scoped to `/teams/[teamId]/` for `Overview`, `Roster` (`/roster`), `Coaches` (`/coaches`), `Schedule & Plans` (`/schedule`), `Practice Plans` (`/practice-plans`), `Trailhead Check-In` (`/trailhead`), `Strava Sync` (`/strava`), `Communications` (`/communications`), `Race Day` (`/race-day`), `Squads` (`/groups`), `Ride Groups` (`/ride-groups`), `Time Trials` (`/time-trials`), `Skills` (`/skills`), `Challenges` (`/challenges`), `Petitions` (`/petitions`), `League Rulesets` (`/rulesets`), and `Branding & Hub` (`/branding`).
- When the user selects a different team while viewing a team-scoped section (`/teams/[oldTeamId]/[section]` or `/teams/[oldTeamId]/race-day/[subSection]`), the frontend router SHALL navigate to the corresponding section on `[newTeamId]`.
- When the user selects a different team while viewing an entity-detail sub-route (such as `/teams/[oldTeamId]/groups/[groupId]` or `/teams/[oldTeamId]/challenges/[challengeId]`), the frontend router SHALL navigate to the parent collection route (`/teams/[newTeamId]/groups` or `/teams/[newTeamId]/challenges`) to avoid 404 errors.
- When a user opens a legacy top-level team URL (`/schedule`, `/trailhead`, `/strava`, `/communications`, `/race-day`, `/race-day/lap-tapper`, `/race-day/results`, `/race-day/branding`), the frontend router SHALL redirect `/race-day/branding` to `/teams/[teamId]/branding` and all other legacy paths to `/teams/[teamId]/<path>` if a valid `selectedTeam` is active or if the user has access to exactly one team.
- If a user with access to two or more teams opens a legacy top-level team URL without a valid `selectedTeam`, then the frontend router SHALL render an explicit team-selection prompt.
- If a user with access to two or more teams opens a legacy top-level team URL without a valid `selectedTeam`, then the frontend SHALL fire zero team-scoped API requests for `teams[0]`.
- If a user with zero accessible teams opens a legacy top-level team URL while `user.organizationId` is present, then the frontend router SHALL render an empty-state notice linking to `/teams`; if `user.organizationId` is absent, then the frontend router SHALL redirect to `/onboarding`.
- If a stored `lastSelectedTeamId` is absent from the user's currently authorized `teams` list, then `NavProvider` SHALL discard the stale `lastSelectedTeamId` and set `selectedTeam` to `null`.
- When the user signs out, `NavProvider` SHALL remove persisted `lastSelectedTeamId` from browser storage.
- While a team is selected, the mobile top header brand link and Trailhead quick-action button SHALL route to `/teams/[selectedTeamId]/trailhead`; while no team is selected, both links SHALL route to `/trailhead`.
- While rendering `/athletes/[athleteId]/training`, `/teams/[teamId]/practice-plans`, and `SetupChecklistService` CTAs, the system SHALL construct links using explicit `/teams/[teamId]/*` paths and SHALL NOT fall back to `teams[0]`.

## Counterparts

- `frontend/src/app/(dashboard)/layout.tsx`, `frontend/src/lib/nav-context.tsx`, `frontend/src/components/team-route-redirector.tsx`
- Legacy redirect routes: `frontend/src/app/(dashboard)/{schedule,trailhead,strava,communications,race-day/**}/page.tsx`
- Internal link updates: `frontend/src/app/(dashboard)/athletes/[athleteId]/training/page.tsx`, `frontend/src/app/(dashboard)/teams/[teamId]/practice-plans/page.tsx`, `backend/src/application/setup-checklist-service.ts`

## Acceptance Criteria

| ID | Criteria | Verification |
|----|----------|--------------|
| FR-016-AC-1 | Given a signed-in user with a selected team, when the sidebar renders, then Strava Sync, Trailhead Check-In, Schedule & Plans, Communications, and Race Day appear under the Team Workspace section with `/teams/<teamId>/...` hrefs and do not appear in the Organization section. | Test |
| FR-016-AC-2 | Given a user viewing `/teams/team-a/strava` or `/teams/team-a/race-day/lap-tapper`, when the user selects `team-b`, then the router navigates to `/teams/team-b/strava` or `/teams/team-b/race-day/lap-tapper`; when viewing `/teams/team-a/groups/grp-1`, selecting `team-b` navigates to `/teams/team-b/groups`. | Test |
| FR-016-AC-3 | Given a user with access to two teams and no active team selection, when the user visits `/trailhead`, `/strava`, `/schedule`, `/communications`, or `/race-day`, then the page renders an explicit team chooser and fires zero team-scoped API requests for `teams[0]`. | Test |
| FR-016-AC-4 | Given a user with access to exactly one team (`team-only`), when the user visits `/trailhead` or `/race-day/branding`, then the router redirects automatically to `/teams/team-only/trailhead` or `/teams/team-only/branding`. | Test |
| FR-016-AC-5 | Given a user with zero accessible teams in an org, when the user visits `/strava`, then the page renders an empty-state prompt linking to `/teams` without issuing undefined-team API calls; if the user has no `organizationId`, the router redirects to `/onboarding`. | Test |
| FR-016-AC-6 | Given a user with a saved `lastSelectedTeamId`, when the user signs out or when `lastSelectedTeamId` is no longer in `GET /teams`, then the stored team selection is cleared from browser storage. | Test |
| FR-016-AC-7 | Given the mobile header renders with `team-a` selected, then both the header logo link and Trailhead quick-action link target `/teams/team-a/trailhead`. | Test |

## Dependencies

- **Upstream**: [US-005](../usecase/US-005-team-scoped-navigation-and-workspace.md), [FR-021](./FR-021-per-team-authorization-and-scoping.md), [ADR-004](../decisions/ADR-004-multi-team-membership-and-workspace-routing.md)
- **Downstream**: [FR-017](./FR-017-team-scoped-race-day-and-operations.md)

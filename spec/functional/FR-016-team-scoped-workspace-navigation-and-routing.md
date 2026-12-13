---
id: FR-016
title: "Team-scoped workspace navigation and legacy route redirection"
type: FR
relationships:
  - target: "ix://squadlogic/squadlogic/US-005"
    type: "satisfies"
  - target: "ix://squadlogic/squadlogic/ADR-004"
    type: "traces_to"
---

# [FR-016] Team-scoped workspace navigation and legacy route redirection

## Description

The frontend shell SHALL partition dashboard navigation into an Organization section (`Dashboard`, `Teams`, `All Athletes`, `All Coaches & Invites`) and a Team Workspace section whose operational routes reside under `/teams/[teamId]/*`, eliminating every silent `teams[0]` fallback across team-specific features.

## Inputs

- Authenticated user's accessible team list (`GET /teams`) and per-team membership roles
- Current browser pathname and optional stored `lastSelectedTeamId` for the active user and organization
- User team selection events from the Team Workspace switcher or mobile navigation drawer

## Outputs

- Segmented desktop sidebar and mobile drawer navigation menus
- Canonical `/teams/[teamId]/*` route transitions when switching teams or following legacy URLs
- Explicit team-chooser prompt when visiting a legacy team route without an unambiguous team context

## Behavior

- The navigation shell SHALL render an **Organization** section containing `Dashboard` (`/dashboard`), `Teams` (`/teams`), `All Athletes` (`/athletes`), and `All Coaches & Invites` (`/coaches`).
- The navigation shell SHALL render a **Team Workspace** section containing the team switcher and, while a team is selected, links scoped to `/teams/[teamId]/` for `Overview`, `Roster`, `Coaches`, `Schedule & Plans` (`/schedule`), `Practice Plans` (`/practice-plans`), `Trailhead Check-In` (`/trailhead`), `Strava Sync` (`/strava`), `Communications` (`/communications`), `Race Day` (`/race-day`), `Squads` (`/groups`), `Ride Groups` (`/ride-groups`), `Time Trials` (`/time-trials`), `Skills` (`/skills`), `Challenges` (`/challenges`), `Petitions` (`/petitions`), `League Rulesets` (`/rulesets`), and `Branding & Hub` (`/branding`).
- When the user selects a different team while viewing a team-scoped sub-route `/teams/[oldTeamId]/[section]`, the navigation shell SHALL navigate to `/teams/[newTeamId]/[section]` so the user stays in the same operational feature for the new team.
- When a user opens a legacy top-level team URL (`/schedule`, `/trailhead`, `/strava`, `/communications`, `/race-day`, `/race-day/lap-tapper`, `/race-day/results`, `/race-day/branding`), the router SHALL redirect to `/teams/[teamId]/...` if a valid `selectedTeam` is active or if the user has access to exactly one team.
- If a user with access to two or more teams opens a legacy top-level team URL without an active `selectedTeam`, then the router SHALL render an explicit team-selection screen and SHALL NOT silently load `teams[0]`.
- If a user with zero accessible teams opens a legacy top-level team URL, then the router SHALL render an empty-state notice directing the user to `/teams` or `/onboarding` without throwing a runtime error.
- When the user signs out, the navigation context SHALL clear persisted `lastSelectedTeamId` from browser storage so a subsequent user never inherits a prior session's team selection.
- The mobile top header quick-action link for Trailhead SHALL route to `/teams/[selectedTeamId]/trailhead` while a team is selected and to `/trailhead` (triggering the chooser) when no team is selected.

## Acceptance Criteria

| ID | Criteria | Verification |
|----|----------|--------------|
| FR-016-AC-1 | Given a signed-in user with a selected team, when the sidebar renders, then Strava Sync, Trailhead Check-In, Schedule & Plans, Communications, and Race Day appear under the Team Workspace section with `/teams/<teamId>/...` hrefs and do not appear as top-level Organization links. | Test |
| FR-016-AC-2 | Given a user viewing `/teams/team-a/strava`, when the user selects `team-b` in the team switcher, then the router navigates to `/teams/team-b/strava`. | Test |
| FR-016-AC-3 | Given a user with access to two teams and no active team selection, when the user visits `/trailhead`, `/strava`, `/schedule`, `/communications`, or `/race-day`, then the page renders an explicit team chooser and fires zero team-scoped API requests for `teams[0]`. | Test |
| FR-016-AC-4 | Given a user with access to exactly one team (`team-only`), when the user visits `/trailhead`, then the page redirects automatically to `/teams/team-only/trailhead`. | Test |
| FR-016-AC-5 | Given a user with zero accessible teams, when the user visits `/strava`, then the page renders an empty-state prompt without issuing undefined-team API calls. | Test |
| FR-016-AC-6 | Given a user with a saved `lastSelectedTeamId`, when the user signs out, then the stored team selection is removed from browser storage. | Test |

## Dependencies

- **Upstream**: [US-005](../usecase/US-005-team-scoped-navigation-and-workspace.md), [ADR-004](../decisions/ADR-004-multi-team-membership-and-workspace-routing.md)
- **Downstream**: [FR-017](./FR-017-team-scoped-race-day-and-operations.md), [FR-021](./FR-021-per-team-authorization-and-scoping.md)

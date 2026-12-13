---
id: FR-017
title: "Team-scoped Race Day, Trailhead, Schedule, Strava, and Communications workflows"
type: FR
relationships:
  - target: "ix://squadlogic/squadlogic/US-005"
    type: "satisfies"
  - target: "ix://squadlogic/squadlogic/FR-016"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/ADR-004"
    type: "traces_to"
---

# [FR-017] Team-scoped Race Day, Trailhead, Schedule, Strava, and Communications workflows

## Description

The system SHALL bind Race Day, Trailhead Check-In, Schedule & Plans, Strava Sync, and Communications strictly to the route's `:teamId` across both frontend views and backend APIs, and SHALL partition offline PWA caches by `teamId` so switching teams never blends operational records or medical cards.

## Inputs

- Route parameter `teamId` from `/teams/[teamId]/{schedule,trailhead,strava,communications,race-day,race-day/lap-tapper,race-day/results,race-day/branding}`
- Authenticated caller identity and resolved per-team role on `:teamId`
- Call-Up List workbooks, race results, practice events, attendance check-ins, Strava actions, and announcements

## Outputs

- Team-isolated Race Day sessions, wave schedules, eligibility checks, branded exports, and Lap Tapper timing logs
- Team-isolated Trailhead offline packs, attendance mutations, schedule events, Strava watchlists, and communication logs
- HTTP `403 Forbidden` or `404 Not Found` errors when attempting to access another team's operational resources

## Behavior

- When rendering `/teams/[teamId]/strava`, `/teams/[teamId]/trailhead`, `/teams/[teamId]/schedule`, `/teams/[teamId]/communications`, or `/teams/[teamId]/race-day/*`, the frontend SHALL read `teamId` exclusively from route params and SHALL NOT substitute `teams[0]` or another team's ID.
- When importing a Call-Up List, generating a wave schedule, checking race eligibility, recording race results, or exporting PDFs/Sheets under `/teams/[teamId]/race-day/*`, the backend SHALL bind the `RaceSession`, `WaveConfig`, `TeamBrandProfile`, and `RaceResult` records to `:teamId` inside `organizationId`.
- When a caller accesses a `RaceSession` created under `team-a` via a route scoped to `team-b`, the backend SHALL reject the request with HTTP `404 Not Found` (or `403 Forbidden` if unauthorized on `team-b`) and return zero participant records.
- While running Trailhead Check-In or Feed-Zone Lap Tapper offline, the PWA IndexedDB store SHALL key cached packs, attendance queues, and lap-tapper sessions by `(organizationId, teamId)` and filter displayed items strictly to the active `teamId`.
- When a coach switches from `/teams/team-a/trailhead` to `/teams/team-b/trailhead`, the UI SHALL clear in-memory `team-a` event/pack state before loading `team-b` data so `team-a` athletes or medical cards are never displayed under `team-b`.
- On `/teams/[teamId]/communications`, the page SHALL remove the redundant inline team dropdown and operate strictly on the route's `:teamId`.

## Constraints

| ID | Constraint | Type | Validation |
|----|------------|------|------------|
| FR-017-CON-1 | Trailhead and Lap Tapper offline IndexedDB records SHALL include `teamId` and SHALL NOT render entries belonging to any other `teamId` | Privacy | Unit Test |
| FR-017-CON-2 | Existing `/race-events/*` backend endpoints SHALL remain backward-compatible during rollout only when the caller holds OrgAdmin/OrgManager or an explicit `teamId` authorized for the caller | Security | Integration Test |

## Acceptance Criteria

| ID | Criteria | Verification |
|----|----------|--------------|
| FR-017-AC-1 | Given `/teams/team-a/strava`, `/teams/team-a/trailhead`, `/teams/team-a/schedule`, and `/teams/team-a/communications`, when each page loads, then every backend API request targets `/teams/team-a/...` and zero requests target any other team ID. | Test |
| FR-017-AC-2 | Given a Race Day call-up list imported under `/teams/team-a/race-day`, when a request queries that session under `/teams/team-b/race-day` or as a user lacking access to `team-a`, then the backend returns HTTP 403 or 404 and exposes no participant data. | Test |
| FR-017-AC-3 | Given cached offline Trailhead packs for both `team-a` and `team-b` in IndexedDB, when the user opens `/teams/team-b/trailhead`, then only `team-b` packs and medical cards are returned and zero `team-a` riders appear. | Test |
| FR-017-AC-4 | Given cached offline Lap Tapper sessions for `team-a`, when the user opens `/teams/team-b/race-day/lap-tapper`, then zero `team-a` laps or riders appear in `team-b`'s view. | Test |
| FR-017-AC-5 | Given `/teams/team-a/race-day/branding`, when the user updates team branding, then updates persist to `team-a`'s `TeamBrandProfile` without altering `team-b`'s branding. | Test |

## Dependencies

- **Upstream**: [US-005](../usecase/US-005-team-scoped-navigation-and-workspace.md), [FR-016](./FR-016-team-scoped-workspace-navigation-and-routing.md), [FR-005](./FR-005-generate-wave-schedule.md), [FR-011](./FR-011-team-branding.md)
- **Downstream**: [NFR-006](../non-functional/NFR-006-team-boundary-isolation-and-migration.md)

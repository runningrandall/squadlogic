---
id: FR-017
title: "Team-scoped Race Day, Trailhead, Schedule, Strava, and Communications workflows"
type: FR
relationships:
  - target: "ix://squadlogic/squadlogic/US-005"
    type: "satisfies"
  - target: "ix://squadlogic/squadlogic/FR-016"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-021"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-005"
    type: "relates_to"
  - target: "ix://squadlogic/squadlogic/FR-008"
    type: "relates_to"
  - target: "ix://squadlogic/squadlogic/FR-011"
    type: "relates_to"
  - target: "ix://squadlogic/squadlogic/ADR-004"
    type: "traces_to"
---

# [FR-017] Team-scoped Race Day, Trailhead, Schedule, Strava, and Communications workflows

## Description

The system SHALL bind Race Day, Trailhead Check-In, Schedule & Plans, Strava Sync, and Communications strictly to the route's `:teamId` across frontend views, backend APIs, domain services, and PWA offline storage so switching teams or working offline never blends operational records or minor medical cards.

## Inputs

- Route parameter `teamId` from `/teams/[teamId]/{schedule,trailhead,strava,communications,race-day,race-day/lap-tapper,race-day/results,branding}`
- Authenticated caller identity (`userId`, `organizationId`) and resolved per-team role on `:teamId` ([FR-021](./FR-021-per-team-authorization-and-scoping.md))
- Call-Up List workbooks, wave configurations, race results, practice events, attendance check-ins, Strava actions, and announcements

## Outputs

- Team-isolated Race Day sessions, wave schedules, eligibility checks, race results, and PDF/Sheets exports
- Team-isolated Trailhead offline packs, attendance mutations, schedule events, Strava watchlists, and communication logs
- Exact HTTP `403 Forbidden` or `404 Not Found` errors on unauthorized or cross-team resource requests

## Behavior

- While rendering `/teams/[teamId]/strava`, `/teams/[teamId]/trailhead`, `/teams/[teamId]/schedule`, `/teams/[teamId]/communications`, or `/teams/[teamId]/race-day/*`, the frontend SHALL read `teamId` exclusively from route params and SHALL issue zero API requests targeting any other team ID.
- While rendering `/teams/[teamId]/communications`, the frontend SHALL omit any inline team selector dropdown and bind every API call to `:teamId`.
- The backend SHALL expose canonical team-scoped Race Day endpoints under `/teams/:teamId/race-events/import/callup`, `/teams/:teamId/race-events/:eventId/teams`, `/teams/:teamId/race-events/:eventId/schedule`, `/teams/:teamId/race-events/:eventId/export/pdf`, `/teams/:teamId/race-events/:eventId/export/sheets`, `/teams/:teamId/race-eligibility/check`, and `/teams/:teamId/wave-config` (with `PUT /teams/:teamId/wave-config/:configId`).
- The backend SHALL key `RaceSessionEntity` primary key and in-memory session/schedule caches by `(organizationId, teamId, eventId)` with enforced TTL expiration so two teams importing the same league Call-Up List maintain independent sessions.
- The backend SHALL partition `WaveConfig` by `(organizationId, teamId)` with an organization default (`__org_default__`) and SHALL eliminate the cross-tenant `GLOBAL` partition (reconciling [FR-008](./FR-008-wave-schedule-config.md)).
- If a caller lacks authorized membership or required role on `:teamId` for any Race Day endpoint (including `/export/sheets`, `/export/pdf`, and `/race-eligibility/check`), then the backend SHALL return HTTP `403 Forbidden`.
- If an authorized caller on `team-b` requests a `RaceSession` owned by `team-a` via `/teams/team-b/race-events/:eventId/*`, then the backend SHALL return HTTP `404 Not Found` and return zero participant records.
- Every team-scoped domain service (`AttendanceService`, `StravaSyncService`, `AthleteTrainingService`, `AthleteGoalService`, `RideGroupBoardService`, `PracticePlanningService`, `IntegrationsHubService`, `TeamsSyncService`, `RaceEligibilityService`, `RaceResultService`, `SetupChecklistService`) SHALL intersect `Athlete` and `Coach` queries with active memberships from `TeamMemberRepository.listByTeam(organizationId, teamId)`.
- The backend SHALL restrict org-level OAuth/Graph Secrets Manager credential mutations (`Strava` `clientId`/`clientSecret`/`webhookVerifyToken`, `MS Teams` Graph credentials, and org-wide `/branding` writes) exclusively to `OrgAdmin` and `SuperAdmin`, while keeping per-team operational actions (`sync`, `connect-link`, `weekly-brief`, `announce`, `sync-roster`, `PUT /teams/:teamId/brand-profile`) scoped to authorized `TeamAdmin`/`TeamManager` callers on `:teamId`.
- The PWA IndexedDB stores (`trailhead-offline-db.ts` and `lap-tapper-offline-db.ts`) SHALL key every cached Trailhead pack, attendance/incident outbox mutation, and Lap Tapper session by `(userId, organizationId, teamId)`, purge untagged legacy records on schema version upgrade, and enforce a bounded 24-hour TTL on both stores.
- When `AuthContext` refreshes team memberships or signs out, the frontend SHALL await removal of all IndexedDB packs, sessions, and pending mutations belonging to any mismatched `userId`, mismatched `organizationId`, or revoked `teamId`.
- If an offline outbox flush receives HTTP `401`, `403`, or `404` for a queued mutation, then the frontend SHALL quarantine and remove that mutation from retry loops and display an actionable authorization warning rather than retrying indefinitely.
- When `params.teamId` changes on `/teams/[teamId]/trailhead` or `/teams/[teamId]/race-day/lap-tapper`, the frontend SHALL clear in-memory event, pack, and medical-card state before loading the new team's data.
- The PWA Service Worker (`frontend/public/sw.js`) SHALL cache `/teams/*/trailhead` and `/teams/*/race-day/lap-tapper` shells for offline navigation, and `/trailhead` (`manifest.json` `start_url`) SHALL resolve cached `lastSelectedTeamId` offline without requiring an online `GET /teams` call.

## Constraints

| ID | Constraint | Type | Rationale | Validation |
|----|------------|------|-----------|------------|
| FR-017-CON-1 | Every IndexedDB record in `trailhead-offline-db.ts` and `lap-tapper-offline-db.ts` SHALL carry `(userId, organizationId, teamId)` and filter reads exclusively by all three keys | Privacy | Prevents minor medical cards and attendance records from bleeding across teams or shared club tablets | Unit Test |
| FR-017-CON-2 | Legacy `/race-events/*` and `/race-eligibility/check` endpoints SHALL reject requests lacking `requireOrgContext()` and authorized team scope until removed in the next major release after frontend cutover | Security | Prevents unauthenticated or cross-team bypass through legacy route paths during rollout | Integration Test |

## Counterparts

- Backend entities/repos: `backend/src/entities/race-session.ts`, `backend/src/entities/wave-config.ts`, `backend/src/adapters/race-session-dynamo-repository.ts`
- Backend handlers/services: `race-events/routes.ts`, `exports/routes.ts`, `race-eligibility/routes.ts`, `wave-config/routes.ts`, `branding/routes.ts`, `branding/team-brand-routes.ts`, `strava-sync/routes.ts`, `teams-sync/routes.ts`, plus all 10 team-scoped services listed in Behavior
- Frontend: `frontend/src/app/(dashboard)/teams/[teamId]/{strava,trailhead,schedule,communications,race-day/**}/page.tsx`, `frontend/src/lib/{trailhead,lap-tapper}-offline-db.ts`, `frontend/public/sw.js`, `frontend/public/manifest.json`
- Specs reconciled: [FR-008](./FR-008-wave-schedule-config.md), [FR-011](./FR-011-team-branding.md), [ADR-003](../decisions/ADR-003-offline-first-trailhead-pwa.md)

## Acceptance Criteria

| ID | Criteria | Verification |
|----|----------|--------------|
| FR-017-AC-1 | Given `/teams/team-a/strava`, `/teams/team-a/trailhead`, `/teams/team-a/schedule`, and `/teams/team-a/communications` load, then every backend request targets `/teams/team-a/...`, zero inline team dropdowns render on `/communications`, and zero requests target any other team ID. | Test |
| FR-017-AC-2 | Given a Race Day call-up list imported under `/teams/team-a/race-events/import/callup`, when an authorized `team-b` caller queries it under `/teams/team-b/race-events/:eventId/*`, then the backend returns HTTP `404 Not Found`; when an unauthorized caller requests `/teams/team-a/race-events/:eventId/*` or `/export/sheets`, then the backend returns HTTP `403 Forbidden`. | Test |
| FR-017-AC-3 | Given two teams (`team-a` and `team-b`) in the same org import the identical league Call-Up List workbook, then both sessions coexist independently under `(organizationId, teamId, eventId)` without overwriting each other. | Test |
| FR-017-AC-4 | Given `team-a` and `team-b` both hold athletes in `organizationId`, when `AttendanceService`, `StravaSyncService`, `AthleteGoalService`, `RideGroupBoardService`, `IntegrationsHubService`, or `RaceEligibilityService` runs for `team-a`, then zero `team-b`-only athletes, goals, or medical cards are returned or messaged. | Test |
| FR-017-AC-5 | Given a `TeamAdmin` on `team-a` calls `PUT /teams/team-a/strava/config` with org OAuth `clientSecret` or calls `PUT /branding`, then the backend rejects the org-level credential mutation with HTTP `403 Forbidden`, while `PUT /teams/team-a/brand-profile` succeeds without altering `team-b`. | Test |
| FR-017-AC-6 | Given cached offline Trailhead packs and Lap Tapper sessions for `(user-1, org-1, team-a)` and `(user-1, org-1, team-b)` in IndexedDB, when the user opens `/teams/team-b/trailhead` or `/teams/team-b/race-day/lap-tapper`, then only `team-b` records appear, switching teams clears in-memory state, and revoking `team-a` membership immediately purges `team-a` caches. | Test |
| FR-017-AC-7 | Given an offline outbox mutation receives HTTP `403 Forbidden` on sync, then the mutation is removed from retry queues and surfaced as an authorization error rather than retried infinitely. | Test |
| FR-017-AC-8 | Given a device launches `/trailhead` or `/teams/team-a/trailhead` while offline with a cached `lastSelectedTeamId = "team-a"`, then `sw.js` serves the offline Trailhead shell for `team-a` without requiring an online `GET /teams` call. | Test |

## Dependencies

- **Upstream**: [US-005](../usecase/US-005-team-scoped-navigation-and-workspace.md), [FR-016](./FR-016-team-scoped-workspace-navigation-and-routing.md), [FR-021](./FR-021-per-team-authorization-and-scoping.md), [FR-005](./FR-005-generate-wave-schedule.md), [FR-008](./FR-008-wave-schedule-config.md), [FR-011](./FR-011-team-branding.md), [ADR-003](../decisions/ADR-003-offline-first-trailhead-pwa.md), [ADR-004](../decisions/ADR-004-multi-team-membership-and-workspace-routing.md)
- **Downstream**: [NFR-006](../non-functional/NFR-006-team-boundary-isolation-and-migration.md)

---
id: FR-021
title: "Per-team authorization and API scoping for multi-team users"
type: FR
relationships:
  - target: "ix://switchback/squadlogic/US-008"
    type: "satisfies"
  - target: "ix://switchback/squadlogic/US-006"
    type: "satisfies"
  - target: "ix://switchback/squadlogic/ADR-004"
    type: "traces_to"
---

# [FR-021] Per-team authorization and API scoping for multi-team users

## Description

The backend SHALL resolve every authenticated user's per-team memberships from `UserTeamAccessEntity` and enforce strict team-level visibility and per-team role authorization across `/teams`, `/teams/:teamId/*`, `/athletes`, `/coaches`, `/invitations`, and Race Day endpoints, while exposing resolved memberships to the frontend for team-aware UI guards.

## Inputs

- Verified request identity (`userId`, `organizationId`, `userGroups`, legacy `teamId`)
- Target `:teamId` route parameter or query filter on team-scoped API calls
- `UserTeamAccessEntity` rows for `(organizationId, userId)`

## Outputs

- Resolved `TeamAccessContext` attached to the request (`isOrgWide: boolean`, `orgRole?: OrgRole`, `teamRoles: Record<string, TeamRole>`)
- Filtered `GET /teams` response containing only teams authorized for the caller
- Per-team `requirePermission` evaluation returning HTTP `403 Forbidden` whenever the caller lacks the required permission on the specific `:teamId`
- `GET /onboarding/me` (or `GET /auth/me`) payload returning `orgRole` and `teamMemberships: Array<{ teamId, teamName, role }>`

## Behavior

- When an authenticated request arrives from a caller holding `SuperAdmin`, `OrgAdmin`, `OrgManager`, or `OrgUser`, the authorization service SHALL set `isOrgWide = true` and grant access to all teams inside `organizationId` at the caller's org role privilege level.
- When an authenticated request arrives from a caller without an org-level role (`TeamAdmin`, `TeamManager`, `RideLeader`, `TeamUser`, `Athlete`), the authorization service SHALL query `UserTeamAccessRepository.listByUser(organizationId, userId)` to populate `teamRoles`; if zero `UserTeamAccess` rows exist and the verified JWT carries a legacy `custom:teamId`, then the service SHALL treat `{ [custom:teamId]: userRole }` as the fallback membership for zero-downtime migration.
- When `GET /teams` is called by a non-org-wide user, the backend SHALL return only teams whose `teamId` is present in `teamRoles`.
- When any `/teams/:teamId/*` endpoint (including Roster, Coaches, Schedule, Practice Plans, Trailhead, Strava, Communications, Race Day, Ride Groups, Time Trials, Skills, Challenges, Petitions, Rulesets, and Branding) is called by a non-org-wide user, the backend SHALL verify that `:teamId` exists in `teamRoles` and evaluate `requirePermission` using `teamRoles[teamId]` — NOT the caller's highest role from another team.
- If a non-org-wide user requests `/teams/:teamId/*` for a `:teamId` absent from `teamRoles`, then the backend SHALL reject the request with HTTP `403 Forbidden` before invoking domain services or reading team data.
- When a user's `UserTeamAccess` role on `team-b` is downgraded or revoked by an admin, the next API request to `/teams/team-b/*` SHALL reflect the updated role immediately without waiting for Cognito JWT expiration.
- The frontend `AuthContext` and `RoleGuard` SHALL load the user's resolved `teamMemberships` and evaluate `RoleGuard` against the active team's specific role whenever rendered inside `/teams/[teamId]/*`.

## Acceptance Criteria

| ID | Criteria | Verification |
|----|----------|--------------|
| FR-021-AC-1 | Given a user with `TeamAdmin` on `team-a` and `RideLeader` on `team-b` inside an org with teams `team-a`, `team-b`, and `team-c`, when the user calls `GET /teams`, then the response contains only `team-a` and `team-b` and omits `team-c`. | Test |
| FR-021-AC-2 | Given the same user (`TeamAdmin` on `team-a`, `RideLeader` on `team-b`), when the user performs a TeamAdmin-only write on `/teams/team-a/branding`, it returns HTTP `200`; when the same user performs the identical write on `/teams/team-b/branding`, it returns HTTP `403 Forbidden`. | Test |
| FR-021-AC-3 | Given the same user, when the user calls any read or write endpoint under `/teams/team-c/*`, then the backend returns HTTP `403 Forbidden` without reading `team-c` data. | Test |
| FR-021-AC-4 | Given an `OrgAdmin` with zero `UserTeamAccess` rows, when the `OrgAdmin` calls `GET /teams` or `/teams/team-c/*`, then all teams in `organizationId` remain accessible. | Test |
| FR-021-AC-5 | Given a legacy single-team user with `custom:teamId = "team-a"` and zero `UserTeamAccess` rows, when the user calls `GET /teams` or `/teams/team-a/*`, then access to `team-a` succeeds and `/teams/team-b/*` returns HTTP `403 Forbidden`. | Test |
| FR-021-AC-6 | Given `RoleGuard` renders inside `/teams/team-b/strava` for a user who is `TeamAdmin` on `team-a` and `RideLeader` on `team-b`, then `TeamAdmin`-only controls are hidden on `team-b` while remaining visible on `/teams/team-a/strava`. | Test |

## Dependencies

- **Upstream**: [US-008](../usecase/US-008-auto-provision-and-team-scoped-access.md), [ADR-004](../decisions/ADR-004-multi-team-membership-and-workspace-routing.md), [NFR-003](../non-functional/NFR-003-security-constraints.md)
- **Downstream**: [FR-018](./FR-018-org-directories-and-multi-team-roster-views.md), [FR-019](./FR-019-multi-team-invitations-with-per-team-roles.md), [NFR-006](./../non-functional/NFR-006-team-boundary-isolation-and-migration.md)

---
id: FR-021
title: "Per-team authorization, direct-ID ownership checks, and API scoping"
type: FR
relationships:
  - target: "ix://squadlogic/squadlogic/US-008"
    type: "satisfies"
  - target: "ix://squadlogic/squadlogic/US-006"
    type: "satisfies"
  - target: "ix://squadlogic/squadlogic/FR-015"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/NFR-003"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/ADR-004"
    type: "traces_to"
---

# [FR-021] Per-team authorization, direct-ID ownership checks, and API scoping

## Description

The backend SHALL resolve every authenticated staff user's effective per-team permissions from `UserTeamAccessEntity` (`maxRank(orgRole, teamRoles[teamId])`), enforce fail-closed Cedar and route-level authorization across `/teams`, all `/teams/:teamId/*` routes, and all direct-ID resource routes, expose admin team-access management endpoints, and return resolved memberships via `GET /onboarding/status` for frontend `RoleGuard` evaluation.

## Inputs

- Verified Cognito request identity (`userId`, `organizationId`, `userGroups`, legacy `custom:teamId`)
- Target `:teamId` route parameter, query filter, or resolved owning `teamId` of a direct-ID resource
- `UserTeamAccessEntity` rows for `(organizationId, userId)` (including `status: 'active' | 'revoked'`)

## Outputs

- Request-scoped `TeamAccessContext` (`isOrgWide: boolean`, `orgRole?: OrgRole`, `teamRoles: Record<string, TeamRole>`, `resolveRole(teamId?: string)`)
- Filtered `GET /teams` response containing only authorized teams
- `GET /onboarding/status` payload containing `organizationId`, `orgRole`, `teamMemberships: Array<{ teamId, teamName, role }>`, and same-org `pendingInvitations`
- Team access management endpoints: `GET /teams/:teamId/access`, `PUT /teams/:teamId/access/:userId`, `DELETE /teams/:teamId/access/:userId`
- HTTP `403 Forbidden` on every unauthorized team, role, or direct-ID request

## Behavior

- When an authenticated request arrives, `TeamAuthorizationService` SHALL query `UserTeamAccessRepository.listByUser(organizationId, userId)` in at most one DynamoDB query and compute each team's effective role as `maxRank(orgRole, activeTeamRoles[teamId])` so hybrid `OrgUser`/`OrgManager` + `TeamAdmin` callers retain their higher per-team write role on assigned teams.
- If `UserTeamAccessRepository.listByUser` returns zero records of any status (`active` or `revoked`) and the verified JWT carries a legacy `custom:teamId` for a non-org-wide role, then `TeamAuthorizationService` SHALL apply `{ [custom:teamId]: userRole }` as the migration fallback.
- If `UserTeamAccessRepository.listByUser` returns at least one record (even if all rows have `status = 'revoked'`), then `TeamAuthorizationService` SHALL NOT apply the legacy `custom:teamId` fallback.
- When `GET /teams` is called by a non-org-wide user, the backend SHALL return only teams present in active `teamRoles`.
- On every `/teams/:teamId/*` handler (including `roster`, `coaches`, `groups`, `ride-groups`, `events`, `practice-plans`, `attendance`, `strava`, `integrations`, `teams-sync`, `brand-profile`, `race-events`, `race-eligibility`, `race-results`, `wave-config`, `exports`, `time-trials`, `skills`, `challenges`, `petitions`, `league-ruleset`, `setup-checklist`, `goals`, `incidents`), the backend SHALL evaluate both `requireTeamRole` (replacing standalone global `requireRole`) and Cedar `requirePermission` against `resolveRole(teamId)`.
- The Cedar policies in `infra/lib/auth-stack.ts` and `LocalCedarPolicyAdapter` SHALL require `resource.teamId != "" && principal.teamId == resource.teamId` for every team-scoped policy (removing the `principal.teamId == "" || resource.teamId == ""` wildcard), and `authorize.ts` SHALL construct `SquadLogic::User` with `parents = [resolvedRoleForTeam]` and `teamId = targetTeamId` (never passing global `userGroups` from other teams).
- On every direct-ID team-owned route (`/events/:eventId`, `/events/:eventId/apply-template`, `/events/:eventId/trailhead-pack`, `/events/:eventId/attendance*`, `/groups/:groupId*`, `/group-members/:groupMemberId`, `/challenges/:challengeId*`, `/challenge-completions/:completionId`, `/incidents/:incidentId`, `/time-trials/:timeTrialId*`, `/team-members/:teamMemberId`, `/practice-templates/:templateId`), the backend SHALL resolve the record's owning `teamId` within `organizationId` and authorize against `resolveRole(ownerTeamId)` before returning or mutating data.
- The backend SHALL restrict org-wide bulk PII routes (`POST /roster/import/zeffy`, `POST /roster/reconcile/pitzone`, `GET /roster/export/csv`, `GET /roster/export/dietary-csv`) and org-wide `/branding*` write routes to `OrgAdmin`, `OrgManager`, and `SuperAdmin`, and SHALL guard `DELETE /teams/:teamId/league-ruleset` against `__org_default__` deletion by non-org admins.
- When an authorized admin calls `PUT /teams/:teamId/access/:userId` or `DELETE /teams/:teamId/access/:userId` (soft-setting `status = 'revoked'`), the backend SHALL enforce anti-escalation (caller cannot grant or revoke a role higher than their own on `:teamId` and cannot revoke their own sole `TeamAdmin` access if no other admin exists) and synchronize Cognito group cleanup.
- After a user's `UserTeamAccess` role on `team-b` is downgraded or soft-revoked, the authorization service SHALL evaluate the very next API request to `/teams/team-b/*` using the updated DynamoDB record without waiting for Cognito JWT expiration.
- While rendering inside `/teams/[teamId]/*`, `AuthContext` SHALL hydrate `teamMemberships` from `GET /onboarding/status` and `RoleGuard` SHALL evaluate visibility against `getEffectiveRole(teamId)`.

## Counterparts

- Backend: `backend/src/lib/auth.ts`, `backend/src/lib/authorize.ts`, `backend/src/lib/middleware.ts`, `backend/src/adapters/local-cedar-policy-adapter.ts`, `backend/src/entities/user-team-access.ts`, `backend/src/application/team-authorization-service.ts`, all route plugins in `backend/src/handlers/`
- Infra: `infra/lib/auth-stack.ts` (AVP Cedar policies)
- Frontend: `frontend/src/lib/auth-context.tsx`, `frontend/src/components/role-guard.tsx`

## Acceptance Criteria

| ID | Criteria | Verification |
|----|----------|--------------|
| FR-021-AC-1 | Given a user holds `TeamAdmin` on `team-a` and `RideLeader` on `team-b` in an org with teams `team-a`, `team-b`, and `team-c`, when the user calls `GET /teams`, then only `team-a` and `team-b` are returned. | Test |
| FR-021-AC-2 | Given the same user, when the user calls `PUT /teams/team-a/brand-profile`, it returns HTTP `200`; when the same user calls `PUT /teams/team-b/brand-profile`, it returns HTTP `403 Forbidden` (both `requireTeamRole` and Cedar reject). | Test |
| FR-021-AC-3 | Given the same user, when the user calls `/teams/team-c/*` OR calls a direct-ID route (`GET /events/<team-c-eventId>/trailhead-pack`, `PUT /incidents/<team-c-incidentId>`, `DELETE /team-members/<team-c-memberId>`, `GET /roster/export/dietary-csv`), then the backend returns HTTP `403 Forbidden`. | Test |
| FR-021-AC-4 | Given a hybrid caller holding `OrgUser` org-wide AND `TeamAdmin` on `team-a`, when the caller reads `team-b`, it succeeds (`OrgUser`), and when the caller writes `PUT /teams/team-a/brand-profile`, it succeeds (`maxRank` = `TeamAdmin`), while writing `team-b` returns HTTP `403 Forbidden`. | Test |
| FR-021-AC-5 | Given a legacy user with JWT `custom:teamId = "team-a"` and zero `UserTeamAccess` rows of any status, `/teams/team-a/*` succeeds and `/teams/team-b/*` returns `403`; once that user's `team-a` `UserTeamAccess` row is soft-revoked (`status = 'revoked'`), the very next request to `/teams/team-a/*` returns HTTP `403 Forbidden` even while the old JWT still carries `custom:teamId = "team-a"`. | Test |
| FR-021-AC-6 | Given `GET /onboarding/status` is called by a multi-team user, then the response returns `orgRole` and `teamMemberships`; when `RoleGuard` renders on `/teams/team-b/strava` for a user who is `TeamAdmin` on `team-a` and `RideLeader` on `team-b`, `TeamAdmin`-only controls are hidden on `team-b` and visible on `team-a`. | Test |

## Dependencies

- **Upstream**: [US-008](../usecase/US-008-auto-provision-and-team-scoped-access.md), [US-006](../usecase/US-006-org-vs-team-people-directories.md), [FR-015](./FR-015-squadlogic-domain-model.md), [NFR-003](../non-functional/NFR-003-security-constraints.md), [ADR-004](../decisions/ADR-004-multi-team-membership-and-workspace-routing.md)
- **Downstream**: [FR-016](./FR-016-team-scoped-workspace-navigation-and-routing.md), [FR-017](./FR-017-team-scoped-race-day-and-operations.md), [FR-018](./FR-018-org-directories-and-multi-team-roster-views.md), [FR-019](./FR-019-multi-team-invitations-with-per-team-roles.md), [FR-020](./FR-020-invitation-acceptance-auto-provisioning.md), [NFR-006](../non-functional/NFR-006-team-boundary-isolation-and-migration.md)

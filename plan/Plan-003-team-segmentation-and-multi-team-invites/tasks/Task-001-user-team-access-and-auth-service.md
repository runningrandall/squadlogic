---
id: Task-001
title: "FR-021 — UserTeamAccess, TeamAuthorizationService, Cedar fail-closed fix, and auth hardening"
type: Task
status: todo
track: A
priority: P0
relationships:
  - target: "ix://squadlogic/squadlogic/FR-021"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-020"
    type: "references"
  - target: "ix://squadlogic/squadlogic/NFR-006"
    type: "references"
  - target: "ix://squadlogic/squadlogic/ADR-004"
    type: "references"
---

# Task-001: FR-021 — UserTeamAccess, TeamAuthorizationService, Cedar fail-closed fix, and auth hardening

## Scope

Build the foundational per-team authorization layer across backend and CDK AuthStack: soft-revoked `UserTeamAccessEntity`, single-query `TeamAuthorizationService`, unified per-team guard replacing global `requireRole`, fail-closed Cedar policies (removing `""` wildcards), production `x-user-email` header removal, team-access admin endpoints, and `GET /onboarding/status` membership payload.

## Subtasks

- [ ] Remove untrusted `x-user-email` fallback from production JWT branch in `backend/src/lib/auth.ts` (`FR-020-AC-4`).
- [ ] Add ElectroDB `UserTeamAccessEntity` (`pk: organizationId`, `sk: userId + teamId`, `gsi1: organizationId + teamId`, `status: 'active' | 'revoked'`, `linkedCoachId`, `revokedAt`, `revokedByUserId`) and optional `userId` on `CoachEntity`.
- [ ] Implement `UserTeamAccessRepository` port + DynamoDB adapter (`listByUser`, `listByTeam`, `upsert`, `softRevoke` — single `Query`, zero `Scan`) (`NFR-006-AC-1`).
- [ ] Implement `TeamAuthorizationService` resolving `maxRank(orgRole, activeTeamRoles[teamId])` and applying legacy `custom:teamId` fallback **only** when zero `UserTeamAccess` rows of any status exist (`FR-021-AC-4`, `FR-021-AC-5`, `NFR-006-AC-3`).
- [ ] Update `backend/src/lib/authorize.ts` and `backend/src/lib/middleware.ts` to replace standalone global `requireRole` on team routes with `requireTeamRole` / `requirePermission` constructing `SquadLogic::User` with `parents = [resolvedRoleForTeam]` and `teamId = targetTeamId`.
- [ ] Remove `principal.teamId == "" || resource.teamId == ""` wildcard from all team-scoped Cedar policies in `infra/lib/auth-stack.ts` and `backend/src/adapters/local-cedar-policy-adapter.ts` (`FR-021-AC-2`, `FR-021-AC-3`).
- [ ] Extend `GET /onboarding/status` to return `orgRole`, `teamMemberships`, and same-org `pendingInvitations`, and add `GET /teams/:teamId/access`, `PUT /teams/:teamId/access/:userId`, `DELETE /teams/:teamId/access/:userId` with anti-escalation & self-lockout checks (`FR-021-AC-5`, `FR-021-AC-6`).
- [ ] Write backend & CDK unit tests with `trace("FR-021-AC-*")` and `trace("NFR-006-AC-*")` maintaining `>= 95%` coverage.

## Deliverables

- `backend/src/entities/user-team-access.ts`, `backend/src/domain/user-team-access.ts`, `backend/src/ports/user-team-access-repository.ts`, `backend/src/adapters/user-team-access-dynamo-repository.ts`, `backend/src/application/team-authorization-service.ts`
- Updated `backend/src/lib/{auth,authorize,middleware}.ts`, `backend/src/adapters/local-cedar-policy-adapter.ts`, `backend/src/entities/coach.ts`, `backend/src/handlers/onboarding/routes.ts`, and `infra/lib/auth-stack.ts` + tests.

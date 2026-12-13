---
id: Task-001
title: "FR-021 — UserTeamAccess entity, repository, and TeamAuthorizationService"
type: Task
status: todo
track: A
priority: P0
relationships:
  - target: "ix://squadlogic/squadlogic/FR-021"
    type: "references"
  - target: "ix://squadlogic/squadlogic/NFR-006"
    type: "references"
  - target: "ix://squadlogic/squadlogic/ADR-004"
    type: "references"
---

# Task-001: FR-021 — UserTeamAccess entity, repository, and TeamAuthorizationService

## Scope

Build the foundational DynamoDB persistence and hexagonal authorization service that resolves a user's per-team roles in a single partition query, falls back gracefully to legacy Cognito `custom:teamId` when no rows exist, exposes resolved memberships via `GET /onboarding/me`, and wires per-team role resolution into Fastify's `requirePermission` guard.

## Subtasks

- [ ] Add ElectroDB `UserTeamAccessEntity` (`pk: organizationId`, `sk: userId + teamId`, `gsi1: organizationId + teamId`) in `backend/src/entities/user-team-access.ts`.
- [ ] Define `UserTeamAccess` domain model and `UserTeamAccessRepository` port (`listByUser`, `listByTeam`, `upsert`, `remove`) plus DynamoDB adapter in `backend/src/adapters/`.
- [ ] Implement `TeamAuthorizationService` resolving `{ isOrgWide, orgRole, teamRoles }` with single-query lookup and legacy `custom:teamId` fallback (`NFR-006-AC-2`, `NFR-006-AC-4`, `FR-021-AC-4`, `FR-021-AC-5`).
- [ ] Extend `requirePermission` / Fastify auth plugin to resolve and evaluate the caller's effective role on `request.params.teamId` (rejecting unassigned `:teamId` with `403 Forbidden`) (`FR-021-AC-2`, `FR-021-AC-3`).
- [ ] Add `GET /onboarding/me` returning `organizationId`, `orgRole`, and `teamMemberships: Array<{ teamId, teamName, role }>`.
- [ ] Write unit tests with `trace("FR-021-AC-*")` and `trace("NFR-006-AC-*")` maintaining >= 95% coverage.

## Deliverables

- `backend/src/entities/user-team-access.ts`
- `backend/src/domain/user-team-access.ts`
- `backend/src/ports/user-team-access-repository.ts`
- `backend/src/adapters/user-team-access-dynamo-repository.ts`
- `backend/src/application/team-authorization-service.ts`
- Updated `backend/src/lib/auth.ts`, `backend/src/lib/authorization.ts`, and `backend/src/handlers/onboarding/routes.ts` with tests.

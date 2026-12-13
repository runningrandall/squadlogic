---
id: FR-019
title: "Multi-team staff invitations with per-team role assignments"
type: FR
relationships:
  - target: "ix://squadlogic/squadlogic/US-007"
    type: "satisfies"
  - target: "ix://squadlogic/squadlogic/FR-021"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/ADR-002"
    type: "relates_to"
  - target: "ix://squadlogic/squadlogic/ADR-004"
    type: "traces_to"
---

# [FR-019] Multi-team staff invitations with per-team role assignments

## Description

The system SHALL persist and validate staff invitations carrying one or more `{ teamId, teamName, role }` team assignments and optional organization-level `orgRole`, enforcing strict per-team anti-escalation, subset-only visibility/revocation, and backward compatibility with legacy single-`teamId` invitations.

## Inputs

- `POST /invitations` payload:
  - `email?: string` (optional email-bound recipient)
  - `orgRole?: 'OrgAdmin' | 'OrgManager' | 'OrgUser'` (optional organization-wide staff role)
  - `teamAssignments?: Array<{ teamId: string; role: 'TeamAdmin' | 'TeamManager' | 'RideLeader' | 'TeamUser' }>` (1..25 unique teams; staff roles only per [ADR-002](../decisions/ADR-002-zero-login-family-rbac.md))
  - Legacy shorthand `teamId?: string` + `role?: StaffRole` (accepted only when `teamAssignments` and `orgRole` are omitted; normalized transparently)
  - `maxUses?: number` (integer `1..100`, default `1`; forced to `1` when `email` is provided)
  - `expiresInDays?: number` (integer `1..90`, default `14`)
- `GET /invitations` and `DELETE /invitations/:invitationId` caller context

## Outputs

- Persisted `Invitation` record containing normalized `teamAssignments`, optional `orgRole`, highest effective `role`, collision-checked `code`, `status`, `expiresAt`, and inviter metadata
- Strict `400`, `403`, or `404` error responses on invalid, duplicate, unknown-team, or unauthorized role assignments

## Behavior

- When `POST /invitations` is called, the backend SHALL validate via Zod that at least one of `orgRole` or a non-empty `teamAssignments` array (or legacy `role`) is supplied, that `teamAssignments` contains between `1` and `25` unique `teamId` entries, that `maxUses` is an integer in `[1, 100]`, and that `expiresInDays` is an integer in `[1, 90]`.
- If a caller submits both legacy `teamId`/`role` fields and `teamAssignments`/`orgRole` in the same request, or submits the non-staff `Athlete` role, then the backend SHALL return HTTP `400 Bad Request` and persist no record.
- If any `teamId` in `teamAssignments` does not exist within the caller's `organizationId`, then the backend SHALL return HTTP `404 Not Found` and persist no invitation.
- If a caller without `SuperAdmin`, `OrgAdmin`, or `OrgManager` supplies an `orgRole`, or supplies an `orgRole` with higher privilege than their own, then the backend SHALL return HTTP `403 Forbidden` and persist no invitation.
- If any `{ teamId, role }` in `teamAssignments` targets a team where the caller lacks `OrgAdmin`, `OrgManager`, `TeamAdmin`, or `TeamManager` authority OR assigns a `role` with higher privilege rank than the caller's effective role on that specific `teamId`, then the backend SHALL return HTTP `403 Forbidden` and persist no invitation.
- When `email` is specified on `POST /invitations`, the backend SHALL set `maxUses = 1` regardless of the caller-supplied `maxUses`.
- When generating an invitation `code`, the backend SHALL verify via `byCode` GSI that no active invitation already holds that code (retrying up to 3 times on collision).
- When reading a legacy invitation record stored with only `teamId` and `role`, the backend repository SHALL normalize it into a single-element `teamAssignments` entry (or `orgRole` when `teamId` is absent).
- When `GET /invitations` is called by an `OrgAdmin`, `OrgManager`, or `SuperAdmin`, the backend SHALL return all organization invitations; when called by a `TeamAdmin` or `TeamManager`, the backend SHALL return only invitations where `orgRole` is absent AND every `{ teamId, role }` in `teamAssignments` is a strict subset of teams where the caller holds `TeamAdmin`/`TeamManager` authority with `rank(role) >= rank(callerRoleOnTeam)`.
- If a `TeamAdmin` or `TeamManager` calls `DELETE /invitations/:invitationId` for an invitation that carries an `orgRole` or includes any `{ teamId, role }` outside their strict authorized subset, then the backend SHALL return HTTP `403 Forbidden` and leave the invitation unchanged.
- While rendering `TeamInvitationsPanel` (on `/coaches` or `/teams/[teamId]/coaches`), the frontend SHALL render a multi-team assignment builder allowing the inviter to select one or more authorized teams with an independent per-team role dropdown restricted to roles at or below the inviter's effective role on each team.

## Constraints

| ID | Constraint | Type | Rationale | Validation |
|----|------------|------|-----------|------------|
| FR-019-CON-1 | A single invitation SHALL contain at most 25 `teamAssignments` | Architectural | Keeps acceptance `TransactWriteItems` safely below DynamoDB's 100-item transaction limit (<= 55 items) | Unit Test |
| FR-019-CON-2 | Existing single-`teamId` invitations persisted prior to this change SHALL deserialize cleanly without migration | Compatibility | Prevents breaking live pending invitations during zero-downtime rollout | Unit Test |

## Counterparts

- Backend: `backend/src/domain/invitation.ts`, `backend/src/entities/invitation.ts`, `backend/src/adapters/invitation-dynamo-repository.ts`, `backend/src/application/onboarding-service.ts`, `backend/src/handlers/onboarding/routes.ts` (note: expands `/invitations` access to include `TeamManager` with strict per-team subset enforcement)
- Frontend: `frontend/src/components/team-invitations-panel.tsx`, `frontend/src/app/(dashboard)/coaches/page.tsx`, `frontend/src/app/(dashboard)/teams/[teamId]/coaches/page.tsx`

## Acceptance Criteria

| ID | Criteria | Verification |
|----|----------|--------------|
| FR-019-AC-1 | Given an `OrgAdmin` submits `POST /invitations` with `email: "maya@example.com"`, `maxUses: 10`, and `teamAssignments: [{ teamId: "team-a", role: "TeamAdmin" }, { teamId: "team-b", role: "RideLeader" }]`, then the backend returns HTTP `201 Created` with resolved `teamName`s and `maxUses: 1`. | Test |
| FR-019-AC-2 | Given a payload with duplicate `teamId`s, `26` team assignments, `maxUses: 0` or `101`, `expiresInDays: 0` or `91`, role `Athlete`, mixed legacy + `teamAssignments`, or neither `orgRole` nor `teamAssignments`, when `POST /invitations` is called, then the backend returns HTTP `400 Bad Request` and persists no record. | Test |
| FR-019-AC-3 | Given a payload referencing a `teamId` not owned by the caller's `organizationId`, when `POST /invitations` is called, then the backend returns HTTP `404 Not Found` and persists no record. | Test |
| FR-019-AC-4 | Given a caller who holds `TeamAdmin` on `team-a` and `RideLeader` on `team-b`, when the caller attempts to invite a user as `TeamManager` on `team-b`, to unauthorized `team-c`, or with an `orgRole`, then the backend returns HTTP `403 Forbidden` and persists no record. | Test |
| FR-019-AC-5 | Given an `OrgAdmin` creates a multi-team invitation granting `RideLeader` on `team-a` and `TeamAdmin` on `team-b`, when a `TeamManager` on `team-a` calls `GET /invitations` or `DELETE /invitations/:id`, then that invitation is omitted from `GET /invitations` (preventing invite `code` leakage) and `DELETE` returns HTTP `403 Forbidden`. | Test |
| FR-019-AC-6 | Given a legacy invitation record stored with only `teamId` and `role`, when read by the repository, then it normalizes to a single-element `teamAssignments` entry without data loss. | Test |
| FR-019-AC-7 | Given `TeamInvitationsPanel` renders for a user who is `TeamAdmin` on `team-a` and `TeamManager` on `team-b`, when the user checks both teams and selects `TeamAdmin` for `team-a` and `RideLeader` for `team-b` (with `TeamAdmin` absent from `team-b`'s dropdown), then `POST /invitations` receives the exact `teamAssignments` array and displays badges for both pairs. | Test |

## Dependencies

- **Upstream**: [US-007](../usecase/US-007-multi-team-per-team-role-invitations.md), [FR-021](./FR-021-per-team-authorization-and-scoping.md), [ADR-002](../decisions/ADR-002-zero-login-family-rbac.md), [ADR-004](../decisions/ADR-004-multi-team-membership-and-workspace-routing.md)
- **Downstream**: [FR-020](./FR-020-invitation-acceptance-auto-provisioning.md), [NFR-006](../non-functional/NFR-006-team-boundary-isolation-and-migration.md)

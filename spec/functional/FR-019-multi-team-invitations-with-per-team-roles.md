---
id: FR-019
title: "Multi-team invitations with per-team role assignments"
type: FR
relationships:
  - target: "ix://switchback/squadlogic/US-007"
    type: "satisfies"
  - target: "ix://switchback/squadlogic/FR-021"
    type: "depends_on"
  - target: "ix://switchback/squadlogic/ADR-004"
    type: "traces_to"
---

# [FR-019] Multi-team invitations with per-team role assignments

## Description

The system SHALL persist and validate invitations carrying one or more `{ teamId, teamName, role }` team assignments (and optional organization-level `orgRole`), enforcing per-team authority and anti-escalation checks on creation while remaining backward-compatible with legacy single-team invitations.

## Inputs

- `POST /invitations` payload:
  - `email?: string` (optional email-bound recipient)
  - `orgRole?: 'OrgAdmin' | 'OrgManager' | 'OrgUser'` (optional organization-wide role)
  - `teamAssignments?: Array<{ teamId: string; role: 'TeamAdmin' | 'TeamManager' | 'RideLeader' | 'TeamUser' | 'Athlete' }>`
  - Legacy shorthand `teamId?: string` + `role?: UserRole` (normalized into `teamAssignments` or `orgRole` for backward compatibility)
  - `maxUses?: number` (`1..500`, forced to `1` when `email` is provided)
  - `expiresInDays?: number` (`1..90`, default `7`)

## Outputs

- Persisted `Invitation` record containing normalized `teamAssignments`, `orgRole`, highest effective `role`, `code`, `status`, `expiresAt`, and inviter metadata
- Structured `400`, `403`, or `404` error responses on invalid, duplicate, unknown-team, or unauthorized role assignments

## Behavior

- When `POST /invitations` is called, the backend SHALL validate via Zod that at least one of `orgRole` or a non-empty `teamAssignments` array (or legacy `role`) is supplied and that `teamAssignments` contains zero duplicate `teamId` entries.
- When `teamAssignments` is provided, the backend SHALL verify that every `teamId` exists within the caller's `organizationId`; if any `teamId` does not exist in `organizationId`, then the backend SHALL return HTTP `404 Not Found` and persist no invitation.
- If a caller without an org-level administrative role (`SuperAdmin`, `OrgAdmin`, `OrgManager`) supplies an `orgRole`, then the backend SHALL reject the request with HTTP `403 Forbidden`.
- For every entry `{ teamId, role }` in `teamAssignments`, the backend SHALL verify that the caller has invitation authority (`OrgAdmin`, `OrgManager`, or `TeamAdmin`/`TeamManager` on that specific `teamId`) AND that the assigned `role` rank does not exceed the caller's effective role rank on that specific `teamId`; if any single assignment violates this rule, then the backend SHALL reject the entire request with HTTP `403 Forbidden` and persist no invitation.
- When `email` is specified, the backend SHALL enforce `maxUses = 1` regardless of the caller-supplied `maxUses`.
- When `GET /invitations` is called by a team-scoped admin (`TeamAdmin` or `TeamManager`), the backend SHALL return only invitations whose `teamAssignments` intersect the caller's authorized teams and contain no `orgRole` higher than the caller; org-level admins SHALL see all organization invitations.
- In `TeamInvitationsPanel` (both on `/coaches` and inside team-scoped Coaches/Roster invite modals), the UI SHALL render a multi-team assignment builder allowing the inviter to toggle one or more authorized teams and pick an independent role (`TeamAdmin`, `TeamManager`, `RideLeader`, `TeamUser`, `Athlete`) for each selected team, while restricting role dropdown options to roles the inviter is authorized to grant on that team.

## Constraints

| ID | Constraint | Type | Validation |
|----|------------|------|------------|
| FR-019-CON-1 | Maximum 25 team assignments per single invitation to bound DynamoDB item size and acceptance write fan-out | Architectural | Unit Test |
| FR-019-CON-2 | Existing single-`teamId` invitations stored prior to this change SHALL remain readable and acceptable without data loss | Compatibility | Unit Test |

## Acceptance Criteria

| ID | Criteria | Verification |
|----|----------|--------------|
| FR-019-AC-1 | Given an `OrgAdmin` submits `POST /invitations` with `email: "maya@example.com"` and `teamAssignments: [{ teamId: "team-a", role: "TeamAdmin" }, { teamId: "team-b", role: "RideLeader" }]`, then the backend returns HTTP `201 Created` with both resolved `teamName` entries, `maxUses: 1`, and persists the invitation. | Test |
| FR-019-AC-2 | Given a payload with duplicate `teamId` entries in `teamAssignments` or neither `orgRole` nor `teamAssignments`, when `POST /invitations` is called, then the backend returns HTTP `400 Bad Request` and persists no record. | Test |
| FR-019-AC-3 | Given a payload referencing a `teamId` not owned by the caller's `organizationId`, when `POST /invitations` is called, then the backend returns HTTP `404 Not Found` and persists no record. | Test |
| FR-019-AC-4 | Given a caller who holds `TeamAdmin` on `team-a` and `RideLeader` on `team-b`, when the caller attempts to invite a user as `TeamManager` on `team-b` or to unauthorized `team-c`, then the backend returns HTTP `403 Forbidden` and persists no record. | Test |
| FR-019-AC-5 | Given a legacy invitation record stored with only `teamId` and `role` (no `teamAssignments` attribute), when read by the service, then it normalizes transparently to a single-element `teamAssignments` entry. | Test |
| FR-019-AC-6 | Given the `TeamInvitationsPanel` UI renders, when an admin checks two teams and selects `TeamAdmin` for the first and `RideLeader` for the second and submits, then `POST /invitations` receives the exact `teamAssignments` array and the created invite displays badges for both team-role pairs. | Test |

## Dependencies

- **Upstream**: [US-007](../usecase/US-007-multi-team-per-team-role-invitations.md), [ADR-004](../decisions/ADR-004-multi-team-membership-and-workspace-routing.md)
- **Downstream**: [FR-020](./FR-020-invitation-acceptance-auto-provisioning.md)

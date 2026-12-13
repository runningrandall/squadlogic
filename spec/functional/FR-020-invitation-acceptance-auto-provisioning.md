---
id: FR-020
title: "Atomic invitation acceptance and staff auto-provisioning"
type: FR
relationships:
  - target: "ix://squadlogic/squadlogic/US-008"
    type: "satisfies"
  - target: "ix://squadlogic/squadlogic/FR-019"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-021"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/ADR-004"
    type: "traces_to"
---

# [FR-020] Atomic invitation acceptance and staff auto-provisioning

## Description

When an authenticated staff user accepts an invitation via `POST /onboarding/join` (by `code` or `invitationId`), the backend SHALL atomically claim the invitation using DynamoDB `TransactWriteItems`, idempotently link or create the user's `Coach` profile with `userId`, upsert `UserTeamAccess` and `TeamMember` records across all invited teams while preserving unrelated memberships, and reconcile Cognito organization and group attributes.

## Inputs

- Verified Cognito caller identity (`userId`, `username`, verified JWT `email` — never untrusted `x-user-email` header in production, existing `organizationId`)
- `POST /onboarding/join` body containing either `code` or `invitationId`

## Outputs

- Acceptance response containing `organizationId`, `organizationName`, `orgRole`, highest effective `role`, and `teamAssignments: Array<{ teamId, teamName, role }>`
- Atomically committed DynamoDB writes: conditional invitation claim, per-user acceptance receipt `(invitationId, userId)`, `Coach` profile (`userId` linked), `UserTeamAccess` rows, and `TeamMember` rows
- `InvitationAccepted` domain event published to EventBridge with full `teamAssignments`

## Behavior

- In production JWT mode, `backend/src/lib/auth.ts` SHALL derive `request.userEmail` exclusively from verified Cognito JWT claims and SHALL NOT fall back to the `x-user-email` request header.
- If the invitation referenced by `code` or `invitationId` does not exist, then `POST /onboarding/join` SHALL return HTTP `404 Not Found` and mutate zero records.
- If the invitation is email-bound and the caller's verified JWT email is absent or does not match `invitation.email` case-insensitively, then `POST /onboarding/join` SHALL return HTTP `403 Forbidden` and mutate zero records.
- If the caller already belongs to a different organization (`caller.organizationId !== ""` and `caller.organizationId !== invitation.organizationId`), then `POST /onboarding/join` SHALL return HTTP `409 Conflict` and mutate zero records.
- If the invitation status is not `pending`, `expiresAt <= now`, or `useCount >= maxUses`, then `POST /onboarding/join` SHALL return HTTP `400 Bad Request` and mutate zero records.
- If the caller already has a recorded acceptance receipt `(invitationId, userId)` for that invitation, then `POST /onboarding/join` SHALL skip incrementing `useCount` and idempotently ensure Cognito organization/group sync completes (enabling safe retry after transient Cognito failure and preventing multi-use self-exhaustion).
- When claiming an invitation, the backend SHALL execute a DynamoDB `TransactWriteItems` that atomically: (1) updates the invitation with condition `status = 'pending' AND useCount = :prev AND useCount < maxUses AND expiresAt > :now`, (2) creates the per-user acceptance receipt `(invitationId, userId)`, (3) creates or links the user's `Coach` record (`userId` matched first; falling back to normalized email only if non-empty and matching exactly one unlinked `Coach` in `organizationId`), and (4) upserts active `UserTeamAccess` and `TeamMember` records for every `{ teamId, role }` in `teamAssignments`.
- When mapping invitation staff roles to `TeamMember.role` and `Coach.roleType`, the backend SHALL map `TeamAdmin` -> `head_coach`, `TeamManager` -> `manager`, `RideLeader` -> `assistant_coach` (`roleType: 'ride_leader'`), and `TeamUser` -> `manager` (`roleType: 'role_lead'`, never counted as an adult ride leader in Two-Adult calculations).
- When an invitation targets a `teamId` where the user already holds a higher-ranked active `UserTeamAccess` role, the backend SHALL preserve the higher existing role (never silently downgrading via re-invite); unrelated team memberships SHALL remain unchanged.
- After the DynamoDB transaction commits, the backend SHALL call `IdentityProviderPort.assignUserOrganization` to set `custom:organizationId`, reconcile Cognito group membership to the user's highest effective role across all active memberships (removing superseded lower/higher groups), and explicitly delete `custom:teamId` via `AdminDeleteUserAttributesCommand` whenever the user holds more than one active team or an org-wide role.
- When `EventPublisher.publish('InvitationAccepted', ...)` fails after persistence, the backend SHALL log a structured error without rolling back provisioned access.
- When `GET /onboarding/status` is called by an already-onboarded user, the backend SHALL return same-organization pending email-matched invitations alongside `orgRole` and `teamMemberships`, and `/onboarding` SHALL allow same-org users arriving with `?invite=<code>` or pending invites to accept without auto-redirecting away.

## Counterparts

- Backend: `backend/src/lib/auth.ts`, `backend/src/application/onboarding-service.ts`, `backend/src/adapters/invitation-dynamo-repository.ts`, `backend/src/adapters/cognito-identity-adapter.ts`, `backend/src/handlers/onboarding/routes.ts`, `backend/src/entities/coach.ts`
- Frontend: `frontend/src/app/onboarding/page.tsx`

## Acceptance Criteria

| ID | Criteria | Verification |
|----|----------|--------------|
| FR-020-AC-1 | Given a valid two-team staff invitation (`team-a` as `TeamAdmin`, `team-b` as `RideLeader`) for `maya@example.com`, when Maya calls `POST /onboarding/join` with `code` or `invitationId`, then one `Coach` record (`userId` linked), two `TeamMember` records, two active `UserTeamAccess` records, and one acceptance receipt are committed atomically. | Test |
| FR-020-AC-2 | Given Coach Alex is already active on `team-a` in `org-1`, when Alex accepts a new `org-1` invitation for `team-b` as `TeamManager`, then zero duplicate `Coach` records are created, `team-a` membership remains active, `team-b` is added, and Cognito `custom:teamId` is deleted. | Test |
| FR-020-AC-3 | Given Coach Alex belongs to `org-1`, when Alex attempts to accept an invitation from `org-2`, then `POST /onboarding/join` returns HTTP `409 Conflict` and mutates zero records. | Test |
| FR-020-AC-4 | Given an email-bound invitation for `maya@example.com`, when a different user or a production request supplying only an unverified `x-user-email` header attempts to accept it, then the backend returns HTTP `403 Forbidden` and mutates zero records. | Test |
| FR-020-AC-5 | Given an unknown invite code (`404`) or an expired, revoked, or exhausted invitation (`400`), when `POST /onboarding/join` is called, then the backend returns the exact error status and mutates zero records. | Test |
| FR-020-AC-6 | Given two concurrent `POST /onboarding/join` requests on a `maxUses: 1` invitation, then DynamoDB conditional `TransactWriteItems` lets exactly one succeed and rejects the second; given the same user replays a `maxUses: 5` invitation, `useCount` increments only once. | Test |
| FR-020-AC-7 | Given an invitation assigns `TeamUser` on `team-a`, then the provisioned `Coach` carries `roleType: 'role_lead'` and is excluded from Two-Adult ride-leader staffing counts. | Test |
| FR-020-AC-8 | Given `/onboarding` completes `POST /onboarding/join` for a two-team invitation, then the confirmation UI displays both team names and per-team roles with direct `/teams/[teamId]` navigation links. | Test |

## Dependencies

- **Upstream**: [US-008](../usecase/US-008-auto-provision-and-team-scoped-access.md), [FR-019](./FR-019-multi-team-invitations-with-per-team-roles.md), [FR-021](./FR-021-per-team-authorization-and-scoping.md), [ADR-004](../decisions/ADR-004-multi-team-membership-and-workspace-routing.md)
- **Downstream**: [NFR-006](../non-functional/NFR-006-team-boundary-isolation-and-migration.md)

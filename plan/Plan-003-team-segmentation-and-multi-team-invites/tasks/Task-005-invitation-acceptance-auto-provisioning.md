---
id: Task-005
title: "FR-020 — Atomic POST /onboarding/join auto-provisioning and Cognito reconciliation"
type: Task
status: done
track: B
priority: P0
relationships:
  - target: "ix://squadlogic/squadlogic/Task-001"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/Task-004"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-020"
    type: "references"
  - target: "ix://squadlogic/squadlogic/NFR-006"
    type: "references"
---

# Task-005: FR-020 — Atomic POST /onboarding/join auto-provisioning and Cognito reconciliation

## Scope

Upgrade `POST /onboarding/join` (`OnboardingService.acceptInvitation`, supporting both `code` and `invitationId`) to atomically claim invitations via DynamoDB `TransactWriteItems` with per-user acceptance receipts, enforce cross-org `409 Conflict` while allowing same-org multi-team acceptance, idempotently link `CoachEntity.userId`, map `TeamUser` safely to `role_lead`, and reconcile Cognito attributes and groups.

## Subtasks

- [x] Enforce exact validation errors on `POST /onboarding/join`: `404` missing invite, `403` email mismatch or missing verified JWT email, `409 Conflict` when `caller.organizationId` belongs to a different org, `400` expired/revoked/exhausted (`FR-020-AC-3`, `FR-020-AC-4`, `FR-020-AC-5`).
- [x] Add per-user acceptance receipt `(invitationId, userId)` so repeated acceptance by the same user never re-increments `useCount` and allows idempotent Cognito retry (`FR-020-AC-6`).
- [x] Execute conditional invitation claim (`status = 'pending' AND useCount = :prev AND useCount < maxUses AND expiresAt > :now`), receipt write, `Coach` create/link (`userId` first, then unique non-empty email match), `TeamMember` upserts (`TeamUser -> role_lead`, never counted as ride leader), and `UserTeamAccess` upserts (preserving higher existing role on same team and preserving unrelated teams) inside DynamoDB `TransactWriteItems` (`FR-020-AC-1`, `FR-020-AC-2`, `FR-020-AC-6`, `FR-020-AC-7`).
- [x] Update `CognitoIdentityAdapter` to delete stale `custom:teamId` via `AdminDeleteUserAttributesCommand` when transitioning to multi-team/org-wide and remove superseded Cognito groups (`FR-020-AC-2`).
- [x] Make `EventPublisher.publish('InvitationAccepted', ...)` resilient (log errors without rolling back provisioned access) and include full `teamAssignments`.
- [x] Write service, adapter, and route tests tagged with `trace("FR-020-AC-1")` through `trace("FR-020-AC-7")`.

## Deliverables

- Updated `onboarding-service.ts`, `invitation-dynamo-repository.ts`, `cognito-identity-adapter.ts`, and `onboarding/routes.ts` with `>= 95%` coverage.

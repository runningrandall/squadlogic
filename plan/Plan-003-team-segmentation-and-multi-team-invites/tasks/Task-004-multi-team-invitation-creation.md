---
id: Task-004
title: "FR-019 — Multi-team staff Invitation creation, anti-escalation, and strict subset listing/revocation"
type: Task
status: todo
track: B
priority: P0
relationships:
  - target: "ix://squadlogic/squadlogic/Task-001"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-019"
    type: "references"
  - target: "ix://squadlogic/squadlogic/NFR-006"
    type: "references"
---

# Task-004: FR-019 — Multi-team staff Invitation creation, anti-escalation, and strict subset listing/revocation

## Scope

Extend the staff-only Invitation domain model, ElectroDB entity, repository, and `OnboardingService` for 1..25 `{ teamId, teamName, role }` assignments plus optional `orgRole`, enforcing strict per-team anti-escalation on creation, collision-checked invite codes, and strict **subset** visibility and revocation on `GET` and `DELETE /invitations`.

## Subtasks

- [ ] Extend `Invitation` domain (`backend/src/domain/invitation.ts`) and `InvitationEntity` (`backend/src/entities/invitation.ts`) with `teamAssignments` (staff roles only — rejecting `Athlete`) and `orgRole`, plus a transparent normalizer for legacy `{ teamId, teamName, role }` records (`FR-019-AC-6`, `FR-019-CON-2`).
- [ ] Add Zod validation on `POST /invitations`: require `orgRole` and/or `1..25` unique `teamAssignments`, reject mixed legacy + `teamAssignments` payloads, enforce `maxUses` in `1..100` (forced to `1` when `email` is set) and `expiresInDays` in `1..90` (default `14`) (`FR-019-AC-1`, `FR-019-AC-2`, `FR-019-CON-1`).
- [ ] Add collision check via `byCode` GSI when generating invite codes (up to 3 retries).
- [ ] Validate every `teamId` exists in `organizationId` (`404`) and verify caller holds authority and sufficient role rank on `orgRole` and every `{ teamId, role }` (`403`), expanding route access to include `TeamManager` (`FR-019-AC-3`, `FR-019-AC-4`).
- [ ] Enforce strict **subset** rule on both `GET /invitations` and `DELETE /invitations/:invitationId` for `TeamAdmin`/`TeamManager` callers so multi-team invites with sibling-team or higher roles are never leaked or revocable (`FR-019-AC-5`).
- [ ] Write domain, repository, service, and route tests tagged with `trace("FR-019-AC-1")` through `trace("FR-019-AC-6")`.

## Deliverables

- Updated `invitation` domain/entity/repository, `onboarding-service.ts`, and `onboarding/routes.ts` with `>= 95%` coverage.

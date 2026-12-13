---
id: Task-004
title: "FR-019 — Multi-team Invitation entity, Zod validation, and anti-escalation creation"
type: Task
status: todo
track: B
priority: P0
relationships:
  - target: "ix://switchback/squadlogic/Task-001"
    type: "depends_on"
  - target: "ix://switchback/squadlogic/FR-019"
    type: "references"
  - target: "ix://switchback/squadlogic/NFR-006"
    type: "references"
---

# Task-004: FR-019 — Multi-team Invitation entity, Zod validation, and anti-escalation creation

## Scope

Extend the Invitation domain model, ElectroDB entity, repository, and `OnboardingService.createInvitation` / `listInvitations` to support 1..25 `{ teamId, teamName, role }` assignments plus optional `orgRole`, enforcing strict per-team anti-escalation checks while normalizing legacy single-`teamId` records transparently.

## Subtasks

- [ ] Extend `Invitation` domain (`backend/src/domain/invitation.ts`) and `InvitationEntity` (`backend/src/entities/invitation.ts`) with `teamAssignments` and `orgRole`, plus a normalizer for legacy `{ teamId, teamName, role }` records (`FR-019-AC-5`, `FR-019-CON-2`).
- [ ] Add Zod schema validation for `POST /invitations` requiring `orgRole` and/or non-empty `teamAssignments` (max 25, unique `teamId`s) and forcing `maxUses = 1` when `email` is provided (`FR-019-AC-1`, `FR-019-AC-2`, `FR-019-CON-1`).
- [ ] Validate every `teamId` belongs to `organizationId` (`404 Not Found` otherwise) and verify inviter holds authority and sufficient role rank on every requested team and `orgRole` (`403 Forbidden` otherwise) (`FR-019-AC-3`, `FR-019-AC-4`).
- [ ] Filter `GET /invitations` for team-scoped admins to show only invitations intersecting their authorized teams.
- [ ] Write domain, repository, service, and route tests tagged with `trace("FR-019-AC-1")` through `trace("FR-019-AC-5")`.

## Deliverables

- Updated `invitation` domain/entity/repository, `onboarding-service.ts`, and `onboarding/routes.ts` with >= 95% coverage.

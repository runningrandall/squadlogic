---
id: Task-005
title: "FR-020 — Invitation acceptance auto-provisioning for profiles and multi-team memberships"
type: Task
status: todo
track: B
priority: P0
relationships:
  - target: "ix://switchback/squadlogic/Task-004"
    type: "depends_on"
  - target: "ix://switchback/squadlogic/FR-020"
    type: "references"
  - target: "ix://switchback/squadlogic/NFR-006"
    type: "references"
---

# Task-005: FR-020 — Invitation acceptance auto-provisioning for profiles and multi-team memberships

## Scope

Upgrade `OnboardingService.acceptInvitation` so accepting a single- or multi-team invitation idempotently creates or links the user's `Coach` or `Athlete` profile, upserts `UserTeamAccess` and `TeamMember` rows for every invited team without clobbering existing memberships, updates Cognito groups/org attributes, and publishes the enriched `InvitationAccepted` event.

## Subtasks

- [ ] Implement idempotent profile lookup/creation by case-insensitive email in `organizationId` (`Coach` for staff roles, `Athlete` for Athlete-only invites) (`FR-020-AC-1`, `FR-020-AC-2`, `FR-020-AC-3`).
- [ ] Implement role mapping (`TeamAdmin` -> `head_coach`, `TeamManager` -> `manager`, `RideLeader`/`TeamUser` -> `assistant_coach`, `Athlete` -> `player`) and idempotent `TeamMember` + `UserTeamAccess` upsert loop across all `teamAssignments`.
- [ ] Ensure existing memberships on unrelated teams remain untouched when accepting an additional invitation (`FR-020-AC-3`).
- [ ] Update Cognito `assignUserOrganization` with `organizationId` and highest effective role across all active memberships (omitting `custom:teamId` for multi-team users).
- [ ] Verify negative acceptance paths (wrong email `403`, expired/revoked/exhausted `400`) mutate zero records (`FR-020-AC-4`, `FR-020-AC-5`).
- [ ] Add service and route tests tagged with `trace("FR-020-AC-1")` through `trace("FR-020-AC-5")`.

## Deliverables

- Updated `backend/src/application/onboarding-service.ts`, `backend/src/handlers/onboarding/routes.ts`, and comprehensive tests.

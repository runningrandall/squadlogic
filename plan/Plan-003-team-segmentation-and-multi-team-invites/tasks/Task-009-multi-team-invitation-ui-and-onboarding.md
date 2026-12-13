---
id: Task-009
title: "FR-019 / FR-020 — Multi-team per-team-role TeamInvitationsPanel and onboarding confirmation"
type: Task
status: todo
track: D
priority: P1
relationships:
  - target: "ix://squadlogic/squadlogic/Task-004"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/Task-005"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/Task-006"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-019"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-020"
    type: "references"
---

# Task-009: FR-019 / FR-020 — Multi-team per-team-role TeamInvitationsPanel and onboarding confirmation

## Scope

Upgrade the reusable `TeamInvitationsPanel` component for staff-only multi-team per-team-role assignment building and update `/onboarding/page.tsx` so both new and same-org existing staff can accept multi-team invitations via `POST /onboarding/join` and view all provisioned team-role links.

## Subtasks

- [ ] Refactor `frontend/src/components/team-invitations-panel.tsx` into a multi-team assignment builder where each checked authorized team has its own staff role dropdown (`TeamAdmin`, `TeamManager`, `RideLeader`, `TeamUser` — excluding `Athlete`) filtered to roles `<=` the inviter's effective role on that team, plus optional `orgRole` picker for `OrgAdmin`/`OrgManager` (`FR-019-AC-7`).
- [ ] Add `defaultTeamId?: string` prop on `TeamInvitationsPanel` so team pages (wired in `Task-008`) pre-select `:teamId` while allowing additional authorized teams.
- [ ] Render team-role badges on every row of the invitations table (supporting both `teamAssignments` and legacy single-`teamId` items).
- [ ] Update `frontend/src/app/onboarding/page.tsx` to allow already-onboarded same-org users arriving with `?invite=<code>` or pending invitations to accept via `POST /onboarding/join` without auto-redirecting away, and render every provisioned team + role with direct `/teams/[teamId]` links (`FR-020-AC-8`).
- [ ] Add Vitest component tests tagged with `trace("FR-019-AC-7")` and `trace("FR-020-AC-8")`.

## Deliverables

- Updated `frontend/src/components/team-invitations-panel.tsx`, `frontend/src/app/onboarding/page.tsx`, and Vitest suites.

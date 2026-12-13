---
id: Task-009
title: "FR-019 / FR-020 — Multi-team per-team-role invitation UI and onboarding confirmation"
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

# Task-009: FR-019 / FR-020 — Multi-team per-team-role invitation UI and onboarding confirmation

## Scope

Upgrade `TeamInvitationsPanel` to allow selecting multiple teams with an independent per-team role selector (restricted to roles the inviter can grant on each team) and optional org-level role for org admins, plus update `/onboarding` to display all provisioned teams and roles upon acceptance.

## Subtasks

- [ ] Refactor `frontend/src/components/team-invitations-panel.tsx` to render a multi-team checklist/row builder where each checked team has its own role dropdown (`TeamAdmin`, `TeamManager`, `RideLeader`, `TeamUser`, `Athlete`) filtered to roles <= the inviter's effective role on that team (`FR-019-AC-6`).
- [ ] Support optional `defaultTeamId` prop so opening the invite panel from `/teams/[teamId]/coaches` or `/teams/[teamId]/roster` pre-selects `:teamId` while allowing additional authorized teams to be added.
- [ ] Render team-role assignment badges on every row of the pending/accepted invitations table (handling both new `teamAssignments` and legacy single-`teamId` invitations).
- [ ] Update `frontend/src/app/onboarding/page.tsx` to display every team and per-team role provisioned on `POST /invitations/accept` with direct workspace navigation links.
- [ ] Add Vitest component tests tagged with `trace("FR-019-AC-6")` and onboarding acceptance rendering tests.

## Deliverables

- Updated `TeamInvitationsPanel` component, updated `/onboarding/page.tsx`, and frontend unit tests.

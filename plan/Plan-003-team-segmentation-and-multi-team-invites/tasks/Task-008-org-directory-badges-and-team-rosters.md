---
id: Task-008
title: "FR-018 — Organization directory badges, team filters, and team roster linking"
type: Task
status: todo
track: D
priority: P1
relationships:
  - target: "ix://switchback/squadlogic/Task-002"
    type: "depends_on"
  - target: "ix://switchback/squadlogic/Task-006"
    type: "depends_on"
  - target: "ix://switchback/squadlogic/FR-018"
    type: "references"
---

# Task-008: FR-018 — Organization directory badges, team filters, and team roster linking

## Scope

Update `/athletes` ("All Athletes") and `/coaches` ("All Coaches & Invites") to clearly indicate Organization Directory scope, render multi-team membership badges, filter by accessible teams (or unassigned), and provide team-scoped roster/coach management links on `/teams/[teamId]/roster` and `/teams/[teamId]/coaches`.

## Subtasks

- [ ] Update `/athletes/page.tsx` and `/coaches/page.tsx` with explicit "Organization Directory" headings, per-person team membership badges (showing team name + role), and a team filter dropdown (`All Authorized Teams`, specific teams, `Unassigned`) (`FR-018-AC-5`).
- [ ] Allow OrgAdmin/OrgManager to add/remove a coach or athlete across multiple teams directly from the directory detail view without duplicating the person record.
- [ ] Update `/teams/[teamId]/roster/page.tsx` and `/teams/[teamId]/coaches/page.tsx` to display strictly `:teamId` members with their team-specific role and offer "Add existing org member" + "Invite to team" actions gated by per-team `RoleGuard`.
- [ ] Add Vitest component tests tagged with `trace("FR-018-AC-5")`.

## Deliverables

- Updated `/athletes`, `/coaches`, `/teams/[teamId]/roster`, and `/teams/[teamId]/coaches` pages plus unit tests.

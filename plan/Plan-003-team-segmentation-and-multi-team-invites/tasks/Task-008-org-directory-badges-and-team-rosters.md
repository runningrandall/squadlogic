---
id: Task-008
title: "FR-018 — Organization directory badges, team filters, and team roster/coaches integration"
type: Task
status: todo
track: D
priority: P1
relationships:
  - target: "ix://squadlogic/squadlogic/Task-002"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/Task-006"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/Task-009"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-018"
    type: "references"
---

# Task-008: FR-018 — Organization directory badges, team filters, and team roster/coaches integration

## Scope

Update `/athletes` ("All Athletes") and `/coaches` ("All Coaches & Invites") with Organization Directory headers, multi-team badges, and authorized team filters, and integrate `TeamInvitationsPanel` (`defaultTeamId`) and existing-member linking into `/teams/[teamId]/roster` and `/teams/[teamId]/coaches` (sole editor of these pages — no conflict with `Task-009`).

## Subtasks

- [ ] Update `frontend/src/app/(dashboard)/athletes/page.tsx` and `coaches/page.tsx` with explicit `"Organization Directory"` badge headers, per-person team membership badges (`teamName · role`), and a team filter dropdown (`All Authorized Teams`, specific teams, plus `Unassigned` for org-wide roles) (`FR-018-AC-6`).
- [ ] Allow `OrgAdmin`/`OrgManager` to add/remove a coach or athlete across multiple teams from detail views without creating duplicate profiles.
- [ ] Update `frontend/src/app/(dashboard)/teams/[teamId]/roster/page.tsx` and `coaches/page.tsx` to display strictly `:teamId` members with team-specific roles, mount `TeamInvitationsPanel` with `defaultTeamId={teamId}` on `/teams/[teamId]/coaches`, and gate `"Add Existing Member"` / `"Invite Staff"` actions with per-team `RoleGuard`.
- [ ] Add Vitest component tests tagged with `trace("FR-018-AC-6")`.

## Deliverables

- Updated `/athletes`, `/coaches`, `/teams/[teamId]/roster`, and `/teams/[teamId]/coaches` pages plus Vitest suites.

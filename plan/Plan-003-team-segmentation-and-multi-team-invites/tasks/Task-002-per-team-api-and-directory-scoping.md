---
id: Task-002
title: "FR-021 / FR-018 — Enforce per-team scoping on teams, team routes, and org directories"
type: Task
status: todo
track: A
priority: P0
relationships:
  - target: "ix://switchback/squadlogic/Task-001"
    type: "depends_on"
  - target: "ix://switchback/squadlogic/FR-018"
    type: "references"
  - target: "ix://switchback/squadlogic/FR-021"
    type: "references"
  - target: "ix://switchback/squadlogic/NFR-006"
    type: "references"
---

# Task-002: FR-021 / FR-018 — Enforce per-team scoping on teams, team routes, and org directories

## Scope

Wire per-team access filtering and role checks across `/teams`, all `/teams/:teamId/*` route groups, and organization-level `/athletes` and `/coaches` directory endpoints so non-org-level users only view and mutate data belonging to their authorized teams.

## Subtasks

- [ ] Filter `GET /teams` and `GET /teams/:teamId` to return only teams authorized in the caller's `TeamAccessContext` (`FR-021-AC-1`, `FR-021-AC-3`).
- [ ] Apply per-team authorization hook across all `/teams/:teamId/*` handlers (roster, coaches, groups, ride-groups, schedule/events, practice-planning, attendance/trailhead, strava, integrations/teams-sync, branding, time-trials, skills, challenges, petitions, rulesets) (`NFR-006-AC-1`, `FR-021-AC-2`).
- [ ] Enrich `GET /athletes` and `GET /coaches` with `teamMemberships: Array<{ teamId, teamName, role, status }>` and support `?teamId=<id|unassigned|all>` filtering (`FR-018-AC-1`).
- [ ] Filter `GET /athletes` and `GET /coaches` to the caller's authorized `teamIds` for non-org-wide users, returning `403 Forbidden` if an unauthorized `?teamId=` is requested (`FR-018-AC-2`, `FR-018-AC-3`).
- [ ] Verify removing a member from `team-a` via `DELETE /teams/:teamId/members/:id` leaves the org profile and other teams' memberships untouched, and synchronizes `UserTeamAccess` revocation when applicable (`FR-018-AC-4`).
- [ ] Add negative cross-team route tests with `trace("FR-018-AC-*")`, `trace("FR-021-AC-*")`, and `trace("NFR-006-AC-1")`.

## Deliverables

- Updated handlers and services for `teams`, `athletes`, `coaches`, `team-members`, and all `/teams/:teamId/*` route plugins plus full unit/route test coverage.

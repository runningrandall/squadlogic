---
id: Task-006
title: "FR-016 / FR-021 — Segmented sidebar, team-aware RoleGuard, and legacy route redirectors"
type: Task
status: todo
track: C
priority: P0
relationships:
  - target: "ix://squadlogic/squadlogic/Task-002"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-016"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-021"
    type: "references"
---

# Task-006: FR-016 / FR-021 — Segmented sidebar, team-aware RoleGuard, and legacy route redirectors

## Scope

Refactor the dashboard navigation shell into clear **Organization** and **Team Workspace** sections, hydrate per-team memberships into `AuthContext` and `RoleGuard`, preserve the active section when switching teams, persist/clear `lastSelectedTeamId` safely, and turn legacy top-level operational routes into context-aware redirectors/choosers.

## Subtasks

- [ ] Extend `AuthContext` to fetch `GET /onboarding/me` and expose `orgRole`, `teamMemberships`, and `getEffectiveRole(teamId?)`; update `RoleGuard` to evaluate against the active route's `:teamId` role (`FR-021-AC-6`).
- [ ] Update `NavProvider` to validate/persist `lastSelectedTeamId` per user and clear it on sign-out (`FR-016-AC-6`).
- [ ] Refactor `frontend/src/app/(dashboard)/layout.tsx` into **Organization** (`Dashboard`, `Teams`, `All Athletes`, `All Coaches & Invites`) and **Team Workspace** (`/teams/[teamId]/*` including `Schedule & Plans`, `Practice Plans`, `Trailhead Check-In`, `Strava Sync`, `Communications`, `Race Day`, `Petitions`, `League Rulesets`, plus existing team links) (`FR-016-AC-1`).
- [ ] Update team switcher `handleTeamChange` to preserve the current `/teams/[oldTeamId]/[section]` sub-path when switching teams (`FR-016-AC-2`), and update mobile header Trailhead quick-action link.
- [ ] Build reusable `TeamRouteRedirector` component and replace top-level `/schedule`, `/trailhead`, `/strava`, `/communications`, `/race-day`, `/race-day/lap-tapper`, `/race-day/results`, and `/race-day/branding` pages with redirect/chooser pages that never silently load `teams[0]` for multi-team users (`FR-016-AC-3`, `FR-016-AC-4`, `FR-016-AC-5`).
- [ ] Add Vitest component tests tagged with `trace("FR-016-AC-1")` through `trace("FR-016-AC-6")` and `trace("FR-021-AC-6")`.

## Deliverables

- Updated `auth-context.tsx`, `role-guard.tsx`, `nav-context.tsx`, `(dashboard)/layout.tsx`, `TeamRouteRedirector.tsx`, legacy redirect pages, and frontend unit tests.

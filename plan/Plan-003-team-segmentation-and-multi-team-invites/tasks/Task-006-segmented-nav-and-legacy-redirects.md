---
id: Task-006
title: "FR-016 / FR-021 — Frontend Enablement: AuthContext memberships, team-aware RoleGuard, and TeamRouteRedirector"
type: Task
status: todo
track: C
priority: P0
relationships:
  - target: "ix://squadlogic/squadlogic/Task-001"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/Task-002"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-016"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-021"
    type: "references"
---

# Task-006: FR-016 / FR-021 — Frontend Enablement: AuthContext memberships, team-aware RoleGuard, and TeamRouteRedirector

## Scope

Build the non-breaking frontend enablement layer BEFORE route cutover (zero 404 risk): hydrate `orgRole` and `teamMemberships` from `GET /onboarding/status`, make `RoleGuard` evaluate per-team role, persist/validate/clear `lastSelectedTeamId` in `NavProvider`, and build the reusable `TeamRouteRedirector` component.

## Subtasks

- [ ] Extend `AuthContext` (`frontend/src/lib/auth-context.tsx`) to fetch `GET /onboarding/status`, expose `orgRole`, `teamMemberships`, and `getEffectiveRole(teamId?)`, await offline IndexedDB cleanup on sign-out, and trigger active-membership IndexedDB purge on membership refresh (`FR-021-AC-6`, `FR-017-AC-6`).
- [ ] Update `RoleGuard` (`frontend/src/components/role-guard.tsx`) to evaluate permissions against `getEffectiveRole(activeTeamId)` whenever rendered inside `/teams/[teamId]/*` (`FR-021-AC-6`).
- [ ] Update `NavProvider` (`frontend/src/lib/nav-context.tsx`) to persist `lastSelectedTeamId` keyed by `(userId, organizationId)`, discard stale IDs absent from `GET /teams`, and clear storage on sign-out (`FR-016-AC-6`).
- [ ] Implement reusable `TeamRouteRedirector` component supporting: automatic redirect when `selectedTeam` is active or `teams.length === 1`, explicit team chooser when `teams.length >= 2` (zero `teams[0]` API calls), empty-state `/teams` link when `teams.length === 0` with org, `/onboarding` redirect when no org, and offline `lastSelectedTeamId` resolution (`FR-016-AC-3`, `FR-016-AC-4`, `FR-016-AC-5`, `FR-017-AC-8`).
- [ ] Add Vitest component tests tagged with `trace("FR-016-AC-3")`..`trace("FR-016-AC-6")` and `trace("FR-021-AC-6")`.

## Deliverables

- Updated `auth-context.tsx`, `role-guard.tsx`, `nav-context.tsx`, new `team-route-redirector.tsx`, and Vitest suites.

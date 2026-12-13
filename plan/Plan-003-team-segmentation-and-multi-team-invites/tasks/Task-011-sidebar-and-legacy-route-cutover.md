---
id: Task-011
title: "FR-016 — Segmented sidebar, legacy route cutover, and internal link cleanup"
type: Task
status: todo
track: C
priority: P0
relationships:
  - target: "ix://squadlogic/squadlogic/Task-007"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-016"
    type: "references"
---

# Task-011: FR-016 — Segmented sidebar, legacy route cutover, and internal link cleanup

## Scope

Executed strictly AFTER `Task-007` creates all `/teams/[teamId]/*` target pages (zero 404 window): refactor the dashboard sidebar and mobile drawer into **Organization** vs **Team Workspace**, switch legacy top-level operational routes to `TeamRouteRedirector`, and eliminate every remaining `teams[0]` fallback and hardcoded legacy link across the app.

## Subtasks

- [ ] Refactor `frontend/src/app/(dashboard)/layout.tsx` into **Organization** (`Dashboard`, `Teams`, `All Athletes`, `All Coaches & Invites`) and **Team Workspace** (`/teams/[teamId]/*` covering all 17 team links) (`FR-016-AC-1`).
- [ ] Update team switcher `handleTeamChange` to preserve section routes (`/strava`, `/race-day/lap-tapper`) and fall back to parent collection routes when switching from entity-detail URLs (`/groups/[groupId]` -> `/groups`) (`FR-016-AC-2`).
- [ ] Update mobile header brand logo link and Trailhead quick-action button in `layout.tsx` to route to `/teams/[selectedTeamId]/trailhead` when a team is active (`FR-016-AC-7`).
- [ ] Replace top-level `/schedule`, `/trailhead`, `/strava`, `/communications`, `/race-day`, `/race-day/lap-tapper`, `/race-day/results`, and `/race-day/branding` pages with `TeamRouteRedirector` wrappers (`FR-016-AC-3`, `FR-016-AC-4`, `FR-016-AC-5`).
- [ ] Remove `selectedTeam ?? teams[0]` fallback and legacy links in `frontend/src/app/(dashboard)/athletes/[athleteId]/training/page.tsx`, replace `/schedule` links in `practice-plans/page.tsx`, and update `backend/src/application/setup-checklist-service.ts` CTA hrefs and multi-team invitation checks.
- [ ] Add Vitest suites tagged with `trace("FR-016-AC-1")`, `trace("FR-016-AC-2")`, and `trace("FR-016-AC-7")`, and assert zero `selectedTeam ?? teams[0]` occurrences remain in `frontend/src/`.

## Deliverables

- Updated `layout.tsx`, legacy redirector pages, `athletes/[athleteId]/training/page.tsx`, `practice-plans/page.tsx`, `setup-checklist-service.ts`, and Vitest suites.

---
id: Task-007
title: "FR-017 — Team-scoped operational pages and IndexedDB teamId partitioning"
type: Task
status: todo
track: C
priority: P0
relationships:
  - target: "ix://switchback/squadlogic/Task-003"
    type: "depends_on"
  - target: "ix://switchback/squadlogic/Task-006"
    type: "depends_on"
  - target: "ix://switchback/squadlogic/FR-017"
    type: "references"
  - target: "ix://switchback/squadlogic/NFR-006"
    type: "references"
---

# Task-007: FR-017 — Team-scoped operational pages and IndexedDB teamId partitioning

## Scope

Move Strava Sync, Trailhead Check-In, Schedule & Plans, Communications, and Race Day (including Lap Tapper, Results, and Race Branding) under `/teams/[teamId]/*` bound strictly to route `params.teamId`, remove all `teams[0]` fallbacks and redundant inline team selectors, and partition offline IndexedDB caches by `teamId`.

## Subtasks

- [ ] Create `/teams/[teamId]/strava/page.tsx`, `/teams/[teamId]/trailhead/page.tsx`, `/teams/[teamId]/schedule/page.tsx`, and `/teams/[teamId]/communications/page.tsx` reading `teamId` strictly from route params (`FR-017-AC-1`).
- [ ] Create `/teams/[teamId]/race-day/page.tsx`, `/teams/[teamId]/race-day/lap-tapper/page.tsx`, `/teams/[teamId]/race-day/results/page.tsx`, and `/teams/[teamId]/race-day/branding/page.tsx` calling team-scoped Race Day endpoints and pre-binding `teamId` branding (`FR-017-AC-2`, `FR-017-AC-5`).
- [ ] Partition `frontend/src/lib/trailhead-offline-db.ts` and `frontend/src/lib/lap-tapper-offline-db.ts` caches and pending mutation queues by `teamId` so switching teams never renders cached athletes, medical cards, or laps from another team (`FR-017-AC-3`, `FR-017-AC-4`, `NFR-006-AC-3`).
- [ ] Reset in-memory component state whenever `params.teamId` changes across all operational pages.
- [ ] Add/update Vitest suites tagged with `trace("FR-017-AC-1")` through `trace("FR-017-AC-5")` and `trace("NFR-006-AC-3")`.

## Deliverables

- Team-scoped operational pages under `frontend/src/app/(dashboard)/teams/[teamId]/`, updated offline DB modules, and frontend unit tests.

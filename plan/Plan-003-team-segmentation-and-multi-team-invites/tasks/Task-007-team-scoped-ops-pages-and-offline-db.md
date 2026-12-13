---
id: Task-007
title: "FR-017 — Team-scoped operational pages, sw.js offline PWA routing, and IndexedDB partitioning"
type: Task
status: done
track: C
priority: P0
relationships:
  - target: "ix://squadlogic/squadlogic/Task-003"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/Task-006"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-017"
    type: "references"
  - target: "ix://squadlogic/squadlogic/NFR-006"
    type: "references"
---

# Task-007: FR-017 — Team-scoped operational pages, sw.js offline PWA routing, and IndexedDB partitioning

## Scope

Create all `/teams/[teamId]/*` operational pages bound strictly to route `params.teamId`, update `frontend/public/sw.js` and `manifest.json` so offline Trailhead and Lap Tapper work seamlessly under `/teams/[teamId]/*`, and partition IndexedDB stores by `(userId, organizationId, teamId)` with active-membership purge and `401`/`403`/`404` outbox quarantine.

## Subtasks

- [x] Create `/teams/[teamId]/strava/page.tsx`, `/teams/[teamId]/trailhead/page.tsx`, `/teams/[teamId]/schedule/page.tsx`, and `/teams/[teamId]/communications/page.tsx` reading `teamId` strictly from route params (omitting the inline team dropdown on `/communications`) (`FR-017-AC-1`).
- [x] Create `/teams/[teamId]/race-day/page.tsx`, `/teams/[teamId]/race-day/lap-tapper/page.tsx`, `/teams/[teamId]/race-day/results/page.tsx`, and `/teams/[teamId]/race-day/branding/page.tsx` (redirecting to `/teams/[teamId]/branding`) wired to team-scoped Race Day endpoints (`FR-017-AC-2`, `FR-017-AC-5`).
- [x] Upgrade `trailhead-offline-db.ts` and `lap-tapper-offline-db.ts` (bumping `DB_VERSION` and purging untagged legacy stores on upgrade): key all packs, sessions, and outbox mutations (including `attendance`) by `(userId, organizationId, teamId)`, enforce 24-hour TTL on both stores, implement `purgeUnauthorizedTeamCaches(userId, orgId, activeTeamIds)`, and quarantine non-retryable `401`/`403`/`404` outbox failures with user warnings (`FR-017-AC-6`, `FR-017-AC-7`, `FR-017-CON-1`).
- [x] Clear in-memory event, pack, and medical-card state whenever `params.teamId` changes on `/teams/[teamId]/trailhead` and `/teams/[teamId]/race-day/lap-tapper`.
- [x] Update `frontend/public/sw.js` (bump `CACHE_NAME`, cache `/teams/*/trailhead` and `/teams/*/race-day/lap-tapper` navigation shells) and verify `manifest.json` `start_url: "/trailhead"` launches offline via cached `lastSelectedTeamId` (`FR-017-AC-8`).
- [x] Add/update Vitest suites tagged with `trace("FR-017-AC-1")`, `trace("FR-017-AC-6")`, `trace("FR-017-AC-7")`, and `trace("FR-017-AC-8")`.

## Deliverables

- Team-scoped operational pages under `frontend/src/app/(dashboard)/teams/[teamId]/`, updated offline DB modules, updated `sw.js`/`manifest.json`, and Vitest suites.

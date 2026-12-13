---
id: Task-010
title: "FR-022 — Wire dynamic LeagueRuleset rider-to-leader ratio across backend and frontend"
type: Task
status: todo
track: C
priority: P1
relationships:
  - target: "ix://squadlogic/squadlogic/Task-007"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-022"
    type: "references"
---

# Task-010: FR-022 — Wire dynamic LeagueRuleset rider-to-leader ratio across backend and frontend

## Scope

Replace all remaining hardcoded `6` / `"6:1"` staffing ratio fallbacks and UI copy with dynamic resolution from `group.targetRatio ?? activeLeagueRuleset.maxRiderToLeaderRatio` and `Math.max(2, group.minLeaders ?? activeLeagueRuleset.minLeadersPerGroup)`.

## Subtasks

- [ ] Inject `LeagueRulesetService` (or ruleset resolution port) into `RideGroupBoardService` and `PracticePlanningService` to resolve each team's active `maxRiderToLeaderRatio` and `minLeadersPerGroup` dynamically (`FR-022-AC-1`, `FR-022-AC-2`, `FR-022-AC-3`).
- [ ] Replace hardcoded `"6:1 capacity"` alert text in `backend/src/application/practice-planning-service.ts` with `${effectiveRatio}:1 capacity` and expose `effectiveMaxRiderToLeaderRatio` in board & forecast payloads.
- [ ] Remove hardcoded `"6:1"` strings from `/teams/[teamId]/ride-groups/page.tsx`, `/teams/[teamId]/schedule/page.tsx`, and `/teams/[teamId]/practice-plans/page.tsx`, rendering `${ratio}:1` from API data (`FR-022-AC-5`).
- [ ] Verify boundary validation (`minLeadersPerGroup >= 2`, `maxRiderToLeaderRatio` in `2..20`) (`FR-022-AC-4`).
- [ ] Add backend & frontend unit tests tagged with `trace("FR-022-AC-1")` through `trace("FR-022-AC-5")`.

## Deliverables

- Updated `ride-group-board-service.ts`, `practice-planning-service.ts`, `group.ts`, frontend ride-groups/schedule/practice-plans pages, and automated tests.

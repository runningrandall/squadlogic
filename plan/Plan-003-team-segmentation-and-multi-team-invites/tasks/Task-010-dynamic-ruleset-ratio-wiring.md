---
id: Task-010
title: "FR-022 — Wire dynamic LeagueRuleset rider-to-leader ratio across backend, templates, and frontend"
type: Task
status: done
track: E
priority: P1
relationships:
  - target: "ix://squadlogic/squadlogic/FR-022"
    type: "references"
---

# Task-010: FR-022 — Wire dynamic LeagueRuleset rider-to-leader ratio across backend, templates, and frontend

## Scope

Independently parallelizable track replacing every remaining hardcoded `6` / `"6:1"` ratio fallback, template note, and UI label with dynamic resolution from `LeagueRulesetService.getEffectiveRuleset(organizationId, teamId)` and per-group overrides, while tightening group schema bounds (`targetRatio` in `2..20`, `minLeaders` in `2..6`).

## Subtasks

- [x] Inject `LeagueRulesetService` into `RideGroupBoardService` and `PracticePlanningService` to resolve each team's effective `maxRiderToLeaderRatio` and `minLeadersPerGroup` dynamically (with defensive clamping of legacy `< 2` records) (`FR-022-AC-1`, `FR-022-AC-2`, `FR-022-AC-3`).
- [x] Update `backend/src/domain/group.ts` (`CreateGroupSchema`, `UpdateGroupSchema`, `computeGroupCoverage`), `backend/src/handlers/ride-group-board/routes.ts` (`UpdateLeadersSchema`), `backend/src/adapters/league-ruleset-dynamo-repository.ts`, and `backend/src/application/setup-checklist-service.ts` to harmonize bounds (`targetRatio: 2..20`, `minLeaders: 2..6`), enforce `Math.max(2, minLeaders)`, and remove `?? 6` defaults (`FR-022-AC-4`, `FR-022-CON-1`).
- [x] Replace hardcoded `"6:1 capacity"` alerts in `practice-planning-service.ts` and hardcoded `"6:1"` safety notes in `backend/src/domain/practice-template.ts` with dynamic `${effectiveRatio}:1` / active-league wording (`FR-022-AC-2`).
- [x] Remove hardcoded `"6:1"` labels in `ride-groups/page.tsx`, `practice-plans/page.tsx`, and `schedule/page.tsx` (rendering `${ratio}:1` from API data) (`FR-022-AC-5`).
- [x] Add backend & frontend unit tests tagged with `trace("FR-022-AC-1")` through `trace("FR-022-AC-5")`.

## Deliverables

- Updated backend services/domain/adapters/routes, frontend pages, and unit tests.

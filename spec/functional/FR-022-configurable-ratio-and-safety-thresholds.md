---
id: FR-022
title: "Configurable rider-to-leader ratio and safety threshold resolution"
type: FR
relationships:
  - target: "ix://squadlogic/squadlogic/US-009"
    type: "satisfies"
  - target: "ix://squadlogic/squadlogic/FR-015"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/NFR-003"
    type: "depends_on"
---

# [FR-022] Configurable rider-to-leader ratio and safety threshold resolution

## Description

The system SHALL resolve rider-to-leader staffing ratios and minimum leader thresholds dynamically from each group's override or the team's active `LeagueRuleset` (`LeagueRulesetService.getEffectiveRuleset`) across all backend calculations, staffing alerts, built-in practice template applications, and frontend labels, eliminating hardcoded `6:1` ratio literals and `?? 6` fallbacks.

## Inputs

- Team's effective `LeagueRuleset` returned by `LeagueRulesetService.getEffectiveRuleset(organizationId, teamId)` (which resolves per-team override → organization default → preset default so an authoritative ruleset always exists)
- Optional per-group overrides (`group.targetRatio` in integer `[2, 20]`, `group.minLeaders` in integer `[2, 6]`)
- Group rider counts, forecasted practice turnout, and assigned adult ride-leader counts

## Outputs

- Effective `maxRiderToLeaderRatio` (integer `2..20`) and `minLeadersPerGroup` (integer `2..6`, floor `>= 2` per [NFR-003](../non-functional/NFR-003-security-constraints.md))
- Dynamically formatted staffing alerts, capacity summaries, and UI column/badge labels displaying `${effectiveRatio}:1`

## Behavior

- When computing ride-group coverage in `RideGroupBoardService`, the backend SHALL load the effective ruleset via `LeagueRulesetService.getEffectiveRuleset(organizationId, teamId)`, resolve each group's target ratio as `clamp(group.targetRatio ?? ruleset.maxRiderToLeaderRatio, 2, 20)`, and resolve minimum leaders as `Math.max(2, group.minLeaders ?? ruleset.minLeadersPerGroup)`.
- When computing pre-practice turnout forecasts and team-wide capacity in `PracticePlanningService`, the backend SHALL resolve every group's ratio and the team-wide fallback ratio from `LeagueRulesetService.getEffectiveRuleset(organizationId, teamId)` and expose `effectiveMaxRiderToLeaderRatio` in the forecast response.
- When `computeGroupCoverage` evaluates a group in `backend/src/domain/group.ts`, it SHALL require an explicit `targetRatio` and `minLeaders` (clamping legacy pre-existing items with `targetRatio < 2` to `2` and `minLeaders < 2` to `2`), treat `riderCount === 0` with `leaderCount >= minLeaders` as compliant, and flag `leaderCount < minLeaders` as understaffed.
- When formatting staffing alert messages or applying built-in practice templates (`practice-template.ts`), the backend SHALL interpolate the resolved `${effectiveRatio}:1` threshold (or generic active-league phrasing in static template definitions) rather than hardcoding `"6:1"`.
- When a team updates `LeagueRuleset.maxRiderToLeaderRatio`, the backend SHALL compute subsequent ride-group coverage checks and turnout forecasts using the updated value on the next request without caching stale ratios.
- If a caller submits `CreateGroupSchema`, `UpdateGroupSchema`, `UpdateLeadersSchema`, or `UpsertLeagueRulesetSchema` with a non-integer or out-of-range `targetRatio`/`maxRiderToLeaderRatio` (outside `[2, 20]`) or `minLeaders`/`minLeadersPerGroup` (outside `[2, 6]`), then the backend SHALL return HTTP `400 Bad Request` and persist no record.
- While rendering `/teams/[teamId]/ride-groups`, `/teams/[teamId]/schedule`, and `/teams/[teamId]/practice-plans`, the frontend SHALL display the active ratio dynamically (`${ratio}:1`) from API responses and active ruleset metadata and SHALL render zero hardcoded `"6:1"` strings.

## Constraints

| ID | Constraint | Type | Rationale | Validation |
|----|------------|------|-----------|------------|
| FR-022-CON-1 | Runtime code in `RideGroupBoardService`, `PracticePlanningService`, `domain/group.ts`, `league-ruleset-dynamo-repository.ts`, and operational UI pages SHALL contain zero hardcoded `"6:1"` display labels or `?? 6` runtime fallbacks | Architectural | Ensures non-NICA leagues and custom team rulesets are never evaluated or labeled with an incorrect ratio | Code Inspection & Unit Test |
| FR-022-CON-2 | All group and ruleset validation schemas SHALL preserve the Two-Adult safety floor (`minLeaders >= 2`) owned by [NFR-003](../non-functional/NFR-003-security-constraints.md) | Safety | Prevents single-adult youth rides under any ruleset configuration | Unit Test |

## Counterparts

- Backend: `backend/src/domain/group.ts`, `backend/src/domain/league-ruleset.ts`, `backend/src/domain/practice-template.ts`, `backend/src/adapters/league-ruleset-dynamo-repository.ts`, `backend/src/application/ride-group-board-service.ts`, `backend/src/application/practice-planning-service.ts`, `backend/src/application/setup-checklist-service.ts`, `backend/src/handlers/ride-group-board/routes.ts`
- Frontend: `frontend/src/app/(dashboard)/teams/[teamId]/{ride-groups,schedule,practice-plans}/page.tsx`

## Acceptance Criteria

| ID | Criteria | Verification |
|----|----------|--------------|
| FR-022-AC-1 | Given a team whose active `LeagueRuleset` sets `maxRiderToLeaderRatio: 8` and a group with no `targetRatio` override holding 16 riders and 2 leaders, when `RideGroupBoardService` evaluates coverage, then the group is reported as compliant (`8:1`) rather than flagged under `6:1`. | Test |
| FR-022-AC-2 | Given a team whose active `LeagueRuleset` sets `maxRiderToLeaderRatio: 5`, when `PracticePlanningService` computes a turnout forecast for 12 expected riders with 2 leaders, then the warning message cites `5:1` capacity (`10`) and `+1 leader(s) needed`, and zero `"6:1"` literals appear. | Test |
| FR-022-AC-3 | Given a group with `targetRatio: 4` inside a team with `maxRiderToLeaderRatio: 8` (and an org with zero persisted ruleset rows falling back to `getEffectiveRuleset` preset), then the overridden group uses `4:1`, sibling groups use `8:1`, and unconfigured orgs resolve cleanly without `NaN` or division by zero. | Test |
| FR-022-AC-4 | Given boundary inputs on group or ruleset schemas, then `targetRatio` `2` and `20` and `minLeaders` `2` and `6` succeed, while `targetRatio` `1`, `21`, `4.5` and `minLeaders` `1`, `7` return HTTP `400 Bad Request`. | Test |
| FR-022-AC-5 | Given `/teams/[teamId]/ride-groups`, `/teams/[teamId]/schedule`, and `/teams/[teamId]/practice-plans` render for a team configured with `maxRiderToLeaderRatio: 8`, then all ratio badges, alerts, and table headers display `8:1` and zero hardcoded `"6:1"` strings appear. | Test |

## Dependencies

- **Upstream**: [US-009](../usecase/US-009-configurable-league-staffing-ratios.md), [FR-015](./FR-015-squadlogic-domain-model.md), [NFR-003](../non-functional/NFR-003-security-constraints.md)
- **Downstream**: [Plan-003](../../plan/Plan-003-team-segmentation-and-multi-team-invites/plan.md)

---
id: FR-022
title: "Configurable rider-to-leader ratio and safety threshold resolution"
type: FR
relationships:
  - target: "ix://squadlogic/squadlogic/StR-002"
    type: "traces_to"
  - target: "ix://squadlogic/squadlogic/FR-015"
    type: "depends_on"
---

# [FR-022] Configurable rider-to-leader ratio and safety threshold resolution

## Description

The system SHALL resolve rider-to-leader staffing ratios and minimum leader thresholds dynamically from each group's override or the team's active `LeagueRuleset` (`maxRiderToLeaderRatio`, `minLeadersPerGroup`) across all backend calculations, staffing alerts, and frontend labels, eliminating hardcoded `6:1` ratio literals and fallbacks.

## Inputs

- Team's active `LeagueRuleset` (per-team override if present, otherwise organization default ruleset)
- Optional per-group overrides (`group.targetRatio`, `group.minLeaders`)
- Group rider counts, forecasted practice turnout, and assigned leader counts

## Outputs

- Effective `maxRiderToLeaderRatio` (integer `2..20`) and `minLeadersPerGroup` (`>= 2`) resolved for every ride group and team-wide forecast
- Dynamically formatted staffing alerts, capacity summaries, and UI column/badge labels reflecting `${effectiveRatio}:1` (never hardcoded `"6:1"`)

## Behavior

- When computing ride-group coverage in `RideGroupBoardService`, the backend SHALL resolve each group's target ratio as `group.targetRatio ?? activeRuleset.maxRiderToLeaderRatio` and minimum leaders as `Math.max(2, group.minLeaders ?? activeRuleset.minLeadersPerGroup)`.
- When computing pre-practice turnout forecasts and team-wide capacity in `PracticePlanningService`, the backend SHALL load the team's active `LeagueRuleset` and resolve every group's ratio and the team-wide fallback ratio from `activeRuleset.maxRiderToLeaderRatio` rather than a hardcoded constant.
- When formatting staffing alert messages (group-level or team-wide), the backend SHALL interpolate the resolved `${ratio}:1` threshold instead of hardcoding `"6:1"`.
- When rendering Ride Groups (`/teams/[teamId]/ride-groups`), Schedule & Plans (`/teams/[teamId]/schedule`), and Practice Plans (`/teams/[teamId]/practice-plans`), the frontend SHALL display the active ratio dynamically (for example `${ratio}:1 Ratio Compliant`, `${ratio}:1 Ratio Warning`) from API responses and active ruleset metadata rather than hardcoding `"6:1"`.
- If a team updates its `LeagueRuleset.maxRiderToLeaderRatio` (for example from `6` to `8` or `5`), then subsequent ride-group coverage checks, turnout forecasts, and UI labels SHALL immediately reflect the updated ratio without code changes or redeployment.
- If a group or ruleset specifies `minLeaders < 2` or `maxRiderToLeaderRatio` outside `[2, 20]`, then the backend SHALL reject the mutation with HTTP `400 Bad Request` and preserve the Two-Adult Rule floor (`minLeadersPerGroup >= 2`).

## Constraints

| ID | Constraint | Type | Validation |
|----|------------|------|------------|
| FR-022-CON-1 | Zero hardcoded `"6:1"` display labels or `?? 6` runtime fallbacks in `RideGroupBoardService`, `PracticePlanningService`, or team operational UI views | Architectural | Code Inspection & Unit Test |
| FR-022-CON-2 | Two-Adult youth safety floor (`minLeadersPerGroup >= 2`) remains non-overridable across all rulesets and group overrides | Safety | Unit Test |

## Acceptance Criteria

| ID | Criteria | Verification |
|----|----------|--------------|
| FR-022-AC-1 | Given a team whose active `LeagueRuleset` sets `maxRiderToLeaderRatio: 8` and a group with no `targetRatio` override holding 16 riders and 2 leaders, when `RideGroupBoardService` evaluates coverage, then the group is reported as ratio-compliant (`8:1`) rather than flagged under a hardcoded `6:1` limit. | Test |
| FR-022-AC-2 | Given a team whose active `LeagueRuleset` sets `maxRiderToLeaderRatio: 5`, when `PracticePlanningService` computes a turnout forecast for 12 expected riders with 2 leaders, then the warning message cites `5:1` capacity (`10`) and `+1 leader(s) needed` rather than `"6:1"`. | Test |
| FR-022-AC-3 | Given a group with an explicit `targetRatio: 4` override inside a team with `LeagueRuleset.maxRiderToLeaderRatio: 8`, when coverage is evaluated, then the group uses `4:1` while sibling groups without overrides use `8:1`. | Test |
| FR-022-AC-4 | Given an attempt to configure `minLeadersPerGroup: 1` or `maxRiderToLeaderRatio: 25`, when validated, then the backend rejects the request with HTTP `400 Bad Request`. | Test |
| FR-022-AC-5 | Given `/teams/[teamId]/ride-groups`, `/teams/[teamId]/schedule`, and `/teams/[teamId]/practice-plans` render for a team configured with `maxRiderToLeaderRatio: 8`, then all ratio badges, warnings, and table headers display `8:1` and zero hardcoded `"6:1"` strings appear. | Test |

## Dependencies

- **Upstream**: [FR-015](./FR-015-squadlogic-domain-model.md), [StR-002](../stakeholder/StR-002-team-workspace-segmentation-and-multi-team-access.md)
- **Downstream**: [Plan-003](../../plan/Plan-003-team-segmentation-and-multi-team-invites/plan.md)

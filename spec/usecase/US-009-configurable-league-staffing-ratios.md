---
id: US-009
title: "Apply configurable league and group rider-to-leader ratios dynamically"
type: US
relationships:
  - target: "ix://squadlogic/squadlogic/StR-002"
    type: "traces_to"
---

# [US-009] Apply configurable league and group rider-to-leader ratios dynamically

## Story

**As a** head coach or league administrator configuring team safety rules
**I want** ride-group coverage checks, turnout forecasts, staffing alerts, and workspace labels to use my team's configured rider-to-leader ratio and minimum leaders per group
**So that** non-NICA leagues, cyclocross/gravel clubs, or stricter youth squads are evaluated accurately without hardcoded `6:1` limits.

## Context

SquadLogic's `LeagueRuleset` already stores `maxRiderToLeaderRatio` (`2–20`) and `minLeadersPerGroup` (`>= 2`) per organization and per team, yet Ride Group coverage, Practice Planning turnout forecasts, built-in practice template safety notes, and several dashboard labels still hardcode `6` or `"6:1"`.

## Acceptance Examples (Illustrative)

### US-009-EX-1: Team configured for 8:1 evaluates compliance against 8:1

- **Given** a gravel club sets `maxRiderToLeaderRatio = 8` on its active `LeagueRuleset`
- **When** a coach opens Ride Groups or Turnout Forecast with 16 riders and 2 leaders
- **Then** the squad is shown as `8:1` compliant with zero false `6:1` warnings

### US-009-EX-2: Per-group stricter ratio override

- **Given** a beginner squad sets a per-group `targetRatio = 4` inside an `8:1` team
- **When** coverage is evaluated for that squad
- **Then** that squad is checked against `4:1` while sibling squads use `8:1`

## Dependencies (Contextual)

**Upstream**: [StR-002](../stakeholder/StR-002-team-workspace-segmentation-and-multi-team-access.md), [FR-015](../functional/FR-015-squadlogic-domain-model.md). **Downstream**: [FR-022](../functional/FR-022-configurable-ratio-and-safety-thresholds.md).

## Priority and Risk (Informative)

Priority: **P1 (Medium-High)**. Risk if unmet: non-6:1 leagues receive inaccurate staffing alerts and misleading compliance labels.

## Traceability (Informative)

Traces to [StR-002](../stakeholder/StR-002-team-workspace-segmentation-and-multi-team-access.md); drives [FR-022](../functional/FR-022-configurable-ratio-and-safety-thresholds.md).

---
id: US-006
title: "Distinguish organization people directories from team-scoped rosters and coach lists"
type: US
relationships:
  - target: "ix://squadlogic/squadlogic/StR-002"
    type: "traces_to"
---

# [US-006] Distinguish organization people directories from team-scoped rosters and coach lists

## Story

**As an** organization administrator or multi-team coach
**I want** organization-wide Athlete and Coach directories to be clearly separated from each team's Roster and Coaches list, with visible team membership badges
**So that** I can manage people who span multiple teams at the organization level while running day-to-day roster operations strictly inside each team.

## Context

Athletes and coaches legitimately belong to multiple teams within a club (for example, a coach mentoring both middle school and high school squads, or a rider participating in both regular season and winter gravel training). Previously, having both top-level "Athletes" / "Coaches" and nested "Roster" / "Coaches" without clear section boundaries made it unclear whether edits or views affected one team or the entire organization, and allowed team-scoped users to browse org-wide lists containing people from unrelated teams.

## Acceptance Examples (Illustrative)

### US-006-EX-1: Organization admin views multi-team memberships in directory

- **Given** Coach Maya belongs to "Lehi High Pioneers" as `TeamAdmin` and "Lehi Middle School" as `RideLeader`
- **When** an OrgAdmin opens Organization -> All Coaches
- **Then** Coach Maya appears once with membership badges for both teams and can be filtered by team or multi-team status

### US-006-EX-2: Team-scoped coach sees only authorized teams' people

- **Given** Coach Sam is assigned only to "Lehi Middle School"
- **When** Coach Sam opens Organization -> All Athletes or All Coaches
- **Then** Coach Sam sees only athletes and coaches belonging to "Lehi Middle School" and sees zero people exclusive to "Lehi High Pioneers"

### US-006-EX-3: Team Roster shows strictly the selected team's members

- **Given** "Lehi High Pioneers" is the active team workspace
- **When** a manager opens Team Workspace -> Roster or Coaches
- **Then** only members enrolled in "Lehi High Pioneers" appear with their role on that team

## Dependencies (Contextual)

**Upstream**: [StR-002](../stakeholder/StR-002-team-workspace-segmentation-and-multi-team-access.md). **Downstream**: [FR-018](../functional/FR-018-org-directories-and-multi-team-roster-views.md) and [FR-021](../functional/FR-021-per-team-authorization-and-scoping.md).

## Priority and Risk (Informative)

Priority: **P1 (High)**. Risk if unmet: team-scoped coaches view or modify athletes and medical records belonging to sibling teams outside their authority, or duplicate people across rosters.

## Traceability (Informative)

Traces to [StR-002](../stakeholder/StR-002-team-workspace-segmentation-and-multi-team-access.md); drives [FR-018](../functional/FR-018-org-directories-and-multi-team-roster-views.md) and [FR-021](../functional/FR-021-per-team-authorization-and-scoping.md).

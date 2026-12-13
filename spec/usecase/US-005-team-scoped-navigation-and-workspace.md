---
id: US-005
title: "Navigate team-scoped operational features inside a dedicated team workspace"
type: US
relationships:
  - target: "ix://squadlogic/squadlogic/StR-002"
    type: "traces_to"
---

# [US-005] Navigate team-scoped operational features inside a dedicated team workspace

## Story

**As a** coach or team manager working across one or more teams
**I want** Strava Sync, Trailhead Check-In, Schedule & Plans, Communications, and Race Day to belong explicitly to my selected team workspace
**So that** I always know which team I am operating on and never accidentally log attendance, sync training data, send announcements, or generate race schedules for the wrong squad.

## Context

In the current navigation menu, Schedule & Plans, Trailhead Check-In, Strava Sync, Communications, and Race Day appear as top-level organization links alongside Dashboard and Teams. On multi-team accounts, opening those pages silently defaults to the first team returned by the API even when no team is selected, while other team features (Roster, Coaches, Squads, Ride Groups, Practice Plans, Petitions, Rulesets) sit inside `/teams/[teamId]/*`. Moving all team-specific operational features into a single cohesive Team Workspace with explicit team context removes ambiguity and ensures every bookmarked link identifies its team.

## Acceptance Examples (Illustrative)

### US-005-EX-1: Opening a team operational view from the Team Workspace

- **Given** a coach has selected "Lehi High Pioneers" in the workspace
- **When** the coach opens Trailhead Check-In, Schedule & Plans, Strava Sync, Communications, or Race Day
- **Then** the application navigates to the corresponding `/teams/<teamId>/...` view and displays only data for "Lehi High Pioneers"

### US-005-EX-2: Visiting a legacy top-level URL with multiple teams and no selection

- **Given** a coach belongs to both "Lehi High Pioneers" and "Lehi Middle School" and has not selected an active team
- **When** the coach opens a legacy bookmark such as `/trailhead`, `/strava`, `/schedule`, `/communications`, or `/race-day`
- **Then** the application asks the coach to choose which team to open rather than silently loading the first team

### US-005-EX-3: Switching teams updates the active operational view

- **Given** a coach is viewing `/teams/team-a/strava`
- **When** the coach switches the active team to `team-b`
- **Then** the application transitions cleanly into `team-b`'s workspace without showing stale `team-a` metrics or offline caches

## Constraints (Contextual)

Mobile PWA coaches must still reach Trailhead Check-In quickly from the mobile header, scoped to their active team (or prompting for team selection when ambiguous).

## Dependencies (Contextual)

**Upstream**: [StR-002](../stakeholder/StR-002-team-workspace-segmentation-and-multi-team-access.md). **Downstream**: Functional requirements [FR-016](../functional/FR-016-team-scoped-workspace-navigation-and-routing.md) and [FR-017](../functional/FR-017-team-scoped-race-day-and-operations.md).

## Priority and Risk (Informative)

Priority: **P0 (High)**. Risk if unmet: coaches in multi-team clubs accidentally check in riders, send urgent alerts, or export race schedules for the wrong squad, or lose offline Trailhead access during route migration.

## Traceability (Informative)

Traces to [StR-002](../stakeholder/StR-002-team-workspace-segmentation-and-multi-team-access.md); drives [FR-016](../functional/FR-016-team-scoped-workspace-navigation-and-routing.md) and [FR-017](../functional/FR-017-team-scoped-race-day-and-operations.md).

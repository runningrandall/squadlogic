---
id: StR-002
title: "Multi-team organizations need clean team workspace segmentation and multi-team access"
type: StR
relationships:
  - target: "ix://switchback/squadlogic/US-005"
    type: "satisfied_by"
  - target: "ix://switchback/squadlogic/US-006"
    type: "satisfied_by"
  - target: "ix://switchback/squadlogic/US-007"
    type: "satisfied_by"
  - target: "ix://switchback/squadlogic/US-008"
    type: "satisfied_by"
---

# [StR-002] Multi-team organizations need clean team workspace segmentation and multi-team access

## Stakeholder Need

Organization directors, team managers, and coaches require that every team-specific operational workflow (Strava Sync, Trailhead Check-In, Schedule & Plans, Communications, and Race Day) shall operate strictly within the boundary of a single selected team while organization directories and invitation flows shall allow coaches and athletes to belong to multiple teams with per-team roles.

## Rationale

Cycling clubs and school districts frequently run multiple teams inside a single organization (for example, a high school varsity/JV squad, a middle school composite squad, and a development squad). Coaches and athletes often span more than one team with different responsibilities on each team (such as `TeamAdmin` on the high school team and `RideLeader` on the middle school team). Today, top-level navigation links for Strava Sync, Trailhead Check-In, Schedule & Plans, Communications, and Race Day blend team boundaries by silently defaulting to the first team in the list, while invitations accept only a single team and do not enforce per-team role boundaries. Cleanly separating Organization views from Team Workspaces eliminates cross-team operational mistakes (checking in riders on the wrong team, sending alerts to the wrong team, exporting the wrong race schedule) while letting multi-team coaches and athletes be onboarded in one step.

## Validation Criteria

| ID | Criteria | Validation |
|----|----------|------------|
| StR-002-VC-1 | A coach working in a multi-team organization navigates directly to Strava Sync, Trailhead Check-In, Schedule & Plans, Communications, and Race Day under the active team workspace without data ever silently falling back to another team. | Demonstration |
| StR-002-VC-2 | An org manager inspects organization-wide athlete and coach directories to see every team a person belongs to, while a team-scoped coach sees only members of their authorized teams. | Demonstration |
| StR-002-VC-3 | An admin creates a single invitation assigning one person to two teams with distinct per-team roles (`TeamAdmin` on Team A, `RideLeader` on Team B), and upon acceptance the user's profile, team memberships, and per-team permissions are active immediately. | Demonstration |
| StR-002-VC-4 | A user invited to Teams A and B with distinct roles cannot view Team C or perform TeamAdmin actions on Team B. | Demonstration |

## Stakeholders

The primary stakeholders are **organization administrators and team managers** who coordinate multi-team clubs, and **coaches and ride leaders** who run practices and races across one or more squads. Secondary stakeholders are **athletes and guardians** whose privacy and team-specific schedules depend on clean team boundaries.

## Context and Assumptions

SquadLogic's data model already partitions `Athlete` and `Coach` records by `organizationId` and joins them to one or more teams via `TeamMember`. Backend routes for Strava, Trailhead, Schedule, Practice Plans, and Communications are already mounted under `/teams/:teamId/*`, whereas Race Day routes and invitation acceptance currently lack multi-team per-role scoping. Existing single-team users and legacy bookmarks must continue working without manual migration.

## Stakeholder Constraints (Contextual)

Coaches operate trackside and at trailheads on mobile devices with intermittent connectivity, so team selection must remain obvious on both desktop sidebars and mobile drawers, and offline caches (Trailhead and Lap Tapper) must never mix cached rosters across teams.

## Dependencies

**Upstream**: [FR-015](../functional/FR-015-squadlogic-domain-model.md) multi-tenant domain model and [NFR-003](../non-functional/NFR-003-security-constraints.md) tenant isolation constraints. **Downstream**: User stories [US-005](../usecase/US-005-team-scoped-navigation-and-workspace.md), [US-006](../usecase/US-006-org-vs-team-people-directories.md), [US-007](../usecase/US-007-multi-team-per-team-role-invitations.md), and [US-008](../usecase/US-008-auto-provision-and-team-scoped-access.md).

## Priority and Risk (Informative)

Business value is high because multi-team organizations are the primary growth segment and blended navigation causes immediate operational confusion and authorization drift. Risk if unmet includes accidental cross-team check-ins, announcements, or exports, plus tedious manual re-inviting of coaches who span squads.

## Traceability

Satisfied by [US-005](../usecase/US-005-team-scoped-navigation-and-workspace.md), [US-006](../usecase/US-006-org-vs-team-people-directories.md), [US-007](../usecase/US-007-multi-team-per-team-role-invitations.md), and [US-008](../usecase/US-008-auto-provision-and-team-scoped-access.md).

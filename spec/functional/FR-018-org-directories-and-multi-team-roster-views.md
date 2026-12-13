---
id: FR-018
title: "Organization people directories and team-scoped roster views"
type: FR
relationships:
  - target: "ix://switchback/squadlogic/US-006"
    type: "satisfies"
  - target: "ix://switchback/squadlogic/FR-021"
    type: "depends_on"
---

# [FR-018] Organization people directories and team-scoped roster views

## Description

The system SHALL separate organization-wide Athlete and Coach directories (`/athletes`, `/coaches`) from team-scoped rosters (`/teams/[teamId]/roster`, `/teams/[teamId]/coaches`), display every person's team membership badges in organization directories, and filter organization directory queries to the caller's authorized teams for non-organization-level users.

## Inputs

- Caller identity, `organizationId`, org role, and authorized `teamIds`
- Optional query filter `teamId` (specific team ID, `unassigned`, or `all`) on `GET /athletes` and `GET /coaches`
- Multi-team membership assignment mutations from directory or team roster pages

## Outputs

- Athlete and Coach directory payloads enriched with `teamMemberships: Array<{ teamId, teamName, role, status }>`
- Team-filtered directory lists scoped strictly to authorized `teamIds` for non-OrgAdmin/OrgManager/OrgUser callers
- Team-specific Roster and Coaches views showing only members enrolled in `:teamId`

## Behavior

- When `GET /athletes` or `GET /coaches` is called by an `OrgAdmin`, `OrgManager`, `OrgUser`, or `SuperAdmin`, the backend SHALL return matching people across `organizationId` annotated with their active `teamMemberships` (team ID, team name, and team role).
- When `GET /athletes` or `GET /coaches` is called by a team-scoped user (`TeamAdmin`, `TeamManager`, `RideLeader`, `TeamUser`, `Athlete`), the backend SHALL intersect results with the caller's authorized `teamIds` so people belonging solely to unauthorized teams are never returned.
- When `GET /athletes?teamId=<id>` or `GET /coaches?teamId=<id>` is requested by a team-scoped user for a `<id>` outside their authorized `teamIds`, the backend SHALL reject the request with HTTP `403 Forbidden`.
- On `/athletes` ("All Athletes") and `/coaches` ("All Coaches & Invites"), the frontend SHALL display a clear "Organization Directory" header, render team membership badges on each person's row (highlighting multi-team coaches and athletes), and offer a team filter dropdown scoped to the caller's accessible teams.
- On `/teams/[teamId]/roster` and `/teams/[teamId]/coaches`, the frontend SHALL display only members assigned to `:teamId` along with their role on `:teamId` and SHALL provide an action to invite new members or link an existing organization person to `:teamId` (for users holding `TeamAdmin` or `TeamManager` on `:teamId` or org-level managers).
- When a person belongs to multiple teams (`team-a` and `team-b`), removing them from `team-a` via `/teams/team-a/members/:id` SHALL deactivate or remove only their `team-a` membership and SHALL leave their organization profile and `team-b` membership intact.

## Acceptance Criteria

| ID | Criteria | Verification |
|----|----------|--------------|
| FR-018-AC-1 | Given Coach Maya is active on `team-a` (`head_coach`) and `team-b` (`assistant_coach`), when an OrgAdmin calls `GET /coaches`, then Maya appears once with both `teamMemberships` entries populated. | Test |
| FR-018-AC-2 | Given a `TeamAdmin` assigned exclusively to `team-a`, when that user calls `GET /athletes` or `GET /coaches`, then only athletes/coaches belonging to `team-a` are returned and records exclusive to `team-b` are omitted. | Test |
| FR-018-AC-3 | Given a `TeamAdmin` assigned exclusively to `team-a`, when that user calls `GET /athletes?teamId=team-b`, then the backend returns HTTP `403 Forbidden`. | Test |
| FR-018-AC-4 | Given an athlete belonging to both `team-a` and `team-b`, when a manager removes the athlete from `team-a`, then the athlete's `team-b` membership and organization profile remain active. | Test |
| FR-018-AC-5 | Given `/athletes` and `/coaches` UI pages render for a multi-team org, then each person row displays badges for all of their assigned teams and filters accurately when a team filter is selected. | Test |

## Dependencies

- **Upstream**: [US-006](../usecase/US-006-org-vs-team-people-directories.md), [FR-015](./FR-015-squadlogic-domain-model.md)
- **Downstream**: [FR-021](./FR-021-per-team-authorization-and-scoping.md)

---
id: FR-018
title: "Organization people directories and team-scoped roster views"
type: FR
relationships:
  - target: "ix://squadlogic/squadlogic/US-006"
    type: "satisfies"
  - target: "ix://squadlogic/squadlogic/FR-015"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-021"
    type: "depends_on"
---

# [FR-018] Organization people directories and team-scoped roster views

## Description

The system SHALL separate organization-wide Athlete and Coach directories (`/athletes`, `/coaches`) from team-scoped rosters (`/teams/[teamId]/roster`, `/teams/[teamId]/coaches`), display every person's team membership badges in organization directories, and scope both collection and individual person endpoints strictly to the caller's authorized teams.

## Inputs

- Caller identity, `organizationId`, resolved org role, and authorized `teamIds` ([FR-021](./FR-021-per-team-authorization-and-scoping.md))
- Optional query filter `teamId` (`<teamId>` | `unassigned` | `all`) on `GET /athletes` and `GET /coaches`
- Single-person requests (`GET/PUT/DELETE /athletes/:athleteId`, `/athletes/:athleteId/*`, `GET/PUT/DELETE /coaches/:coachId`, `/obligations*`)
- Team membership removal (`DELETE /team-members/:teamMemberId`) and assignment mutations

## Outputs

- Athlete and Coach directory payloads enriched with `teamMemberships: Array<{ teamId, teamName, role, status }>`
- Team-filtered directory lists scoped strictly to authorized `teamIds` for non-org-wide callers
- Team-specific Roster and Coaches views displaying only active members enrolled in `:teamId`

## Behavior

- When `GET /athletes` or `GET /coaches` is called by an `OrgAdmin`, `OrgManager`, `OrgUser`, or `SuperAdmin`, the backend SHALL return matching people across `organizationId` annotated with their active `teamMemberships` (`teamId`, `teamName`, `role`, `status`) using bounded batch lookup rather than N+1 per-person queries.
- When `GET /athletes` or `GET /coaches` is called by a team-scoped user (`TeamAdmin`, `TeamManager`, `RideLeader`, `TeamUser`), the backend SHALL resolve member IDs via `TeamMemberRepository.listByTeam` across the caller's authorized `teamIds` so people exclusive to unauthorized teams are never returned and pagination returns non-empty authorized pages.
- If a team-scoped user calls `GET /athletes?teamId=<id>` or `GET /coaches?teamId=<id>` where `<id>` is `unassigned` or outside the caller's authorized `teamIds`, then the backend SHALL return HTTP `403 Forbidden`.
- When `GET /athletes?teamId=unassigned` or `GET /coaches?teamId=unassigned` is called by an org-wide user, the backend SHALL return only people having zero active `TeamMember` rows.
- If a team-scoped user calls any single-person endpoint (`GET/PUT/DELETE /athletes/:athleteId`, `/athletes/:athleteId/*`, `GET/PUT/DELETE /coaches/:coachId`, or `/obligations/:seasonYear/:athleteId*`) for a person who shares zero active teams with the caller's authorized `teamIds`, then the backend SHALL return HTTP `403 Forbidden`.
- When a manager deletes a `TeamMember` via `DELETE /team-members/:teamMemberId`, the backend SHALL verify the caller holds `TeamAdmin` or `TeamManager` (or `OrgAdmin`/`OrgManager`) on that record's `teamId`, mark that single team's `TeamMember` inactive (leaving the person's organization profile and other teams' memberships unchanged), and soft-revoke the linked `UserTeamAccess(organizationId, coach.userId, teamId)` row when removing a `Coach` whose `userId` is linked.
- While rendering `/athletes` ("All Athletes") and `/coaches` ("All Coaches & Invites"), the frontend SHALL display an `"Organization Directory"` badge header, render team membership badges (`teamName · role`) on each person row, and render a team filter dropdown scoped to the caller's accessible teams (`All Authorized Teams`, each team, plus `Unassigned` for org-wide roles).
- While rendering `/teams/[teamId]/roster` and `/teams/[teamId]/coaches`, the frontend SHALL display only active members assigned to `:teamId` with their role on `:teamId` and SHALL render `"Add Existing Member"` and `"Invite Staff"` buttons when the caller holds `TeamAdmin`, `TeamManager`, `OrgAdmin`, or `OrgManager` on `:teamId`.

## Counterparts

- Backend: `backend/src/handlers/{athletes,coaches,team-members,obligations,athlete-training,athlete-goals,roster-sync}/routes.ts`, `backend/src/application/team-member-service.ts`, `backend/src/entities/{coach,athlete,team-member}.ts`
- Frontend: `frontend/src/app/(dashboard)/{athletes,coaches}/page.tsx`, `frontend/src/app/(dashboard)/teams/[teamId]/{roster,coaches}/page.tsx`

## Acceptance Criteria

| ID | Criteria | Verification |
|----|----------|--------------|
| FR-018-AC-1 | Given Coach Maya is active on `team-a` (`head_coach`) and `team-b` (`assistant_coach`), when an `OrgAdmin` calls `GET /coaches`, then Maya appears once with both `teamMemberships` entries populated without N+1 queries. | Test |
| FR-018-AC-2 | Given a `TeamAdmin` assigned exclusively to `team-a`, when that user calls `GET /athletes` or `GET /coaches`, then only people belonging to `team-a` are returned and people exclusive to `team-b` are omitted. | Test |
| FR-018-AC-3 | Given a `TeamAdmin` assigned exclusively to `team-a`, when that user calls `GET /athletes?teamId=team-b`, `GET /athletes?teamId=unassigned`, or `GET /athletes/<team-b-only-athleteId>`, then the backend returns HTTP `403 Forbidden`. | Test |
| FR-018-AC-4 | Given an `OrgAdmin` calls `GET /athletes?teamId=unassigned`, then only athletes with zero active `TeamMember` rows are returned. | Test |
| FR-018-AC-5 | Given a linked coach (`userId = "u-1"`) belongs to both `team-a` and `team-b`, when a manager calls `DELETE /team-members/<team-a-memberId>`, then the `team-a` `TeamMember` is deactivated, `UserTeamAccess(org, "u-1", "team-a")` is soft-revoked, and both the org `Coach` profile and `team-b` membership remain active. | Test |
| FR-018-AC-6 | Given `/athletes` and `/coaches` UI pages render for a multi-team org, then each person row displays team membership badges and filters accurately when a team filter is selected. | Test |

## Dependencies

- **Upstream**: [US-006](../usecase/US-006-org-vs-team-people-directories.md), [FR-015](./FR-015-squadlogic-domain-model.md), [FR-021](./FR-021-per-team-authorization-and-scoping.md)
- **Downstream**: [NFR-006](../non-functional/NFR-006-team-boundary-isolation-and-migration.md)

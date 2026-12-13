---
id: Task-002
title: "FR-021 / FR-018 — Per-team API scoping, direct-ID ownership checks, and listByTeam filtering"
type: Task
status: done
track: A
priority: P0
relationships:
  - target: "ix://squadlogic/squadlogic/Task-001"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-018"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-021"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-017"
    type: "references"
  - target: "ix://squadlogic/squadlogic/NFR-006"
    type: "references"
---

# Task-002: FR-021 / FR-018 — Per-team API scoping, direct-ID ownership checks, and listByTeam filtering

## Scope

Enforce per-team scoping across `GET /teams`, all `/teams/:teamId/*` plugins, all direct-ID resource routes, single-person routes, org-wide exports/branding, and all 10 team-scoped application services that currently query `listByOrganization`.

## Subtasks

- [x] Filter `GET /teams` and `GET /teams/:teamId` to authorized teams (`FR-021-AC-1`, `FR-021-AC-3`).
- [x] Apply unified per-team guard (`requireTeamRole` + `requirePermission`) across every `/teams/:teamId/*` route plugin (including `setup-checklist`, `goals`, `incidents`, `strava/watchlist`, `brand-profile`, `league-ruleset` with `__org_default__` delete guard) (`FR-021-AC-2`, `NFR-006-AC-2`).
- [x] Add owning-`teamId` resolution before authorization on every direct-ID route (`/events/:eventId*`, `/events/:eventId/trailhead-pack`, `/groups/:groupId*`, `/group-members/:groupMemberId`, `/challenges/:challengeId*`, `/challenge-completions/:completionId`, `/incidents/:incidentId`, `/time-trials/:timeTrialId*`, `/team-members/:teamMemberId`, `/practice-templates/:templateId`) (`FR-021-AC-3`).
- [x] Intersect `Athlete` and `Coach` reads with `TeamMemberRepository.listByTeam(organizationId, teamId)` across all 11 team-scoped services (`AttendanceService`, `StravaSyncService`, `AthleteTrainingService`, `AthleteGoalService`, `RideGroupBoardService`, `PracticePlanningService`, `IntegrationsHubService`, `TeamsSyncService`, `RaceEligibilityService`, `RaceResultService`, `SetupChecklistService`) (`FR-017-AC-4`).
- [x] Enrich `GET /athletes` & `GET /coaches` with `teamMemberships` via bounded batch lookup (0 N+1 queries), resolve authorized member IDs via `TeamMemberRepository.listByTeam` for team-scoped callers, support `?teamId=<id|unassigned|all>`, enforce `403` on unauthorized `?teamId=` / single-person `/athletes/:id*`, `/coaches/:id`, `/obligations*`, and lock `/roster/*` exports & `/branding*` writes to `OrgAdmin`/`OrgManager` (`FR-018-AC-1`..`FR-018-AC-4`, `NFR-006-AC-1`).
- [x] On `DELETE /team-members/:teamMemberId`, verify per-team authority, deactivate only that team's membership, and soft-revoke `UserTeamAccess(org, coach.userId, teamId)` when removing a linked coach (`FR-018-AC-5`).
- [x] Add comprehensive negative cross-team RBAC route tests with `trace("FR-018-AC-*")`, `trace("FR-021-AC-*")`, `trace("FR-017-AC-4")`, and `trace("NFR-006-AC-2")`.

## Deliverables

- Updated backend handlers and domain services across teams, directories, direct-ID resources, and team-scoped services with `>= 95%` coverage.

---
id: StR-002
title: "Multi-team organizations need clean team workspace segmentation, multi-team staff access, configurable ratios, and hardened zero-login family surfaces"
type: StR
relationships:
  - target: "ix://squadlogic/squadlogic/US-005"
    type: "satisfied_by"
  - target: "ix://squadlogic/squadlogic/US-006"
    type: "satisfied_by"
  - target: "ix://squadlogic/squadlogic/US-007"
    type: "satisfied_by"
  - target: "ix://squadlogic/squadlogic/US-008"
    type: "satisfied_by"
  - target: "ix://squadlogic/squadlogic/US-009"
    type: "satisfied_by"
  - target: "ix://squadlogic/squadlogic/US-010"
    type: "satisfied_by"
---

# [StR-002] Multi-team organizations need clean team workspace segmentation, multi-team staff access, configurable ratios, and hardened zero-login family surfaces

## Stakeholder Need

Organization directors, team managers, and coaches require that SquadLogic shall isolate every team operational workflow (Strava Sync, Trailhead Check-In, Schedule & Plans, Communications, Race Day, and configurable staffing ratios) inside an explicit selected team workspace, enforce per-team staff roles across multi-team invitations, and harden zero-login family links with expiring single-use tokens, fail-closed age checks, and rate limits.

## Rationale

Cycling clubs and school districts frequently run multiple teams inside one organization (for example, a high school varsity/JV squad, a middle school composite squad, and a development squad). Coaches and ride leaders often span more than one team with different responsibilities on each team (such as `TeamAdmin` on the high school team and `RideLeader` on the middle school team), while athletes can belong to multiple team rosters without creating login accounts. Today, top-level navigation links blend teams by silently defaulting to the first team, backend routes and Cedar policies leak across team boundaries, invitations accept only one team, staffing ratios hardcode `6:1` instead of reading the active `LeagueRuleset`, and zero-login links lack single-use consumption, fail-closed date-of-birth checks, and per-route rate limits.

## Validation Criteria

| ID | Criteria | Validation |
|----|----------|------------|
| StR-002-VC-1 | A coach working in a multi-team organization navigates directly to Strava Sync, Trailhead Check-In, Schedule & Plans, Communications, and Race Day under `/teams/[teamId]/*` without data ever silently falling back to another team, both online and offline. | Demonstration |
| StR-002-VC-2 | An org manager inspects organization-wide athlete and coach directories to see every team a person belongs to, while a team-scoped coach sees only members of their authorized teams. | Demonstration |
| StR-002-VC-3 | An admin creates a single staff invitation assigning a coach or ride leader to two teams with distinct per-team roles (`TeamAdmin` on Team A, `RideLeader` on Team B), and upon acceptance the coach's profile, team memberships, and per-team permissions are active immediately. | Demonstration |
| StR-002-VC-4 | A coach or ride leader assigned to Teams A and B with distinct roles cannot view Team C, cannot perform `TeamAdmin` writes on Team B, and loses access immediately upon revocation. | Demonstration |
| StR-002-VC-5 | Changing a team's active `LeagueRuleset` rider-to-leader ratio updates ride-group board compliance, turnout forecasts, staffing alert text, and UI labels immediately without hardcoded `6:1` strings. | Demonstration |
| StR-002-VC-6 | Zero-login Strava and Goal intake links expire cleanly, cannot be replayed after completion or revocation, fail closed when an athlete's date of birth is missing or under 13, and enforce rate limits. | Demonstration |

## Stakeholders

The primary stakeholders are **organization administrators, team managers, coaches, and ride leaders** who coordinate multi-team clubs and run trailhead attendance and safety checks. Secondary stakeholders are **athletes and guardians** who rely on zero-login team hubs, calendars, and privacy-safe Strava/goal intake flows.

## Context and Assumptions

Per [ADR-002](../decisions/ADR-002-zero-login-family-rbac.md), only staff (Directors, Org/Team Admins, Managers, Coaches, Ride Leaders, and Team Viewers) authenticate via Amazon Cognito — including Ride Leaders who track Trailhead attendance and inspect offline youth medical cards. Families and youth athletes remain zero-login to avoid COPPA under-13 account friction while multi-team athletes are managed across team rosters via `TeamMember`. Existing single-team users and legacy bookmarks must continue working cleanly during migration.

## Stakeholder Constraints (Contextual)

Coaches and ride leaders operate at mountain trailheads and race venues on mobile devices with intermittent connectivity; offline PWA caches (Trailhead and Lap Tapper) must remain functional under `/teams/[teamId]/*` and must never mix cached rosters or medical cards across teams or users.

## Dependencies

**Upstream**: [FR-015](../functional/FR-015-squadlogic-domain-model.md), [NFR-003](../non-functional/NFR-003-security-constraints.md), [ADR-002](../decisions/ADR-002-zero-login-family-rbac.md), [ADR-003](../decisions/ADR-003-offline-first-trailhead-pwa.md). **Downstream**: [US-005](../usecase/US-005-team-scoped-navigation-and-workspace.md), [US-006](../usecase/US-006-org-vs-team-people-directories.md), [US-007](../usecase/US-007-multi-team-per-team-role-invitations.md), [US-008](../usecase/US-008-auto-provision-and-team-scoped-access.md), [US-009](../usecase/US-009-configurable-league-staffing-ratios.md), [US-010](../usecase/US-010-hardened-zero-login-family-links.md).

## Priority and Risk (Informative)

Business value is high because multi-team organizations are the primary growth segment, blended team surfaces cause operational and youth-privacy hazards, and unhardened zero-login links create unnecessary security exposure.

## Traceability

Satisfied by [US-005](../usecase/US-005-team-scoped-navigation-and-workspace.md) through [US-010](../usecase/US-010-hardened-zero-login-family-links.md).

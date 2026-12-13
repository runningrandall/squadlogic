---
id: ADR-004
title: "Team-scoped workspace routing and DynamoDB-backed per-team authorization"
type: ADR
relationships:
  - target: "ix://squadlogic/squadlogic/FR-016"
    type: "realizes_requirement"
  - target: "ix://squadlogic/squadlogic/FR-021"
    type: "realizes_requirement"
  - target: "ix://squadlogic/squadlogic/NFR-006"
    type: "realizes_requirement"
  - target: "ix://squadlogic/squadlogic/ADR-001"
    type: "relates_to"
  - target: "ix://squadlogic/squadlogic/ADR-002"
    type: "relates_to"
---

# ADR-004: Team-scoped workspace routing and DynamoDB-backed per-team authorization

## Status

Proposed, 2026-12-12. Extends [ADR-001](./ADR-001-single-table-dynamodb.md) and [ADR-002](./ADR-002-zero-login-family-rbac.md).

## Context

SquadLogic supports multi-team organizations where coaches and athletes can span multiple teams with distinct per-team roles (for example, `TeamAdmin` on Team A and `RideLeader` on Team B). Two architectural issues prevent clean segmentation today:

1. **Blended URL and sidebar routing:** Strava Sync, Trailhead Check-In, Schedule & Plans, Communications, and Race Day sit at top-level routes (`/strava`, `/trailhead`, `/schedule`, `/communications`, `/race-day`) and silently fall back to `selectedTeam ?? teams[0]`, whereas the remaining team workflows live under `/teams/[teamId]/*`.
2. **Single-team Cognito attribute ceiling:** Cognito currently stores a single `custom:teamId` string and global `cognito:groups` roles. Cognito custom string attributes have a hard 2048-byte limit, do not update live without token refresh, and cannot cleanly model per-team role tuples (`{ teamId, role }`) without coupling every role change to Cognito Admin calls and stale JWT lifetimes.

## Decision

1. **Canonical `/teams/[teamId]/*` Workspace Routing:** Every team-scoped operational surface (`roster`, `coaches`, `schedule`, `practice-plans`, `trailhead`, `strava`, `communications`, `race-day`, `groups`, `ride-groups`, `time-trials`, `skills`, `challenges`, `petitions`, `rulesets`, `branding`) SHALL reside under `/teams/[teamId]/*`. Top-level navigation SHALL contain only Organization-scoped views (`Dashboard`, `Teams`, `All Athletes`, `All Coaches & Invites`). Legacy top-level URLs (`/schedule`, `/trailhead`, `/strava`, `/communications`, `/race-day/*`) SHALL render a team-context redirector that redirects to the active team (or sole team when `teams.length === 1`) and prompts for team selection when ambiguous — never silently falling back to `teams[0]`.
2. **DynamoDB `UserTeamAccessEntity` as Authoritative Per-Team RBAC Store:** A new ElectroDB entity `UserTeamAccessEntity` partitioned by `pk = $squadlogic#organizationid_<orgId>` and `sk = $userteamaccess_1#userid_<userId>#teamid_<teamId>` (with `gsi1` by `organizationId + teamId`) SHALL store every user's active `{ teamId, role }` assignments inside the existing single table ([ADR-001](./ADR-001-single-table-dynamodb.md)).
3. **Request-Time Per-Team Authorization:** Cognito JWTs continue providing verified `userId`, `organizationId`, and org-level groups (`SuperAdmin`, `OrgAdmin`, `OrgManager`, `OrgUser`). For non-org-level users, a hexagonal `TeamAuthorizationService` resolves the caller's `UserTeamAccess` memberships in a single DynamoDB query (falling back to legacy JWT `custom:teamId` only when zero `UserTeamAccess` rows exist for that user) and passes the resolved per-team role into Cedar/AVP `requirePermission` checks.
4. **Backward-Compatible Multi-Team Invitations:** `InvitationEntity` adds `teamAssignments: Array<{ teamId, teamName, role }>` and optional `orgRole` while preserving legacy `teamId`/`teamName`/`role` fields for existing pending invitations.

## Consequences

- **Immediate revocation and role updates:** Changing a coach's role on Team B or removing them from Team B takes effect on the next API request without waiting up to 60 minutes for Cognito JWT expiration.
- **Unbounded multi-team scale:** Organizations with dozens of squads never hit Cognito's 2048-byte custom attribute limit.
- **Strict least-privilege isolation:** A user who is `TeamAdmin` on Team A and `RideLeader` on Team B receives exact per-team enforcement on every `/teams/:teamId/*` endpoint and filtered views on `/teams`, `/athletes`, and `/coaches`.
- **Trade-off:** Authenticated requests from non-org-level users incur one lightweight single-partition DynamoDB `Query` (typically < 5 ms within the same region) to load team memberships.

## Alternatives Considered

- **Storing serialized JSON `custom:teamRoles` in Cognito:** Rejected due to the 2048-byte custom attribute cap, stale JWT permissions until refresh, and extra Cognito Admin API write coupling on every roster role edit.
- **Keeping top-level `/strava`, `/trailhead`, `/schedule`, `/race-day` URLs with a global header picker:** Rejected because deep links, browser tabs, and mobile bookmarks lose team identity, making it easy to act on the wrong team when multiple tabs are open.

---
id: ADR-004
title: "Team-scoped workspace routing, DynamoDB per-team RBAC, and zero-login family boundary"
type: ADR
relationships:
  - target: "ix://squadlogic/squadlogic/FR-016"
    type: "realizes_requirement"
  - target: "ix://squadlogic/squadlogic/FR-017"
    type: "realizes_requirement"
  - target: "ix://squadlogic/squadlogic/FR-018"
    type: "realizes_requirement"
  - target: "ix://squadlogic/squadlogic/FR-019"
    type: "realizes_requirement"
  - target: "ix://squadlogic/squadlogic/FR-020"
    type: "realizes_requirement"
  - target: "ix://squadlogic/squadlogic/FR-021"
    type: "realizes_requirement"
  - target: "ix://squadlogic/squadlogic/FR-023"
    type: "realizes_requirement"
  - target: "ix://squadlogic/squadlogic/NFR-006"
    type: "realizes_requirement"
  - target: "ix://squadlogic/squadlogic/ADR-001"
    type: "relates_to"
  - target: "ix://squadlogic/squadlogic/ADR-002"
    type: "relates_to"
  - target: "ix://squadlogic/squadlogic/ADR-003"
    type: "relates_to"
---

# ADR-004: Team-scoped workspace routing, DynamoDB per-team RBAC, and zero-login family boundary

## Status

Proposed, 2026-12-12. Extends [ADR-001](./ADR-001-single-table-dynamodb.md), reaffirms [ADR-002](./ADR-002-zero-login-family-rbac.md), and updates PWA routing in [ADR-003](./ADR-003-offline-first-trailhead-pwa.md).

## Context

SquadLogic supports multi-team organizations where staff (coaches, team managers, and ride leaders) span multiple teams with distinct per-team roles while youth athletes belong to multiple team rosters without creating login accounts. Four architectural boundaries require explicit resolution:

1. **Blended URL, sidebar, and offline PWA routing:** Strava Sync, Trailhead Check-In, Schedule & Plans, Communications, and Race Day sit at top-level routes (`/strava`, `/trailhead`, `/schedule`, `/communications`, `/race-day`) and silently fall back to `selectedTeam ?? teams[0]`, while `frontend/public/sw.js` precaches those top-level paths.
2. **Single-team Cognito attribute ceiling & Cedar wildcard bypass:** Cognito's `custom:teamId` cannot model unbounded per-team role tuples without hitting its 2048-byte limit or stale JWT lifetimes. Moreover, existing Cedar policies in `infra/lib/auth-stack.ts` and `LocalCedarPolicyAdapter` permit access whenever `principal.teamId == "" || resource.teamId == ""`, and most handlers use standalone global `requireRole` instead of per-team evaluation.
3. **Staff Cognito vs. zero-login family boundary:** Reaffirming [ADR-002](./ADR-002-zero-login-family-rbac.md), Cognito accounts and multi-team invitations are strictly for staff (including `RideLeader`s who track Trailhead attendance and inspect youth medical cards). Families and athletes remain zero-login via hardened `/public/` surfaces, avoiding COPPA under-13 login obligations.
4. **Org vs. team secrets and tenant-isolated Race Day state:** Org-wide OAuth/Graph credentials (`Strava`, `MS Teams`) live in Secrets Manager per organization (`OrgAdmin`-only writes), whereas `RaceSessionEntity` and `WaveConfig` must be isolated by `(organizationId, teamId)` (eliminating `GLOBAL_ORG_ID` cross-tenant writes).

## Decision

1. **Canonical `/teams/[teamId]/*` Workspace Routing & Offline PWA Alignment:** Every team-scoped operational surface (`roster`, `coaches`, `schedule`, `practice-plans`, `trailhead`, `strava`, `communications`, `race-day`, `race-day/lap-tapper`, `race-day/results`, `groups`, `ride-groups`, `time-trials`, `skills`, `challenges`, `petitions`, `rulesets`, `branding`) SHALL reside under `/teams/[teamId]/*` (with `/teams/[teamId]/race-day/branding` redirecting to `/teams/[teamId]/branding`). The frontend router SHALL serve legacy top-level URLs (`/schedule`, `/trailhead`, `/strava`, `/communications`, `/race-day/*`) through a team-context redirector that never falls back to `teams[0]` for multi-team users. The PWA Service Worker (`frontend/public/sw.js`) SHALL cache `/teams/*/trailhead` and `/teams/*/race-day/lap-tapper` shells and resolve `manifest.json` `start_url` offline using cached `lastSelectedTeamId` without requiring online `GET /teams`.
2. **DynamoDB `UserTeamAccessEntity` with Soft-Revocation & `CoachEntity.userId` Link:** The backend SHALL persist per-team staff roles in a new ElectroDB entity `UserTeamAccessEntity` (`pk = organizationId`, `sk = userId#teamId`, `gsi1 = organizationId#teamId`, `status: 'active' | 'revoked'`, `linkedCoachId`) inside the existing single table ([ADR-001](./ADR-001-single-table-dynamodb.md)) and add optional `userId` on `CoachEntity`. Revocation SHALL update `status = 'revoked'` (never hard-delete), guaranteeing that a revoked user's legacy JWT `custom:teamId` can never resurrect access.
3. **Unified Per-Team Authorization & Closed-Fail Cedar Policies:**
   - The backend SHALL resolve effective per-team role as `maxRank(orgRole, teamRoles[teamId])` via `TeamAuthorizationService` in `<= 1` DynamoDB query (falling back to JWT `custom:teamId` **only** when zero `UserTeamAccess` rows of any status exist for `(organizationId, userId)`).
   - The backend SHALL reject untrusted `x-user-email` headers in production JWT mode (`backend/src/lib/auth.ts`).
   - All team-scoped handlers SHALL replace standalone global `requireRole` checks with unified per-team role/permission guards (`authorize.ts` + `middleware.ts`), and `infra/lib/auth-stack.ts` + `LocalCedarPolicyAdapter` SHALL remove the `principal.teamId == "" || resource.teamId == ""` wildcard on team-scoped Cedar policies, constructing `SquadLogic::User` with only the resolved `effectiveRoleForTeam` and verified `targetTeamId`.
   - Every direct-ID route (`/events/:eventId*`, `/groups/:groupId*`, `/challenges/:challengeId*`, `/incidents/:incidentId`, `/time-trials/:timeTrialId*`, `/team-members/:teamMemberId`) SHALL resolve the resource's owning `teamId` before authorizing, and all team-scoped domain services SHALL intersect `Athlete`/`Coach` queries with `TeamMemberRepository.listByTeam(organizationId, teamId)`.
4. **Staff-Only Multi-Team Invitations & Hardened Zero-Login Family Surfaces:** `InvitationEntity` adds `teamAssignments: Array<{ teamId, teamName, role }>` (staff roles only) and optional `orgRole` while preserving legacy single-`teamId` compatibility, accepted atomically via DynamoDB `TransactWriteItems` with per-user acceptance receipts (`POST /onboarding/join`). Org-level Strava/MS Teams OAuth credentials in Secrets Manager remain `OrgAdmin`/`SuperAdmin`-only; per-team webhooks/channels/sync actions remain `TeamAdmin`/`TeamManager`-scoped. Zero-login `/public/` links enforce single-use `jti` nonces, fail-closed `age >= 13` DOB checks, opaque `.ics` tokens, and per-route rate limits ([FR-023](../functional/FR-023-zero-login-public-surface-security.md)).
5. **Tenant- and Team-Isolated Race Day Persistence:** `RaceSessionEntity` SHALL key by `(organizationId, teamId, eventId)`, and `WaveConfig` SHALL partition by `(organizationId, teamId)` with an org-scoped default (`__org_default__`) seeded from league defaults — eliminating the cross-tenant `GLOBAL` partition.

## Consequences

- **Immediate revocation without resurrection:** Soft-revoked `UserTeamAccess` rows plus Cognito `custom:teamId`/group cleanup ensure revocations apply on the very next request with zero stale-JWT fallback loopholes.
- **Zero cross-team IDOR or medical-card leakage:** Direct-ID ownership resolution, `listByTeam` intersection, and `(userId, organizationId, teamId)` IndexedDB partitioning with active-membership purge protect youth medical records online and offline.
- **Clean COPPA posture:** Keeping Cognito strictly staff-only (including Ride Leaders) preserves zero-login family simplicity while `FR-023` closes zero-login token replay, blank-DOB, and rate-limit gaps.
- **Trade-off:** Authenticated requests from non-org-wide users incur one single-partition DynamoDB `Query` (`p95 <= 15 ms`), and CDK deployment updates AVP Cedar policies in `AuthStack`.

## Alternatives Considered

- **Storing serialized JSON `custom:teamRoles` in Cognito:** Rejected due to Cognito's 2048-byte custom attribute cap, stale JWT lifetimes, and Cognito Admin API coupling on every role edit.
- **Allowing Cognito logins for youth `Athlete` accounts:** Rejected to uphold [ADR-002](./ADR-002-zero-login-family-rbac.md), avoid COPPA under-13 verifiable parental consent compliance overhead, and eliminate mixed staff/athlete profile corruption.
- **Keeping top-level `/strava`, `/trailhead`, `/schedule`, `/race-day` routes with a header picker:** Rejected because deep links, multi-tab sessions, and offline PWA caches lose team identity.

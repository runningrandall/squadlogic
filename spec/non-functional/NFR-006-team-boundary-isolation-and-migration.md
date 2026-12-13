---
id: NFR-006
title: "Team-boundary isolation, membership lookup performance, and zero-downtime migration"
type: NFR
quality_attribute: security
relationships:
  - target: "ix://squadlogic/squadlogic/FR-016"
    type: "constrains"
  - target: "ix://squadlogic/squadlogic/FR-017"
    type: "constrains"
  - target: "ix://squadlogic/squadlogic/FR-018"
    type: "constrains"
  - target: "ix://squadlogic/squadlogic/FR-019"
    type: "constrains"
  - target: "ix://squadlogic/squadlogic/FR-020"
    type: "constrains"
  - target: "ix://squadlogic/squadlogic/FR-021"
    type: "constrains"
  - target: "ix://squadlogic/squadlogic/FR-023"
    type: "constrains"
---

# [NFR-006] Team-boundary isolation, membership lookup performance, and zero-downtime migration

## Statement

The system SHALL enforce zero cross-team unauthorized reads or writes across all API routes and offline PWA caches, resolve `UserTeamAccess` memberships in at most one single-partition DynamoDB query at p95 latency `<= 15 ms` with zero table scans, and maintain backward-compatible migration for legacy single-team users and pending invitations until all active users have migrated rows.

## Scope

- Applies to: `UserTeamAccessEntity`, `TeamAuthorizationService`, all `/teams/:teamId/*` and direct-ID handlers, `/athletes`, `/coaches`, `/invitations`, Race Day endpoints, `/public/*` endpoints, and offline IndexedDB caches (`trailhead-offline-db.ts`, `lap-tapper-offline-db.ts`, `sw.js`).
- Operational context: Multi-team organizations running production workloads on serverless AWS Lambda + single-table DynamoDB.

## Rationale

Request-time per-team authorization eliminates cross-team privilege leakage and stale JWT permissions, but must maintain low single-query latency without DynamoDB table scans, protect youth medical cards offline, and preserve existing single-team users and pending invitations during rollout without forced re-onboarding.

## Measurement and Evaluation

| Metric | Target | Threshold | Method |
|--------|--------|-----------|--------|
| Cross-team unauthorized reads or writes in negative RBAC suite (including direct-ID routes) | 0 | 0 | Automated Security Test |
| DynamoDB queries per request for `UserTeamAccess` resolution | <= 1 Query (0 Scans) | <= 1 Query (0 Scans) | Unit Test & Code Inspection |
| In-region p95 latency of `UserTeamAccessRepository.listByUser` | <= 8 ms | <= 15 ms | Benchmark / CloudWatch Metrics |
| Cross-team or cross-user offline IndexedDB cache bleed | 0 records | 0 records | Frontend Unit Test |
| Legacy single-team user & single-`teamId` invitation backward compatibility | 100% pass | 100% pass | Regression Test |

## Verification

Automated backend security suites exercise negative cross-team RBAC across `/teams/:teamId/*`, direct-ID routes, `/athletes`, `/coaches`, `/invitations`, and Race Day endpoints (referencing criteria owned by [FR-017](../functional/FR-017-team-scoped-race-day-and-operations.md), [FR-018](../functional/FR-018-org-directories-and-multi-team-roster-views.md), [FR-019](../functional/FR-019-multi-team-invitations-with-per-team-roles.md), [FR-021](../functional/FR-021-per-team-authorization-and-scoping.md), and [FR-023](../functional/FR-023-zero-login-public-surface-security.md)). Repository unit tests assert single-query DynamoDB access (0 Scans) and bounded batch directory enrichment. Sunset exit condition: legacy `custom:teamId` fallback and `/race-events/*` aliases may be retired once zero active production users lack `UserTeamAccess` rows and zero requests hit legacy paths for 30 consecutive days.

## Acceptance Criteria

| ID | Criteria | Verification |
|----|----------|--------------|
| NFR-006-AC-1 | `UserTeamAccessRepository.listByUser` executes a single DynamoDB `Query` keyed on `(organizationId, userId)` and performs zero `Scan` operations, and directory enrichment in `FR-018` executes bounded batch lookups with zero N+1 per-person queries. | Test |
| NFR-006-AC-2 | The automated cross-team negative RBAC suite reports zero unauthorized `2xx` responses across all `/teams/:teamId/*`, direct-ID, directory, invitation, and Race Day routes. | Test |
| NFR-006-AC-3 | Regression tests verify 100% compatibility for legacy single-`teamId` invitations and unmigrated `custom:teamId` users while guaranteeing soft-revoked users never trigger the fallback. | Test |

## Dependencies

- **Upstream**: [ADR-001](../decisions/ADR-001-single-table-dynamodb.md), [ADR-004](../decisions/ADR-004-multi-team-membership-and-workspace-routing.md), [NFR-003](./NFR-003-security-constraints.md)
- **Downstream**: [Plan-003](../../plan/Plan-003-team-segmentation-and-multi-team-invites/plan.md)

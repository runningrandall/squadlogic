---
id: NFR-006
title: "Team-boundary isolation, zero-downtime migration, and membership lookup efficiency"
type: NFR
quality_attribute: security
relationships:
  - target: "ix://switchback/squadlogic/FR-017"
    type: "constrains"
  - target: "ix://switchback/squadlogic/FR-019"
    type: "constrains"
  - target: "ix://switchback/squadlogic/FR-020"
    type: "constrains"
  - target: "ix://switchback/squadlogic/FR-021"
    type: "constrains"
---

# [NFR-006] Team-boundary isolation, zero-downtime migration, and membership lookup efficiency

## Statement

The system SHALL isolate every team-scoped API path and offline PWA cache strictly by `teamId` within `organizationId`, resolve per-team authorization memberships in at most one single-partition DynamoDB query per request with zero table scans, and maintain backward compatibility with existing single-team users and pending invitations during rollout.

## Scope

- Applies to: `UserTeamAccessEntity`, `TeamAuthorizationService`, all `/teams/:teamId/*` handlers, `/athletes`, `/coaches`, `/invitations`, Race Day endpoints, and offline IndexedDB caches (`trailhead-offline-db.ts`, `lap-tapper-offline-db.ts`).
- Operational context: Multi-team organizations running production workloads on serverless AWS Lambda + single-table DynamoDB.

## Rationale

Enforcing per-team roles at request time eliminates cross-team privilege leakage and stale JWT permissions, but must not introduce DynamoDB table scans, break legacy single-team accounts, or leak cached medical records when coaches switch teams offline.

## Measurement and Evaluation

| Metric | Target | Threshold | Method |
|--------|--------|-----------|--------|
| Cross-team unauthorized reads or writes in negative RBAC suite | 0 | 0 | Automated Security Test |
| DynamoDB queries per request for `UserTeamAccess` resolution | <= 1 Query (0 Scans) | <= 1 Query (0 Scans) | Unit Test & Code Inspection |
| Cross-team offline IndexedDB cache bleed on team switch | 0 records | 0 records | Frontend Unit Test |
| Legacy single-team user & invitation backward compatibility | 100% pass | 100% pass | Regression Test |

## Verification

Automated backend unit/route tests assert zero cross-team access across all `/teams/:teamId/*`, `/athletes`, `/coaches`, `/invitations`, and Race Day endpoints, verify single-query DynamoDB access patterns (zero scans), and confirm legacy `custom:teamId` fallback and single-`teamId` invitation compatibility. Frontend unit tests verify IndexedDB partitioning by `teamId` across Trailhead and Lap Tapper caches.

## Acceptance Criteria

| ID | Criteria | Verification |
|----|----------|--------------|
| NFR-006-AC-1 | Every `/teams/:teamId/*` route rejects callers lacking membership or required role on `:teamId` with HTTP `403 Forbidden` and zero cross-team data returned. | Test |
| NFR-006-AC-2 | `UserTeamAccessRepository.listByUser` executes a single DynamoDB `Query` keyed on `(organizationId, userId)` and performs zero `Scan` operations. | Test |
| NFR-006-AC-3 | Switching teams in offline Trailhead or Lap Tapper surfaces zero records cached for another `teamId` and preserves sign-out wipe guarantees. | Test |
| NFR-006-AC-4 | Existing users with only Cognito `custom:teamId` and pending single-`teamId` invitations operate without manual data migration. | Test |

## Dependencies

- **Upstream**: [ADR-001](../decisions/ADR-001-single-table-dynamodb.md), [ADR-004](../decisions/ADR-004-multi-team-membership-and-workspace-routing.md), [NFR-003](./NFR-003-security-constraints.md)
- **Downstream**: [Plan-003](../../plan/Plan-003-team-segmentation-and-multi-team-invites/plan.md)

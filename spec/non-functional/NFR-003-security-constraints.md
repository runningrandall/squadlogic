---
id: NFR-003
title: "Security, tenant isolation, and youth safety constraints"
type: NFR
quality_attribute: security
tags:
  - security
relationships:
  - target: "ix://squadlogic/squadlogic/FR-015"
    type: "constrains"
---

# [NFR-003] Security, tenant isolation, and youth safety constraints

## Statement

The system SHALL enforce strict `organizationId` multi-tenant isolation, Cognito JWT + Cedar RBAC authorization, the NICA Two-Adult youth safety guardrail (`minLeaders >= 2`), and youth privacy protections (zero raw GPS storage and 24-hour TTL on offline medical cards) across all API, worker, and PWA surfaces.

## Scope

- Applies to: Fastify Lambda API (`backend/`), async SQS/EventBridge workers, Cognito + Cedar policies (`infra/`), and offline Trailhead PWA IndexedDB storage (`frontend/`).
- Excludes: authentication infrastructure managed directly by Amazon Cognito and third-party identity providers (Google OAuth).

## Rationale

SquadLogic manages rosters, emergency medical cards, and training data for minors across multiple independent youth cycling organizations. Any cross-tenant leak, unauthorized access to medical records, or violation of NICA Two-Adult safety rules represents a high-severity youth-safety and trust failure.

## Measurement and Evaluation

| Metric | Target | Threshold | Method |
|---|---|---|---|
| Cross-tenant data leakage incidents | 0 | 0 | Test |
| Minimum adult leaders enforced per group/channel | >= 2 | >= 2 | Test |
| Offline cached medical card TTL | <= 24 hours | <= 24 hours | Test |
| Raw GPS coordinates persisted from Strava | 0 | 0 | Test |

## Verification

Automated backend and frontend Vitest suites verify RBAC guards, tenant-scoped key generation, Two-Adult minimum enforcement across `TeamsSyncService` and `LeagueRuleset`, Strava GPS stripping in `StravaApiAdapter`, and 24-hour TTL + sign-out wipe in `trailhead-offline-db`.

## Acceptance Criteria

| ID | Criteria | Verification |
|---|---|---|
| NFR-003-AC-1 | Every authenticated route requires a valid Cognito JWT and resolves `organizationId` from token claims; unauthenticated calls return HTTP 401. | Test |
| NFR-003-AC-2 | Minor riders are blocked from channel sync unless the ride group has at least 2 assigned adult leaders, and league rulesets reject `minLeadersPerGroup < 2`. | Test |
| NFR-003-AC-3 | Offline Trailhead medical cards expire after 24 hours and are wiped immediately on sign-out. | Test |
| NFR-003-AC-4 | Strava ingestion stores aggregate metrics only (distance, elevation, moving time) and strips all GPS polylines and lat/lng coordinates. | Test |

## Dependencies

- **Upstream**: [FR-015](../functional/FR-015-squadlogic-domain-model.md) multi-tenant domain model
- **Downstream**: Cedar policies and Cognito authorizer in `infra/`

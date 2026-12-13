---
id: NFR-004
title: "System reliability, observability, and offline resilience"
type: NFR
quality_attribute: reliability
relationships:
  - target: "ix://squadlogic/squadlogic/FR-005"
    type: "constrains"
---

# [NFR-004] System reliability, observability, and offline resilience

## Statement

The system SHALL maintain resilient serverless execution with dead-letter queueing and CloudWatch alerting on async failures, idempotent offline PWA synchronization for Trailhead attendance and Race Day lap tapping, and automated post-deploy API health verification.

## Scope

- Applies to: Backend API Lambda, `TeamsSyncFn` SQS worker + DLQ, EventBridge Scheduler jobs, and offline-first PWA IndexedDB mutation queues (`trailhead-offline-db` and `lap-tapper-offline-db`).

## Rationale

Coaches use SquadLogic at remote trailheads and race venues with intermittent or absent cellular service. Dropped attendance check-ins, lost lap taps, or silent async sync failures undermine race-day and trailhead safety.

## Measurement and Evaluation

| Metric | Target | Threshold | Method |
|---|---|---|---|
| Backend automated test coverage (lines/branches/functions/statements) | >= 95% | >= 95% | Test |
| Unmonitored `TeamsSyncDLQ` messages | 0 | 0 | Inspection |
| Offline batch sync idempotency on duplicate `clientMutationId` | 100% | 100% | Test |

## Verification

Vitest enforces >=95% backend coverage thresholds in CI, CDK Jest tests assert CloudWatch alarms on `TeamsSyncDLQ` and API 5xx errors, and post-deploy CI runs `/health` smoke checks against both `dev` and `prod`.

## Acceptance Criteria

| ID | Criteria | Verification |
|---|---|---|
| NFR-004-AC-1 | CloudWatch alarms trigger when `TeamsSyncDLQ` message depth exceeds 0 or API Gateway 5xx errors exceed threshold. | Test |
| NFR-004-AC-2 | Repeated offline attendance or lap-tapper flushes sharing the same `clientMutationId` are processed idempotently without duplicate records. | Test |
| NFR-004-AC-3 | Every deployment to `dev` and `prod` passes an automated `GET /health` smoke check returning HTTP 200. | Test |

## Dependencies

- **Upstream**: [FR-005](../functional/FR-005-generate-wave-schedule.md) wave schedule generation
- **Downstream**: `infra/` observability construct and CI/CD pipeline

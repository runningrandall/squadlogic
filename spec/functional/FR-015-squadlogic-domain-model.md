---
id: FR-015
title: "Multi-tenant domain model and bounded context"
type: FR
object: domain
relationships:
  - target: "ix://squadlogic/squadlogic/StR-001"
    type: "implements"
---

# [FR-015] Multi-tenant domain model and bounded context

## Description

The system SHALL organize all operational entities within a strict `organizationId` tenant boundary persisted in a single DynamoDB table (`TeamManager-Table-{stage}`) via ElectroDB, ensuring zero cross-tenant data leakage and zero table scans across all primary and secondary access patterns.

## Domain Bounded Context

```mermaid
erDiagram
    ORGANIZATION ||--o{ TEAM : owns
    ORGANIZATION ||--o{ ATHLETE : enrolls
    ORGANIZATION ||--o{ COACH : registers
    ORGANIZATION ||--o{ LEAGUE_RULESET : configures
    TEAM ||--o{ GROUP : organizes
    TEAM ||--o{ PRACTICE_EVENT : schedules
    TEAM ||--o{ PRACTICE_TEMPLATE : defines
    TEAM ||--o{ PETITION : tracks
    TEAM ||--o{ RACE_RESULT : records
    TEAM ||--o| TEAM_BRAND_PROFILE : themes
    ATHLETE ||--o{ OBLIGATION : fulfills
    ATHLETE ||--o{ ATTENDANCE : logs
    ATHLETE ||--o{ RIDER_ACTIVITY : syncs
    ATHLETE ||--o{ ATHLETE_GOAL : sets
    GROUP ||--o{ GROUP_MEMBER : assigns
```

## Requirements

- The system SHALL scope every tenant-owned entity primary partition key (`pk`) and GSI1 partition key (`gsi1pk`) with `organizationId` as the leading attribute.
- The system SHALL restrict cross-organization queries (`GSI2`) exclusively to `SuperAdmin` callers.
- The system SHALL enforce schema validation via Zod at every domain and HTTP handler boundary before persistence.
- The system SHALL support per-organization and per-team league rulesets (`LeagueRuleset`) without modifying tenant isolation invariants.

## Acceptance Criteria

| ID | Criteria | Verification |
|---|---|---|
| FR-015-AC-1 | Every tenant-owned ElectroDB entity declares `organizationId` as the leading attribute of its primary key (`pk`). | Test |
| FR-015-AC-2 | Requests lacking a valid tenant context are rejected before accessing DynamoDB repositories. | Test |
| FR-015-AC-3 | Invalid domain payloads fail Zod validation with structured 4xx errors without writing partial state. | Test |

## Constraints

| ID | Constraint | Type | Rationale | Validation |
|---|---|---|---|---|
| FR-015-CON-1 | No DynamoDB `Scan` operations in runtime request paths | Architectural | Preserves tenant isolation and predictable latency/cost | Code review and unit tests |
| FR-015-CON-2 | Zero raw GPS polylines or coordinates stored on `RiderActivity` | Privacy | Protects minor athletes' home and route locations | Adapter unit tests |

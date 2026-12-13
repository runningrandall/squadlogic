---
id: ADR-001
title: "Single-table DynamoDB persistence with ElectroDB and organizationId tenant prefixing"
type: ADR
relationships:
  - target: "ix://squadlogic/squadlogic/FR-015"
    type: "realizes_requirement"
  - target: "ix://squadlogic/squadlogic/NFR-003"
    type: "realizes_requirement"
---

# ADR-001: Single-table DynamoDB persistence with ElectroDB and organizationId tenant prefixing

## Status

Accepted, 2026-03-15. Supersedes nothing.

## Context

SquadLogic operates as a multi-tenant platform serving independent youth cycling teams with very low monthly hosting budgets (under \$5/team/month) and bursty weekend race-day traffic. Relational databases incur fixed idle costs, whereas per-entity DynamoDB tables complicate IAM, backups, and CDK stack management.

## Decision

The system SHALL store all operational entities in a single DynamoDB table (`TeamManager-Table-{stage}`) with two GSIs (`gsi1pk-gsi1sk-index`, `gsi2pk-gsi2sk-index`) and TTL, modeled with ElectroDB. Every tenant-owned entity SHALL place `organizationId` first in its primary partition key (`pk`) and GSI1 partition key (`gsi1pk`), eliminating table scans across runtime paths.

## Consequences

- Near-zero idle hosting cost and automatic scaling during race mornings.
- Structural tenant isolation enforced at the partition key level.
- Access patterns must be designed upfront in ElectroDB entities rather than relying on ad-hoc joins.

## Alternatives Considered

- **Aurora Serverless / RDS Postgres:** Higher baseline monthly cost and VPC cold-start complexity for Lambda.
- **One DynamoDB table per entity:** Unnecessary operational overhead across 25+ entities.

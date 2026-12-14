---
id: Task-001
title: "FR-030 — Shared TypeScript SDK (@squadlogic/shared)"
type: Task
status: done
track: A
priority: P0
relationships:
  - target: "ix://squadlogic/squadlogic/FR-030"
    type: "references"
---

# Task-001: Shared TypeScript SDK (@squadlogic/shared)

## Scope

Create `packages/shared` (`@squadlogic/shared` registered in `pnpm-workspace.yaml`) exporting SquadLogic Uinta Pine & Sandstone tokens, role & capability hierarchy, typed `SquadLogicApiClient`, `(userId, organizationId, teamId)` partitioned `OfflineStoreEngine` (24h TTL + `401`/`403`/`404` outbox quarantine + unauthorized purge), and `parsePushDeepLink`.

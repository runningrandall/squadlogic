---
id: Task-003
title: "FR-017 / FR-008 / FR-011 — Team-scoped Race Day backend, WaveConfig partitioning, and org-secret split"
type: Task
status: todo
track: A
priority: P1
relationships:
  - target: "ix://squadlogic/squadlogic/Task-001"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-017"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-008"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-011"
    type: "references"
  - target: "ix://squadlogic/squadlogic/NFR-006"
    type: "references"
---

# Task-003: FR-017 / FR-008 / FR-011 — Team-scoped Race Day backend, WaveConfig partitioning, and org-secret split

## Scope

Partition Race Day sessions and wave configs by `(organizationId, teamId)`, mount team-scoped Race Day/export/eligibility endpoints with per-team RBAC, guard legacy aliases and `/export/sheets`, and isolate org-level OAuth/Graph secrets to `OrgAdmin`/`SuperAdmin`.

## Subtasks

- [ ] Update `RaceSessionEntity` PK and in-memory `importCache`/`scheduleCache` keys to `(organizationId, teamId, eventId)` with enforced TTL expiration so concurrent multi-team imports of the same Call-Up List never overwrite each other (`FR-017-AC-3`).
- [ ] Partition `WaveConfig` entity/service by `(organizationId, teamId)` with `__org_default__` org fallback, eliminating hardcoded `GLOBAL_ORG_ID` cross-tenant writes (`FR-008-AC-7`).
- [ ] Mount `/teams/:teamId/race-events/*` (including `/teams/:teamId/race-events/:eventId/export/pdf` and `/teams/:teamId/race-events/:eventId/export/sheets`), `/teams/:teamId/race-eligibility/check`, and `/teams/:teamId/wave-config*` with per-team RBAC, returning `403` for unauthorized teams and `404` when an authorized `team-b` caller requests a `team-a` session (`FR-017-AC-2`).
- [ ] Guard `/export/sheets`, legacy `/race-events/*`, and `/race-eligibility/check` with `requireOrgContext()` + authorized team checks (and validate `body.teamName`/`body.teamId` against session ownership) (`FR-017-CON-2`).
- [ ] Restrict org-level OAuth/Graph Secrets Manager credential writes (`Strava` `clientId`/`clientSecret`/`webhookVerifyToken`, `MS Teams` Graph credentials) and org `/branding` writes to `OrgAdmin`/`SuperAdmin`, keeping `PUT /teams/:teamId/brand-profile` and per-team operational actions `TeamAdmin`/`TeamManager`-scoped (`FR-017-AC-5`).
- [ ] Add unit & route tests tagged with `trace("FR-017-AC-2")`, `trace("FR-017-AC-3")`, `trace("FR-017-AC-5")`, and `trace("FR-008-AC-7")`.

## Deliverables

- Updated `race-session`, `wave-config`, `race-events`, `race-eligibility`, `exports`, `strava-sync`, `teams-sync`, and `branding` handlers/services with tests.

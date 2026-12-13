---
id: Task-003
title: "FR-017 — Team-scoped Race Day backend endpoints and session isolation"
type: Task
status: todo
track: A
priority: P1
relationships:
  - target: "ix://switchback/squadlogic/Task-001"
    type: "depends_on"
  - target: "ix://switchback/squadlogic/FR-017"
    type: "references"
  - target: "ix://switchback/squadlogic/NFR-006"
    type: "references"
---

# Task-003: FR-017 — Team-scoped Race Day backend endpoints and session isolation

## Scope

Scope Race Day call-up sessions, wave schedule generation, eligibility checks, race results, and PDF/Sheets exports strictly to `:teamId` inside `organizationId` so two teams in the same organization never overwrite or view each other's race-day sessions.

## Subtasks

- [ ] Add `teamId` attribute to `RaceSessionEntity` and `RaceSession` domain/repository port (`backend/src/entities/race-session.ts`, `backend/src/adapters/race-session-dynamo-repository.ts`).
- [ ] Mount team-scoped routes under `/teams/:teamId/race-events/*`, `/teams/:teamId/race-eligibility/*`, `/teams/:teamId/exports/*`, and verify `/teams/:teamId/race-results/*` and `/teams/:teamId/wave-config/*` enforce per-team `requirePermission`.
- [ ] Reject cross-team `RaceSession` access (session owned by `team-a` requested via `team-b` or unauthorized caller) with HTTP `403` / `404` (`FR-017-AC-2`).
- [ ] Preserve backward-compatible `/race-events/*` routes only when caller is OrgAdmin/OrgManager or passes an authorized `teamId` (`FR-017-CON-2`).
- [ ] Add unit & route tests tagged with `trace("FR-017-AC-2")` and `trace("FR-017-AC-5")`.

## Deliverables

- Updated `race-session` entity/repository and team-scoped Race Day, eligibility, wave-config, and export handlers with tests.

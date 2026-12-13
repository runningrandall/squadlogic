---
id: Plan-003
title: "Team Workspace Segmentation & Multi-Team Invitations — Implementation Plan"
type: Plan
status: active
relationships:
  - target: "ix://squadlogic/squadlogic/StR-002"
    type: "references"
  - target: "ix://squadlogic/squadlogic/ADR-004"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-016"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-017"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-018"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-019"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-020"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-021"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-022"
    type: "references"
  - target: "ix://squadlogic/squadlogic/NFR-006"
    type: "references"
---

# Implementation Plan: Team Workspace Segmentation & Multi-Team Invitations

## Requirements Summary

- [ ] **StR-002**: Multi-team organizations need clean team workspace segmentation and multi-team access
- [ ] **ADR-004**: Team-scoped workspace routing (`/teams/[teamId]/*`) and DynamoDB-backed per-team authorization (`UserTeamAccessEntity`)
- [ ] **FR-016**: Team-scoped workspace navigation (`Organization` vs `Team Workspace`) and legacy route redirection (no silent `teams[0]` fallback)
- [ ] **FR-017**: Team-scoped Race Day, Trailhead, Schedule & Plans, Strava Sync, and Communications workflows + `teamId`-partitioned offline IndexedDB caches
- [ ] **FR-018**: Organization people directories (`/athletes`, `/coaches`) with team badges & authorized-team filtering vs team-scoped Roster/Coaches views
- [ ] **FR-019**: Multi-team invitations with independent per-team role assignments and anti-escalation validation
- [ ] **FR-020**: Invitation acceptance auto-provisioning (`Coach`/`Athlete` profile + `TeamMember` + `UserTeamAccess` + Cognito group update)
- [ ] **FR-021**: Request-time per-team authorization and API scoping for multi-team users (with zero-downtime `custom:teamId` fallback)
- [ ] **FR-022**: Configurable rider-to-leader ratio and safety threshold resolution from active `LeagueRuleset` (zero hardcoded `6:1`)
- [ ] **NFR-006**: Team-boundary isolation, single-query DynamoDB membership lookup, offline cache isolation, and backward compatibility

## Dependency Graph

```mermaid
flowchart TD
    T1["Task-001: UserTeamAccess + TeamAuthService (Track A)"] --> T2["Task-002: Per-Team API & Directory Scoping (Track A)"]
    T1 --> T3["Task-003: Team-Scoped Race Day Backend (Track A)"]
    T1 --> T4["Task-004: Multi-Team Invitation Creation (Track B)"]
    T4 --> T5["Task-005: Auto-Provisioning on Accept (Track B)"]
    T2 --> T6["Task-006: Segmented Nav + RoleGuard + Redirects (Track C)"]
    T3 --> T7["Task-007: Team-Scoped Ops Pages + Offline DB (Track C)"]
    T6 --> T7
    T7 --> T10["Task-010: Dynamic Ruleset Ratio Wiring (Track C)"]
    T2 --> T8["Task-008: Org Directory Badges + Team Rosters (Track D)"]
    T6 --> T8
    T4 --> T9["Task-009: Multi-Team Invite UI + Onboarding (Track D)"]
    T5 --> T9
    T6 --> T9
```

- **Critical Path:** `Task-001 -> Task-002 -> Task-006 -> Task-007` (and `Task-001 -> Task-004 -> Task-005 -> Task-009`).
- **Parallelizable Windows:**
  - After `Task-001`: `Task-002`, `Task-003`, and `Task-004` run fully in parallel.
  - After `Task-002`, `Task-003`, `Task-005`, `Task-006`: `Task-007`, `Task-008`, and `Task-009` run fully in parallel.

## Quality Gates

- **Gate 1 — Backend Per-Team Isolation (after Track A: Tasks 001–003):**
  - `pnpm --filter backend run test:coverage` passes at >= 95% lines/branches/functions/statements.
  - Negative cross-team RBAC tests confirm `403 Forbidden` / `404 Not Found` for unassigned teams and lower per-team roles across `/teams/:teamId/*`, `/athletes`, `/coaches`, and Race Day routes.
  - Single-query DynamoDB verification confirms zero `Scan` operations in `UserTeamAccessRepository`.
- **Gate 2 — Multi-Team Invitations & Auto-Provisioning (after Track B: Tasks 004–005):**
  - Creation anti-escalation tests reject unauthorized teams, duplicate teams, unknown teams, and role elevation per team.
  - Acceptance tests confirm idempotent `Coach`/`Athlete` + `TeamMember` + `UserTeamAccess` provisioning and preservation of pre-existing memberships on unrelated teams.
- **Gate 3 — End-to-End Frontend Segmentation & Matrix Closure (after Tracks C & D: Tasks 006–009):**
  - `pnpm check` (`lint` + `typecheck` + `quoin validate --strict`), `backend test:coverage`, `frontend test`, `infra test`, and `dev`/`prod` CDK synth all pass.
  - `pnpm quoin:matrix` shows every acceptance criterion (`FR-016-AC-1` through `FR-022-AC-5` and `NFR-006-AC-1` through `NFR-006-AC-4`) traced to automated tests.
  - Zero `selectedTeam ?? teams[0]` silent fallbacks remain in `frontend/src/`.

## Execution Tracks

- **Track A (Backend Foundation & Team Isolation):** Task-001 -> (Task-002 || Task-003)
- **Track B (Backend Multi-Team Invitations):** Task-004 -> Task-005
- **Track C (Frontend Navigation, Routing & Offline Caches):** Task-006 -> Task-007 -> Task-010
- **Track D (Frontend Directories & Multi-Team Invite UX):** Task-008 || Task-009

## Test Plan

The computed Test Matrix (`pnpm quoin:matrix`) is authoritative. Every backend Vitest test uses `trace("FR-XXX-AC-N")` from `backend/src/test-utils/trace.ts` and every frontend Vitest test uses `trace("FR-XXX-AC-N")` from `frontend/src/lib/quoin-trace.ts` so every new criterion in `FR-016`–`FR-021` and `NFR-006` is bound directly to automated tests.

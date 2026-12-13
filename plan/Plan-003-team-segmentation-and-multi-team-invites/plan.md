---
id: Plan-003
title: "Team Workspace Segmentation, Multi-Team Staff Access, Configurable Ratios & Zero-Login Hardening — Implementation Plan"
type: Plan
status: complete
relationships:
  - target: "ix://squadlogic/squadlogic/StR-002"
    type: "references"
  - target: "ix://squadlogic/squadlogic/ADR-004"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-008"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-011"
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
  - target: "ix://squadlogic/squadlogic/FR-023"
    type: "references"
  - target: "ix://squadlogic/squadlogic/NFR-006"
    type: "references"
---

# Implementation Plan: Team Workspace Segmentation, Multi-Team Staff Access & Zero-Login Hardening

## Requirements Summary

- [ ] **StR-002 / ADR-004**: Clean team workspace segmentation (`/teams/[teamId]/*`), DynamoDB-backed per-team staff RBAC (`UserTeamAccessEntity`), reaffirmed staff-only Cognito boundary (`ADR-002`), and hardened zero-login family surfaces
- [ ] **FR-016**: Segmented sidebar (`Organization` vs `Team Workspace`), section-preserving team switcher, and smart legacy route redirectors (zero silent `teams[0]` fallback)
- [ ] **FR-017 / FR-008 / FR-011**: Team-scoped Race Day (`(orgId, teamId, eventId)` sessions, tenant-partitioned `WaveConfig`), Trailhead, Schedule, Strava, Communications, `listByTeam` filtering across all 10 team services, org-secret isolation, `sw.js` offline PWA routing, and `(userId, orgId, teamId)` IndexedDB partitioning
- [ ] **FR-018**: Organization directories (`/athletes`, `/coaches`) with team badges & authorized-team filtering, single-person authorization, and `Coach.userId` revocation sync on `DELETE /team-members/:teamMemberId`
- [ ] **FR-019**: Staff-only multi-team invitations (`teamAssignments`, `orgRole`, max 25), anti-escalation creation, and strict subset visibility/revocation (`GET`/`DELETE /invitations`)
- [ ] **FR-020**: Atomic `POST /onboarding/join` (`TransactWriteItems` + per-user acceptance receipt), production `x-user-email` header removal, cross-org `409 Conflict` guard, same-org multi-team acceptance, and Cognito attribute/group reconciliation
- [ ] **FR-021**: Soft-revoked `UserTeamAccessEntity`, `maxRank(orgRole, teamRoles[teamId])`, fail-closed Cedar policies (`infra/lib/auth-stack.ts` & `LocalCedarPolicyAdapter`), unified per-team guard replacing global `requireRole`, direct-ID ownership checks, and `GET /onboarding/status` memberships
- [ ] **FR-022**: Dynamic rider-to-leader ratio & `minLeaders` resolution from `LeagueRulesetService.getEffectiveRuleset` / group overrides across backend, built-in templates, and frontend (zero hardcoded `6:1`)
- [ ] **FR-023**: Hardened `/public/*` family links — 48h Strava & 14d Goal single-use `jti` tokens, coach revocation, fail-closed missing/under-13 DOB (`422`), opaque rotatable `.ics` `calendarToken`, per-IP rate limits (`429`), anti-leakage headers, and Strava webhook team validation
- [ ] **NFR-006**: Zero cross-team unauthorized access, `<= 1` DynamoDB Query (`p95 <= 15 ms`, 0 Scans), bounded batch directory lookups, offline cache isolation, and zero-downtime migration

## Dependency Graph

```mermaid
flowchart TD
    T1["Task-001: UserTeamAccess + Cedar Fix + Auth (Track A)"] --> T2["Task-002: Per-Team & Direct-ID Scoping (Track A)"]
    T1 --> T3["Task-003: Team Race Day + WaveConfig + Secrets (Track A)"]
    T1 --> T4["Task-004: Multi-Team Staff Invitations (Track B)"]
    T1 --> T5["Task-005: Atomic /onboarding/join Provisioning (Track B)"]
    T4 --> T5
    T1 --> T6["Task-006: AuthContext + RoleGuard + Redirector (Track C)"]
    T2 --> T6
    T3 --> T7["Task-007: Team Ops Pages + sw.js + Offline DB (Track C)"]
    T6 --> T7
    T7 --> T11["Task-011: Sidebar & Legacy Cutover (Track C)"]
    T4 --> T9["Task-009: Multi-Team Invite UI + Onboarding (Track D)"]
    T5 --> T9
    T6 --> T9
    T2 --> T8["Task-008: Org Directory Badges + Team Rosters (Track D)"]
    T6 --> T8
    T9 --> T8
    T1 --> T12["Task-012: Zero-Login /public/* Hardening (Track E)"]
    T10["Task-010: Dynamic LeagueRuleset Ratio Wiring (Track E)"]
```

- **Critical Path:** `Task-001 -> Task-002 -> Task-006 -> Task-007 -> Task-011` (ensuring all `/teams/[teamId]/*` target pages exist before sidebar & legacy redirects cut over — zero 404 window).
- **Parallelizable Windows:**
  - **Immediately (Day 1):** `Task-001` || `Task-010` (fully independent).
  - **After `Task-001`:** `Task-002` || `Task-003` || `Task-004` || `Task-012`.
  - **After `Task-002`, `Task-003`, `Task-005`, `Task-006`:** `Task-007` || `Task-009` (followed by `Task-011` || `Task-008` with zero shared file conflicts).

## Quality Gates

- **Gate 1 — Backend Authorization, Isolation & Zero-Login Hardening (after Track A + Task-012: Tasks 001–003, 012):**
  - `pnpm --filter backend run test:coverage` passes at `>= 95%` lines/branches/functions/statements; `pnpm --filter infra run test` passes with updated fail-closed AVP Cedar policies (`AuthStack`).
  - Negative cross-team RBAC suite passes with `0` unauthorized `2xx` responses across `/teams/:teamId/*`, direct-ID routes, `/athletes`, `/coaches`, Race Day, and `/roster/*`.
  - `FR-023` tests verify single-use `jti` `409` replay rejection, fail-closed blank/under-13 DOB `422`, opaque `.ics` rotation, and `429` rate limits.
- **Gate 2 — Multi-Team Invitations & Dynamic Ratios (after Track B + Task-010: Tasks 004–005, 010):**
  - Creation anti-escalation, strict subset `GET`/`DELETE /invitations`, atomic `TransactWriteItems` concurrency, and Cognito `custom:teamId` cleanup pass `>= 95%` coverage.
  - Zero hardcoded `6:1` strings or `?? 6` fallbacks remain in backend services or templates (`FR-022`).
- **Gate 3 — End-to-End Frontend Segmentation, Offline PWA & Matrix Closure (after Tracks C & D: Tasks 006–009, 011):**
  - `pnpm check` (`lint` + `typecheck` + `quoin validate --strict`), `backend test:coverage`, `frontend test`, `infra test`, and `dev`/`prod` CDK synth all pass.
  - `pnpm quoin:matrix` shows 100% criterion trace coverage across `FR-016`–`FR-023` and `NFR-006`.
  - Zero `selectedTeam ?? teams[0]` silent fallbacks remain anywhere in `frontend/src/`.

## Execution Tracks

- **Track A (Backend Auth, Cedar & Team Isolation):** `Task-001` -> (`Task-002` || `Task-003`)
- **Track B (Backend Multi-Team Staff Invitations):** `Task-004` -> `Task-005`
- **Track C (Frontend Enablement, Team Ops, PWA & Cutover):** `Task-006` -> `Task-007` -> `Task-011`
- **Track D (Frontend Multi-Team Invite UI & Org Directories):** `Task-009` -> `Task-008`
- **Track E (Independent Hardening & Ratios):** `Task-010` (independent) || `Task-012` (after `Task-001`)

## Test Plan

The computed Test Matrix (`pnpm quoin:matrix`) is authoritative. Every backend test carries `trace("FR-XXX-AC-N")` / `trace("NFR-006-AC-N")` via `backend/src/test-utils/trace.ts` and every frontend test carries `trace("FR-XXX-AC-N")` via `frontend/src/lib/quoin-trace.ts` covering every acceptance criterion across `FR-016`–`FR-023` and `NFR-006`.

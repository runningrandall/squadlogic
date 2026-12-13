---
id: SR-014
title: "Dependency analysis of Team Workspace Segmentation, Multi-Team Invites, FR-022, and Plan-003"
type: SpecReview
analysis: dependency
scope: "StR-002, US-005..US-008, ADR-004, FR-016..FR-022, NFR-006, Plan-003"
review_set: subset
---

# Dependency Analysis — Team Workspace Segmentation, Multi-Team Invitations & Plan-003

## Summary

**Verdict: FAIL** — Dependency graph and counterpart auditing across `StR-002`, `US-005`–`US-008`, `ADR-004`, `FR-016`–`FR-022`, `NFR-006`, and `Plan-003` (`Task-001`–`Task-010`) found **3 high-severity** and **3 medium-severity** defects: inverted frontmatter-vs-prose dependency cycles around `FR-021`, a broken `Plan-003` cutover ordering where `Task-006` redirects users to `/teams/[teamId]/*` routes before `Task-007` creates them, six API/file counterpart mismatches against the real backend, missing prerequisite frontmatter edges, `FR-022`/`Task-010` misplaced on the critical path, and parallel file-conflict risk between `Task-008` and `Task-009`.

**AssuranceProfile disposition:** None present (`spec/assurance/` does not exist); direct review mode applies.

### Review selection

- Scope: large (measured: 13 new spec artifacts + `spec/spec.md` + `Plan-003`)
- Methods: base, ears-conformance, integrity, failure-domain, scope-boundary, dependency, spec-security-analysis
- Reason: Multi-track implementation plan (`Plan-003`) and 8 new requirements require verified DAG acyclicity, enablement-before-feature ordering, and accurate counterpart traceability.
- Skipped: evidence, risk-complexity, spec-object-review, spec-criterion-strength-analysis (see base review SR-009)

## Findings

| ID | Severity | Summary | Refs |
|---|---|---|---|
| FND-001 | high | Inverted & cyclic dependencies between frontmatter and prose: `FR-018` and `FR-020` declare `depends_on: FR-021` in frontmatter but list `FR-021` under `Downstream` in prose; `FR-016` consumes `FR-021` filtered `/teams` yet omits `depends_on: FR-021` and lists `FR-021` as `Downstream`. `FR-021` (Enablement) must be strictly upstream of `FR-016`–`FR-020`. | FR-016, FR-018, FR-020, FR-021 |
| FND-002 | high | Broken `Plan-003` task ordering: `Task-006` switches sidebar links and replaces `/schedule`, `/trailhead`, `/strava`, `/communications`, `/race-day/*` with redirectors to `/teams/[teamId]/*` **before `Task-007` creates those target pages**, causing 404s if merged sequentially. Split `Task-006` into Enablement (`AuthContext`/`RoleGuard`/`NavProvider`/`TeamRouteRedirector`) before `Task-007`, and Cutover (sidebar + legacy redirects) after `Task-007`. | Plan-003, Task-006, Task-007 |
| FND-003 | high | Six API/file counterpart mismatches between specs/`Plan-003` and live codebase: `POST /invitations/accept` vs `POST /onboarding/join`; `GET /onboarding/me` vs `GET /onboarding/status`; `DELETE /teams/:teamId/members/:id` vs `DELETE /team-members/:teamMemberId`; `/teams/team-a/branding` vs `PUT /teams/:teamId/brand-profile`; nonexistent `/teams/:teamId/wave-config/*` vs `/wave-config`; `backend/src/lib/authorization.ts` vs `backend/src/lib/authorize.ts` + `middleware.ts`. | FR-018, FR-020, FR-021, Plan-003, Task-001, Task-002, Task-003, Task-009 |
| FND-004 | medium | Missing prerequisite frontmatter edges: `FR-017` omits `depends_on: FR-021, FR-005, FR-008, FR-011`; `FR-021` omits `depends_on: FR-015, NFR-003`; `NFR-006` omits `constrains: FR-016, FR-018`; `ADR-004` omits `relates_to: ADR-003` and `realizes_requirement: FR-017..FR-020`; `US-008` omits `US-007`. | FR-017, FR-019, FR-021, NFR-006, ADR-004, US-008 |
| FND-005 | medium | `FR-022` has no owning User Story (orphaned from `StR-002`), and `Task-010` is needlessly serialized behind `Task-007` on Track C (blocking independent backend ratio wiring behind 4 unrelated tasks) while omitted from `Plan-003` Parallelizable Windows, Gate 3 header, and Test Plan summary. | FR-022, StR-002, Plan-003, Task-010 |
| FND-006 | medium | `Task-005` and `Task-006` omit direct `depends_on: Task-001` edges despite directly writing `UserTeamAccess` / calling `/onboarding/status`; Track D runs `Task-008 \|\| Task-009` in parallel while both edit `/teams/[teamId]/roster/page.tsx` and `/teams/[teamId]/coaches/page.tsx`; `FR-021` bundles backend Enablement with frontend UI `RoleGuard` (`FR-021-AC-6`). | FR-021, Plan-003, Task-005, Task-006, Task-008, Task-009 |

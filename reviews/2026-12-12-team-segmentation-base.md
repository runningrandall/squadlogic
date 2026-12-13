---
id: SR-009
title: "Base checklist review of Team Workspace Segmentation, Multi-Team Invites, and FR-022"
type: SpecReview
analysis: base
scope: "spec/spec.md, StR-002, US-005..US-008, ADR-004, FR-016..FR-022, NFR-006, Plan-003"
review_set: subset
---

# Base Checklist Review — Team Workspace Segmentation & Multi-Team Invitations

## Summary

**Verdict: FAIL** — The base checklist, alignment, and traceability audit of the new SquadLogic specifications (`StR-002`, `US-005`–`US-008`, `ADR-004`, `FR-016`–`FR-022`, `NFR-006`) and `Plan-003` surfaced **8 high-severity** and **4 medium-severity** defects that must be fixed before implementation. Most high findings stem from API/route/middleware mismatches against the live codebase (`POST /onboarding/join` vs `/invitations/accept`, `GET /onboarding/status` vs `/onboarding/me`, `requireRole` vs `requirePermission`, `DELETE /team-members/:teamMemberId`), missing User Story ownership for `FR-022`, unreconciled conflicts with `FR-008` and `FR-011`, and RBAC inaccuracies in `spec/spec.md`. No Hash/Digest/Pin antipatterns were introduced in any new artifact.

**AssuranceProfile disposition:** None present (`spec/assurance/` does not exist in this repository); direct review mode applies.

### Review selection

- Scope: large (measured: 13 new spec artifacts + `spec/spec.md` + `Plan-003`, including `ADR-004`, new authorization boundary, and multi-route workspace restructuring)
- Methods: base, ears-conformance, integrity, failure-domain, scope-boundary, dependency, spec-security-analysis
- Reason: Large change (>= 4 requirements, new ADR, security/authorization boundary changes, cross-component route restructuring) requires the base checklist plus the full applicable analysis union and security audit.
- Skipped: evidence (deferred until implementation tests carry trace tags; verification methods audited in base), risk-complexity (technical/failure risks captured in failure-domain and dependency), spec-object-review (new FRs are behavioral), spec-criterion-strength-analysis (no Jev server configured; falsifiability audited directly in base and integrity)

## Findings

| ID | Severity | Summary | Refs |
|---|---|---|---|
| FND-001 | high | `FR-021` leaves the membership profile endpoint undecided (`GET /onboarding/me` or `GET /auth/me`), conflicting with existing `GET /onboarding/status` in `backend/src/handlers/onboarding/routes.ts`. | FR-021 |
| FND-002 | high | `FR-020` specifies `POST /invitations/accept` with `code` only, conflicting with existing `POST /onboarding/join` supporting both `code` and `invitationId`. | FR-020 |
| FND-003 | high | `FR-021` and `ADR-004` only update Cedar `requirePermission`, omitting standalone `requireRole(...)` guards used by most `/teams/:teamId/*` handlers and Cedar's `principal.teamId == ""` wildcard. | FR-021, ADR-004 |
| FND-004 | high | `FR-021-AC-2` cites frontend path `/teams/team-a/branding` instead of backend `PUT /teams/:teamId/brand-profile`, and `FR-017` omits exact backend API paths for team-scoped Race Day endpoints. | FR-017, FR-021 |
| FND-005 | high | `FR-022` links to zero User Stories and traces to `StR-002`, which does not mention configurable rider-to-leader ratios in its Need, Rationale, or Validation Criteria. | FR-022, StR-002 |
| FND-006 | high | `FR-018` cites nonexistent `/teams/team-a/members/:id` instead of `DELETE /team-members/:teamMemberId`; `FR-019` changes `maxUses`/`expiresInDays` defaults and adds `TeamManager` invite rights without reconciling `domain/invitation.ts` and `onboarding/routes.ts`. | FR-018, FR-019 |
| FND-007 | high | `FR-017` mandates team-scoped `WaveConfig` and `TeamBrandProfile` without reconciling or superseding `FR-008` (`GLOBAL` `WaveConfig`) and `FR-011` (user-keyed branding). | FR-017, FR-008, FR-011 |
| FND-008 | high | `spec/spec.md` Trust Boundaries grants `OrgManager`/`TeamManager` "full CRUD" (contradicting Cedar no-Delete policy) and omits `OrgUser` despite referencing it across `ADR-004` and `FR-018`–`FR-021`. | spec.md |
| FND-009 | medium | Missing boundary, error-path, and behavior ACs across `FR-016`–`FR-022` (notably: immediate revocation AC on `FR-021`, 25/26 team cap & `maxUses`/`expiresInDays` bounds on `FR-019`, `teamId=unassigned`/`all` on `FR-018`, `ratio` 1/2/20 bounds on `FR-022`, stale `lastSelectedTeamId` on `FR-016`, unknown code `404` on `FR-020`). | FR-016, FR-017, FR-018, FR-019, FR-020, FR-021, FR-022 |
| FND-010 | medium | `NFR-006` restates behavioral ACs already owned by `FR-017`, `FR-019`, `FR-021`, and `NFR-003`; `FR-022-CON-2` restates `NFR-003-AC-2` without linking `NFR-003`. | NFR-006, FR-022 |
| FND-011 | medium | Constraints tables in `FR-017`, `FR-019`, and `FR-022` omit the `Rationale` column used in `FR-015`; `FR-016`–`FR-022` omit Counterparts sections (and `FR-022` misses hardcoded `6` defaults in `domain/group.ts:18` and `league-ruleset-dynamo-repository.ts:29`). | FR-016, FR-017, FR-018, FR-019, FR-020, FR-021, FR-022 |
| FND-012 | low | `US-005`–`US-008` omit `Priority and Risk (Informative)` sections; `FR-021:57` uses `./../non-functional/...`; `spec/spec.md` prose carries pre-existing toolchain version pins (`Node.js 26`, `Next.js 16`, `AWS CDK v2`). | US-005, US-006, US-007, US-008, FR-021, spec.md |

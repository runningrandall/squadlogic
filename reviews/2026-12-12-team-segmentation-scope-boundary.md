---
id: SR-013
title: "Scope-boundary analysis of Team Workspace Segmentation, Multi-Team Invites, and FR-022"
type: SpecReview
analysis: scope-boundary
scope: "spec/spec.md, ADR-001..ADR-004, FR-016..FR-022, NFR-006, Plan-003"
review_set: subset
---

# Scope-Boundary Analysis — Team Workspace Segmentation & Multi-Team Invitations

## Summary

**Verdict: FAIL** — Auditing system, component, and trust-boundary allocations across `frontend`, `backend`, `infra`, Cognito, AVP/Cedar, DynamoDB, Secrets Manager, and PWA Service Worker revealed **8 high-severity**, **3 medium-severity**, and **1 low-severity** boundary gaps. Key blockers include breaking the offline PWA Service Worker (`frontend/public/sw.js` & `manifest.json`) when converting `/trailhead` and `/race-day/lap-tapper` into redirectors, unaddressed `infra/lib/auth-stack.ts` Cedar policy boundaries, org-scoped vs team-scoped Secrets Manager conflicts, missed direct-ID backend routes and `listByOrganization` service boundaries, `RaceSessionEntity` key collisions, and unupdated `teams[0]` / legacy links in `athletes/[athleteId]/training`, `practice-plans`, `setup-checklist-service`, and `layout.tsx`.

**AssuranceProfile disposition:** None present (`spec/assurance/` does not exist); direct review mode applies.

### Review selection

- Scope: large (measured: 13 new spec artifacts + `spec/spec.md` + `Plan-003`)
- Methods: base, ears-conformance, integrity, failure-domain, scope-boundary, dependency, spec-security-analysis
- Reason: Restructures frontend/backend/infra ownership boundaries across routes, offline PWA caching, Secrets Manager, Cognito, and Cedar RBAC.
- Skipped: evidence, risk-complexity, spec-object-review, spec-criterion-strength-analysis (see base review SR-009)

## Findings

| ID | Severity | Summary | Refs |
|---|---|---|---|
| FND-001 | high | Four backend route categories in `backend/src/app.ts` fall outside `FR-021`/`Task-002` scope: direct-ID team resources (`/events/:eventId*`, `/groups/:groupId*`, `/challenges/:challengeId*`, `/incidents/:incidentId`, `/time-trials/:timeTrialId*`, `/team-members/:teamMemberId`), person sub-resources (`/athletes/:id/*`, `/obligations*`), org-wide PII exports (`/roster/*`, `/branding*`, `DELETE /invitations/:id`), and omitted `/teams/:teamId/*` plugins (`setup-checklist`, `goals`, `incidents`, `strava/watchlist`). | FR-018, FR-021, NFR-006, Plan-003 |
| FND-002 | high | Authorization responsibility omits `backend/src/lib/middleware.ts` (`requireRole`) and `infra/lib/auth-stack.ts` Cedar wildcard policies (`principal.teamId == "" \|\| resource.teamId == ""`), leaving no `infra/` task allocated for Cedar alignment. | ADR-004, FR-021, Plan-003 |
| FND-003 | high | Ten team-scoped application services (`ride-group-board`, `practice-planning`, `attendance`, `strava-sync`, `athlete-training`, `integrations-hub`, `teams-sync`, `race-eligibility`, `race-result`, `setup-checklist`) read `listByOrganization` without intersecting `TeamMemberRepository.listByTeam`, leaking org-wide rosters and medical cards across team boundaries. | FR-017, FR-021, NFR-006 |
| FND-004 | high | AWS Secrets Manager stores Strava (`getStravaConfig`) and MS Teams (`getTeamsConfig`) credentials per-org while `PUT /teams/:teamId/strava/config` and `PUT /teams/:teamId/teams-sync/config` allow `TeamAdmin` writes — conflicting with `spec/spec.md` org-integration restrictions and `FR-017` team isolation. | spec.md, FR-017, FR-021 |
| FND-005 | high | Converting `/trailhead`, `/schedule`, and `/race-day/lap-tapper` into online-dependent redirectors breaks `frontend/public/sw.js` (precached `APP_SHELL` and offline fallback routes) and `frontend/public/manifest.json` (`start_url: "/trailhead"`), regressing `ADR-003` and `NFR-004`. | ADR-003, ADR-004, FR-016, FR-017, NFR-004, Plan-003 |
| FND-006 | high | Missing `UserTeamAccess` <-> `Coach`/`Athlete` `userId` link and missing admin endpoint (`GET/PUT/DELETE /teams/:teamId/access/:userId`) make `FR-021:40` role downgrade/revocation and `Task-002` membership revocation sync unimplementable as specified. | FR-018, FR-020, FR-021, Plan-003 |
| FND-007 | high | Unreconciled normative conflicts with existing `ADR-002` (zero-login athletes vs Cognito `Athlete` invites), `FR-008` (`GLOBAL` `WaveConfig` vs team-scoped `WaveConfig`), and `FR-011` (user-keyed branding + duplicate `/branding` vs `/teams/:teamId/brand-profile`). | ADR-002, FR-008, FR-011, FR-017, FR-019, FR-020 |
| FND-008 | high | `RaceSessionEntity` primary key is `[organizationId, eventId]` (no `teamId`) and `importCache` keys by `${organizationId}:${eventId}`; two teams importing the same league Call-Up List will overwrite each other's session unless `teamId` is part of the PK and cache key. | FR-017, Plan-003 |
| FND-009 | medium | Same-org multi-team acceptance (`FR-020-AC-3`) is blocked by three boundaries: `onboarding-service.ts:186` throws `409` on any existing `organizationId`, `frontend/src/app/onboarding/page.tsx:73` redirects already-onboarded users away from `/onboarding`, and `CognitoIdentityAdapter` never deletes stale `custom:teamId`. | US-008, FR-020, Plan-003 |
| FND-010 | medium | Missed `teams[0]` fallback and hardcoded legacy links: `athletes/[athleteId]/training/page.tsx:170` (`selectedTeam ?? teams[0]` + `/strava` + `/race-day/results`), `layout.tsx:228` (mobile logo link to `/trailhead`), `practice-plans/page.tsx:439,1126` (`/schedule`), and `setup-checklist-service.ts:175,280-310` (legacy hrefs + legacy single-`teamId` invite check). | FR-016, FR-017, Plan-003 |
| FND-011 | medium | `FR-022` misses hardcoded `"6:1"` copy in `backend/src/domain/practice-template.ts:162,478`, permissive `min(1)` bounds in `domain/group.ts` & `ride-group-board/routes.ts`, and `minLeaders` upper-bound mismatch (`6` in `league-ruleset.ts` vs `10` in `group.ts`). | FR-022, Plan-003 |
| FND-012 | low | Component responsibility allocation and external dependency contracts (`assumed` vs `guaranteed` for Cognito, AVP, Secrets Manager, DynamoDB, IndexedDB/SW) are undocumented for `StR-002` and `FR-016`–`FR-022` (`spec/reviews/scope-boundary.md` only covers old `FR-001`–`FR-007`). | spec.md, FR-016..FR-022 |

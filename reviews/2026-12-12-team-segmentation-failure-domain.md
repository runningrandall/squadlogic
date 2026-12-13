---
id: SR-012
title: "Failure-domain and security analysis of Team Workspace Segmentation, Multi-Team Invites, and FR-022"
type: SpecReview
analysis: failure-domain
scope: "spec/spec.md, ADR-004, FR-016..FR-022, NFR-006, backend/src/, frontend/src/lib/, infra/lib/auth-stack.ts"
review_set: subset
---

# Failure-Domain & Security Analysis — Team Workspace Segmentation & Multi-Team Invitations

## Summary

**Verdict: FAIL** — Adversarial failure-domain and security auditing (`spec-failure-domain-analysis` + `spec-security-analysis`) cross-checked `ADR-004`, `FR-016`–`FR-022`, and `NFR-006` against live backend, frontend, and CDK code, exposing **10 high-severity**, **4 medium-severity**, and **1 low-severity** failure and attack scenarios. Critical blockers include Cedar `principal.teamId == ""` wildcard + global `requireRole` bypasses, production `x-user-email` header spoofing in `auth.ts`, `GET /invitations` intersection code-leakage escalation, legacy `custom:teamId` resurrection on revocation, non-atomic `useCount` TOCTOU races, `UserTeamAccess` <-> `TeamMember` identity disconnect, cross-team IDORs on direct-ID/medical/export routes, org-wide `listByOrganization` data contamination, and cross-tenant `GLOBAL` `WaveConfig` sabotage.

*(Compliance note: `.ix/source-profile.yaml` does not yet exist in this repository; create it before generating formal `spec/security/CTRL-*.md` compliance artifacts.)*

**AssuranceProfile disposition:** None present (`spec/assurance/` does not exist); direct review mode applies.

### Review selection

- Scope: large (measured: 13 new spec artifacts + `spec/spec.md` + `Plan-003`)
- Methods: base, ears-conformance, integrity, failure-domain, scope-boundary, dependency, spec-security-analysis
- Reason: New multi-tenant authorization boundary (`ADR-004`), multi-team invitation writes, and offline youth medical caches require adversarial failure-mode and security analysis against live code.
- Skipped: evidence, risk-complexity, spec-object-review, spec-criterion-strength-analysis (see base review SR-009)

## Findings

| ID | Severity | Summary | Refs |
|---|---|---|---|
| FND-001 | high | **Revocation resurrection trap:** Hard-deleting a user's last `UserTeamAccess` row triggers `FR-021` legacy `custom:teamId` fallback, resurrecting revoked access from stale JWT/Cognito attributes (`CognitoIdentityAdapter` never deletes `custom:teamId` or removes old groups). Fix via soft-revoked `UserTeamAccess.status` + explicit Cognito attribute/group cleanup. | ADR-004, FR-020, FR-021, NFR-006 |
| FND-002 | high | **Cedar empty-`teamId` wildcard & standalone `requireRole` bypass:** All 6 team Cedar policies in `infra/lib/auth-stack.ts` and `LocalCedarPolicyAdapter` permit when `principal.teamId == "" \|\| resource.teamId == ""` (bypassed whenever multi-team users omit `custom:teamId`), and most `/teams/:teamId/*` routes use global `requireRole` instead of per-team checks. | ADR-004, FR-020, FR-021, NFR-006 |
| FND-003 | high | **Production `x-user-email` header spoofing (`backend/src/lib/auth.ts:66-69`):** When a Cognito access token lacks `email`, production auth falls back to untrusted `x-user-email` header, enabling attackers to enumerate and hijack email-bound invitations and `Coach`/`Athlete` profiles under `FR-020`. | FR-020, NFR-003, NFR-006 |
| FND-004 | high | **`GET /invitations` code-leakage escalation & `DELETE /invitations/:id` IDOR:** `FR-019` intersection filtering exposes raw invite `code`s for multi-team invites granting higher roles on sibling teams (letting Team A's manager redeem a code to become TeamAdmin on Team B), and `DELETE /invitations/:id` has no team scoping. Require strict **subset** ownership for both list and revoke. | FR-019 |
| FND-005 | high | **Non-atomic invitation acceptance, `useCount` TOCTOU race, and multi-use self-exhaustion:** Unconditional `.patch()` in `InvitationDynamoRepository` allows concurrent callers to bypass `maxUses = 1` or overwrite `revoked` status, allows one user to exhaust a multi-use code repeatedly, burns single-use codes on mid-flight Cognito/DynamoDB failure across 50+ writes, and lacks invite code collision checks. Use `TransactWriteItems` + per-user acceptance receipt `(invitationId, userId)`. | FR-019, FR-020 |
| FND-006 | high | **`UserTeamAccess` (`userId`) <-> `TeamMember`/`Coach`/`Athlete` (`memberId`) identity disconnect:** Neither `CoachEntity`, `AthleteEntity`, nor `TeamMemberEntity` stores Cognito `userId`, leaving no deterministic key to revoke `UserTeamAccess` on roster removal (`FR-018`) and risking ghost access. | ADR-004, FR-018, FR-020, FR-021 |
| FND-007 | high | **Email-matching sibling collision, mixed staff/`Athlete` corruption, cross-org acceptance gap, and `TeamUser` leader inflation:** Siblings share parent emails (and `Athlete.email` defaults to `""`); mixing staff+`Athlete` creates corrupt `coach`/`player` records; `FR-020` omits `409 Conflict` cross-org guard; mapping read-only `TeamUser` to `assistant_coach` inflates adult ride-leader counts. | FR-019, FR-020 |
| FND-008 | high | **Cross-team IDOR on direct-ID endpoints exposing youth medical cards and org-wide PII:** Unguarded/unscoped `/events/:eventId/trailhead-pack`, `/athletes/:athleteId`, `/coaches/:coachId`, `/team-members/:teamMemberId`, `/incidents/:incidentId`, `/roster/export/dietary-csv`, `/roster/export/csv`, and other direct-ID routes allow cross-team medical and PII exfiltration. | FR-018, FR-021, NFR-003, NFR-006 |
| FND-009 | high | **Cross-team contamination & org-secret hijack inside `/teams/:teamId/*`:** `StravaSyncService`, `TeamsSyncService`, `RideGroupBoardService`, `AttendanceService`, `PracticePlanningService`, `IntegrationsHubService`, and `RaceEligibilityService` query `listByOrganization` without intersecting `TeamMember`; `TeamAdmin` can overwrite org-wide Strava/Teams Secrets Manager credentials and revoke sibling teams' Strava tokens. | FR-017, FR-021, NFR-006, spec.md |
| FND-010 | high | **Cross-tenant `GLOBAL` `WaveConfig` sabotage & unguarded exports/branding:** `WaveConfigService` writes to hardcoded `GLOBAL` org without `requireOrgContext()`, `POST /race-events/:eventId/export/sheets` has zero org/role/team auth, `race-events`/`race-eligibility`/`branding` lack role guards, and `RaceSessionEntity` PK lacks `teamId` (multi-team import overwrite). | FR-017, NFR-003, NFR-006 |
| FND-011 | medium | **Offline IndexedDB migration, missing `(userId, organizationId, teamId)` keys, and `403` poison-pill loop:** `trailhead-offline-db` and `lap-tapper-offline-db` lack `userId`/`organizationId` (and `attendance` mutations lack `teamId`), lack `DB_VERSION` purge rules, and retry HTTP `403` forever after team revocation. | FR-017, NFR-006 |
| FND-012 | medium | **Youth medical card persistence after single-team revocation & shared-device sign-out race:** Revoking a coach from Team B while keeping Team A leaves Team B's medical cards cached up to 24h; `auth-context.tsx` does not `await` offline clear on sign-out. Require active-membership IndexedDB reconciliation purge on every auth/membership refresh. | FR-017, NFR-003, NFR-006 |
| FND-013 | medium | **Route contract divergence risks unguarded shadow endpoints:** Spec names `POST /invitations/accept`, `GET /onboarding/me`, `DELETE /teams/:teamId/members/:id`, `/teams/:teamId/branding` whereas live Fastify mounts `/onboarding/join`, `/onboarding/status`, `/team-members/:teamMemberId`, `/teams/:teamId/brand-profile`, `/branding`. | FR-017, FR-018, FR-020, FR-021 |
| FND-014 | medium | **`FR-022` missing authoritative fallback for orgs with zero persisted `LeagueRuleset` rows:** Banning `?? 6` without naming `LeagueRulesetService.getEffectiveRuleset` as default preset provider (plus defensive clamping of legacy `targetRatio: 0` items) risks division-by-zero / `NaN`. | FR-022 |
| FND-015 | low | **Missing `.ix/source-profile.yaml`:** Security compliance source profile is absent, blocking formal `quoin profile evaluate` traceability for this `security_critical: true` youth-data system. | spec.md, NFR-003, NFR-006 |

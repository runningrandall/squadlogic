---
id: SR-011
title: "Integrity analysis of Team Workspace Segmentation, Multi-Team Invites, and FR-022"
type: SpecReview
analysis: integrity
scope: "spec/spec.md, StR-002, US-005..US-008, ADR-004, FR-016..FR-022, NFR-006"
review_set: subset
---

# Integrity Analysis — Team Workspace Segmentation & Multi-Team Invitations

## Summary

**Verdict: FAIL** — Integrity auditing uncovered **7 high-severity** internal contradictions and completeness gaps plus **4 medium-severity** ambiguities: the legacy `custom:teamId` fallback contradicts immediate revocation; `Athlete` Cognito invites contradict `ADR-002`; `FR-020` omits the cross-organization acceptance guard; direct-ID endpoints and `DELETE /invitations/:id` lack authorization rules; mixed staff/athlete invites and existing-team upserts are contradictory/ambiguous; `TeamMember` removal lacks `UserTeamAccess` sync semantics; and hybrid `OrgUser` + `TeamAdmin` callers lose write access under `FR-021`.

**AssuranceProfile disposition:** None present (`spec/assurance/` does not exist); direct review mode applies.

### Review selection

- Scope: large (measured: 13 new spec artifacts + `spec/spec.md` + `Plan-003`)
- Methods: base, ears-conformance, integrity, failure-domain, scope-boundary, dependency, spec-security-analysis
- Reason: Large multi-requirement change spanning authorization, invitations, and routing requires completeness, contradiction, and edge-case integrity verification.
- Skipped: evidence, risk-complexity, spec-object-review, spec-criterion-strength-analysis (see base review SR-009)

## Findings

| ID | Severity | Summary | Refs |
|---|---|---|---|
| FND-001 | high | Contradiction between legacy `custom:teamId` fallback on zero `UserTeamAccess` rows (`FR-021:36`) and immediate revocation (`FR-021:40`): hard-deleting a user's last row resurrects revoked access from stale JWT `custom:teamId`. Fix via soft-revocation (`status: 'active' \| 'revoked'`). | FR-021, ADR-004, NFR-006 |
| FND-002 | high | Direct contradiction with accepted `ADR-002:22` (which forbids Cognito logins for athletes/families) without amending `ADR-002` or defining age/COPPA opt-in boundaries for Cognito `Athlete` invitations. | ADR-002, ADR-004, US-007, US-008, FR-019, FR-020, FR-021 |
| FND-003 | high | `FR-020:37` enables existing-user invitation acceptance without specifying rejection (`409 Conflict`) when `caller.organizationId !== invitation.organizationId`, creating a cross-tenant account reassignment hole. | FR-020 |
| FND-004 | high | Single-item endpoints (`/athletes/:id`, `/coaches/:id`, `/team-members/:id`, `/athletes/:id/race-results`) and `DELETE /invitations/:id` have no team-scoping authorization rules in `FR-018`, `FR-019`, or `FR-021`. | FR-018, FR-019, FR-021 |
| FND-005 | high | `FR-020` produces corrupt state when a single invitation mixes staff and `Athlete` roles (creates only `Coach` then assigns `player`), leaves existing-team role upsert semantics (downgrade vs preserve-higher) undefined, and omits atomic `useCount < maxUses` claim and partial-failure rules. | FR-019, FR-020 |
| FND-006 | high | `FR-018:37` removes a `TeamMember` from `team-a` without specifying whether the person's `UserTeamAccess` on `team-a` is also revoked, risking ghost API access after roster removal. | FR-018, FR-021 |
| FND-007 | high | `FR-021:35` short-circuits `OrgUser` (read-only) to `isOrgWide = true` without reading `UserTeamAccess`, stripping `TeamAdmin`/`TeamManager` write permissions from a user who holds both `OrgUser` and a team admin role. | FR-021 |
| FND-008 | medium | Frontmatter vs prose dependency inversions exist across `FR-016`, `FR-018`, `FR-020`, `FR-021`, `NFR-006`, `US-006`, and `ADR-004` (see detailed DAG audit in SR-014). | FR-016, FR-018, FR-020, FR-021, NFR-006, US-006, ADR-004 |
| FND-009 | medium | Implementer ambiguities: duplicate branding routes (`/branding` vs `/race-day/branding`), multi-segment team switch behavior (`/groups/<groupId>` 404s on new team), zero-team `/teams` vs `/onboarding` choice, `403 or 404` conflation in `FR-017-AC-2`, `?teamId=unassigned`/`all` for team-scoped users, mixed legacy+new invite payload precedence, and `FR-022` fallback/bounds when no `LeagueRuleset` row exists. | FR-016, FR-017, FR-018, FR-019, FR-022 |
| FND-010 | medium | `GET /athletes`, `GET /coaches`, and `GET /teams` are cursor-paginated; post-filtering pages by authorized `teamIds` and enriching `teamMemberships` risks empty pages and N+1 queries with no specified DynamoDB access pattern or query budget. | FR-018, FR-021, NFR-006 |
| FND-011 | medium | `NFR-006` bundles security, performance, and migration without a p95 latency target for `UserTeamAccess` lookup (despite `ADR-004` citing `< 5 ms`) and leaves `"during rollout"` sunset criteria undefined. | NFR-006, FR-017, ADR-004 |

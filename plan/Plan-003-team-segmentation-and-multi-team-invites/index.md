---
type: index
title: "Plan-003 — Team Workspace Segmentation, Multi-Team Staff Access, Configurable Ratios & Zero-Login Hardening"
description: "Contents of the Plan-003 implementation bundle."
okf_version: "0.1"
---

# Plan-003 — Team Workspace Segmentation, Multi-Team Staff Access & Zero-Login Hardening

## Contents

* [Plan-003: Implementation Plan Overview](./plan.md) — Plan overview, dependency graph, parallel tracks, quality gates, and test plan.
* [Task-001: UserTeamAccess, TeamAuthorizationService, Cedar policy fix & auth hardening](./tasks/Task-001-user-team-access-and-auth-service.md) — Track A, FR-021, NFR-006.
* [Task-002: Per-team API scoping, direct-ID ownership checks, and listByTeam filtering](./tasks/Task-002-per-team-api-and-directory-scoping.md) — Track A, FR-018, FR-021, NFR-006.
* [Task-003: Team-scoped Race Day backend, WaveConfig partitioning & org-secret split](./tasks/Task-003-team-scoped-race-day-backend.md) — Track A, FR-017, FR-008, FR-011, NFR-006.
* [Task-004: Multi-team staff Invitation creation, anti-escalation & subset list/revoke](./tasks/Task-004-multi-team-invitation-creation.md) — Track B, FR-019, NFR-006.
* [Task-005: Atomic POST /onboarding/join auto-provisioning & Cognito cleanup](./tasks/Task-005-invitation-acceptance-auto-provisioning.md) — Track B, FR-020, NFR-006.
* [Task-006: Frontend AuthContext memberships, team-aware RoleGuard & TeamRouteRedirector](./tasks/Task-006-segmented-nav-and-legacy-redirects.md) — Track C (Enablement), FR-016, FR-021.
* [Task-007: Team-scoped operational pages, sw.js PWA routing & IndexedDB partitioning](./tasks/Task-007-team-scoped-ops-pages-and-offline-db.md) — Track C, FR-017, NFR-006.
* [Task-008: Org directory badges/filters & team roster/coaches integration](./tasks/Task-008-org-directory-badges-and-team-rosters.md) — Track D, FR-018.
* [Task-009: Multi-team per-team-role TeamInvitationsPanel & onboarding confirmation](./tasks/Task-009-multi-team-invitation-ui-and-onboarding.md) — Track D, FR-019, FR-020.
* [Task-010: Dynamic LeagueRuleset rider-to-leader ratio wiring](./tasks/Task-010-dynamic-ruleset-ratio-wiring.md) — Track E, FR-022.
* [Task-011: Segmented sidebar & legacy route cutover](./tasks/Task-011-sidebar-and-legacy-route-cutover.md) — Track C (Cutover), FR-016.
* [Task-012: Zero-login /public/* single-use tokens, fail-closed DOB, opaque .ics & rate limits](./tasks/Task-012-zero-login-public-surface-hardening.md) — Track E, FR-023, NFR-006.

---
id: US-010
title: "Harden zero-login family links with single-use tokens, fail-closed age checks, and rate limits"
type: US
relationships:
  - target: "ix://squadlogic/squadlogic/StR-002"
    type: "traces_to"
---

# [US-010] Harden zero-login family links with single-use tokens, fail-closed age checks, and rate limits

## Story

**As a** parent, guardian, or youth cycling director relying on zero-login family links
**I want** Strava connect links, goal intake links, and public calendar feeds to enforce strict expiration, single-use consumption, revocation, fail-closed minimum-age checks, and rate limits
**So that** families can participate without creating login accounts while minors' privacy and team endpoints remain protected against link replay, missing-age bypasses, and abuse.

## Context

Per [ADR-002](../decisions/ADR-002-zero-login-family-rbac.md), parents and youth athletes do not create Cognito accounts; instead they use `/public/` hubs, `.ics` calendars, and HMAC-signed Strava/Goal intake links. Today, those signed links are multi-use bearer URLs until expiry, cannot be revoked individually, fail open on Strava age checks when `dateOfBirth` is blank, expose raw IDs in `.ics` URLs, and lack per-route rate limiting.

## Acceptance Examples (Illustrative)

### US-010-EX-1: Single-use token blocks replay after completion

- **Given** a parent completes a guardian-consented Strava connection or submits a season goal using a signed link
- **When** anyone attempts to reuse that same link afterward
- **Then** the system rejects the replay and asks the coach to issue a fresh link if changes are needed

### US-010-EX-2: Missing or under-13 date of birth fails closed on Strava

- **Given** an athlete has no `dateOfBirth` recorded or is 12 years old
- **When** a coach requests a Strava connect link or a completion request is submitted
- **Then** the system rejects the request and explains that a verified date of birth showing age >= 13 is required

### US-010-EX-3: Excessive requests to public endpoints are rate limited

- **Given** an automated client floods `/public/strava/*` or `/public/goals/*`
- **When** requests exceed the per-IP rate limit window
- **Then** the system returns HTTP `429 Too Many Requests` with a `Retry-After` header

## Dependencies (Contextual)

**Upstream**: [StR-002](../stakeholder/StR-002-team-workspace-segmentation-and-multi-team-access.md), [ADR-002](../decisions/ADR-002-zero-login-family-rbac.md), [NFR-003](../non-functional/NFR-003-security-constraints.md). **Downstream**: [FR-023](../functional/FR-023-zero-login-public-surface-security.md).

## Priority and Risk (Informative)

Priority: **P0 (High)**. Risk if unmet: under-13 athletes with blank DOBs connect Strava in violation of COPPA/Strava policy, forwarded links can be replayed indefinitely until expiry, and public endpoints are exposed to brute-force or abuse.

## Traceability (Informative)

Traces to [StR-002](../stakeholder/StR-002-team-workspace-segmentation-and-multi-team-access.md); drives [FR-023](../functional/FR-023-zero-login-public-surface-security.md).

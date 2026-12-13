---
id: Task-012
title: "FR-023 — Zero-login /public/* single-use tokens, fail-closed DOB, opaque .ics, and rate limits"
type: Task
status: todo
track: E
priority: P0
relationships:
  - target: "ix://squadlogic/squadlogic/Task-001"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-023"
    type: "references"
  - target: "ix://squadlogic/squadlogic/NFR-006"
    type: "references"
---

# Task-012: FR-023 — Zero-login /public/* single-use tokens, fail-closed DOB, opaque .ics, and rate limits

## Scope

Harden all zero-login `/public/*` family endpoints with single-use `jti` token consumption and coach revocation, read-only Secrets Manager verification on public paths, fail-closed missing/under-13 DOB verification, scan-free opaque rotatable `.ics` calendar tokens, HTTP anti-leakage headers, per-route rate limiting (`Retry-After`), and Strava webhook authentication + team-membership verification.

## Subtasks

- [ ] Add `UnauthorizedError` (`401`), `UnprocessableEntityError` (`422`), and `retryAfterSeconds` (`Retry-After` header serialization) to `backend/src/lib/errors.ts` and `backend/src/adapters/dynamo-rate-limiter-adapter.ts` (`backend/src/ports/rate-limiter.ts`).
- [ ] Add read-only `getGoalSigningSecret(organizationId)` to `OrgSecretsPort` / `SecretsManagerOrgSecretsAdapter` and switch `inspectIntakeToken` and `submitPublicGoalIntake` away from `getOrCreateGoalSigningSecret` so nonexistent orgs return `401` with zero `CreateSecretCommand` calls (`FR-023-AC-4`).
- [ ] Add ElectroDB `PublicTokenStateEntity` (`pk: organizationId`, `sk: tokenKind#jti` or `REVOKED_BEFORE#tokenKind#athleteId`, DynamoDB `ttl`) + hexagonal repository port/adapter (`FR-023-CON-2`).
- [ ] Add `jti` + `iat` to Strava connect tokens (`48h` TTL) and Goal intake tokens (`14d` TTL), verify `athleteId` belongs to `:teamId` on canonical `POST /teams/:teamId/athletes/:athleteId/goal-intake-link` and legacy `/athletes/:athleteId/goals/intake-link` (updating `AthleteGoalCard.tsx`), reject `consumed`/`revoked`/`iat <= revokedBefore` on both `info` and `submit`/`complete` (`409`), commit `intake-submit` + `consumed` via `TransactWriteItems`, pre-check + claim `jti` on `connect-complete`, and add coach revoke endpoints (`FR-023-AC-2`, `FR-023-AC-3`, `FR-023-CON-1`).
- [ ] Enforce fail-closed DOB verification on `generateConnectLink`, `connect-info`, and `completeOAuthConnect`: missing/invalid `dateOfBirth` or `age < 13` returns HTTP `422 Unprocessable Entity` (`FR-023-AC-1`).
- [ ] Add scan-free `CalendarTokenEntity` (`pk = calendarToken` -> `{ organizationId, teamId }`) with `POST /teams/:teamId/calendar-token/rotate` and `GET /public/calendars/:calendarToken.ics`, update `TeamBrandProfileService.getPublicTeamHub` & schedule UI to emit the opaque URL, and retire `/public/calendars/:organizationId/:teamId.ics` (`410 Gone`) (`FR-023-AC-6`).
- [ ] Wire `RateLimiterPort` on all `/public/*` endpoints (`30 req/min` per IP reads, `10 req/min` per IP family writes, `120 req/min` per org Strava webhooks -> `429` + `Retry-After`) and set `Cache-Control: no-store` + `Referrer-Policy: no-referrer` on backend `/public/strava/*`, `/public/goals/*` and frontend `next.config.ts` (`/connect/strava`, `/goals/intake`); move Strava connect token storage in `connect/strava/page.tsx` from `localStorage` to `sessionStorage` only (`FR-023-AC-5`, `FR-023-AC-8`).
- [ ] Switch `GET /public/strava/webhook/:orgId` `hub.verify_token` check to `crypto.timingSafeEqual` (`403`), store `webhookSubscriptionId` on `StravaOrgConfig` and verify `event.subscription_id` (`401`) plus active `TeamMember` membership on `POST /public/strava/webhook/:orgId/:teamId` (`FR-023-AC-7`).
- [ ] Add backend & frontend unit/route tests tagged with `trace("FR-023-AC-1")` through `trace("FR-023-AC-8")`.

## Deliverables

- `PublicTokenStateEntity`, `CalendarTokenEntity`, updated `errors.ts`, `dynamo-rate-limiter-adapter.ts`, `secrets-manager-org-secrets-adapter.ts`, `strava-sync`, `athlete-goals`, `practice-events`, `team-brand-profile`, `next.config.ts`, `connect/strava/page.tsx`, `AthleteGoalCard.tsx`, and tests (`>= 95%` backend coverage).

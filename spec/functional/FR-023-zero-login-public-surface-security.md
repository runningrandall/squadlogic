---
id: FR-023
title: "Zero-login public surface security, expiring single-use tokens, DOB enforcement, and rate limiting"
type: FR
relationships:
  - target: "ix://squadlogic/squadlogic/US-010"
    type: "satisfies"
  - target: "ix://squadlogic/squadlogic/FR-015"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/NFR-003"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/ADR-002"
    type: "relates_to"
  - target: "ix://squadlogic/squadlogic/ADR-004"
    type: "traces_to"
---

# [FR-023] Zero-login public surface security, expiring single-use tokens, DOB enforcement, and rate limiting

## Description

The system SHALL harden all zero-login `/public/*` family surfaces (Strava connect links, athlete goal intake links, opt-in team hubs, `.ics` calendar feeds, and Strava webhooks) with strict token TTLs, atomic single-use `jti` consumption and revocation, read-only secret lookup on public paths, fail-closed `dateOfBirth` age verification (`age >= 13`), scan-free opaque rotatable calendar tokens, HTTP anti-leakage headers, and per-route rate limiting.

## Inputs

- Coach/admin link-generation, revocation, and rotation requests:
  - `POST /teams/:teamId/strava/connect-link` and `POST /teams/:teamId/strava/connect-link/revoke`
  - `POST /teams/:teamId/athletes/:athleteId/goal-intake-link` and `POST /teams/:teamId/athletes/:athleteId/goal-intake-link/revoke` (superseding legacy `POST /athletes/:athleteId/goals/intake-link`, which MUST apply identical `:teamId` membership validation and `jti` signing until removed)
  - `POST /teams/:teamId/calendar-token/rotate`
- Public anonymous requests to `GET /public/strava/connect-info`, `POST /public/strava/connect-complete`, `GET /public/strava/webhook/:organizationId`, `POST /public/strava/webhook/:organizationId/:teamId`, `GET /public/goals/intake-info`, `POST /public/goals/intake-submit`, `GET /public/teams/:slug`, and `GET /public/calendars/:calendarToken.ics`

## Outputs

- HMAC-SHA256 signed tokens carrying `{ jti, iat, exp, organizationId, teamId, athleteId }` (plus `seasonYear` for goal intake)
- Atomic DynamoDB `PublicTokenStateEntity` records tracking consumed/revoked `jti` values (and per-athlete `revokedBefore` epoch) with DynamoDB TTL auto-expiry
- Scan-free DynamoDB `CalendarTokenEntity` (`pk = calendarToken` -> `{ organizationId, teamId }`) deleted atomically on rotation
- Exact HTTP `401`, `403`, `404`, `409`, `422`, or `429` (with `Retry-After`) error responses

## Behavior

- When generating a Strava connect token, the backend SHALL verify via `TeamMemberRepository` that `athleteId` is an active member of `:teamId` and sign `{ jti, iat, exp, organizationId, teamId, athleteId }` using a per-organization 256-bit `HMAC-SHA256` secret from AWS Secrets Manager with a fixed TTL of **48 hours** (`exp - iat = 172800` seconds).
- When generating an athlete goal intake token (on both canonical `/teams/:teamId/athletes/:athleteId/goal-intake-link` and legacy `/athletes/:athleteId/goals/intake-link` where `teamId` is mandatory), the backend SHALL verify via `TeamMemberRepository` that `athleteId` is an active member of `teamId` and sign `{ jti, iat, exp, organizationId, teamId, athleteId, seasonYear }` with a fixed TTL of **14 days** (`exp - iat = 1209600` seconds).
- When verifying any token on public `/public/goals/*` or `/public/strava/*` routes, the backend SHALL use a **read-only** Secrets Manager lookup (`getGoalSigningSecret` / `getStravaConfig`) that NEVER calls `CreateSecretCommand`; if no signing secret exists for `organizationId`, then the backend SHALL return HTTP `401 Unauthorized`.
- If an athlete's `dateOfBirth` is missing, null, empty, or unparseable, OR if `computeAgeYears(athlete.dateOfBirth) < 13`, then the backend SHALL reject `generateConnectLink` and `completeOAuthConnect` with HTTP `422 Unprocessable Entity` (`DOB_REQUIRED_FOR_STRAVA` or `AGE_BELOW_MINIMUM`) and return `ageEligible: false` on `connect-info`.
- If a token's `jti` is recorded as `consumed` or `revoked` in `PublicTokenStateEntity`, OR if `token.iat <= athleteTokenRevokedBefore`, then `connect-info`, `connect-complete`, `intake-info`, and `intake-submit` SHALL reject the request with HTTP `409 Conflict` (`TOKEN_ALREADY_USED` or `TOKEN_REVOKED`) and expose no athlete or goal fields.
- When `POST /public/goals/intake-submit` executes, the backend SHALL atomically commit the goal write and the `PublicTokenStateEntity` `consumed` marker (`attribute_not_exists(pk)`, `ttl = exp + 86400`) inside a single DynamoDB `TransactWriteItems`.
- When `POST /public/strava/connect-complete` executes, the backend SHALL pre-check `PublicTokenStateEntity` before calling Strava OAuth exchange and atomically claim `jti` (`attribute_not_exists(pk)`, `ttl = exp + 86400`) before persisting `riderTokens` and consent so concurrent replays fail with HTTP `409 Conflict`.
- When an authorized `TeamAdmin`, `TeamManager`, `OrgAdmin`, or `OrgManager` calls a revoke endpoint with a specific `jti` or `athleteId`, the backend SHALL record `status = 'revoked'` for that `jti` or set `revokedBefore = nowEpochSeconds` for `(organizationId, athleteId, tokenKind)` in `PublicTokenStateEntity`.
- On every `/public/strava/*` and `/public/goals/*` backend response and on the `/connect/strava` and `/goals/intake` Next.js pages (`frontend/next.config.ts`), the system SHALL send `Cache-Control: no-store` and `Referrer-Policy: no-referrer` headers; `/connect/strava` SHALL store in-progress OAuth state exclusively in `window.sessionStorage` (never `window.localStorage`).
- The backend SHALL store each team's opaque 128-bit URL-safe `calendarToken` in a dedicated `CalendarTokenEntity` (`pk = calendarToken` -> `{ organizationId, teamId }`) for O(1) zero-scan lookup at `GET /public/calendars/:calendarToken.ics`, update `TeamBrandProfileService.getPublicTeamHub` and schedule UIs to emit the opaque feed URL, and retire raw-ID `GET /public/calendars/:organizationId/:teamId.ics` (`410 Gone`).
- When `POST /teams/:teamId/calendar-token/rotate` is called by `TeamAdmin`+, the backend SHALL atomically replace the team's `CalendarTokenEntity` item so the prior token immediately returns HTTP `404 Not Found`.
- The backend SHALL enforce rate limits via `RateLimiterPort` (`backend/src/ports/rate-limiter.ts`) returning HTTP `429 Too Many Requests` with a numeric `Retry-After` header: **30 req/min per IP** on public read endpoints (`connect-info`, `intake-info`, `/public/teams/:slug`, `/public/calendars/*`), **10 req/min per IP** on family form writes (`connect-complete`, `intake-submit`), and **120 req/min per organization** on Strava webhook deliveries.
- When `GET /public/strava/webhook/:organizationId` verifies a subscription challenge, the backend SHALL compare `hub.verify_token` using constant-time `crypto.timingSafeEqual` (returning HTTP `403 Forbidden` on mismatch).
- When `POST /public/strava/webhook/:organizationId/:teamId` receives an activity event, the backend SHALL verify `event.subscription_id === config.webhookSubscriptionId` (returning HTTP `401 Unauthorized` on mismatch or unconfigured subscription), verify that the mapped `athleteId` is an active `TeamMember` of `:teamId` before persisting any `RiderActivity`, and strip all GPS coordinates and polylines ([FR-015](./FR-015-squadlogic-domain-model.md)).
- All `/public/*` endpoints SHALL return zero roster PII beyond `athleteFirstName` on active signed intake screens and zero athlete names, medical data, or `coachNotes` on `/public/teams/:slug` and `.ics` feeds.

## Constraints

| ID | Constraint | Type | Rationale | Validation |
|----|------------|------|-----------|------------|
| FR-023-CON-1 | All HMAC signature and `hub.verify_token` verifications SHALL use constant-time `crypto.timingSafeEqual` and reject malformed or unsigned tokens with HTTP `401 Unauthorized` | Security | Prevents timing side-channel signature or token forgery on unauthenticated routes | Unit Test |
| FR-023-CON-2 | `PublicTokenStateEntity` items SHALL set DynamoDB `ttl` and `CalendarTokenEntity` lookups SHALL execute O(1) `GetItem` with zero table scans | Operational | Maintains serverless cost envelope and prevents table bloat or scans | Unit Test |

## Counterparts

- Backend: `backend/src/domain/strava-sync.ts`, `backend/src/domain/athlete-goal.ts`, `backend/src/lib/errors.ts` (`UnauthorizedError`, `UnprocessableEntityError`, `RateLimitExceededError` with `retryAfterSeconds`), `backend/src/ports/rate-limiter.ts`, `backend/src/adapters/dynamo-rate-limiter-adapter.ts`, `backend/src/adapters/secrets-manager-org-secrets-adapter.ts`, `backend/src/application/{strava-sync,athlete-goal,team-brand-profile}-service.ts`, `backend/src/handlers/{strava-sync,athlete-goals,practice-events,branding}/routes.ts`
- Frontend: `frontend/src/app/connect/strava/page.tsx`, `frontend/src/app/goals/intake/page.tsx`, `frontend/src/components/training/AthleteGoalCard.tsx`, `frontend/src/app/(dashboard)/teams/[teamId]/schedule/page.tsx`, `frontend/next.config.ts`

## Acceptance Criteria

| ID | Criteria | Verification |
|----|----------|--------------|
| FR-023-AC-1 | Given an athlete with a null, empty, or invalid `dateOfBirth`, or age `12`, when a coach calls `generateConnectLink` or a client submits `POST /public/strava/connect-complete`, then the backend fails closed with HTTP `422 Unprocessable Entity` and persists no token or consent. | Test |
| FR-023-AC-2 | Given an athlete aged `13` enrolled in `team-a`, when a Strava connect link is generated, then `exp - iat === 172800` (48h) and `jti` is present; after `POST /public/strava/connect-complete` succeeds once, any replay of `connect-info` or `connect-complete` returns HTTP `409 Conflict` (`TOKEN_ALREADY_USED`). | Test |
| FR-023-AC-3 | Given a goal intake token (`exp - iat === 1209600`, 14d), when `POST /public/goals/intake-submit` succeeds once or a coach revokes the `jti` or `athleteId`, then subsequent `intake-info` and `intake-submit` calls return HTTP `409 Conflict` with zero athlete/goal data exposed. | Test |
| FR-023-AC-4 | Given an expired token (`exp < now`), a tampered HMAC signature, or a nonexistent `organizationId`, when any `/public/strava/*` or `/public/goals/*` route is called, then the backend returns HTTP `401 Unauthorized` and invokes zero `CreateSecretCommand` AWS calls. | Test |
| FR-023-AC-5 | Given a client exceeds 30 req/min on `/public/strava/connect-info` or 10 req/min on `/public/goals/intake-submit` from one IP, then the backend returns HTTP `429 Too Many Requests` with a numeric `Retry-After` header, while Strava webhooks honor their dedicated 120 req/min per-org budget. | Test |
| FR-023-AC-6 | Given a team rotates its opaque `calendarToken` via `POST /teams/:teamId/calendar-token/rotate`, then `GET /public/calendars/<newToken>.ics` returns HTTP `200` (`text/calendar`) via O(1) `CalendarTokenEntity` lookup, the prior token returns HTTP `404 Not Found`, and legacy `/public/calendars/:orgId/:teamId.ics` returns HTTP `410 Gone`. | Test |
| FR-023-AC-7 | Given `GET /public/strava/webhook/:orgId` receives a mismatched `hub.verify_token` (`403` via `timingSafeEqual`), OR `POST /public/strava/webhook/:orgId/:teamId` receives a forged `subscription_id` (`401`) or an event for an athlete not enrolled in `:teamId`, then the backend rejects/ignores the event and persists zero `RiderActivity` records. | Test |
| FR-023-AC-8 | Given any response from `/public/strava/*`, `/public/goals/*`, `/connect/strava`, or `/goals/intake`, then HTTP headers include `Cache-Control: no-store` and `Referrer-Policy: no-referrer`, and `/connect/strava` writes zero tokens to `window.localStorage`. | Test |

## Dependencies

- **Upstream**: [US-010](../usecase/US-010-hardened-zero-login-family-links.md), [FR-015](./FR-015-squadlogic-domain-model.md), [NFR-003](../non-functional/NFR-003-security-constraints.md), [ADR-002](../decisions/ADR-002-zero-login-family-rbac.md), [ADR-004](../decisions/ADR-004-multi-team-membership-and-workspace-routing.md)
- **Downstream**: [NFR-006](../non-functional/NFR-006-team-boundary-isolation-and-migration.md)

---
id: SR-001
title: "Architecture evaluation of SquadLogic hexagonal implementation against specs and ADRs"
type: SpecReview
analysis: architecture-evaluation
scope: "spec/spec.md, spec/decisions/ADR-001..003, spec/functional/FR-001..015, spec/non-functional/NFR-001..005, backend/src/**, frontend/src/lib/**, infra/lib/**"
review_set: all
---

## Summary

Evaluated SquadLogic's implemented architecture at `origin/main` (`8a91725`, `v1.4.0`) against `spec/spec.md`, `ADR-001`–`ADR-003`, `FR-015`, `NFR-003`–`NFR-005`, and the repository's stated hexagonal architecture (`domain/`, `ports/`, `application/`, `entities/`, `adapters/`, `handlers/`). The core domain, ElectroDB single-table access patterns (zero runtime DynamoDB scans across all 26 entities), CloudWatch observability alarms, Strava minor GPS stripping, and Trailhead offline medical wipe on sign-out are solidly implemented; however, **7 concrete architectural alignment defects** were demonstrated across tenant-isolation auth fallbacks, unenforced Cedar/AVP policies, four hexagonal dependency-direction violations, un-tenanted race sessions, legacy branding duplication, and async multi-channel event routing.

## Findings

| ID | Severity | Summary | Refs | Escape Cause |
|---|---|---|---|---|
| FND-001 | high | Production JWT auth (`backend/src/lib/auth.ts:84-98`) falls back to client-supplied `x-organization-id`, `x-team-id`, and `x-user-email` headers whenever those claims are absent from the Cognito access token, enabling cross-tenant impersonation by any newly registered or un-onboarded user. | NFR-003, NFR-003-AC-1, ADR-002, FR-015 | correct-requirement-no-evidence |
| FND-002 | high | Amazon Verified Permissions (Cedar) is provisioned in `infra/lib/auth-stack.ts`, injected as `POLICY_STORE_ID` in `infra/lib/infra-stack.ts:194`, and wrapped in `backend/src/lib/authorize.ts`, but **zero** HTTP handlers in `backend/src/handlers/` invoke `requirePermission`; all runtime authorization relies solely on coarse Cognito group checks in `lib/middleware.ts`. | ADR-002, NFR-003, spec/spec.md | correct-requirement-no-evidence |
| FND-003 | medium | Hexagonal dependency-direction violations across four backend boundaries: `application/callup-list-service.ts` imports 3 concrete `adapters/*` parsers; `application/pdf-export-service.ts:161,211,278` directly imports `pdfkit`; `ports/identity-provider.ts` imports `UserRole` from HTTP-coupled `lib/auth.ts` (`fastify` + `aws-jwt-verify`); and `handlers/branding/routes.ts` + `team-brand-routes.ts` instantiate `@aws-sdk/client-s3` and `getSignedUrl` directly inside route handlers. | spec/spec.md, AGENTS.md, FR-009, FR-011, FR-012 | missing-requirement |
| FND-004 | medium | `backend/src/lib/race-session-store.ts` and `backend/src/lib/rate-limiter.ts` bypass ElectroDB and hexagonal ports to issue raw `@aws-sdk/lib-dynamodb` commands directly from `lib/`, and `race-session-store.ts:19` uses an un-tenanted partition key (`pk: RACE_SESSION#${eventId}`) with no `organizationId` guard on `handlers/race-events/routes.ts`, breaking single-table tenant isolation (`ADR-001`, `FR-015-AC-1`). | ADR-001, FR-015, FR-015-AC-1, NFR-003 | correct-requirement-no-evidence |
| FND-005 | medium | Split ownership of team branding: legacy `backend/src/entities/team-branding.ts` is keyed by `[userId, brandingId]` with no `organizationId` and serves `handlers/branding/routes.ts` + `race-events/routes.ts`, coexisting alongside org/team-scoped `backend/src/entities/team-brand-profile.ts` (`[organizationId, teamId]`) in `handlers/branding/team-brand-routes.ts`. | ADR-001, FR-011, FR-015, FR-015-AC-1 | wrong-requirement |
| FND-006 | medium | Async EventBridge → SQS worker (`backend/src/teams-sync-worker.ts`) only wires `TeamsSyncService` + `MsTeamsGraphAdapter`; domain events routed through SQS do not dispatch to Slack or AWS SES urgent email (`IntegrationsHubService`), leaving multi-channel eventing split between synchronous API calls and a Teams-only async worker. | spec/spec.md, NFR-004 | missing-requirement |
| FND-007 | low | `frontend/src/lib/auth-context.tsx:209-216` clears `trailhead-offline-db` on sign-out (`ADR-003` / `NFR-003-AC-3` satisfied for medical cards), but does not clear `lap-tapper-offline-db` (`frontend/src/lib/lap-tapper-offline-db.ts`), leaving queued race-day tap sessions and athlete names on shared coaching devices across sign-outs. | ADR-003, NFR-003, NFR-004 | missing-requirement |

---

## Detailed Scenario Analysis & Smallest Credible Repairs

### 1. Scenarios Examined

1. **Authenticated API Request & Tenant Isolation (`ADR-001`, `ADR-002`, `FR-015`, `NFR-003`)**
   - Traced `backend/src/lib/auth.ts` → `backend/src/lib/middleware.ts` → `backend/src/lib/authorize.ts` → `backend/src/handlers/*` → `backend/src/adapters/*` → `backend/src/entities/*`.
   - **What holds:** All 25 org-scoped ElectroDB entities put `organizationId` first in `pk` and `gsi1pk`; zero `.scan` / `ScanCommand` calls exist in `backend/src/`; `infra/lib/lambdas/pre-token-generation.ts` properly injects `custom:organizationId`, `custom:role`, and `custom:teamId` when present on the Cognito user.
   - **Demonstrated defects:** `FND-001` (header fallback in prod JWT path), `FND-002` (Cedar/AVP unwired at runtime), `FND-004` (un-tenanted `RACE_SESSION#${eventId}`), `FND-005` (un-tenanted `TeamBranding`).

2. **Hexagonal Layer Dependency Direction (`spec/spec.md`, `AGENTS.md`)**
   - Audited static and dynamic imports across `domain/`, `ports/`, `application/`, `entities/`, `adapters/`, `handlers/`, and `lib/`.
   - **What holds:** `domain/` has zero outward dependencies (only `zod`, `node:crypto`, and `lib/errors.ts`); 28 of 30 application services depend strictly on ports/domain; all DynamoDB repositories implement port interfaces.
   - **Demonstrated defects:** `FND-003` (4 concrete boundary violations) and `FND-004` (`lib/race-session-store.ts` & `lib/rate-limiter.ts` bypassing ports/adapters).

3. **Youth Safety, Privacy & Offline Resilience (`ADR-003`, `NFR-003`, `NFR-004`)**
   - Traced Two-Adult Rule across `Groups`, `TeamsSyncService`, `IntegrationsHubService`, `PracticePlanningService`, and `LeagueRuleset`; traced Strava ingestion (`StravaApiAdapter`, `StravaSyncService`); traced PWA offline DBs (`trailhead-offline-db.ts`, `lap-tapper-offline-db.ts`, `auth-context.tsx`).
   - **What holds:** Two-Adult floor (`>= 2`) enforced consistently; Strava strips GPS polylines/coordinates and enforces age >= 13 + guardian consent; `trailhead-offline-db` enforces 24-hour medical TTL and wipes on sign-out; `TeamsSyncFn` returns partial `batchItemFailures` for SQS/DLQ retry; CloudWatch alarms monitor `TeamsSyncDLQ`, API 5xx, `BackendFn`, and `TeamsSyncFn`.
   - **Demonstrated defects / risks:** `FND-006` (Teams-only async worker vs unified Teams/Slack/SES hub), `FND-007` (`lap-tapper-offline-db` not wiped on sign-out).

4. **Deployment Topology (`NFR-005`, `infra/lib/*`)**
   - Verified `AuthStack`, `InfraStack`, `FrontendStack`, `observability-construct.ts`, and `.github/workflows/ci-cd.yml`.
   - **What holds:** Three stage-isolated CDK stacks (`dev` / `prod`) with zero resource collisions, WAF rate limiting, EventBridge Scheduler, and automated `/health` smoke tests.

### 2. Smallest Credible Repairs

- **FND-001 (High — Security Defect):** In `backend/src/lib/auth.ts:84-98`, remove the production `x-organization-id` and `x-team-id` header fallbacks when `verifier` is active (resolve tenant identity strictly from verified Cognito JWT claims; restrict header fallback to `isDev` only, and refresh Cognito tokens immediately after `/onboarding` org creation via `handleRefreshSession()`). Add a unit test asserting that production JWT mode ignores spoofed `x-organization-id` headers.
- **FND-002 (High — Spec/Runtime Alignment):** Decide explicitly between (a) wiring `requirePermission` (injecting `AuthorizationPort` rather than module-level `new VerifiedPermissionsAdapter()` in `lib/authorize.ts`) onto sensitive routes (medical cards, incidents, org settings, ride-leader actions), OR (b) removing unused AVP runtime claims from `ADR-002` / `NFR-003` / `spec/spec.md` and `lib/authorize.ts` if Cognito group RBAC + Cedar-free `requireRoles` is the intended long-term authorization mechanism.
- **FND-003 (Medium — Hexagonal Boundaries):**
  1. Move `UserRole` and `ROLE_PRIORITY` from `backend/src/lib/auth.ts` to `backend/src/domain/auth.ts` so `ports/identity-provider.ts` imports only from `domain/`.
  2. Introduce `CallUpListParserPort` in `backend/src/ports/` and inject it into `CallUpListService` from `handlers/race-events/routes.ts`.
  3. Introduce `PdfRendererPort` (backed by `adapters/pdfkit-renderer-adapter.ts`) so `application/pdf-export-service.ts` stops importing `pdfkit`.
  4. Introduce `LogoStoragePort` (backed by `adapters/s3-logo-storage-adapter.ts`) and inject it into `branding` routes instead of calling `S3Client` / `getSignedUrl` directly in `handlers/`.
- **FND-004 (Medium — Tenant Isolation & Hexagonal Persistence):** Replace `lib/race-session-store.ts` with an ElectroDB `RaceSessionEntity` (`pk: [organizationId, eventId]`, `ttl`) behind a `RaceSessionRepository` port + DynamoDB adapter, scope `importCache`/`scheduleCache` keys by `${organizationId}:${eventId}`, and enforce `requireOrgContext` on all `/race-events/*` routes. Wrap `lib/rate-limiter.ts` behind a `RateLimiterPort` + `DynamoRateLimiterAdapter`.
- **FND-005 (Medium — Single Branding Owner):** Deprecate user-scoped `TeamBranding` (`entities/team-branding.ts`) and read Race Day PDF branding from org/team-scoped `TeamBrandProfile` (with a clean fallback when no team profile exists), eliminating duplicate branding stores.
- **FND-006 (Medium — Async Worker Alignment):** Either wire `IntegrationsHubService` (Slack + SES + Teams) into the SQS event worker (renaming `TeamsSyncFn` conceptually to comms dispatch) or document in `spec/spec.md` that async EventBridge/SQS dispatch is Teams-only while Slack/SES are synchronous-only.
- **FND-007 (Low — Shared-Device Hygiene):** Export `clearLapTapperOfflineData()` from `frontend/src/lib/lap-tapper-offline-db.ts` and invoke it alongside `clearAllOfflineData()` inside `handleSignOut` in `frontend/src/lib/auth-context.tsx`.

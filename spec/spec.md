---
type: master-requirements
name: squadlogic
org: squadlogic
component_type: application
security_critical: true
tags:
  - squadlogic
  - cycling
  - nica
  - dynamodb
  - pwa
  - multi-tenant
implementation_language: typescript
depends_on:
  - frontend
  - backend
  - infra
  - packages/shared
  - mobile
relationships: []
standards_alignment:
  - iso-iec-ieee-29148
---

# Master Requirements Specification — SquadLogic

## Purpose

SquadLogic is a multi-tenant, zero-per-rider-fee operating system for youth cycling clubs and adaptable multi-sport teams that unifies roster readiness, configurable ride-group staffing management, offline trailhead safety, TrainingPeaks-style progression, Race Day logistics, configurable league rulesets, SafeSport-compliant threaded team chat, push notifications, and a native Expo / React Native mobile app. Families retain zero-login access to public team hubs and `.ics` calendars, and can optionally activate `Parent` or COPPA-gated `13+ Athlete` accounts for team chat, schedule alerts, and mobile access. This document is the top-level application specification governing system boundaries, architecture, security trust boundaries, decisions, and traceable requirements.

---

## Scope Boundaries

### In Scope

- **Multi-Tenant Roster & Readiness** — Organization and team isolation, athlete/coach onboarding, guardian medical cards, PitZone/Zeffy CSV sync, and configurable league obligation/eligibility tracking.
- **Coaching, Ride Groups & Petitions** — Configurable rider-to-leader ratio ride-group placement board with Two-Adult Rule validation, time trials, skill rubrics, reusable practice templates, turnout forecasting, and evidence-backed placement/category petitions.
- **Offline Trailhead & Race Day Operations** — Practice scheduling, public `.ics` feeds, offline-first Trailhead check-in PWA (24-hour TTL medical cards), restricted incident logs, Call-Up List `.xlsx`/PDF parsing, combined wave schedules, branded PDFs/Sheets export, season race results, and offline Feed-Zone Lap Tapper.
- **Privacy-Safe Training & Communications** — Guardian-consented Strava aggregate sync (age >= 13, zero GPS stored), PMC (`CTL`/`ATL`/`TSB`) and youth ACWR guardrails, athlete-driven goals, white-label team branding (`/t/[slug]`), and unified Teams/Slack/SES urgent notifications.
- **Configurable League Rulesets** — Per-organization defaults and per-team overrides for trail-work hours, volunteer shifts, registration labels, category ladders, series stages, and wave templates across NICA, CX, and gravel leagues.
- **Family Accounts, SafeSport Threaded Chat & Push Notifications** — Additive `Parent` and COPPA-gated `13+ Athlete` accounts (`FR-026`), SafeSport team channels & Supervised Threads with channel member management and Apple Guideline 1.2 moderation (`FR-027`), and serverless Expo push notifications with user preferences (`FR-028`).
- **Native Mobile App & Shared TypeScript SDK** — Shared SDK (`@squadlogic/shared`), Sign in with Apple & Universal Links (`FR-029`), Expo SDK 58 / React Native app (`@squadlogic/mobile`) with Slack-style Chat drawer, biometric-locked Trailhead medical cards, haptic Lap Tapper, interactive Demo Mode (`FR-030`), and EAS App Store / Google Play CI release pipeline (`FR-031`).

### Out of Scope

- **Private 1-on-1 adult-to-minor direct messaging** (Strictly prohibited by SafeSport design; every adult-to-minor thread auto-attaches linked `Parent` guardians under `FR-027`)
- **Payment processing and registration fee collection** (Handled by Zeffy and PitZone CSV sync)
- **Raw GPS route storage and ride maps for minors** (Delegated to Strava with GPS stripped at ingestion)
- **Identity provider hosting and MFA credential storage** (Handled by Amazon Cognito, Google OAuth, and Sign in with Apple)

### Operational Boundaries

- **Tenant Isolation**: Every operational DynamoDB record is partitioned by `organizationId` as the leading key attribute with zero runtime table scans.
- **Two-Adult Youth Safety**: Ride groups, team channel syncs, and league rulesets enforce a hard minimum of 2 adult leaders (`minLeadersPerGroup >= 2`).
- **Offline Medical Privacy**: Trailhead IndexedDB medical caches expire after 24 hours and wipe immediately on user sign-out.
- **Youth Strava Privacy**: Strava integration enforces age >= 13, explicit guardian consent, HMAC-SHA256 expiring links, and aggregate-only storage with zero GPS coordinates.
- **Serverless Cost Envelope**: All workloads run on pay-per-use AWS serverless services (Lambda, DynamoDB, S3, CloudFront, EventBridge, SQS) targeting <= \$5/team/month.

---

## System Architecture

### Logical View

```mermaid
%% @type: logical
flowchart LR
    Coach["Coaches & Ride Leaders (Web / PWA)"] --> CF["CloudFront + Next.js Frontend"]
    Family["Parents & Athletes (Zero-Login Public / Web)"] --> CF
    Mobile["Expo Mobile App (@squadlogic/mobile)"] --> APIGW
    CF --> APIGW["API Gateway + Cognito / Cedar RBAC"]
    APIGW --> API["Fastify Backend Lambda (Hexagonal)"]
    API --> DDB[("DynamoDB Single Table (ElectroDB)")]
    API --> S3["S3 Logo & Export Storage"]
    API --> SM["AWS Secrets Manager (Per-Org)"]
    API --> EB["EventBridge Bus"]
    EB --> SQS["SQS TeamsSync Queue + DLQ"]
    SQS --> Worker["TeamsSyncFn Worker Lambda"]
    Sched["EventBridge Scheduler (Daily/Weekly)"] --> SchedFn["ScheduledJobsFn Lambda"]
    Worker --> ExtComms["Teams / Slack / AWS SES / Expo Push"]
    SchedFn --> Strava["Strava API (Aggregate Only)"]
    API --> Google["Google Sheets / PDF Export"]
```

### Deployment View

```mermaid
%% @type: deployment
flowchart TB
    subgraph AWS["AWS Account (Stage: dev | prod)"]
        subgraph AuthStack["TeamManager-Auth-{stage}"]
            Cognito["Cognito User Pool + Google / Apple IdP + PreToken Lambda"]
            AVP["Amazon Verified Permissions (Cedar)"]
        end
        subgraph FrontendStack["TeamManager-Frontend-{stage}"]
            CFDist["CloudFront Distribution"]
            S3Static["S3 Static Assets Bucket"]
            NextFn["Next.js Standalone Lambda"]
        end
        subgraph InfraStack["TeamManager-Infra-{stage}"]
            ApiGw["HTTP / REST API Gateway + WAF"]
            BackendFn["BackendFn Lambda (Node.js)"]
            Table[("TeamManager-Table-{stage}")]
            Secrets["Secrets Manager (squadlogic/org/*)"]
            LogoBucket["S3 Logos Bucket"]
            Bus["TeamManager-Events-{stage} + SQS + DLQ"]
            Workers["TeamsSyncFn & ScheduledJobsFn Lambdas"]
            CW["CloudWatch Alarms & Ops Dashboard"]
        end
    end
    CFDist --> S3Static
    CFDist --> NextFn
    NextFn --> ApiGw
    ApiGw --> Cognito
    ApiGw --> BackendFn
    BackendFn --> Table
    BackendFn --> Secrets
    BackendFn --> LogoBucket
    BackendFn --> Bus
    Bus --> Workers
    Workers --> Table
    CW -. monitors .-> ApiGw
    CW -. monitors .-> Bus
```

### Component Registry

| Component | Workspace | Responsibility |
|---|---|---|
| `frontend` | `frontend/` | Next.js App Router dashboard, public zero-login pages, `/.well-known/*` Universal Links, and offline Trailhead / Lap Tapper PWA |
| `backend` | `backend/` | Fastify hexagonal API on AWS Lambda (Node.js), ElectroDB repositories, domain services, SafeSport chat, and async push/sync workers |
| `infra` | `infra/` | AWS CDK stacks (`AuthStack`, `InfraStack`, `FrontendStack`), Cedar policies, Sign in with Apple / Google IdPs, EventBridge schedules, and CloudWatch alarms |
| `packages/shared` | `packages/shared/` | `@squadlogic/shared` TypeScript SDK — Uinta Pine & Sandstone tokens, role hierarchy, typed REST API client, offline cache/outbox engine, and deep-link router |
| `mobile` | `mobile/` | `@squadlogic/mobile` Expo SDK 58 / React Native iOS & Android app — Slack-style SafeSport Chat, Schedule, biometric Trailhead Check-In, haptic Lap Tapper, Account & Demo Mode |

---

## Security Model

### Trust Boundaries

| Role | Capabilities | Restrictions |
|---|---|---|
| `anonymous` | View opt-in public team hubs (`/t/[slug]`), subscribe to opaque-token `.ics` calendar feeds, and submit single-use HMAC-SHA256 signed guardian Strava (age >= 13) and goal intake forms | Cannot access authenticated API routes, roster PII, medical cards, or organization settings; rate-limited and fail-closed on missing/under-13 DOB ([FR-023](functional/FR-023-zero-login-public-surface-security.md)) |
| `family` (`Parent`, `Athlete`) | Authenticate via Cognito (COPPA age >= 13 enforced fail-closed for `Athlete` under [FR-026](functional/FR-026-family-and-13plus-athlete-accounts.md)); view assigned team schedules, participate in SafeSport team chat & supervised threads, manage personal notification preferences, and delete own account | Strictly isolated to assigned `teamIds` and linked athletes; no access to Trailhead Check-In, youth medical cards, Lap Tapper, roster admin, or org settings; cannot create 1-on-1 adult-to-minor DMs or manage channel membership |
| `staff-readonly` (`OrgUser`, `TeamUser`) | `OrgUser`: read-only visibility across all teams in `organizationId`. `TeamUser`: read-only visibility strictly within assigned `teamIds` (never counted as adult ride leader) | Cannot mutate roster, schedules, branding, or settings; `TeamUser` strictly isolated to assigned `teamIds` via `UserTeamAccess` |
| `field-staff` (`RideLeader`) | Authenticate via Cognito; read assigned team rosters/schedules, view offline Trailhead medical cards (24h TTL), record attendance, and file trailhead incidents strictly within assigned `teamIds` | Strictly restricted to authorized `teamIds` via `UserTeamAccess`; cannot modify org settings, billing/dues, integrations, invitations, league rulesets, or access unassigned teams |
| `manager` (`OrgManager`, `TeamManager`) | `OrgManager`: Create/Read/Update (no Delete) across all teams in `organizationId`. `TeamManager`: Create/Read/Update (no Delete) and invite creation (`<= TeamManager`) strictly within assigned `teamIds` | No Delete authority; cannot modify org-level OAuth/Graph secrets or access unassigned teams (`TeamManager`); effective per-team role is `maxRank(orgRole, teamRoles[teamId])` |
| `admin` (`OrgAdmin`, `TeamAdmin`) | `OrgAdmin`: full CRUD across all teams, org-level secrets/integrations, and org-wide exports within `organizationId`. `TeamAdmin`: full CRUD strictly within assigned `teamIds` | Strictly isolated to own `organizationId` (and assigned `teamIds` for `TeamAdmin`); `TeamAdmin` cannot modify org-level OAuth secrets or escalate roles on invite |
| `operator` (`SuperAdmin`) | Cross-organization administrative inspection (`GSI2`), platform support, and AWS CDK deployment via GitHub Actions OIDC | Must operate through audited CI/CD and IAM least-privilege roles; bound by youth privacy and Two-Adult guardrails |

---

## Architecture Rationale

Key architectural decisions are maintained as discrete ADR artifacts under `spec/decisions/`:

- **[ADR-001](decisions/ADR-001-single-table-dynamodb.md)**: Single-table DynamoDB persistence with ElectroDB and `organizationId` tenant prefixing.
- **[ADR-002](decisions/ADR-002-zero-login-family-rbac.md)**: Zero-login family access paired with Amazon Cognito and Cedar RBAC for coaching staff.
- **[ADR-003](decisions/ADR-003-offline-first-trailhead-pwa.md)**: Offline-first Next.js PWA with IndexedDB queues instead of native mobile apps.
- **[ADR-004](decisions/ADR-004-multi-team-membership-and-workspace-routing.md)**: Team-scoped workspace routing (`/teams/[teamId]/*`) and DynamoDB-backed per-team authorization (`UserTeamAccessEntity`).
- **[ADR-005](decisions/ADR-005-family-accounts-safesport-chat-and-push.md)**: Additive `Parent` and COPPA-gated `13+ Athlete` accounts, SafeSport zero-1:1-DM threaded chat, and serverless EventBridge push notification dispatch.
- **[ADR-006](decisions/ADR-006-expo-mobile-app-and-store-distribution.md)**: Expo / React Native mobile app (`@squadlogic/mobile`), shared TypeScript SDK (`@squadlogic/shared`), Sign in with Apple, and EAS App Store / Google Play distribution.

---

## Requirement Classes

### Stakeholder Requirements

| ID | Title | Artifact |
|---|---|---|
| StR-001 | Team managers need automated race day schedules from registration data | [StR-001](stakeholder/StR-001-race-day-schedule-need.md) |
| StR-002 | Multi-team organizations need clean team workspace segmentation and multi-team access | [StR-002](stakeholder/StR-002-team-workspace-segmentation-and-multi-team-access.md) |

### User Stories

| ID | Title | Role | Artifact |
|---|---|---|---|
| US-001 | Import race event data from a call-up list upload | Team Manager | [US-001](usecase/US-001-import-race-event.md) |
| US-002 | View team wave schedule grouped by wave and category | Coach | [US-002](usecase/US-002-view-wave-schedule.md) |
| US-003 | Configure logistics timing for race day preparation | Team Manager | [US-003](usecase/US-003-configure-logistics.md) |
| US-004 | Export and customize race day schedule | Team Manager | [US-004](usecase/US-004-export-and-customize.md) |
| US-005 | Navigate team-scoped operational features inside a dedicated team workspace | Coach / Team Manager | [US-005](usecase/US-005-team-scoped-navigation-and-workspace.md) |
| US-006 | Distinguish organization people directories from team-scoped rosters and coach lists | Org Admin / Coach | [US-006](usecase/US-006-org-vs-team-people-directories.md) |
| US-007 | Invite a coach or ride leader to multiple teams with per-team roles | Org Admin / Team Manager | [US-007](usecase/US-007-multi-team-per-team-role-invitations.md) |
| US-008 | Auto-provision multi-team staff profile and enforce per-team access on invitation acceptance | Invited Coach / Ride Leader | [US-008](usecase/US-008-auto-provision-and-team-scoped-access.md) |
| US-009 | Apply configurable league and group rider-to-leader ratios dynamically | Head Coach / League Admin | [US-009](usecase/US-009-configurable-league-staffing-ratios.md) |
| US-010 | Harden zero-login family links with single-use tokens, fail-closed age checks, and rate limits | Parent / Youth Director | [US-010](usecase/US-010-hardened-zero-login-family-links.md) |

### Functional Requirements

| ID | Title | Object Type | Artifact |
|---|---|---|---|
| FR-001 | Accept and validate RaceResult event URL *(RETIRED)* | integration | [FR-001](functional/FR-001-validate-raceresult-url.md) |
| FR-002 | Parse race event metadata from RaceResult *(RETIRED)* | integration | [FR-002](functional/FR-002-parse-event-metadata.md) |
| FR-003 | Extract participant list from RaceResult event data *(RETIRED)* | integration | [FR-003](functional/FR-003-extract-participants.md) |
| FR-004 | List available teams from parsed event data | process | [FR-004](functional/FR-004-list-teams.md) |
| FR-005 | Generate team wave schedule grouped by wave and category | process | [FR-005](functional/FR-005-generate-wave-schedule.md) |
| FR-006 | Define race day logistics timing parameters | configuration | [FR-006](functional/FR-006-logistics-parameters.md) |
| FR-007 | Calculate per-athlete logistics timeline | process | [FR-007](functional/FR-007-athlete-logistics-timeline.md) |
| FR-008 | Manage wave schedule configuration | configuration | [FR-008](functional/FR-008-wave-schedule-config.md) |
| FR-009 | Export schedule as PDF | process | [FR-009](functional/FR-009-export-pdf.md) |
| FR-010 | Export schedule to Google Sheets | integration | [FR-010](functional/FR-010-export-sheets.md) |
| FR-011 | Configure team branding | configuration | [FR-011](functional/FR-011-team-branding.md) |
| FR-012 | Accept and validate call-up list XLSX upload | integration | [FR-012](functional/FR-012-validate-callup-list-upload.md) |
| FR-013 | Extract per-category staging and start schedule from call-up list | process | [FR-013](functional/FR-013-parse-category-schedule.md) |
| FR-014 | Extract participant list with staging number from call-up list | process | [FR-014](functional/FR-014-extract-callup-participants.md) |
| FR-015 | Multi-tenant domain model and bounded context | domain | [FR-015](functional/FR-015-squadlogic-domain-model.md) |
| FR-016 | Team-scoped workspace navigation and legacy route redirection | behavioral | [FR-016](functional/FR-016-team-scoped-workspace-navigation-and-routing.md) |
| FR-017 | Team-scoped Race Day, Trailhead, Schedule, Strava, and Communications workflows | behavioral | [FR-017](functional/FR-017-team-scoped-race-day-and-operations.md) |
| FR-018 | Organization people directories and team-scoped roster views | behavioral | [FR-018](functional/FR-018-org-directories-and-multi-team-roster-views.md) |
| FR-019 | Multi-team invitations with per-team role assignments | behavioral | [FR-019](functional/FR-019-multi-team-invitations-with-per-team-roles.md) |
| FR-020 | Invitation acceptance auto-provisioning for profiles and multi-team memberships | behavioral | [FR-020](functional/FR-020-invitation-acceptance-auto-provisioning.md) |
| FR-021 | Per-team authorization and API scoping for multi-team users | behavioral | [FR-021](functional/FR-021-per-team-authorization-and-scoping.md) |
| FR-022 | Configurable rider-to-leader ratio and safety threshold resolution | behavioral | [FR-022](functional/FR-022-configurable-ratio-and-safety-thresholds.md) |
| FR-023 | Zero-login public surface security, expiring single-use tokens, DOB enforcement, and rate limiting | behavioral | [FR-023](functional/FR-023-zero-login-public-surface-security.md) |
| FR-024 | Organization-level access management, coach account/invite status, and SES invite delivery | behavioral | [FR-024](functional/FR-024-org-access-management-and-invite-delivery.md) |
| FR-025 | Account settings, public privacy & terms pages, and self-service account deletion | behavioral | [FR-025](functional/FR-025-account-settings-privacy-terms-and-self-deletion.md) |
| FR-026 | Parent & COPPA-gated 13+ Athlete accounts, guardian links, and family onboarding | behavioral | [FR-026](functional/FR-026-family-and-13plus-athlete-accounts.md) |
| FR-027 | SafeSport threaded team chat, supervised two-deep threads, and Apple 1.2 moderation | behavioral | [FR-027](functional/FR-027-safesport-threaded-team-chat-and-moderation.md) |
| FR-028 | Push notification device registry, user preferences, and async EventBridge dispatch | behavioral | [FR-028](functional/FR-028-push-notification-devices-and-dispatch.md) |
| FR-029 | Sign in with Apple Cognito IdP, mobile OAuth deep links, and Universal Links verification | integration | [FR-029](functional/FR-029-sign-in-with-apple-and-mobile-deep-links.md) |
| FR-030 | Shared TypeScript SDK (@squadlogic/shared) and Expo / React Native mobile app (@squadlogic/mobile) | behavioral | [FR-030](functional/FR-030-shared-sdk-and-expo-mobile-app.md) |
| FR-031 | EAS Build & Submit CI pipeline and App Store / Google Play release readiness | process | [FR-031](functional/FR-031-eas-build-pipeline-and-store-readiness.md) |

### Non-Functional Requirements

| ID | Title | Artifact |
|---|---|---|
| NFR-001 | External data fetch latency *(RETIRED)* | [NFR-001](non-functional/NFR-001-fetch-latency.md) |
| NFR-002 | Parsed data presentation accuracy | [NFR-002](non-functional/NFR-002-data-accuracy.md) |
| NFR-003 | Security, tenant isolation, and youth safety constraints | [NFR-003](non-functional/NFR-003-security-constraints.md) |
| NFR-004 | System reliability, observability, and offline resilience | [NFR-004](non-functional/NFR-004-system-reliability.md) |
| NFR-005 | Serverless AWS CDK deployment topology and stage isolation | [NFR-005](non-functional/NFR-005-deployment-topology.md) |
| NFR-006 | Team-boundary isolation, zero-downtime migration, and membership lookup efficiency | [NFR-006](non-functional/NFR-006-team-boundary-isolation-and-migration.md) |
| NFR-007 | SquadLogic Uinta Pine & Sandstone design system, accessibility, and mobile ergonomics | [NFR-007](non-functional/NFR-007-design-system-accessibility-and-mobile-ergonomics.md) |

---

## Traceability & Verification

- **Computed Test Matrix:** Traceability is computed via `quoin matrix` from acceptance criterion IDs (`FR-XXX-AC-N`, `NFR-XXX-AC-N`) and `@agent-ix/ix-trace-ts/vitest` `trace(...)` markers in automated tests. Do not hand-maintain `spec/tests.md`.
- **QA Gates:** Run `quoin validate --strict` to verify repository QA gates, and `/spec-review` / `/spec-to-plan` for new feature development.
- **References:** ISO/IEC/IEEE 29148, [AGENTS.md](../AGENTS.md), [docs/architecture.md](../docs/architecture.md).

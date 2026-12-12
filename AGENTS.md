# AGENTS.md

This file provides guidance to AI coding agents when working with code in this repository.

## Project Overview

**SquadLogic** (formerly Switchback) is a **multi-tenant** team management platform built for youth cycling / NICA mountain bike teams and adaptable to other sports. Multiple organizations with multiple teams operate independently in a single serverless deployment with strict `organizationId` tenant isolation.

**Access Model:** Coaches, Team/Tech Directors, and Ride Leaders log into SquadLogic. Families and riders have **zero login friction** — they subscribe to public `.ics` calendar feeds, receive Microsoft Teams guest invitations on their personal emails, and connect optional Strava accounts via signed, expiring guardian-consent links.

## Monorepo Structure

```
├── frontend/    # Next.js 16 (App Router, Tailwind v4, Offline Trailhead PWA)
├── backend/     # Fastify (Node.js 22, TypeScript, Hexagonal Architecture, ElectroDB)
├── infra/       # AWS CDK stacks (AuthStack, InfraStack, FrontendStack)
├── docs/        # Architecture docs & TX onboarding / deploy runbooks
├── scripts/     # Local dev scripts (seed, init DB)
```

## Common Commands

```bash
pnpm dev                  # Start Next.js dev server
pnpm dev:local            # Start local DynamoDB + backend + frontend
pnpm check                # Fast pre-PR check (lint + typecheck + quoin validate --strict)
pnpm build                # Build all workspaces (tsc + next build)
pnpm test                 # Test all workspaces
pnpm lint                 # Lint all workspaces
pnpm typecheck            # Type-check backend, frontend, and infra
pnpm quoin:validate       # Validate Quoin QA gates
pnpm quoin:matrix         # Compute requirement-to-test traceability matrix
pnpm commit               # Commitizen conventional commit
pnpm generate             # Plop code generator

# Workspace-specific
pnpm --filter frontend dev               # Frontend dev server
pnpm --filter frontend test              # Frontend Vitest suite
pnpm --filter backend test -- --coverage # Backend Vitest suite (enforces >=95% thresholds)
pnpm --filter backend run build          # Build backend TypeScript
pnpm --filter infra test                 # CDK Jest assertions (bundles Lambdas)
pnpm --filter infra run synth            # CDK synth CloudFormation
pnpm --filter infra run deploy           # CDK deploy

# Local DynamoDB
pnpm db:start                            # Start DynamoDB Local (Docker)
node scripts/init-local-db.js            # Create local table
node scripts/seed-local-db.js            # Seed local data
```

## Architecture

| Layer | Technology |
|---|---|
| Frontend | Next.js 16 (App Router static export), Tailwind CSS v4, AWS Amplify (Cognito Auth), CloudFront + S3, PWA Service Worker (`public/sw.js`) + IndexedDB (`trailhead-offline-db.ts`) |
| Backend API | Fastify on AWS Lambda (`backend/src/lambda.ts`), Node.js 22, TypeScript, Hexagonal (`domain/`, `entities/`, `ports/`, `adapters/`, `application/`, `handlers/`) |
| Async Workers | EventBridge (`TeamManager-Events-{stage}`) → SQS (`TeamManager-TeamsSync-{stage}` + DLQ) → `TeamsSyncFn` (`backend/src/teams-sync-worker.ts`) |
| Database | DynamoDB Single Table (`TeamManager-Table-{stage}`) with `gsi1pk-gsi1sk-index`, `gsi2pk-gsi2sk-index`, and `ttl` attribute, modeled with ElectroDB |
| Auth & RBAC | Amazon Cognito + Amazon Verified Permissions (Cedar policies) |
| Secrets | AWS Secrets Manager per-org secret at `squadlogic/org/{organizationId}/secrets` (`msTeams` + `strava` sibling keys) |
| Infrastructure | AWS CDK v2 (TypeScript) across 3 stacks (`AuthStack`, `InfraStack`, `FrontendStack`) |
| CI/CD | GitHub Actions (`deploy`, `teardown`, `release`) |
| Observability | AWS Powertools (Logger, Tracer, Metrics), CloudWatch |
| Testing & Validation | Vitest (backend ≥95% coverage enforced, frontend), Jest (infra CDK), Zod for all request/domain validation |

## Multi-Tenancy & RBAC

All operational data is scoped by `organizationId`:

- **`organizationId`** is the first composite attribute in every entity's primary key (`pk`) and `gsi1pk`, guaranteeing partition-level tenant isolation without table scans.
- **GSI2** (`gsi2pk: []`, `gsi2sk: [organizationId, entityId]`) supports cross-org `SuperAdmin` queries only.
- **Auth Token Claims:** `organizationId` is injected into Cognito tokens via the Pre Token Generation Lambda trigger. `requireOrgContext()` attaches `request.organizationId` to every authenticated request.
- **Public Routes:** Routes prefixed with `/public/` bypass Cognito JWT verification in `backend/src/lib/auth.ts`:
  - `GET /public/calendars/:organizationId/:teamId.ics` (read-only iCalendar feed)
  - `GET /public/strava/connect-info` & `POST /public/strava/connect-complete` (HMAC-SHA256 signed, expiring guardian-consent links)
  - `GET/POST /public/strava/webhook/:organizationId...` (Strava hub verify token + webhook receiver)
- **Cognito Groups & Cedar Roles** (highest-priority order):
  `SuperAdmin` → `OrgAdmin` → `OrgManager` → `OrgUser` → `TeamAdmin` → `TeamManager` → `RideLeader` → `TeamUser` → `Athlete`
  - `RideLeader` has scoped Cedar policies to read roster/medical cards, sync offline trailhead attendance, and create trailhead incidents, without org finance/settings write permissions.

## Entity Model (Single-Table ElectroDB)

All entities share DynamoDB table `TeamManager-Table-{stage}` (`pk`, `sk`, `gsi1pk`/`gsi1sk`, `gsi2pk`/`gsi2sk`, `ttl`):

| Entity | File | Primary Key (`pk` / `sk`) | GSI1 (`by...`) | Notes / TTL |
|---|---|---|---|---|
| **Organization** | `entities/organization.ts` | `[organizationId]` / `[]` | `bySlug`: `[slug]` / `[]` | Top-level tenant boundary |
| **Team** | `entities/team.ts` | `[organizationId, teamId]` / `[]` | `byOrganization`: `[organizationId]` / `[teamId]` | Teams within an organization |
| **TeamMember** | `entities/team-member.ts` | `[organizationId, teamMemberId]` / `[]` | `byTeam`: `[organizationId, teamId]` / `[memberType, memberId]` | Links athletes/coaches to teams |
| **Athlete** | `entities/athlete.ts` | `[organizationId, athleteId]` / `[]` | `byOrganization`: `[organizationId]` / `[athleteId]` | Roster, `guardians[]`, medical/allergy fields, `pitzoneStatus`, `duesStatus`, `kitOrdered`/`kitPickedUp`, `teamsGuestUserId`, `stravaAthleteId`, `stravaConsentAt`/`By` |
| **Coach** | `entities/coach.ts` | `[organizationId, coachId]` / `[]` | `byOrganization`: `[organizationId]` / `[coachId]` | `roleType`, `nicaLicenseLevel`, `licenseExpiresAt`, `shadowRidesCompleted`, `shadowCleared`, `teamsUserId` |
| **Group** | `entities/group.ts` | `[organizationId, groupId]` / `[]` | `byTeam`: `[organizationId, teamId]` / `[groupId]` | Ride groups / squads with `sortOrder`, `targetRatio` (6:1), `minLeaders` (2), `leaderCoachIds[]`, `teamsChannelId`/`Name` |
| **GroupMember** | `entities/group-member.ts` | `[organizationId, groupMemberId]` / `[]` | `byGroup`: `[organizationId, groupId]` / `[athleteId]` | Assigns athletes to ride groups |
| **Obligation** | `entities/obligation.ts` | `[organizationId, seasonYear]` / `[athleteId]` | `byAthlete`: `[organizationId, athleteId]` / `[seasonYear]` | Trail work hours, team/league volunteer shifts, computed `raceEligible` flag |
| **TimeTrial** | `entities/time-trial.ts` | `[organizationId, timeTrialId]` / `[]` | `byTeam`: `[organizationId, teamId]` / `[date, timeTrialId]` | Time trial sessions |
| **TimeTrialResult** | `entities/time-trial-result.ts` | `[organizationId, timeTrialId]` / `[athleteId]` | `byAthlete`: `[organizationId, athleteId]` / `[recordedDate, timeTrialId]` | Rider TT times feeding Ride Group Placement board |
| **SkillAssessment** | `entities/skill-assessment.ts` | `[organizationId, athleteId]` / `[assessedAt, assessmentId]` | `byTeam`: `[organizationId, teamId]` / `[assessedAt, athleteId]` | 1–4 skill rubric scores & averages |
| **PracticeEvent** | `entities/practice-event.ts` | `[organizationId, eventId]` / `[]` | `byTeam`: `[organizationId, teamId]` / `[startsAt, eventId]` | Practices, skills, TTs, trail work, races; `weatherStatus`, `trailSyncBooked`, `sessionPlan`; backs public `.ics` feed |
| **Attendance** | `entities/attendance.ts` | `[organizationId, eventId]` / `[athleteId]` | `byAthlete`: `[organizationId, athleteId]` / `[eventDate, eventId]` | Idempotent offline batch check-in/out (`clientMutationId`, `abcdePassed`) |
| **Incident** | `entities/incident.ts` | `[organizationId, incidentId]` / `[]` | `byTeam`: `[organizationId, teamId]` / `[occurredAt, incidentId]` | Restricted trailhead incident log + `pitzoneFiled` tracking |
| **Challenge** | `entities/challenge.ts` | `[organizationId, challengeId]` / `[]` | `byTeam`: `[organizationId, teamId]` / `[challengeId]` | Team riding challenges & points |
| **ChallengeCompletion** | `entities/challenge-completion.ts` | `[organizationId, completionId]` / `[]` | `byChallenge`: `[organizationId, challengeId]` / `[groupId]` | Challenge completions per squad |
| **TeamsSyncLog** | `entities/teams-sync-log.ts` | `[organizationId, syncId]` / `[]` | `byTeam`: `[organizationId, teamId]` / `[createdAt, syncId]` | Audit trail of Adaptive Card posts, Graph guest/channel syncs, offboarding (**90-day TTL**) |
| **RiderActivity** | `entities/rider-activity.ts` | `[organizationId, athleteId]` / `[activityDate, externalId]` | `byTeam`: `[organizationId, teamId]` / `[activityDate, athleteId]` | Optional Strava aggregate totals ONLY (`distanceMeters`, `elevationGainMeters`, `movingTimeSeconds`, `sportType`) — **zero GPS polylines or coordinates stored** |
| **WaveConfig** | `entities/wave-config.ts` | `GLOBAL` / wave key | — | League wave grouping & lap defaults for Race Day |
| **TeamBranding** | `entities/team-branding.ts` | `[organizationId, brandingId]` / `[]` | `byOrganization`: `[organizationId]` / `[brandingId]` | Org-scoped logo URL & brand colors for Race Day PDFs |
| **TeamBrandProfile** | `entities/team-brand-profile.ts` | `[organizationId, teamId]` / `[]` | `byPublicSlug`: `[publicSlug]` / `[]` | White-label team branding, custom colors, S3 logo, and public Team Hub slug |
| **RaceSession** | `entities/race-session.ts` | `[organizationId, eventId]` / `[]` | — | Org-scoped Race Day call-up import session cache (**2-hour TTL**) |
| **Invitation** | `entities/invitation.ts` | `[organizationId]` / `[invitationId]` | `byCode`: `[code]` / `[invitationId]` | Self-serve onboarding invite codes & role assignments (`byEmail` on GSI2) |
| **Petition** | `entities/petition.ts` | `[organizationId, petitionId]` / `[]` | `byTeam`: `[organizationId, teamId]` / `[createdAt, petitionId]` | Ride-group move & league category petitions with evidence snapshots (`byAthlete` on GSI2) |
| **RaceResult** | `entities/race-result.ts` | `[organizationId, raceId]` / `[athleteId]` | `byTeam`: `[organizationId, teamId]` / `[raceDate, raceId, athleteId]` | Official race finishes, call-up positions, team points & lap splits (`byAthlete` on GSI2) |
| **PracticeTemplate** | `entities/practice-template.ts` | `[organizationId, templateId]` / `[]` | `byOrganization`: `[organizationId]` / `[category, templateId]` | Reusable structured practice plans & drill libraries |
| **LeagueRuleset** | `entities/league-ruleset.ts` | `[organizationId]` / `[teamId]` | — (query primary partition `[organizationId]`) | Configurable per-org (`ORG_DEFAULT`) and per-team league rulesets, eligibility thresholds, category ladders, series stages & presets |

## Key Domain Guardrails

1. **Two-Adult Rule (Microsoft Teams):** `TeamsSyncService` blocks syncing minor/guest riders into any ride-group Teams channel unless `group.leaderCoachIds.length >= 2`, logging a warning and surfacing it in dry-run/live reports.
2. **Offline Trailhead Medical Privacy:** Cached medical/emergency cards in IndexedDB (`frontend/src/lib/trailhead-offline-db.ts`) enforce a 24-hour TTL and are wiped immediately on sign-out.
3. **Youth Strava Privacy & Consent:** Strava connect links enforce age ≥ 13 (`STRAVA_MINIMUM_AGE`), explicit parent/guardian consent confirmation, HMAC-SHA256 expiring tokens, aggregate-only storage (all GPS/latlng stripped at `StravaApiAdapter`), and full token revocation + activity purge on disconnect.
4. **Race Day Combined Wave Meetings:** `LogisticsService` combines all splits of the same category on the same race day into a single team wave meeting.

## Standards

- Hexagonal architecture for all backend modules (`domain/`, `entities/`, `ports/`, `adapters/`, `application/`, `handlers/`)
- ElectroDB for all DynamoDB access patterns (no raw scans)
- Zod for all input validation
- pnpm workspaces for dependency management
- Conventional Commits enforced via Husky + commitlint
- ESLint flat config in each workspace (`pnpm lint` runs on pre-commit)
- Vitest for backend (**≥95% coverage threshold enforced** across lines, branches, functions, statements) and frontend
- Jest for CDK infrastructure tests (`infra/`)
- Operational runbook for backup admins: see `docs/runbooks/tx-onboarding-and-deploy.md`

## Spec-Driven Development (Quoin)

Specifications live in `spec/` (`spec/spec.md` as `component_type: application`, plus discrete files under `stakeholder/`, `usecase/`, `functional/`, `non-functional/`, `integration/`, and `decisions/`).

- **New features:** Run `/specify` → `/spec-review` → `/spec-to-plan` before implementing.
- **Test traceability:** The Test Matrix is computed by `quoin matrix` (never hand-write `spec/tests.md`). Inside Vitest `it(...)` tests, call `trace("FR-XXX-AC-N")` (double-quoted criterion IDs) using `backend/src/test-utils/trace.ts` or `frontend/src/lib/quoin-trace.ts` (ready to swap to `@agent-ix/ix-trace-ts/vitest` once workspaces upgrade to Vitest ≥4.1).
- **Validation commands:**
  - `quoin validate --strict` — verify repository QA gates (also runs in CI)
  - `quoin matrix` — inspect computed criterion traceability across `spec/` and tests

## CI/CD Pipeline & Contributing

SquadLogic uses a **trunk-based two-environment (`dev` + `prod`) workflow** on a single long-lived `main` branch (see `CONTRIBUTING.md` and `docs/deployment.md`):

- **Feature/fix branches** branch directly off `origin/main` and open PRs targeting `main`.
- Every PR to `main` runs `Lint` (+ `quoin validate --strict`), `Test` (≥95% backend coverage, frontend, infra), and `Build` (`dev` + `prod` CDK synth).
- Merging to `main` automatically deploys AWS **`dev`** (+ `/health` smoke test) and pauses at the GitHub **`production`** environment approval gate.
- Approving the `production` gate deploys AWS **`prod`** (+ `/health` smoke test) and cuts a GitHub Release via `semantic-release`.

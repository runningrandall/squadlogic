# Deployment

This document covers SquadLogic's two-environment (`dev` + `prod`) CI/CD pipeline, AWS CDK v2 stacks, and deployment procedures.

---

## CI/CD Pipeline Overview

SquadLogic uses GitHub Actions (`.github/workflows/ci-cd.yml`) with a **trunk-based `main` workflow** and two AWS environments (**`dev`** and **`production`**):

```text
feature/fix branches ──▶ PR to main (CI checks) ──▶ merge to main (auto Deploy Dev) ──▶ approval gate (Deploy Prod + Release)
```

| Event / Action | Environments | Pipeline Jobs |
|---|---|---|
| **PR targeting `main`** | None (validation only) | `Lint` (ESLint + `quoin validate --strict`), `Test` (backend ≥95% coverage, frontend, infra), `Build` (`tsc`, `next build`, `cdk synth` for `dev` & `prod`) |
| **Push / merge to `main`** | `dev` (automatic) → `production` (approval-gated) | Checks → `Deploy Dev` + `/health` smoke test → waits for manual approval on GitHub `production` environment → `Deploy Prod` + `/health` smoke test + `semantic-release` |
| **Manual `workflow_dispatch`** | `dev` or `prod` | Checks → deploys chosen stage (`prod` still requires `production` environment approval) |

### Why Only `dev` and `prod`?

- Every merged PR is verified live in AWS **`dev`** automatically within minutes — no separate `dev` branch to merge back or keep in sync.
- Multiple PRs can accumulate and be tested in **`dev`** before clicking **Approve and deploy** on the latest run's `production` gate.
- `semantic-release` runs inside `Deploy Prod` only *after* production health checks succeed, tagging `main` and publishing GitHub Release notes without pushing bot commits back to `main`.

---

## CDK Stacks

Infrastructure is defined in `infra/` across three stage-isolated AWS CDK v2 stacks (`stageName` = `dev` or `prod`):

```text
TeamManager-Auth-{stage}
        │
        │ userPoolId / userPoolArn
        ▼
TeamManager-Infra-{stage}

TeamManager-Frontend-{stage}  (independent)
```

### 1. `TeamManager-Auth-{stage}`
- **Amazon Cognito User Pool** with email sign-in, Google OAuth IdP (when configured), Pre Sign-Up email auto-linking Lambda, and Pre Token Generation Lambda (`organizationId` claim injection).
- **Cognito Groups:** `SuperAdmin`, `OrgAdmin`, `OrgManager`, `OrgUser`, `TeamAdmin`, `TeamManager`, `RideLeader`, `TeamUser`, `Athlete`.
- **Amazon Verified Permissions (Cedar)** policy store for fine-grained RBAC (including scoped `RideLeader` permissions).

### 2. `TeamManager-Infra-{stage}`
- **DynamoDB Single Table** (`TeamManager-Table-{stage}`) with `pk`/`sk`, `gsi1pk-gsi1sk-index`, `gsi2pk-gsi2sk-index`, and `ttl` attribute (ElectroDB).
- **Fastify API Lambda** (`BackendFn`, Node.js 26) behind API Gateway + WAF rate limiting.
- **Async Eventing:** EventBridge (`TeamManager-Events-{stage}`) → SQS (`TeamManager-TeamsSync-{stage}` + `TeamsSyncDLQ`) → `TeamsSyncFn` Lambda.
- **Scheduled Jobs:** EventBridge Scheduler → `ScheduledJobsFn` Lambda (daily Strava sync + Friday `#Coaches` briefing).
- **Storage & Secrets:** S3 Logos Bucket, per-org Secrets Manager blobs (`squadlogic/org/{organizationId}/secrets`), and CloudWatch alarms + ops dashboard (`TeamsSyncDLQ > 0`, API 5xx).

### 3. `TeamManager-Frontend-{stage}`
- **Next.js 16 Standalone Lambda** + **S3 Static Assets Bucket** (`_next/static/*`, immutable cache) behind **CloudFront** (with automated invalidation on deploy).

---

## Stage-Specific Behavior

| Setting | `dev` | `prod` |
|---|---|---|
| DynamoDB removal policy | `DESTROY` | `RETAIN` |
| DynamoDB point-in-time recovery | Disabled | Enabled |
| S3 removal policy | `DESTROY` | `RETAIN` |
| Cognito removal policy | `DESTROY` | `RETAIN` |
| GitHub Environment approval | Automatic on merge to `main` | Manual approval required (`production` environment) |

---

## Manual Deployment & Emergency Operations

For backup admin (`TX`) onboarding and break-glass manual deployments, see [docs/runbooks/tx-onboarding-and-deploy.md](runbooks/tx-onboarding-and-deploy.md).

```bash
# Synthesize CloudFormation templates locally
cd infra
npx cdk synth -c stageName=dev
npx cdk synth -c stageName=prod

# Deploy individual stacks (requires AWS credentials)
npx cdk deploy TeamManager-Auth-dev TeamManager-Infra-dev -c stageName=dev
npx cdk deploy TeamManager-Frontend-dev -c stageName=dev
```

### Teardown (`dev` only)

```bash
cd infra
npx cdk destroy --all -c stageName=dev
```

Production resources use `RETAIN` policies and must be cleaned up intentionally in AWS Console/CLI if ever decommissioned.

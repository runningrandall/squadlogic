# Technology Director (TX) Backup Onboarding & Deploy Runbook

This runbook equips a backup Technology Director (`TX`) or volunteer engineer to maintain, deploy, troubleshoot, and hand off **SquadLogic** with zero single-person dependency ("bus factor").

---

## 1. Prerequisites & Access Handoff Checklist

Before an incoming TX backup can deploy or administer production, verify they have been granted access to:

- [ ] **GitHub Repository:** Collaborator / Maintainer access to the `team-management` (SquadLogic) repo (and `lehimtb` site repo if managing Lehi MTB).
- [ ] **AWS Account (IAM Identity Center / IAM Role):** Access to the AWS account hosting `AuthStack`, `InfraStack`, and `FrontendStack`, plus permission to inspect DynamoDB, Cognito, Secrets Manager, SQS, CloudWatch Logs, and CloudFront.
- [ ] **Microsoft 365 / Entra ID (Team Tenant):** Application Administrator or Global Admin in the team's M365 tenant (e.g. `lehimtb.com`) to manage Teams Incoming Webhook Workflows and the Entra App Registration for Graph API sync.
- [ ] **Strava API Application (Optional):** Access to the org's Strava API app settings (`https://www.strava.com/settings/api`) if Optional Strava Sync is enabled.
- [ ] **DNS / Domain Registrar (Route 53):** Access to `squadlogic.io` (and `lehimtb.com` if linking `.ics` feeds).
- [ ] **Zeffy & PitZone:** Export-only admin access for registration/dues and NICA readiness CSVs.

### Local Dev Toolchain
- **Node.js 22.x** (matches Lambda runtime `NODEJS_22_X`)
- **pnpm 9+** (`corepack enable`)
- **Docker** (for local DynamoDB Local container)
- **AWS CLI v2** configured with a named profile (e.g. `aws sso login --profile squadlogic`)

---

## 2. Local Development Setup

```bash
# 1. Install dependencies
pnpm install

# 2. Start local DynamoDB (Docker) & initialize/seed table
pnpm db:start
node scripts/init-local-db.js
node scripts/seed-local-db.js

# 3. Run backend tests with enforced >=95% coverage
pnpm --filter backend test -- --coverage

# 4. Run infra CDK synthesis/assertion tests & frontend tests
pnpm --filter infra test
pnpm --filter frontend test

# 5. Lint & build all workspaces
pnpm lint
pnpm build

# 6. Start local dev servers
pnpm --filter backend dev   # Fastify API (header-based dev auth fallback enabled in NODE_ENV=development)
pnpm --filter frontend dev  # Next.js App Router UI on http://localhost:3000
```

> **Tip:** In `NODE_ENV=development` or `test`, `backend/src/lib/auth.ts` accepts `x-organization-id`, `x-user-role`, and `x-user-id` headers so you can test any role (`OrgAdmin`, `TeamManager`, `RideLeader`) locally without Cognito tokens.

---

## 3. AWS Infrastructure & Deployment

SquadLogic deploys as **3 AWS CDK stacks** in `infra/lib/`:

| Stack | Key Resources |
|---|---|
| **`AuthStack`** | Cognito User Pool (`OrgAdmin`, `TeamManager`, `RideLeader`, etc.), Pre Token Generation trigger, Amazon Verified Permissions Policy Store (Cedar policies) |
| **`InfraStack`** | DynamoDB Single Table (`TeamManager-Table-{stage}` with PITR on non-dev & `ttl`), EventBridge bus (`TeamManager-Events-{stage}`), `BackendFn` Fastify Lambda + HTTP API Gateway, `TeamsSyncQueue` + `TeamsSyncDLQ` + `TeamsSyncFn` worker Lambda, EventBridge `TeamsSyncRule`, CloudWatch Alarms + Ops Dashboard (`TeamManager-Ops-{stage}`) + SNS Alerts Topic (`TeamManager-Alerts-{stage}`), S3 uploads/logo buckets, per-org Secrets Manager IAM policy (`squadlogic/org/*`) |
| **`FrontendStack`** | S3 static site bucket + CloudFront distribution hosting the Next.js 16 PWA |

### Deploying via GitHub Actions (Preferred)
1. Merge feature branches into `dev` to test in the `dev` stage.
2. Open a Pull Request from `dev` → `main` to verify CI (`lint`, `test`, `build`, `dev` deploy).
3. Merge `dev` → `main` to trigger production deployment.

### Deploying Manually via CDK CLI (Emergency / Break-Glass)
```bash
# Always verify tests and build first
pnpm lint && pnpm test && pnpm build

# Synthesize CloudFormation templates
pnpm --filter infra run synth

# Deploy all stacks for a stage (e.g., dev or prod)
cd infra
npx cdk deploy --all -c stageName=prod

# Optional: subscribe primary/backup TX alert emails during deploy
npx cdk deploy --all -c stageName=prod -c alertEmail=tx@squadlogic.io,backup-tx@squadlogic.io
```

---

## 4. Managing Coaches & Ride Leaders (Cognito)

Coaches and Ride Leaders are the only users who sign in to SquadLogic (families/riders never create accounts).

1. Open **AWS Console → Amazon Cognito → User Pools → SquadLogic pool**.
2. Create or locate the coach's user account and ensure custom attribute `custom:organizationId` matches the organization's ID.
3. Add the user to the appropriate group:
   - **`OrgAdmin`**: Full org administration, Teams/Strava integration secrets, guest offboarding.
   - **`TeamAdmin` / `TeamManager`**: Roster CSV imports, ride groups, practices, announcements, Strava connect links.
   - **`RideLeader`**: Read-only roster & medical cards, offline Trailhead PWA check-in/out, trailhead incident logging.

---

## 5. Connecting Microsoft Teams (Per Organization)

Every organization connects its own M365 tenant via **`/communications`** (stored in AWS Secrets Manager at `squadlogic/org/{organizationId}/secrets` under `msTeams`).

### Lane A — Outbound Adaptive Card Webhooks (Fastest Setup)
1. In Microsoft Teams, open each channel (`#Announcements`, `#Practices`, `#Races`, `#Coaches`) → **Workflows** → **"Post to a channel when a webhook request is received"**.
2. Copy each generated Workflow webhook URL into SquadLogic **`/communications` → Microsoft Teams Integration Settings**.
3. Test with the **Quick Post to Teams** form.

### Lane B — Microsoft Graph API (Guest Invites & Ride-Group Channels)
1. In **Microsoft Entra admin center** (`entra.microsoft.com`), create an **App Registration** (Single tenant).
2. Under **API permissions → Add a permission → Microsoft Graph → Application permissions**, add and grant **Admin Consent** for:
   - `User.Invite.All`
   - `TeamMember.ReadWrite.All`
   - `ChannelMember.ReadWrite.All`
   - `User.Read.All`
3. Create a **Client Secret** under **Certificates & secrets**.
4. Enter **Tenant ID**, **Client ID**, **Client Secret**, **Microsoft Teams Team ID**, and **Guest Invite Mode** (`Guardians & Riders`, `Guardians Only`, or `Riders Only`) in `/communications` and save.
5. On `/teams/{teamId}/ride-groups`, assign at least **2 ride leaders** per ride group (enforced by SquadLogic's **Two-Adult Rule** guardrail before syncing riders to ride-group channels).
6. Run **Preview Dry Run** first in `/communications`, inspect warnings, then click **Run Live Sync**.

---

## 6. Connecting Optional Strava Sync

1. Create a Strava API Application at `https://www.strava.com/settings/api`.
   - Set **Authorization Callback Domain** to your SquadLogic frontend domain (e.g. `app.squadlogic.io`).
2. In SquadLogic **`/strava` → Strava API Settings** (`OrgAdmin` / `TeamAdmin`), enter **Client ID**, **Client Secret**, and an optional **Webhook Verify Token**, then save (stored in Secrets Manager under `strava`).
3. For opted-in riders (age **13+**), click **Copy Connect Link** and send the signed 7-day link to their parent/guardian.
4. The parent/guardian confirms consent on `/connect/strava` and authorizes Strava (`read,activity:read`).
   - Only aggregate totals (miles, climbing, moving time, date, sport type) are stored. **GPS maps and start/end coordinates are never stored.**
5. Click **Send Weekly #Coaches Brief** (or schedule Friday delivery) to post 7d/30d team volume to `#Coaches`.

---

## 7. Operational Troubleshooting & Season Close-Out

### CloudWatch Alarms, Ops Dashboard & SNS Alert Subscriptions
`InfraStack` provisions an operational observability stack (`ObservabilityConstruct`) per stage (`dev` and `prod` are isolated):

- **Ops Dashboard:** CloudWatch → Dashboards → **`TeamManager-Ops-{stage}`**
  - **HTTP API Gateway:** Request count, 4xx/5xx error counts, and p50/p95 latency.
  - **`BackendFn` Lambda:** Invocations, errors, throttles, and p95 duration.
  - **`TeamsSyncFn` & Queues:** Worker invocations/errors plus `TeamsSyncQueue` (visible & in-flight) and `TeamsSyncDLQ` visible message depth.
- **CloudWatch Alarms** (all notify SNS topic **`TeamManager-Alerts-{stage}`**; missing data treated as `notBreaching`):

  | Alarm Name | Metric | Threshold / Window | Meaning & First Action |
  |---|---|---|---|
  | `TeamManager-TeamsSyncDLQ-Messages-{stage}` | `AWS/SQS` `ApproximateNumberOfMessagesVisible` (`Maximum`) | `>= 1` in 5 min | At least one Teams sync event failed 3 retries. Inspect DLQ payload & `/aws/lambda/TeamManager-TeamsSync-{stage}`, fix root cause, then redrive. |
  | `TeamManager-Api-5xx-{stage}` | `AWS/ApiGateway` `5xx` (`Sum`) | `>= 3` in 5 min | HTTP API server errors (threshold `3` balances fast detection with low noise). Check `/aws/lambda/TeamManager-API-{stage}` for stack traces or timeouts. |
  | `TeamManager-BackendFn-Errors-{stage}` | `AWS/Lambda` `Errors` (`Sum`) | `>= 3` in 5 min | Unhandled Lambda exceptions or OOM/timeouts in `BackendFn`. Inspect CloudWatch Logs and recent deploys. |
  | `TeamManager-TeamsSyncFn-Errors-{stage}` | `AWS/Lambda` `Errors` (`Sum`) | `>= 1` in 5 min | Async Teams sync worker failure. Check Entra secret validity, Teams webhook URLs, or Graph API rate limits. |

#### Subscribing & Unsubscribing Backup TX Emails
Always keep at least **two** people (Primary TX + Backup TX) subscribed to `TeamManager-Alerts-prod`:

```bash
# Option A: Subscribe via CDK context on deploy (supports single or comma-separated emails)
cd infra
npx cdk deploy TeamManager-Infra-prod -c stageName=prod -c alertEmail=tx@squadlogic.io,backup-tx@squadlogic.io

# Option B: Subscribe directly via AWS CLI (without redeploying CDK)
TOPIC_ARN=$(aws cloudformation describe-stacks \
  --stack-name TeamManager-Infra-prod \
  --query "Stacks[0].Outputs[?OutputKey=='AlertsTopicArn'].OutputValue" \
  --output text)

aws sns subscribe \
  --topic-arn "$TOPIC_ARN" \
  --protocol email \
  --notification-endpoint backup-tx@squadlogic.io
# Note: The recipient MUST click "Confirm subscription" in the AWS SNS confirmation email.

# List active subscriptions and unsubscribe a departing volunteer
aws sns list-subscriptions-by-topic --topic-arn "$TOPIC_ARN"
aws sns unsubscribe --subscription-arn "<SUBSCRIPTION_ARN>"
```

### Monitoring, Scheduled Jobs & Dead-Letter Queue (`TeamsSyncDLQ`)
- **API Errors:** CloudWatch Log Group `/aws/lambda/TeamManager-API-{stage}`.
- **Async Teams Sync Errors:** CloudWatch Log Group `/aws/lambda/TeamManager-TeamsSync-{stage}` and `/communications` → **Recent Sync Activity**.
- **Scheduled Jobs & EventBridge Rules:**
  - Check **EventBridge → Rules** on bus `TeamManager-Events-{stage}` (e.g., `TeamManager-TeamsSync-{stage}`) and the default bus for any cron/scheduled EventBridge rules (such as weekly coaches brief / summary jobs).
  - Verify `Invocations` and `FailedInvocations` metrics on each rule in CloudWatch, and confirm GitHub Actions scheduled workflows (if any) under the repository **Actions** tab.
- **Failed SQS Messages:** Messages that fail 3 retries move to `TeamManager-TeamsSync-DLQ-{stage}` (14-day retention). After fixing the root cause (e.g., rotated Entra client secret), use the SQS console **Start DLQ redrive** (or `aws sqs start-message-move-task`) to replay failed events back to `TeamManager-TeamsSync-{stage}`.

### Recovering a Stack Stuck in `ROLLBACK_COMPLETE`
If an initial CloudFormation stack creation fails (for example, due to an IAM permission error, naming collision, or invalid context parameter), the stack enters **`ROLLBACK_COMPLETE`** and cannot be updated directly by `cdk deploy`:

1. Inspect the root cause in CloudFormation before deleting:
   ```bash
   aws cloudformation describe-stack-events \
     --stack-name TeamManager-Infra-dev \
     --query "StackEvents[?ResourceStatus=='CREATE_FAILED'].[Timestamp,LogicalResourceId,ResourceStatusReason]" \
     --output table
   ```
2. Fix the underlying configuration or code issue (verify locally with `npx cdk synth -c stageName=<stage>`).
3. Delete the failed stack (only safe for stacks stuck in `ROLLBACK_COMPLETE` on initial creation; retained production resources with `RemovalPolicy.RETAIN` will not be deleted):
   ```bash
   aws cloudformation delete-stack --stack-name TeamManager-Infra-dev
   aws cloudformation wait stack-delete-complete --stack-name TeamManager-Infra-dev
   ```
4. Re-deploy cleanly:
   ```bash
   cd infra
   npx cdk deploy TeamManager-Infra-dev -c stageName=dev
   ```
   > **Warning:** Never delete a live `prod` stack that was previously `CREATE_COMPLETE` or `UPDATE_COMPLETE`. For failed updates to an existing `prod` stack (`UPDATE_ROLLBACK_COMPLETE`), fix the issue and re-run `cdk deploy` (or `aws cloudformation continue-update-rollback` if stuck in `UPDATE_ROLLBACK_FAILED`).

### Data Recovery (DynamoDB PITR)
- Non-`dev` environments have **DynamoDB Point-in-Time Recovery (PITR)** enabled. In the event of accidental deletion, restore to a new table from any second within the last 35 days via the DynamoDB console.

### Quarterly Bus-Factor Failover Drill
- Run the **[60-Minute Backup TX Onboarding & Failover Drill](./tx-bus-factor-drill.md)** at least once per season (and immediately whenever a new backup TX joins) so a second volunteer can deploy, triage alarms, and redrive DLQ messages independently.

### November End-of-Season Close-Out Checklist
1. Export final season roster & obligation CSVs from `/athletes`.
2. Mark graduated/departing athletes as `inactive` on `/athletes`.
3. In **`/communications`**, click **Preview Guest Offboard**, verify the inactive guest list, then click **Offboard Inactive Guests** to remove them from Microsoft Teams.
4. In **`/strava`**, click **Disconnect** for any departing or opting-out riders to revoke their Strava OAuth token and purge stored activity totals.
5. Rotate the Entra Client Secret and Strava Client Secret annually before Spring kickoff.

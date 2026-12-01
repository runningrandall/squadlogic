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
| **`InfraStack`** | DynamoDB Single Table (`TeamManager-Table-{stage}` with PITR on non-dev & `ttl`), EventBridge bus (`TeamManager-Events-{stage}`), `BackendFn` Fastify Lambda + HTTP API Gateway, `TeamsSyncQueue` + `TeamsSyncDLQ` + `TeamsSyncFn` worker Lambda, EventBridge `TeamsSyncRule`, S3 uploads/logo buckets, per-org Secrets Manager IAM policy (`squadlogic/org/*`) |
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
npx cdk deploy --all -c stage=prod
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

### Monitoring & Dead-Letter Queue (`TeamsSyncDLQ`)
- **API Errors:** CloudWatch Log Group `/aws/lambda/TeamManager-API-{stage}`.
- **Async Teams Sync Errors:** CloudWatch Log Group `/aws/lambda/TeamManager-TeamsSync-{stage}` and `/communications` → **Recent Sync Activity**.
- **Failed SQS Messages:** Messages that fail 3 retries move to `TeamManager-TeamsSync-DLQ-{stage}` (14-day retention). After fixing the root cause (e.g., rotated Entra client secret), use the SQS console **Start DLQ redrive** to replay failed events.

### Data Recovery (DynamoDB PITR)
- Non-`dev` environments have **DynamoDB Point-in-Time Recovery (PITR)** enabled. In the event of accidental deletion, restore to a new table from any second within the last 35 days via the DynamoDB console.

### November End-of-Season Close-Out Checklist
1. Export final season roster & obligation CSVs from `/athletes`.
2. Mark graduated/departing athletes as `inactive` on `/athletes`.
3. In **`/communications`**, click **Preview Guest Offboard**, verify the inactive guest list, then click **Offboard Inactive Guests** to remove them from Microsoft Teams.
4. In **`/strava`**, click **Disconnect** for any departing or opting-out riders to revoke their Strava OAuth token and purge stored activity totals.
5. Rotate the Entra Client Secret and Strava Client Secret annually before Spring kickoff.

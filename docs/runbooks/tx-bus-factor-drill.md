# 60-Minute Backup TX Onboarding & Failover Drill

**Purpose:** Eliminate single-person dependency ("bus factor = 1") by proving that a **Backup Technology Director (TX)** or volunteer engineer can independently access every system, build and synthesize infrastructure, receive and triage CloudWatch alerts, inspect/redrive failed SQS DLQ messages, and safely deploy or recover **SquadLogic** — all within **60 minutes**.

**Participants:** Primary TX (observer/guide) + Backup TX (hands on keyboard for every step).  
**Cadence:** Run quarterly (pre-season, mid-season, post-season, and whenever a new backup TX joins).  
**Companion Guide:** [TX Onboarding & Deploy Runbook](./tx-onboarding-and-deploy.md)

---

## Phase 1 — Access & Credentials Verification (0:00 – 0:10)

The Backup TX signs in to each platform on their own machine (no screen-sharing the Primary TX's session):

- [ ] **GitHub (`team-management` repo):** Confirmed write/maintainer access, able to view branches (`dev`, `main`), GitHub Actions runs, and repository secrets/environments.
- [ ] **AWS SSO / IAM Role:** Confirmed `aws sso login --profile squadlogic` succeeds and `aws sts get-caller-identity --profile squadlogic` returns the expected AWS account and role.
- [ ] **AWS Console Visibility:** Confirmed read/operate access to CloudFormation (`TeamManager-*-dev` & `TeamManager-*-prod`), DynamoDB, Cognito, Secrets Manager, SQS, CloudWatch Dashboards/Alarms/Logs, and CloudFront.
- [ ] **Microsoft 365 / Entra ID:** Confirmed admin access in `entra.microsoft.com` to view the SquadLogic App Registration (client secret expiration date noted) and Teams channel Workflow webhooks.
- [ ] **Strava API Application (if enabled):** Confirmed login access to `https://www.strava.com/settings/api` and visibility of the org's Strava app settings.
- [ ] **DNS / Route 53:** Confirmed access to the `squadlogic.io` hosted zone (and team domain registrar if linking `.ics` calendar feeds).
- [ ] **Zeffy & PitZone:** Confirmed export-only admin access for roster, dues, and NICA readiness CSVs.

---

## Phase 2 — Local Clone, Build, Test & CDK Synth (0:10 – 0:25)

Verify the Backup TX has a working local toolchain (**Node.js 22.x**, **pnpm 9+**, **Docker**, **AWS CLI v2**) and can pass every quality gate locally:

```bash
# 1. Clone repository and switch to dev
git clone git@github.com:<org>/team-management.git
cd team-management
git checkout dev

# 2. Install workspace dependencies
pnpm install

# 3. Run full lint, test, and build suite across all workspaces
pnpm lint && pnpm test && pnpm build

# 4. Synthesize CDK templates for both dev and prod stages
cd infra
npx cdk synth -c stageName=dev
npx cdk synth -c stageName=prod
```

- [ ] `pnpm install` completed cleanly with Node.js 22.x and pnpm 9+.
- [ ] `pnpm lint && pnpm test && pnpm build` exited `0` with no skipped checks.
- [ ] `npx cdk synth -c stageName=dev` and `npx cdk synth -c stageName=prod` both synthesized all 3 stacks (`Auth`, `Infra`, `Frontend`) cleanly.

---

## Phase 3 — SNS Alert Subscription & Test Alarm Notification (0:25 – 0:35)

Confirm the Backup TX receives live operational alerts from `TeamManager-Alerts-{stage}` and knows where to find the Ops Dashboard:

```bash
# 1. Look up the SNS Alerts Topic ARN (run for dev first, then repeat subscribe for prod)
STAGE=dev
TOPIC_ARN=$(aws cloudformation describe-stacks \
  --stack-name "TeamManager-Infra-${STAGE}" \
  --query "Stacks[0].Outputs[?OutputKey=='AlertsTopicArn'].OutputValue" \
  --output text)
echo "Alerts Topic ARN: $TOPIC_ARN"

# 2. Subscribe the Backup TX email (skip if already subscribed via CDK -c alertEmail=...)
aws sns subscribe \
  --topic-arn "$TOPIC_ARN" \
  --protocol email \
  --notification-endpoint "<backup-tx-email@example.com>"

# 3. Verify subscription status is Confirmed (not PendingConfirmation)
aws sns list-subscriptions-by-topic --topic-arn "$TOPIC_ARN"

# 4. Trigger a safe, non-destructive test alarm state transition in dev
aws cloudwatch set-alarm-state \
  --alarm-name "TeamManager-TeamsSyncDLQ-Messages-dev" \
  --state-value ALARM \
  --state-reason "Quarterly TX Bus-Factor Drill — test notification"

# 5. Reset the test alarm back to OK after verifying email receipt
aws cloudwatch set-alarm-state \
  --alarm-name "TeamManager-TeamsSyncDLQ-Messages-dev" \
  --state-value OK \
  --state-reason "Quarterly TX Bus-Factor Drill — reset after verification"
```

- [ ] Backup TX clicked **Confirm subscription** in the AWS SNS email for both `dev` and `prod` alert topics.
- [ ] Backup TX received the `ALARM: "TeamManager-TeamsSyncDLQ-Messages-dev"` email within 2 minutes and reset the alarm to `OK`.
- [ ] Backup TX opened CloudWatch Dashboard **`TeamManager-Ops-dev`** (and **`TeamManager-Ops-prod`**) and located API 5xx/latency, `BackendFn` errors/duration, `TeamsSyncFn` errors, and SQS queue/DLQ depth widgets.

---

## Phase 4 — Simulated DLQ Inspection & Redrive Procedure (0:35 – 0:45)

Practice handling a failed Microsoft Teams sync event in `dev` without touching production data:

```bash
# 1. Retrieve dev TeamsSync DLQ and source queue URLs/ARNs
DLQ_URL=$(aws sqs get-queue-url --queue-name TeamManager-TeamsSync-DLQ-dev --query QueueUrl --output text)
SRC_ARN=$(aws sqs get-queue-attributes \
  --queue-url "$(aws sqs get-queue-url --queue-name TeamManager-TeamsSync-dev --query QueueUrl --output text)" \
  --attribute-names QueueArn --query Attributes.QueueArn --output text)
DLQ_ARN=$(aws sqs get-queue-attributes \
  --queue-url "$DLQ_URL" \
  --attribute-names QueueArn --query Attributes.QueueArn --output text)

# 2. Send a harmless drill payload to the dev DLQ (inspect-only; do NOT redrive synthetic payloads to live Teams)
aws sqs send-message \
  --queue-url "$DLQ_URL" \
  --message-body '{"source":"bus-factor-drill","detail-type":"DrillPing","detail":{"dryRun":true}}'

# 3. Inspect (peek) the DLQ message body & attributes without deleting
aws sqs receive-message \
  --queue-url "$DLQ_URL" \
  --max-number-of-messages 5 \
  --attribute-names All

# 4. Purge or delete the synthetic drill message (capture ReceiptHandle from step 3)
aws sqs delete-message --queue-url "$DLQ_URL" --receipt-handle "<RECEIPT_HANDLE>"
```

**Production Redrive Walkthrough (verbal + console check):**
- [ ] Backup TX located CloudWatch Logs for `/aws/lambda/TeamManager-TeamsSync-dev` to diagnose why a message failed 3 retries (e.g., expired Entra secret or deleted Teams webhook).
- [ ] Backup TX confirmed how to run **SQS → `TeamManager-TeamsSync-DLQ-{stage}` → Start DLQ redrive** (or `aws sqs start-message-move-task --source-arn "$DLQ_ARN" --destination-arn "$SRC_ARN"`) **only after** the root cause is fixed.
- [ ] Synthetic drill message deleted and `TeamManager-TeamsSync-DLQ-dev` depth verified back to `0`.

---

## Phase 5 — Staging (`dev`) Deploy Verification & Rollback / PITR Walkthrough (0:45 – 0:55)

Confirm the Backup TX can safely inspect diff/deploy changes to `dev` and knows how to recover from a bad deploy or accidental data loss:

```bash
# 1. Preview pending CDK changes against dev (zero-risk read-only diff)
cd infra
npx cdk diff --all -c stageName=dev

# 2. (Optional during drill) Deploy a no-op or doc-tagged branch via GitHub Actions on dev,
#    or verify break-glass CLI deploy readiness against dev:
# npx cdk deploy --all -c stageName=dev

# 3. Verify dev API health endpoint responds HTTP 200
curl -fsS https://api-dev.squadlogic.io/health && echo " OK"

# 4. Verify DynamoDB PITR status on prod table (must be ENABLED)
aws dynamodb describe-continuous-backups \
  --table-name TeamManager-Table-prod \
  --query "ContinuousBackupsDescription.PointInTimeRecoveryDescription.PointInTimeRecoveryStatus" \
  --output text
```

- [ ] `npx cdk diff --all -c stageName=dev` ran cleanly and Backup TX explained the output.
- [ ] Verified `https://api-dev.squadlogic.io/health` and confirmed recent GitHub Actions deploy pipeline logs on `dev`.
- [ ] Verified DynamoDB PITR is `ENABLED` on `TeamManager-Table-prod` and walked through restoring to a **new** table (never overwriting in-place).
- [ ] Walked through recovering a `dev` stack stuck in `ROLLBACK_COMPLETE` vs. an existing `prod` stack in `UPDATE_ROLLBACK_COMPLETE` (per [Section 7 of TX Onboarding Runbook](./tx-onboarding-and-deploy.md#recovering-a-stack-stuck-in-rollback_complete)).
- [ ] Confirmed how to revert a bad production deploy (`git revert` on `main` → CI redeploys, or manual `cdk deploy --all -c stageName=prod` from the last known good commit).

---

## Phase 6 — Debrief & Sign-Off Log (0:55 – 1:00)

Record any friction, missing permissions, stale docs, or rotated credentials discovered during the drill as GitHub issues before closing out.

- [ ] Any gaps found during the drill have been filed as issues or fixed immediately in the runbooks.
- [ ] Next quarterly drill date is on both the Primary TX and Backup TX calendars.

### Drill Sign-Off Log

| Drill Date (YYYY-MM-DD) | Primary TX | Backup TX | Duration (min) | Gaps / Follow-Ups Filed | Next Quarterly Drill Date |
|---|---|---|---|---|---|
| _YYYY-MM-DD_ | _Name_ | _Name_ | _60_ | _None / #issue_ | _YYYY-MM-DD_ |

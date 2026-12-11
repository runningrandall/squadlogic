# Lehi MTB 4-Week Coach & Trailhead Pilot Runbook

This runbook defines the structured **4-week field pilot**, weekly QA scorecards, and formal **Go/No-Go exit criteria** for rolling out **SquadLogic** with the Lehi High School MTB coaching staff and 5–10 opt-in pilot families before full-team season launch.

**Related Runbooks:**
- [Google OAuth Sign-In Setup Runbook](./google-oauth-setup.md)
- [Technology Director (TX) Backup Onboarding & Deploy Runbook](./tx-onboarding-and-deploy.md)

---

## Pilot Roles & Participants

| Role | Responsibility During Pilot | Target Count |
|---|---|---|
| **Head Coach / Team Director** | Validates roster readiness, ride-group Two-Adult Rule, Teams communications, and final Go/No-Go approval | 1–2 |
| **Ride Leaders (iOS & Android)** | Installs Trailhead PWA, runs offline check-in/ABCDE/medical card/check-out field tests | 4–6 (mix of iOS Safari & Android Chrome) |
| **Primary TX** | Executes pre-pilot gate, monitors CloudWatch/DLQs, triages pilot defects | 1 |
| **Backup TX** | Confirms alert subscription, shadows weekly health checks, proves zero single-person dependency | 1 |
| **Opt-In Pilot Families** | Tests zero-login Strava 13+ consent, `/goals/intake`, and `.ics` calendar subscription | 5–10 families (riders age 13+ plus 1 age <13 test case) |

---

## Pre-Pilot Gate (Entry Criteria — Complete Before Week 1)

Do not begin Week 1 until every gate item below is verified in production (`https://squadlogic.io`):

- [ ] **Production Deployment Verified:** Latest `main` CI/CD workflow succeeded across `AuthStack`, `InfraStack`, and `FrontendStack`; `https://squadlogic.io` and `https://api.squadlogic.io` respond with HTTP 200 and zero console/CORS errors.
- [ ] **Automated PWA & Security Checks Green:** `pnpm --filter frontend run test` passes all offline IndexedDB, 24-hour medical TTL, sign-out wipe, and PWA manifest/PNG icon verification tests.
- [ ] **Google OAuth Enabled:** `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true` is live on `https://squadlogic.io/login`, Cognito `Google` IdP is active, and Google OAuth Consent Screen is set to **In production** (or all pilot coaches are added as test users).
- [ ] **Backup TX Subscribed to Alerts:** Backup TX has completed [tx-onboarding-and-deploy.md](./tx-onboarding-and-deploy.md) Section 1, confirmed AWS/GitHub/M365 access, and **confirmed subscription** to production CloudWatch/SNS operational alarm emails.
- [ ] **Microsoft Teams Integration Configured:** Channel webhook URLs (`#Announcements`, `#Practices`, `#Races`, `#Coaches`) and Entra App Registration credentials are saved in `/communications` (encrypted in AWS Secrets Manager).
- [ ] **Strava API Credentials Configured:** Strava API app callback domain is set to `squadlogic.io`, and Client ID / Client Secret are saved on `/strava`.
- [ ] **Pilot Practice Event Scheduled:** At least one upcoming practice event is created on `/schedule` with location, start/end time, and session plan populated.

| Gate Sign-Off | Owner | Status (`PASS` / `HOLD`) | Date |
|---|---|---|---|
| Production Deploy & Automated Checks | Primary TX | | |
| Google OAuth Live Verification | Primary TX | | |
| Backup TX Onboarded & Alert-Subscribed | Backup TX | | |

---

## Week 1 — Coach Sign-In, Roster Readiness & Microsoft Teams Dry-Run

**Objective:** Verify all pilot coaches can sign in smoothly via Google OAuth, import real PitZone/Zeffy rosters, enforce the Two-Adult Rule on ride groups, and preview Microsoft Teams sync safely without blasting the full team.

### Step-by-Step Procedure

1. **Coach Google Sign-In & Invite Onboarding:**
   - [ ] Send SquadLogic invite links (`/login?invite=CODE`) to each pilot coach and ride leader.
   - [ ] Have each coach click **Continue with Google** on `https://squadlogic.io/login`, complete 1-click invite acceptance on `/onboarding`, and confirm they land on `/dashboard` with the expected role (`OrgAdmin`, `TeamManager`, or `RideLeader`).
   - [ ] Confirm a `RideLeader` account cannot access admin-only secret settings on `/communications` or `/strava` (RBAC check).
2. **PitZone & Zeffy CSV Roster Import:**
   - [ ] Export current season CSVs from **PitZone** (NICA readiness / medical / emergency contacts) and **Zeffy** (team registration & dues).
   - [ ] Import both CSVs on `/athletes` and confirm rider counts, grade levels, readiness obligations, allergies/medical fields, and guardian contact emails match source records.
3. **Ride-Group Assignment & Two-Adult Rule Guardrail:**
   - [ ] Configure pilot ride groups on `/teams/{teamId}/ride-groups` and assign riders + ride leaders.
   - [ ] Intentionally leave **one test ride group with only 1 ride leader** to verify SquadLogic's **Two-Adult Rule** blocks/flags that group during Teams channel sync.
   - [ ] Assign a second ride leader to the test group and verify the warning clears.
4. **Microsoft Teams Preview Dry Run & Webhook Test Post:**
   - [ ] Open `/communications` and click **Preview Dry Run** under *Roster & Ride-Group Channel Sync*.
   - [ ] Inspect the returned report (`Guests Invited`, `Team Members`, `Channel Adds`, `Skipped Groups`, and `Warnings`) and confirm **zero** live Microsoft Teams mutations occurred.
   - [ ] Use **Quick Post to Teams** to post a test Adaptive Card to `#Coaches` (and optionally `#Practices`), verifying formatting on both desktop Teams and mobile Teams apps.
   - [ ] Confirm the activity appears under **Recent Sync Activity** with status `success`.

### Week 1 QA Scorecard

| Check | Target | Result (`PASS`/`FAIL`) | Notes / Issues |
|---|---|---|---|
| Coach Google Sign-In + Invite Flow | 100% of pilot coaches signed in (<2 min each) | | |
| Role-Based Access (`RideLeader` vs `OrgAdmin`) | Zero unauthorized access | | |
| PitZone + Zeffy CSV Import Accuracy | 100% rider/obligation match | | |
| Two-Adult Rule Guardrail | Group with <2 leaders skipped/flagged | | |
| Teams **Preview Dry Run** | Accurate counts, zero unintended live invites | | |
| Teams Webhook Adaptive Card Post | Delivered cleanly to `#Coaches` in <10s | | |

---

## Week 2 — Offline Trailhead PWA Field Test (iOS Safari & Android Chrome)

**Objective:** Prove the Trailhead PWA installs cleanly to coach home screens, operates 100% offline in zero-signal canyons/trailheads, auto-flushes queued check-ins/incidents idempotently on reconnect, and strictly protects youth medical data via 24-hour TTL and sign-out wipe.

### Step-by-Step Procedure

1. **Install PWA ("Add to Home Screen"):**
   - [ ] **iOS Safari (iPhone):** Navigate to `https://squadlogic.io/trailhead`, tap **Share → Add to Home Screen**, confirm the SquadLogic mountain icon (`180×180`) and title `SquadLogic` appear, then launch from the Home Screen. Verify it opens directly to `/trailhead` in standalone mode (no Safari URL bar) and the mobile header/drawer layout fits cleanly with zero horizontal clipping.
   - [ ] **Android Chrome:** Navigate to `https://squadlogic.io/trailhead`, tap **Install app** (or menu → **Add to Home screen**), verify the adaptive maskable icon renders cleanly on the launcher, and launch in standalone mode.
2. **Pre-Ride Wi-Fi / Cell Cache Load (Before Leaving Service):**
   - [ ] Open the installed SquadLogic PWA while online.
   - [ ] Select the pilot practice event and tap **Refresh Offline Cache**.
   - [ ] Confirm the banner reads `"Trailhead pack & medical cards cached for offline use (auto-expires after 24h)"` and verify the *Medical cache valid until* timestamp appears on the practice card.
3. **Airplane-Mode Trailhead Field Drill (Zero Connectivity):**
   - [ ] Enable **Airplane Mode** on both iOS and Android test phones. Confirm status badge flips to **`Offline Mode`**.
   - [ ] Filter to a ride group and tap **ABCDE**, **Check In**, and **Check Out** across at least 5 riders (confirm touch targets are comfortable one-handed).
   - [ ] Tap **Medical** on a rider with `MED` badge; confirm emergency contact name, clickable `tel:` link, allergies, medical conditions, and medications display offline. Dismiss with Close / backdrop tap.
   - [ ] Tap **Incident** on a test rider, log a minor test incident, submit, and confirm the NICA PitZone reminder is visible and the **`Sync N Pending`** counter increments.
   - [ ] **Cold Reopen Test (Still Offline):** Force-close the PWA completely while still in Airplane Mode, relaunch from the Home Screen icon, and verify the Service Worker (`squadlogic-pwa-v2`) loads `/trailhead`, cached riders remain visible, and pending mutations are still queued.
4. **Reconnect & Idempotent Auto-Flush Verification:**
   - [ ] Turn off **Airplane Mode** (or drive back into cell service).
   - [ ] Verify the badge flips to **`Online`** and pending mutations auto-flush to `0` (`"Synced N offline update(s) to SquadLogic"`).
   - [ ] Repeat once with the PWA closed during reconnect and reopened afterward — verify startup auto-flush drains the queue automatically.
   - [ ] Refresh `/trailhead` and check `/schedule` / attendance history to confirm every ABCDE flag, check-in/check-out timestamp, and test incident persisted with **zero duplicates**.
5. **Medical Card Privacy Guardrails (24-Hour TTL & Sign-Out Wipe):**
   - [ ] **Sign-Out Wipe Test:** Open the mobile menu drawer, tap **Sign out**, then verify in Safari Web Inspector / Chrome DevTools (`Application → IndexedDB → squadlogic-trailhead-offline`) that both `packs` and `outbox` object stores contain **0 records**.
   - [ ] **24-Hour TTL Test:** Cache a practice pack on one coach phone and leave it untouched (without clicking Refresh) for >24 hours; put the phone in Airplane Mode and open `/trailhead`. Confirm the expired medical cards are automatically purged and no longer accessible offline.

### Week 2 QA Scorecard

| Check | iOS Safari (`PASS`/`FAIL`) | Android Chrome (`PASS`/`FAIL`) | Notes / Issues |
|---|---|---|---|
| Add to Home Screen + Branded Icon + Standalone Launch | | | |
| Mobile Layout & Touch Targets (No Crushed Sidebar) | | | |
| Pre-Ride Cache Load & 24h Expiry Display | | | |
| Airplane-Mode ABCDE, Check-In, Check-Out & Incident | | | |
| Airplane-Mode Medical Card & `tel:` Link | | | |
| Cold Reopen While Offline (SW `squadlogic-pwa-v2`) | | | |
| Reconnect Auto-Flush (Zero Duplicate Records) | | | |
| Sign-Out Immediate IndexedDB Wipe | | | |
| 24-Hour Medical Card TTL Auto-Purge | | | |

---

## Week 3 — Family Zero-Login Flows (5–10 Opt-In Families)

**Objective:** Validate all parent/rider touchpoints require **zero family logins**, enforce Strava's 13+ guardian consent and zero-GPS privacy contract, and feel effortless on mobile devices.

### Step-by-Step Procedure

1. **Confirm Zero Family Accounts:**
   - [ ] Remind pilot families they will **not** create a SquadLogic username or password — every family flow uses a signed single-purpose link or `.ics` feed.
2. **Optional Strava 13+ Guardian Consent (`/connect/strava`):**
   - [ ] On `/strava`, generate signed 7-day connect links for 5–10 opted-in pilot riders (age 13+) and send via SMS or Teams to their parent/guardian.
   - [ ] Also generate 1 link for a test rider under age 13 and verify `/connect/strava` blocks authorization with the clear minimum-age notice.
   - [ ] Have pilot guardians open the link on mobile, enter Parent/Guardian Full Name, check the consent box, and complete Strava OAuth (`read,activity:read`).
   - [ ] Confirm the green **"Strava Connected!"** summary displays synced activity count and zero-GPS assurance.
   - [ ] **Zero-GPS Privacy Audit (Primary + Backup TX):** Inspect synced `RiderActivity` items in DynamoDB (or `/strava` dashboard) for pilot riders and verify **only aggregate totals** exist (`date`, `miles`, `elevationFeet`, `movingSeconds`, `sportType`) — confirm **zero** GPS polylines, start/end lat/lng coordinates, or map URLs are stored anywhere.
   - [ ] **Disconnect & Purge Test:** On 1 volunteer test rider, click **Disconnect** on `/strava` and confirm OAuth tokens are revoked and synced activity totals are purged immediately.
3. **Rider Season Goal Check-In (`/goals/intake`):**
   - [ ] Generate signed season goal intake links for the pilot riders and send to families.
   - [ ] Have riders complete the form on mobile phones (selecting `#1 focus`, category tier, days/hours per week, personal statement, and optional skill goal).
   - [ ] Confirm mobile inputs do not cause awkward zoom or numeric-keyboard traps, submission displays the confirmation summary, and **Edit My Goals** lets a rider update their submission cleanly.
   - [ ] Verify submitted goals appear on the coach training dashboard for review.
4. **Team Calendar `.ics` Subscription:**
   - [ ] Share the team `.ics` calendar URL from `/schedule` with pilot families.
   - [ ] Verify subscription works on **Apple Calendar (iOS)**, **Google Calendar**, and **Outlook**, with practice times accurately rendered in **Mountain Time (`America/Denver`)** and trailhead locations/map links included.

### Week 3 QA Scorecard

| Check | Target | Result (`PASS`/`FAIL`) | Notes / Issues |
|---|---|---|---|
| Family Zero-Login Guarantee | 0 family Cognito accounts created | | |
| Strava 13+ Guardian Consent Flow | 5–10 pilot families connected on mobile | | |
| Under-13 Age Gate Enforcement | Blocked cleanly with explanation | | |
| Zero-GPS Privacy Audit | 0 polylines / 0 coordinates stored in DynamoDB | | |
| Strava Disconnect & Purge | Token revoked & activities deleted | | |
| `/goals/intake` Mobile Submission & Edit | 100% pilot riders submitted cleanly | | |
| `.ics` Calendar Subscription (iOS / Google / Outlook) | Accurate MT times & locations | | |

---

## Week 4 — Automated Schedules, Observability & Go/No-Go Sign-Off

**Objective:** Verify unattended background automation, zero dead-letter queue accumulation, backup TX operational readiness, and complete formal Go/No-Go sign-off for full Lehi MTB rollout.

### Step-by-Step Procedure

1. **Daily 5:00 AM MT Strava Sync Verification:**
   - [ ] Inspect CloudWatch Logs for the scheduled Strava sync execution across at least **5 consecutive mornings** (5:00 AM Mountain Time).
   - [ ] Confirm newly recorded pilot rides appear automatically on `/strava` each morning without manual coach intervention.
2. **Friday `#Coaches` Weekly Briefing Verification:**
   - [ ] Confirm the automated Friday weekly briefing posts an Adaptive Card to the Microsoft Teams `#Coaches` channel summarizing 7-day / 30-day team volume and active riders.
   - [ ] Confirm coaches find the briefing accurate and actionable (no stale numbers or broken formatting).
3. **Zero DLQ & Production Health Audit (Run by Backup TX):**
   - [ ] Have the **Backup TX** independently inspect AWS SQS `TeamManager-TeamsSync-DLQ-prod` (and any scheduled worker DLQs) — confirm **0 messages** in flight or available.
   - [ ] Have the **Backup TX** review CloudWatch Logs for `TeamManager-API-prod` and `TeamManager-TeamsSync-prod` over the past 7 days — confirm **0 unhandled 5xx errors** and healthy p95 latency.
   - [ ] Confirm Backup TX knows where to run DLQ redrive and DynamoDB PITR recovery per [tx-onboarding-and-deploy.md](./tx-onboarding-and-deploy.md).
4. **Pilot Retrospective & Defect Triage:**
   - [ ] Collect 5-minute feedback from pilot coaches and families.
   - [ ] Classify every finding as **P0 (Launch Blocker)**, **P1 (Fix Before Full Rollout)**, or **P2 (Post-Launch Backlog)**.

### Week 4 QA Scorecard

| Check | Target | Result (`PASS`/`FAIL`) | Notes / Issues |
|---|---|---|---|
| Daily 5:00 AM MT Strava Sync | >=5 consecutive clean runs | | |
| Friday `#Coaches` Weekly Teams Briefing | Delivered automatically & formatted cleanly | | |
| SQS Dead-Letter Queues (`TeamsSyncDLQ`) | **0 messages** | | |
| CloudWatch API / Worker Errors | **0 unresolved 5xx errors** | | |
| Backup TX Independent Health Audit | Completed solo without Primary TX | | |

---

## Formal Pilot Exit Criteria & Go/No-Go Sign-Off

SquadLogic is **GO for full Lehi MTB team launch** when ALL mandatory exit criteria below are met:

- [ ] **Zero Open P0 / P1 Defects** across authentication, offline Trailhead PWA, Microsoft Teams sync, Strava privacy, or scheduled jobs.
- [ ] **100% Coach Onboarding Success:** All pilot coaches/ride leaders signed in via Google OAuth and completed at least one real practice check-in using the installed Trailhead PWA.
- [ ] **Offline & Privacy Guardrails Proven in the Field:** Both iOS Safari and Android Chrome passed Airplane-Mode check-in/out + reconnect auto-flush + 24h TTL + sign-out IndexedDB wipe.
- [ ] **Two-Adult Rule & Zero-GPS Privacy Verified:** Confirmed in live dry-run/sync and DynamoDB spot check.
- [ ] **Automated Operations Healthy:** Daily 5:00 AM MT Strava sync and Friday `#Coaches` briefing ran automatically with **0 DLQ messages**.
- [ ] **Bus Factor >= 2:** Backup TX successfully executed weekly observability/DLQ checks and alert routing independently.

### Go / No-Go Decision Table

| Stakeholder | Name | Decision (`GO` / `NO-GO`) | Date | Blocking Conditions / Notes |
|---|---|---|---|---|
| **Head Coach** | | | | |
| **Team Director** | | | | |
| **Primary TX** | | | | |
| **Backup TX** | | | | |

> **If `GO`:** Run **Run Live Sync** in `/communications` (after a final **Preview Dry Run**) to invite the full season roster to Microsoft Teams, share the `.ics` feed and optional Strava/Goal links with all families, and archive this completed scorecard in the team ops folder.
>
> **If `NO-GO`:** Hold full-team Teams live sync, assign owners to every P0/P1 blocker, and re-verify only the failed week's scorecard before re-signing.

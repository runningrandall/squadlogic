# SquadLogic Mobile App Store & Google Play Release Runbook

This runbook covers end-to-end setup, signing, Cognito Sign in with Apple configuration, Universal Links verification, Privacy / Data Safety declarations, App Review compliance, and EAS Build & Submit operations for **SquadLogic** (`io.squadlogic.app`).

---

## 1. Prerequisites & Store Accounts

| Platform | Required Enrollment | Identifier |
|---|---|---|
| **Apple App Store / TestFlight** | Apple Developer Program (\$99/yr — Organization recommended for multi-admin App Store Connect access) | Bundle ID: `io.squadlogic.app` |
| **Google Play** | Google Play Console Developer Account (\$25 one-time; personal accounts require 12+ closed testers for 14 days before production) | Package: `io.squadlogic.app` |
| **Expo Application Services (EAS)** | Expo account linked to `@squadlogic/mobile` (`eas init` to populate `EAS_PROJECT_ID`) | Slug: `squadlogic`, Scheme: `squadlogic://` |

### Apple Developer Portal Capabilities (`io.squadlogic.app`)
Enable the following capabilities on the `io.squadlogic.app` App ID:
1. **Sign in with Apple** (Primary App ID)
2. **Associated Domains** (`applinks:squadlogic.io`, `applinks:dev.squadlogic.io`)
3. **Push Notifications** (APNs key managed via EAS Credentials)
4. **Face ID** (declared via `NSFaceIDUsageDescription` in `mobile/app.config.ts`)

Also create:
- **Services ID** (e.g., `io.squadlogic.auth`) with **Sign in with Apple** enabled:
  - Domains: `auth.squadlogic.io`, `auth.dev.squadlogic.io` (your Cognito custom or prefix domain)
  - Return URLs: `https://<cognito-domain>/oauth2/idpresponse`
- **Sign in with Apple Private Key (`.p8`)**: record the **Key ID**, **Team ID**, and `.p8` key contents.
- **App Store Connect App Record**: create the `SquadLogic` iOS app bound to `io.squadlogic.app` and record its numeric **App Store Connect App ID (`ASC_APP_ID`)**.

### Google Play Console Setup (`io.squadlogic.app`)
1. Create the `SquadLogic` app in Google Play Console and enable **Play App Signing**.
2. Copy the **App signing key certificate SHA-256 fingerprint** (and upload key SHA-256 for internal testing) for `ANDROID_SHA256_CERT_FINGERPRINTS`.
3. Create a Google Cloud Service Account with **Release Manager** access in Google Play Console, generate a JSON key, and store its raw JSON in GitHub Actions secret `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`.

---

## 2. Sign in with Apple Cognito CDK Configuration

`AuthStack` (`infra/lib/auth-stack.ts`) conditionally provisions `UserPoolIdentityProviderApple` when all four Apple CDK context parameters are supplied.

### Required GitHub Actions Secrets (`dev` & `production` environments)

| Secret / Variable | Scope | Purpose |
|---|---|---|
| `APPLE_CLIENT_ID` | Secret | Apple Services ID (e.g., `io.squadlogic.auth`) |
| `APPLE_TEAM_ID` | Secret | 10-character Apple Developer Team ID (also used for AASA & EAS Submit) |
| `APPLE_KEY_ID` | Secret | 10-character Sign in with Apple `.p8` Key ID |
| `APPLE_PRIVATE_KEY` | Secret | Raw `.p8` private key contents |
| `ASC_APP_ID` | Secret | Numeric App Store Connect App ID for TestFlight submission |
| `EXPO_TOKEN` | Secret | Expo access token with EAS Build & Submit scope |
| `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` | Secret | Raw JSON key for Google Play Internal Testing upload |
| `EAS_PROJECT_ID` | Repository Variable | UUID returned by `eas init` inside `mobile/` |
| `EXPO_PUBLIC_API_URL` | Environment Variable | `https://api.dev.squadlogic.io` (dev) or `https://api.squadlogic.io` (prod) |
| `EXPO_PUBLIC_COGNITO_USER_POOL_ID` | Environment Variable | Cognito User Pool ID from `TeamManager-Auth-<stage>` |
| `EXPO_PUBLIC_COGNITO_CLIENT_ID` | Environment Variable | Cognito App Client ID from `TeamManager-Auth-<stage>` |
| `EXPO_PUBLIC_COGNITO_DOMAIN` | Environment Variable | Cognito Hosted UI domain from `TeamManager-Auth-<stage>` |

### Manual CDK Deploy Command (Sign in with Apple Enabled)
```bash
cd infra
npx cdk deploy TeamManager-Auth-dev \
  -c stageName=dev \
  -c googleClientId="$GOOGLE_CLIENT_ID" \
  -c googleClientSecret="$GOOGLE_CLIENT_SECRET" \
  -c appleClientId="$APPLE_CLIENT_ID" \
  -c appleTeamId="$APPLE_TEAM_ID" \
  -c appleKeyId="$APPLE_KEY_ID" \
  -c applePrivateKey="$APPLE_PRIVATE_KEY" \
  --require-approval never
```

Verify the stack output `AppleAuthEnabled=true` and confirm `NEXT_PUBLIC_APPLE_AUTH_ENABLED=true` is injected into the Next.js frontend build.

---

## 3. Universal Links & Android App Links Verification

The Next.js frontend serves the domain verification files directly:
- **iOS AASA:** `https://squadlogic.io/.well-known/apple-app-site-association` (reads `APPLE_TEAM_ID` env var; returns `<APPLE_TEAM_ID>.io.squadlogic.app`)
- **Android Asset Links:** `https://squadlogic.io/.well-known/assetlinks.json` (reads comma-separated `ANDROID_SHA256_CERT_FINGERPRINTS` env var for `io.squadlogic.app`)

Verify after deployment:
```bash
curl -fsS -i https://squadlogic.io/.well-known/apple-app-site-association
curl -fsS -i https://squadlogic.io/.well-known/assetlinks.json
```
Both MUST return HTTP `200`, `Content-Type: application/json`, and valid JSON with zero redirects.

---

## 4. Apple Privacy Nutrition Labels & Google Play Data Safety Matrix

SquadLogic does **not** use advertising SDKs, IDFA, or third-party cross-app tracking.

| Data Category | Collected | Linked to User | Used for Tracking | Purpose & Storage Notes |
|---|---|---|---|---|
| **Contact Info (Name, Email, Phone)** | Yes | Yes | No | App Functionality — Cognito identity, staff/parent/athlete roster, SES invitations |
| **User Content (Chat Messages, Event Notes)** | Yes | Yes | No | App Functionality — SafeSport team channels & supervised threads (`FR-027`); immutable soft-delete audit trail |
| **Health / Medical Info (Allergies, Emergency Contacts, Medical Conditions)** | Yes (staff/parent entered) | Yes | No | App Functionality — Trailhead emergency readiness; cached offline only for `RideLeader`+ with 24h TTL and **Face ID / Biometric Gate** (`BiometricMedicalGate`) |
| **Identifiers (User ID, Expo Push Device Token)** | Yes | Yes | No | App Functionality — Auth & push notification delivery via `/me/devices` (`FR-028`) |
| **Diagnostics (Crash / Error Logs)** | Optional | No | No | App stability & server-side CloudWatch logs |
| **Location / Advertising / Financial** | No | No | No | Not collected |

### Age Rating & Youth Safety Guidance
- **Target Age Rating:** **12+ (App Store)** / **Teen (Google Play)** — SquadLogic includes moderated team messaging (`Unrestricted Web Access: No`, `User-Generated Content` with reporting/blocking).
- **COPPA Compliance (`FR-026`):** Athlete accounts are fail-closed blocked below age 13 (`422 COPPA_UNDER_13` computed from UTC Date of Birth). Under-13 riders participate exclusively via their linked `Parent` account.
- **SafeSport Messaging (`FR-027`):** Zero 1-on-1 adult↔minor direct messages exist anywhere in the API or UI; every staff↔athlete thread automatically attaches all linked `Parent` accounts (`422 SAFESPORT_SUPERVISION_REQUIRED` if no parent is linked).

---

## 5. App Store Review Guidelines Pre-Flight Checklist

Verify every item before clicking **Submit for Review** in App Store Connect or promoting a Google Play track:

- [ ] **Guideline 1.2 (User-Generated Content / Chat):**
  - Unauthenticated `/terms` and `/privacy` URLs are reachable at `https://squadlogic.io/terms` and `https://squadlogic.io/privacy`.
  - Users can **Report** messages (`POST /teams/:teamId/chat/messages/:messageId/report`), **Mute** channels, and **Block** other users (`PUT /teams/:teamId/chat/moderation`) directly inside the mobile Chat screen.
  - Team admins review reported messages within 24 hours.
- [ ] **Guideline 4.2 (Minimum Functionality — Native Value):**
  - Native SQLite offline engine (`OfflineStoreEngine` + `MobileSqliteStorageAdapter`) works in Airplane Mode for Trailhead Check-In and Lap Tapper.
  - Face ID / Touch ID (`BiometricMedicalGate`) protects cached youth athlete medical cards and re-locks on background/team switch.
  - Native haptics (`LapHaptics`) fire on Lap Tapper splits.
  - Native push notifications (`MobilePushClient`) deep-link directly into team chat threads and schedule updates.
- [ ] **Guideline 4.8 (Sign in with Apple):**
  - **Continue with Apple** is offered alongside **Continue with Google** on both mobile (`MobileAuthClient` via `ASWebAuthenticationSession`) and web (`/login`).
  - Apple `Hide My Email` relay addresses (`@privaterelay.appleid.com`) are accepted by the Pre-Sign-Up Lambda (`infra/lib/lambdas/pre-sign-up.ts`).
- [ ] **Guideline 5.1.1(v) (In-App Account Deletion):**
  - **Account -> Delete Account** requires typing `DELETE`, unregisters the push token, calls `DELETE /me/account`, wipes all local offline caches (`offlineStore.wipeAll()`), locks biometric state, and clears `expo-secure-store`.
  - Sole `OrgAdmin` accounts receive a clear `409` transfer-admin message without corrupting local state.

---

## 6. App Review Demo Reviewer Account Setup

Apple & Google reviewers MUST be able to sign in and test every tab without waiting for a real race or email invite:

1. Provision two pre-seeded non-production review accounts in the target environment (never using personal data of real minors):
   - **Staff Reviewer (`RideLeader` / `TeamAdmin`):** `reviewer.coach@squadlogic.io` — belongs to sample team `Wasatch Trail Demo Squad` with sample practices, a sample Race Day event, 6 synthetic sample riders (with sample allergy cards), and pre-populated `#announcements` & `#general` channels.
   - **Family Reviewer (`Parent`):** `reviewer.parent@squadlogic.io` — linked to 1 synthetic sample rider so reviewers can verify role-gated tabs (`Chat`, `Schedule`, `Account` only; `Trailhead` & `Lap Tapper` hidden) and SafeSport Supervised Threads.
2. Provide both credentials plus a disposable test account (`reviewer.delete-test@squadlogic.io`) in **App Review Information -> Sign-In Information** so reviewers can exercise **Delete Account** end-to-end without deleting the primary review account.
3. Add a brief reviewer note explaining: *"Trailhead Check-In (Face ID medical cards) and Lap Tapper (haptics) are visible when signed in as `reviewer.coach@squadlogic.io`; Parent/Family experience is visible under `reviewer.parent@squadlogic.io`."*

---

## 7. Running EAS Builds & Submissions

### Via GitHub Actions (`.github/workflows/mobile-eas.yml`)
1. **Preview Build (Internal QA / Simulator / APK):**
   - Go to **Actions -> Mobile EAS Build & Submit -> Run workflow**.
   - Select `platform: all` (or `ios` / `android`), `profile: preview`, `submit: false`.
2. **Production Build + TestFlight / Google Play Internal Testing:**
   - Either run **workflow_dispatch** with `profile: production` and `submit: true`, **or** push a signed release tag:
     ```bash
     git tag mobile-v1.0.0
     git push origin mobile-v1.0.0
     ```
   - The workflow first runs the full `@squadlogic/shared` & `@squadlogic/mobile` lint, typecheck, unit test, and `quoin validate --strict` gate before invoking `eas build` and `eas submit`.

### Local Developer Commands
```bash
cd mobile
# Hydrate native Expo dependencies from expo-deps.json on a dev workstation, then:
npx eas build --platform ios --profile preview
npx eas build --platform android --profile preview
npx eas submit --platform ios --profile production --latest
npx eas submit --platform android --profile production --latest
```

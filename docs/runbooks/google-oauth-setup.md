# Google OAuth Sign-In Setup Runbook

SquadLogic uses **Amazon Cognito** as the OAuth broker for **Sign in with Google**, with automatic email-based account linking (`PreSignUp` Lambda trigger) so existing email/password users keep their organization, team, and role when switching to Google Sign-In.

---

## 1. Create a Google Cloud OAuth 2.0 Client

1. Open [Google Cloud Console → APIs & Services → Credentials](https://console.cloud.google.com/apis/credentials).
2. Select (or create) a project (e.g., `SquadLogic`).
3. If prompted, configure the **OAuth consent screen** (`External`):
   - **App name:** `SquadLogic`
   - **User support email:** your team admin email
   - **Authorized domains:** `squadlogic.io` and `amazoncognito.com`
   - **Scopes:** `openid`, `email`, `profile`
4. Go to **Credentials → + Create Credentials → OAuth client ID**:
   - **Application type:** `Web application`
   - **Name:** `SquadLogic Cognito Web Client`
   - **Authorized JavaScript origins:**
     - `https://dev.squadlogic.io`
     - `https://squadlogic.io`
     - `http://localhost:3000`
   - **Authorized redirect URIs (Cognito IdP callback endpoints):**
     - `https://teammanager-dev.auth.us-east-1.amazoncognito.com/oauth2/idpresponse`
     - `https://teammanager-prod.auth.us-east-1.amazoncognito.com/oauth2/idpresponse`
5. Click **Create** and copy the **Client ID** and **Client Secret**.

> **Note:** In Google OAuth Consent Screen, switch **Publishing status** to **In production** (or add test users while in Testing mode) so coaches and ride leaders can sign in without being blocked by Google's test-user allowlist.

---

## 2. Add Secrets to GitHub Actions

Add the Google credentials as GitHub Repository Secrets (so both `dev` and `production` CI/CD workflows receive them):

```bash
gh secret set GOOGLE_CLIENT_ID --repo runningrandall/squadlogic
gh secret set GOOGLE_CLIENT_SECRET --repo runningrandall/squadlogic
```

Or in GitHub UI: **Settings → Secrets and variables → Actions → Repository secrets**.

---

## 3. Verify GitHub Environment Variables (`squadlogic.io`)

Ensure the `production` GitHub Environment variables point to `squadlogic.io`:

- `dev` environment:
  - `APP_URL` = `https://dev.squadlogic.io/`
  - `API_URL` = `https://api-dev.squadlogic.io`
- `production` environment:
  - `APP_URL` = `https://squadlogic.io/`
  - `API_URL` = `https://api.squadlogic.io`

---

## 4. Deploy & Verify

1. Re-run `Deploy Dev` (open/push to `dev` → `main` PR) or `Deploy Prod` (merge to `main`).
2. CDK automatically:
   - Creates the `Google` Identity Provider in Cognito (`TeamManager-Auth-<stage>`).
   - Enables `Google` on the User Pool Client alongside `COGNITO`.
   - Sets `GoogleAuthEnabled=true` → `NEXT_PUBLIC_GOOGLE_AUTH_ENABLED=true` during the frontend build.
3. Visit `https://dev.squadlogic.io/login` (or `https://squadlogic.io/login`) and click **Continue with Google**:
   - **Existing email/password user:** Automatically linked to their existing org, team, and role → lands on `/dashboard`.
   - **Invited coach/ride leader:** Lands on `/onboarding` with their email-matched invitation ready for 1-click acceptance (or pre-filled from `/login?invite=CODE`).
   - **New Head Coach:** Lands on `/onboarding` and can create a new Organization & Team in 30 seconds as `OrgAdmin`.

---
id: FR-025
title: "Account settings, public privacy & terms pages, and self-service account deletion"
type: FR
relationships:
  - target: "ix://squadlogic/squadlogic/US-008"
    type: "satisfies"
  - target: "ix://squadlogic/squadlogic/FR-021"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-024"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/NFR-003"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/ADR-004"
    type: "traces_to"
---

# [FR-025] Account settings, public privacy & terms pages, and self-service account deletion

## Description

To satisfy Apple App Store Guideline 5.1.1(v), Google Play Data Safety / Account Deletion policy, and user privacy expectations, SquadLogic SHALL publish publicly accessible `/privacy` and `/terms` pages (linked from login, onboarding, and account settings) and provide an authenticated `/settings/account` page allowing users to view their profile/memberships, choose their appearance theme (`System` / `Light` / `Dark`), and initiate permanent self-service account deletion via `DELETE /me/account`.

## Inputs

- Verified Cognito request identity (`userId`, `cognitoUsername`, `organizationId`, `userEmail`, `userGroups`)
- Confirmation payload `{ confirmation: 'DELETE' }` on `DELETE /me/account`
- Existing `OrgAccessService` / Cognito organization membership list, `CoachEntity`, `TeamMemberEntity`, and `UserTeamAccessEntity` rows

## Outputs

- Public unauthenticated routes `/privacy` (Privacy Policy covering staff accounts, youth athlete data handling, COPPA 13+ gate, Strava integration, offline medical cards, and account deletion instructions) and `/terms` (Terms of Service covering authorized staff usage, NICA/SafeSport expectations, and acceptable use)
- Authenticated `DELETE /me/account` endpoint returning `200 { deleted: true }` (or `409 Conflict` if the caller is the last remaining `OrgAdmin` of an organization, or `400 ValidationError` if confirmation text is missing/invalid)
- Authenticated `/settings/account` page displaying account profile, organization & team roles, `ThemeSelector`, legal links, and a native `<dialog>` **Delete Account** confirmation flow that awaits offline IndexedDB & local storage cleanup before redirecting to `/login`

## Behavior

- `/privacy` and `/terms` SHALL be publicly accessible without authentication and linked from `/login`, `/onboarding`, and `/settings/account`.
- When `DELETE /me/account` is called with `{ confirmation: 'DELETE' }`, the backend SHALL verify whether the caller is the sole remaining `OrgAdmin` in their `organizationId` (when `organizationId` is present); if so, it SHALL reject the request with `409 Conflict` instructing the user to promote another `OrgAdmin` first, making zero mutations.
- When `DELETE /me/account` is permitted, the backend SHALL:
  1. Soft-revoke all active `UserTeamAccess` rows for `(organizationId, userId)` (if `organizationId` is set).
  2. Unlink `userId` and deactivate active `TeamMember` rows on any `Coach` record linked to `userId` in `organizationId` (preserving historical attendance/incident references without breaking roster integrity).
  3. Invoke Cognito `AdminUserGlobalSignOut` (best-effort) followed by `AdminDeleteUser` for `cognitoUsername` (when `COGNITO_USER_POOL_ID` is configured).
  4. Publish an `AccountDeleted` domain event (best-effort) and return `200 { deleted: true }`.
- CDK `InfraStack` SHALL grant `cognito-idp:AdminDeleteUser` scoped strictly to `props.userPoolArn` on `BackendFn`.
- In `/settings/account`, completing account deletion SHALL call `DELETE /me/account`, clear all offline IndexedDB caches (`trailhead-offline-db` and `lap-tapper-offline-db`) and persisted `lastSelectedTeamId` keys, sign out Amplify locally, and redirect to `/login`.

## Acceptance Criteria

| ID | Criteria | Verification |
|---|---|---|
| FR-025-AC-1 | `DELETE /me/account` rejects missing/invalid confirmation (`400`) and rejects the last remaining `OrgAdmin` in an organization (`409 Conflict`) without modifying DynamoDB or Cognito. | Test |
| FR-025-AC-2 | `DELETE /me/account` soft-revokes active `UserTeamAccess` rows, unlinks/deactivates linked `Coach` team memberships, invokes Cognito `AdminUserGlobalSignOut` and `AdminDeleteUser`, publishes `AccountDeleted`, and returns `200 { deleted: true }`. | Test |
| FR-025-AC-3 | CDK `InfraStack` grants `cognito-idp:AdminDeleteUser` scoped to the Cognito User Pool ARN on `BackendFn`. | Test |
| FR-025-AC-4 | Public `/privacy` and `/terms` pages render SquadLogic youth-data, Strava, medical-card, and account-deletion policies without requiring authentication and are linked from `/login` and `/settings/account`. | Test |
| FR-025-AC-5 | `/settings/account` renders user profile, `ThemeSelector`, and a native `<dialog>` **Delete Account** confirmation flow requiring `DELETE` input, calling `DELETE /me/account`, clearing offline storage, signing out, and redirecting to `/login`. | Test |

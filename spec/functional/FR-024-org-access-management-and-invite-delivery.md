---
id: FR-024
title: "Organization-level access management, coach account/invite status, and SES invite delivery"
type: FR
relationships:
  - target: "ix://squadlogic/squadlogic/US-008"
    type: "satisfies"
  - target: "ix://squadlogic/squadlogic/US-007"
    type: "satisfies"
  - target: "ix://squadlogic/squadlogic/FR-019"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-021"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/ADR-004"
    type: "traces_to"
---

# [FR-024] Organization-level access management, coach account/invite status, and SES invite delivery

## Description

The system SHALL provide organization administrators with the ability to inspect every staff member's organization-level Cognito role, linked account status, and pending invitation status, update or revoke an existing user's organization-level role (`OrgAdmin`, `OrgManager`, `OrgUser`, or `null` for team-only access) with self-lockout and last-`OrgAdmin` protection plus immediate Cognito session invalidation, and deliver/resend staff invitation emails via AWS SES while preserving copyable invite links.

## Inputs

- Verified Cognito request identity (`userId`, `organizationId`, `userGroups`, `userRole`)
- Target `:userId` and `{ orgRole: 'OrgAdmin' | 'OrgManager' | 'OrgUser' | null }` payload on `PUT /org-access/:userId`
- Target `:id` on `POST /invitations/:id/resend`
- Cognito User Pool membership & attributes for users in `request.organizationId`
- Organization `CoachEntity` profiles, `InvitationEntity` records, and `UserTeamAccessEntity` rows
- Organization SES sender configuration (from `OrgSecrets` if configured, or `SES_FROM_EMAIL`) and `APP_URL`

## Outputs

- `GET /org-access` returning `{ items: OrgAccessMember[] }` with `userId`, `username`, `email`, `orgRole` (`OrgAdmin` | `OrgManager` | `OrgUser` | `null`), `enabled`, `coachId`, and `teamRoles`
- `PUT /org-access/:userId` updating Cognito org-level groups (preserving active `UserTeamAccess` team roles and reconciling highest remaining team group), calling `AdminUserGlobalSignOut` on demotion or revocation, and returning the updated `OrgAccessMember`
- `POST /invitations` best-effort SES email delivery returning `{ ...invitation, emailSent: boolean, emailError?: string }`
- `POST /invitations/:id/resend` delivering an invitation email for a `pending` email-bound invitation and returning `{ invitationId, email, emailSent, messageId? }`
- Coach directory (`All Coaches & Invites` and `/teams/[teamId]/coaches`) and coach detail (`/coaches/[coachId]`) UI displaying account/invite status (`Account Active`, `Invite Pending`, `Not Invited`), inline `Org Role` management & revocation (`OrgAdmin`/`SuperAdmin`), and **Resend Email** / **Invite** actions

## Behavior

- When `GET /org-access` is called by `SuperAdmin`, `OrgAdmin`, or `OrgManager`, the backend SHALL list Cognito users whose `custom:organizationId` equals `request.organizationId` (never leaking users from other organizations) with their resolved `orgRole` (`OrgAdmin`, `OrgManager`, `OrgUser`, or `null`), active `UserTeamAccess` team roles, and linked `coachId` if present. Non-org-wide callers SHALL receive `403 Forbidden`.
- When `PUT /org-access/:userId` is called by `SuperAdmin` or `OrgAdmin`, the backend SHALL verify that the target user belongs to `request.organizationId` (returning `404 NotFound` otherwise), remove any existing managed org role groups (`OrgAdmin`, `OrgManager`, `OrgUser`) that differ from the requested `orgRole`, add the requested `orgRole` group if non-null, and if `orgRole` is `null` ensure the user's highest remaining active `UserTeamAccess` team role group is assigned in Cognito without removing their active team memberships.
- When `PUT /org-access/:userId` attempts to demote or revoke the caller's own `OrgAdmin` role (self-lockout) OR demote/revoke the last remaining `OrgAdmin` in the organization, the backend SHALL reject the request with `409 Conflict` and make zero Cognito mutations.
- When `PUT /org-access/:userId` revokes (`orgRole: null`) or demotes an existing user's `orgRole`, the backend SHALL invoke Cognito `AdminUserGlobalSignOut` so the user's refresh tokens are invalidated immediately; if `AdminUserGlobalSignOut` fails or Cognito is unconfigured in local dev/test, the update SHALL log a warning and still complete.
- When `POST /invitations` creates a `pending` invitation with an `email`, or when `POST /invitations/:id/resend` is called on a `pending` email-bound invitation by a caller satisfying the strict subset visibility rule (`FR-019-AC-5`), the backend SHALL attempt to send a formatted SquadLogic invitation email via `EmailGatewayPort` (`SesEmailAdapter`) containing the invite link (`${APP_URL}/login?invite=${code}`), invite code, organization name, and assigned teams/roles. `POST /invitations` SHALL treat SES errors as non-fatal (`emailSent: false, emailError`) so copyable invite links always remain available, whereas `POST /invitations/:id/resend` SHALL reject non-pending or non-email invitations with `400 ValidationError`.
- In the frontend, **All Coaches & Invites** (`/coaches`), `/coaches/[coachId]`, and `/teams/[teamId]/coaches` SHALL display each coach's account & invite status (`Account Active`, `Invite Pending`, or `Not Invited`) plus current `Org Role` badge, allow `OrgAdmin`/`SuperAdmin` to update or revoke a linked user's `orgRole` (with self-protection in the UI), allow 1-click **Invite** on uninvited coaches (pre-filling `TeamInvitationsPanel`), and show a **Resend Email** button on pending email-bound invitations.

## Acceptance Criteria

| ID | Criteria | Verification |
|----|----------|--------------|
| FR-024-AC-1 | `GET /org-access` returns only users in `request.organizationId` with their Cognito `orgRole`, linked `coachId`, and active team roles for `OrgAdmin`/`OrgManager`/`SuperAdmin`, and rejects non-org-wide callers with `403`. | Test |
| FR-024-AC-2 | `PUT /org-access/:userId` updates or revokes (`orgRole: null`) a same-org user's org-level Cognito groups while preserving active `UserTeamAccess` team roles, and rejects non-`OrgAdmin` callers (`403`) and cross-org users (`404`). | Test |
| FR-024-AC-3 | `PUT /org-access/:userId` rejects self-demotion/self-revocation and demoting/revoking the last remaining `OrgAdmin` with `409 Conflict` without modifying Cognito. | Test |
| FR-024-AC-4 | `PUT /org-access/:userId` invokes `AdminUserGlobalSignOut` when revoking or demoting a user's `orgRole`, and CDK `InfraStack` grants `cognito-idp:AdminUserGlobalSignOut` plus `APP_URL`/`SES_FROM_EMAIL` to `BackendFn`. | Test |
| FR-024-AC-5 | `POST /invitations` sends a best-effort SES invite email for email-bound invitations (reporting `emailSent`), and `POST /invitations/:id/resend` resends pending email-bound invitations while enforcing `canManageInvitation` and rejecting revoked/accepted/no-email invitations. | Test |
| FR-024-AC-6 | Frontend `/coaches`, `/coaches/[coachId]`, `/teams/[teamId]/coaches`, and `TeamInvitationsPanel` display coach account/invite status (`Account Active`, `Invite Pending`, `Not Invited`), `OrgAdmin` org-role update/revoke controls, pre-filled **Invite**, and **Resend Email** actions. | Test |

---
id: FR-020
title: "Invitation acceptance auto-provisioning for profiles and multi-team memberships"
type: FR
relationships:
  - target: "ix://squadlogic/squadlogic/US-008"
    type: "satisfies"
  - target: "ix://squadlogic/squadlogic/FR-019"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-021"
    type: "depends_on"
---

# [FR-020] Invitation acceptance auto-provisioning for profiles and multi-team memberships

## Description

When a user accepts an invitation via `POST /invitations/accept`, the system SHALL idempotently provision or link the user's organization directory profile (`Coach` or `Athlete`), upsert `TeamMember` and `UserTeamAccess` records for every team assignment in the invitation, preserve any pre-existing memberships on unrelated teams, and update Cognito group/organization assignment.

## Inputs

- Authenticated user context (`userId`, `username`, `email`, optional `firstName`/`lastName`)
- Invitation `code` submitted to `POST /invitations/accept`

## Outputs

- Acceptance response containing `organizationId`, `organizationName`, `orgRole`, highest effective `role`, and `teamAssignments: Array<{ teamId, teamName, role }>`
- Persisted `UserTeamAccess`, `Coach` or `Athlete`, and `TeamMember` records in DynamoDB
- `InvitationAccepted` domain event published to EventBridge with full `teamAssignments`

## Behavior

- When `POST /invitations/accept` is called, the backend SHALL verify that the invitation exists, has status `pending`, is not expired (`expiresAt > now`), has `useCount < maxUses`, and matches the caller's email (case-insensitively) whenever `invitation.email` is set; if any check fails, then the backend SHALL reject with HTTP `400`, `403`, or `404` and mutate no records.
- When an invitation contains one or more staff roles (`OrgAdmin`, `OrgManager`, `OrgUser`, `TeamAdmin`, `TeamManager`, `RideLeader`, `TeamUser`), the acceptance service SHALL look up an existing `Coach` in `organizationId` matching the user's email (case-insensitively) and create a new `Coach` profile if none exists, preventing duplicate profiles.
- When an invitation assigns exclusively the `Athlete` role, the acceptance service SHALL look up an existing `Athlete` in `organizationId` matching the user's email (case-insensitively) and create a new `Athlete` profile if none exists, preventing duplicate profiles.
- For every `{ teamId, role }` in the invitation's normalized `teamAssignments`, the acceptance service SHALL upsert an active `UserTeamAccess` record `(organizationId, userId, teamId, role)` and upsert an active `TeamMember` record linking the provisioned `coachId` or `athleteId` to `teamId` with the mapped roster role (`TeamAdmin` -> `head_coach`, `TeamManager` -> `manager`, `RideLeader`/`TeamUser` -> `assistant_coach`, `Athlete` -> `player`).
- When an existing member of `team-a` accepts a new invitation for `team-b`, the acceptance service SHALL preserve the existing `team-a` `UserTeamAccess` and `TeamMember` records unchanged while adding `team-b`.
- When updating Cognito via `IdentityProviderPort.assignUserOrganization`, the acceptance service SHALL assign `organizationId` and the highest effective Cognito group across the user's org role and all active team assignments (setting `teamId` only when the user has a single team assignment, leaving it unset for multi-team users).
- The onboarding confirmation page (`/onboarding`) SHALL list every team and per-team role provisioned upon acceptance and offer direct navigation into the accepted team workspace(s).

## Acceptance Criteria

| ID | Criteria | Verification |
|----|----------|--------------|
| FR-020-AC-1 | Given a valid two-team invitation (`team-a` as `TeamAdmin`, `team-b` as `RideLeader`) for `maya@example.com`, when Maya accepts it, then exactly one `Coach` record, two `TeamMember` records (`head_coach` on `team-a`, `assistant_coach` on `team-b`), and two `UserTeamAccess` records exist in `organizationId`. | Test |
| FR-020-AC-2 | Given a valid two-team invitation assigning `Athlete` on `team-a` and `team-b`, when accepted by a new user, then exactly one `Athlete` profile, two `TeamMember` records (`player`), and two `UserTeamAccess` records are created. | Test |
| FR-020-AC-3 | Given Coach Alex already exists in `organizationId` with active membership on `team-a`, when Alex accepts an invitation for `team-b` as `TeamManager`, then no duplicate `Coach` is created, `team-a` membership remains active, and `team-b` membership is added. | Test |
| FR-020-AC-4 | Given an email-bound invitation for `maya@example.com`, when a different user (`other@example.com`) attempts to accept it, then the backend returns HTTP `403 Forbidden` and creates zero `Coach`, `Athlete`, `TeamMember`, or `UserTeamAccess` records. | Test |
| FR-020-AC-5 | Given an expired, revoked, or exhausted (`useCount >= maxUses`) invitation, when `POST /invitations/accept` is called, then the backend returns HTTP `400 Bad Request` and mutates zero records. | Test |

## Dependencies

- **Upstream**: [US-008](../usecase/US-008-auto-provision-and-team-scoped-access.md), [FR-019](./FR-019-multi-team-invitations-with-per-team-roles.md)
- **Downstream**: [FR-021](./FR-021-per-team-authorization-and-scoping.md), [NFR-006](../non-functional/NFR-006-team-boundary-isolation-and-migration.md)

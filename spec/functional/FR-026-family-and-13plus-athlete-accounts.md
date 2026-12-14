---
id: FR-026
title: "Parent & COPPA-gated 13+ Athlete accounts, guardian links, and family onboarding"
type: FR
relationships:
  - target: "ix://squadlogic/squadlogic/US-008"
    type: "satisfies"
  - target: "ix://squadlogic/squadlogic/FR-019"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-021"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-023"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/ADR-005"
    type: "traces_to"
---

# [FR-026] Parent & COPPA-gated 13+ Athlete accounts, guardian links, and family onboarding

## Description

The system SHALL introduce the `Parent` role alongside the COPPA-gated `13+ Athlete` role so parents/guardians and eligible teen riders can hold authenticated team-scoped accounts linked to their athlete profiles, while strictly blocking under-13 athlete accounts and isolating families from staff-only permissions and other athletes' medical records.

## Inputs

- Verified Cognito identity (`userId`, `organizationId`, `userGroups`, `userEmail`)
- `POST /teams/:teamId/family-invitations` payload (`email`, `familyRole: 'Parent' | 'Athlete'`, `athleteIds: string[]`, `expiresInDays?`)
- `POST /onboarding/join` payload (`code` or `invitationId`)
- `AthleteEntity` date-of-birth (`dateOfBirth`) and `TeamMemberEntity` team membership

## Outputs

- `Parent` Cognito User Pool group and fail-closed Cedar policies in `infra/lib/auth-stack.ts` and `LocalCedarPolicyAdapter`
- `GuardianLinkEntity` (`organizationId`, `parentUserId`, `athleteId`, `relationship`, `status`) and `AthleteEntity.userId`
- `UserTeamAccessEntity` supporting `'Parent'` and `'Athlete'` team-scoped roles
- `POST /teams/:teamId/family-invitations` creating a `Parent` or COPPA-verified `13+ Athlete` invitation
- Atomic `POST /onboarding/join` provisioning `GuardianLink` (for `Parent`) or linking `Athlete.userId` (for `13+ Athlete`), `UserTeamAccess`, and Cognito group without creating a `Coach` profile
- `GET /me/athletes` returning a `Parent`'s linked athletes or an `Athlete`'s own profile (strictly scoped to caller's linked athlete IDs)
- Family invitation UI on `/teams/[teamId]/roster` for `TeamManager`+ staff

## Behavior

- `ROLE_PRIORITY` in `backend/src/domain/auth.ts` and `frontend/src/lib/auth-context.tsx` SHALL include `Parent` (with team-scoped read + chat participation, never staff write permissions), and Cedar policies in `auth-stack.ts` and `LocalCedarPolicyAdapter` SHALL grant `Parent` `View` within their own team (`resource.teamId != "" && principal.teamId == resource.teamId`).
- `POST /invitations` (staff invitation endpoint) SHALL continue rejecting `Parent` and `Athlete` roles so staff invitations remain strictly staff-only (`FR-019`).
- `POST /teams/:teamId/family-invitations` (restricted to `TeamManager`+ on `:teamId`) SHALL validate that every `athleteId` belongs to `:teamId` in `request.organizationId`. When `familyRole === 'Athlete'`, it SHALL require exactly one `athleteId` and perform a fail-closed COPPA DOB check (`age >= 13` in UTC): missing, malformed, or under-13 DOB SHALL be rejected with `422 UnprocessableEntityError` (`COPPA_UNDER_13`).
- When a user accepts a `Parent` or `Athlete` invitation via `POST /onboarding/join`, the backend SHALL re-verify the fail-closed COPPA `age >= 13` check for `Athlete` invitations, atomically claim the invitation + write `InvitationReceipt`, write `GuardianLink` rows (for `Parent`) or link `Athlete.userId` (for `Athlete`), upsert `UserTeamAccess` with `role: 'Parent' | 'Athlete'`, and assign the Cognito group WITHOUT creating a `Coach` record or granting staff privileges.
- `GET /me/athletes` SHALL return only the athletes linked via active `GuardianLink` rows (for `Parent`) or `Athlete.userId === request.userId` (for `Athlete`), never exposing other families' athletes.

## Acceptance Criteria

| ID | Criteria | Verification |
|---|---|---|
| FR-026-AC-1 | `Parent` Cognito group and fail-closed Cedar policies exist in `infra/lib/auth-stack.ts` and `LocalCedarPolicyAdapter`, `UserTeamAccessEntity` accepts `Parent` and `Athlete`, and `Parent`/`Athlete` cannot invoke staff write routes (`403`). | Test |
| FR-026-AC-2 | `POST /teams/:teamId/family-invitations` creates `Parent` invitations linked to 1+ team athletes and `Athlete` invitations for 13+ athletes, while rejecting missing/malformed/under-13 DOB with `422` (`COPPA_UNDER_13`) and rejecting non-team athletes. | Test |
| FR-026-AC-3 | `POST /onboarding/join` atomically provisions `GuardianLink` (for `Parent`) or links `Athlete.userId` (for `13+ Athlete`) plus `UserTeamAccess` and Cognito group without creating a `Coach` profile, and re-enforces the under-13 COPPA check at acceptance time. | Test |
| FR-026-AC-4 | `GET /me/athletes` returns strictly the caller's linked athletes (for `Parent`) or own profile (for `Athlete`) and returns empty for unlinked users. | Test |
| FR-026-AC-5 | `/teams/[teamId]/roster` provides a `TeamManager`+-gated **Invite Parent / 13+ Athlete** flow allowing staff to invite a parent or eligible 13+ athlete directly from the roster. | Test |

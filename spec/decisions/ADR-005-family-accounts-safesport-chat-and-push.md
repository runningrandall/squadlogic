---
id: ADR-005
title: "Family accounts (Parent & 13+ Athlete), SafeSport threaded chat, and serverless push dispatch"
type: ADR
relationships:
  - target: "ix://squadlogic/squadlogic/FR-026"
    type: "realizes_requirement"
  - target: "ix://squadlogic/squadlogic/FR-027"
    type: "realizes_requirement"
  - target: "ix://squadlogic/squadlogic/FR-028"
    type: "realizes_requirement"
  - target: "ix://squadlogic/squadlogic/ADR-001"
    type: "relates_to"
  - target: "ix://squadlogic/squadlogic/ADR-002"
    type: "relates_to"
  - target: "ix://squadlogic/squadlogic/ADR-004"
    type: "relates_to"
---

# ADR-005: Family accounts (Parent & 13+ Athlete), SafeSport threaded chat, and serverless push dispatch

## Status

Accepted, 2026-12-13. Evolves [ADR-002](./ADR-002-zero-login-family-rbac.md) and extends [ADR-001](./ADR-001-single-table-dynamodb.md) and [ADR-004](./ADR-004-multi-team-membership-and-workspace-routing.md).

## Context

SquadLogic initially restricted Cognito accounts strictly to adult staff while serving parents and youth athletes via zero-login Public Team Hubs and expiring signed links (`ADR-002`). To support team-wide threaded chat (coaches, parents, and athletes) and native push notifications on web and mobile (`Plan-006` Expo/React Native), families need authenticated accounts while preserving NICA/SafeSport youth-safety invariants, COPPA under-13 protection, and Apple App Store Guideline 1.2 moderation requirements.

## Decision

1. **Additive Family Personas (`Parent` + COPPA-Gated `13+ Athlete`):**
   - Retain zero-login Public Team Hubs (`/t/[slug]`), opaque `.ics` calendar feeds, and signed goal/Strava links for families who prefer not to sign in.
   - Add a `Parent` Cognito group and Cedar policies, alongside the existing `Athlete` role, both stored per-team in `UserTeamAccessEntity` (`role` extended to include `'Parent' | 'Athlete'`).
   - Add `GuardianLinkEntity` (`organizationId`, `parentUserId`, `athleteId`) linking Parent accounts to their specific youth athletes, and `AthleteEntity.userId` linking a 13+ Athlete account to their own athlete record.
   - Enforce a **fail-closed COPPA 13+ gate** (reusing the `FR-023` DOB calculator) on both `POST /invitations/family` and `POST /onboarding/join`: athletes with missing, malformed, or under-13 DOB cannot be invited to or claim a Cognito account.
   - `Parent` and `Athlete` accounts NEVER gain access to other athletes' medical cards, staff-only roster mutations, or admin views.

2. **SafeSport / NICA Threaded Messaging & Apple Guideline 1.2 Moderation:**
   - All team chat records live in the single DynamoDB table (`ADR-001`): `ChatChannelEntity`, `ChatMessageEntity`, `ChatReportEntity`, `ChatMuteBlockEntity`, and `ChatReadCursorEntity`.
   - **Zero 1-on-1 Adult ↔ Minor DM Invariant:** The backend strictly forbids creating any 2-party thread between a staff/adult user and an `Athlete`. Every conversation including an `Athlete` MUST be either a team/ride-group channel (`announcements`, `general`, `ride_group`) or a `supervised` thread that automatically attaches the athlete's linked `Parent` guardian(s) and requires at least two supervising adults (and forbids removing the last supervising adult).
   - **Immutable Audit Retention:** Deleting a message performs a UI soft-delete (`deletedAt`, `deletedByUserId`, UI displays `"Message removed"`) while preserving `originalBody` in DynamoDB for org/league safety audits.
   - **Moderation Controls:** Every participant can report/flag messages (`ChatReportEntity`), mute channels, or block users (`ChatMuteBlockEntity`), and `TeamManager`+ can review/resolve reports and soft-delete messages.

3. **Serverless Incremental Sync + EventBridge Push Dispatch:**
   - Rather than maintaining fragile persistent WebSocket connection tables across canyon cell dropouts and backgrounded mobile apps, chat uses chronological cursor-based incremental sync (`?after=<messageId>`) paired with EventBridge (`ChatMessagePosted`, `WeatherAlertIssued`, `PracticeWeatherChanged`, `PracticeCancelled`, `UrgentAnnouncement`) -> SQS -> Worker Lambda -> `PushDispatchPort` (`ExpoPushAdapter` for iOS/Android Expo tokens) honoring per-device category preferences, muted channels, and blocked users.

## Consequences

- **Positive:** Zero-login public hubs keep working; families get authenticated threaded chat & native push alerts; SafeSport two-deep rules and COPPA 13+ gating are enforced in backend domain logic rather than UI convention; architecture stays 100% serverless on existing DynamoDB + EventBridge + SQS + Lambda.
- **Trade-offs:** Active chat screens poll `?after=` (or refresh on push arrival) rather than holding idle WebSockets; `ChatRealtimePort` can be introduced later if sub-second typing indicators are needed.

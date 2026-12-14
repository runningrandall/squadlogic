---
id: Plan-005
title: "Parent & 13+ Athlete Accounts, SafeSport Threaded Chat & Push Notifications"
type: Plan
status: complete
relationships:
  - target: "ix://squadlogic/squadlogic/ADR-005"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-026"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-027"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-028"
    type: "references"
---

# Plan-005: Parent & 13+ Athlete Accounts, SafeSport Threaded Chat & Push Notifications

## Parallel Execution Waves

- **Wave 1 (Foundation — Track A):** `Task-001` (`Parent` Cognito group + Cedar policies, `UserTeamAccess` `Parent`/`Athlete`, `Athlete.userId`, `GuardianLinkEntity`, frontend `AuthContext` `Parent` parity).
- **Wave 2 (3 Parallel Disjoint Tracks):**
  - **Track B:** `Task-002` — Family & COPPA-gated 13+ Athlete invitations, onboarding provisioning, `GET /me/athletes`, and `/teams/[teamId]/roster` family invite UI.
  - **Track C:** `Task-003` + `Task-005` — SafeSport threaded team chat backend (zero 1-on-1 adult↔minor DM, supervised two-deep threads, immutable soft-delete, Apple 1.2 moderation/mute/block) + `/teams/[teamId]/chat` web workspace.
  - **Track D:** `Task-004` — Push notification device registry (`/me/devices`), notification preferences (`/me/notification-preferences`), `ExpoPushAdapter` + `PushNotificationService`, EventBridge worker dispatch + CDK rule, and `/settings/account` Notifications card.

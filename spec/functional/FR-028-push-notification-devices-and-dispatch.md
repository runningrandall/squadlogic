---
id: FR-028
title: "Push notification device registry, user preferences, and async EventBridge dispatch"
type: FR
relationships:
  - target: "ix://squadlogic/squadlogic/US-008"
    type: "satisfies"
  - target: "ix://squadlogic/squadlogic/FR-027"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/NFR-004"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/ADR-005"
    type: "traces_to"
---

# [FR-028] Push notification device registry, user preferences, and async EventBridge dispatch

## Description

The system SHALL provide per-user push device token registration and category notification preferences (`GET/POST/DELETE /me/devices`, `PUT /me/notification-preferences`), plus an asynchronous EventBridge-driven push dispatch pipeline delivering notifications for `WeatherAlertIssued`, `PracticeWeatherChanged`, `PracticeCancelled`, `UrgentAnnouncement`, and `ChatMessagePosted` via a hexagonal `PushDispatchPort` (`ExpoPushAdapter`) while respecting team authorization, muted channels, blocked authors, and per-user category toggles.

## Inputs

- Verified Cognito identity (`userId`, `organizationId`)
- `POST /me/devices` payload (`deviceId`, `platform: 'ios' | 'android' | 'web'`, `provider: 'expo' | 'apns' | 'fcm'`, `pushToken`, `preferences?`)
- `PUT /me/notification-preferences` payload (`weatherAlerts`, `practiceChanges`, `urgentAnnouncements`, `chatMessages`)
- EventBridge events routed to `TeamsSyncQueue` / async worker Lambda (`WeatherAlertIssued`, `PracticeWeatherChanged`, `PracticeCancelled`, `UrgentAnnouncement`, `ChatMessagePosted`)

## Outputs

- `DeviceTokenEntity` and `NotificationPreferenceEntity` persisted in DynamoDB single table
- `GET/POST/DELETE /me/devices` and `GET/PUT /me/notification-preferences` authenticated routes
- `PushDispatchPort` and `ExpoPushAdapter` sending batched push payloads (with invalid-token `DeviceNotRegistered` auto-disable!)
- `PushNotificationService` resolving authorized team recipients, excluding message authors, muted channels, blocked senders, and opted-out categories
- CDK `InfraStack` EventBridge rule routing `WeatherAlertIssued`, `PracticeWeatherChanged`, `PracticeCancelled`, `UrgentAnnouncement`, and `ChatMessagePosted` to the async notifications worker Lambda
- Notification Preferences card on `/settings/account`

## Behavior

- Any authenticated user (staff, `Parent`, or `13+ Athlete`) may register, list, or unregister their own push device tokens (`/me/devices`) and update their notification category toggles (`/me/notification-preferences`). Registering a token is idempotent by `(userId, deviceId)`.
- When `PushNotificationService` dispatches a team event (`WeatherAlertIssued`, `PracticeWeatherChanged`, `PracticeCancelled`, `UrgentAnnouncement`, or `ChatMessagePosted`):
  1. It resolves authorized recipients for `(organizationId, teamId)` (or `participantUserIds` for a `supervised` chat thread, never broadcasting supervised threads to the whole team!).
  2. It excludes the `authorUserId` (never notify yourself), any user who muted `channelId`, any user who blocked `authorUserId`, and any user who disabled the corresponding notification category.
  3. It sends payloads via `PushDispatchPort` with deep-link `data` (`{ teamId, route, channelId?, messageId? }`) and automatically disables any device token whose provider reports `DeviceNotRegistered`.
- `backend/src/teams-sync-worker.ts` SHALL invoke `PushNotificationService` for weather/practice/urgent/chat events without breaking existing MS Teams/Slack/SES delivery.
- `infra/lib/infra-stack.ts` EventBridge rule for the async notifications queue SHALL include `PracticeWeatherChanged`, `PracticeCancelled`, `UrgentAnnouncement`, and `ChatMessagePosted` alongside existing detail types.

## Acceptance Criteria

| ID | Criteria | Verification |
|---|---|---|
| FR-028-AC-1 | `GET/POST/DELETE /me/devices` and `GET/PUT /me/notification-preferences` register/list/delete device tokens idempotently by `(userId, deviceId)` and persist per-category opt-in/opt-out preferences scoped strictly to the authenticated caller. | Test |
| FR-028-AC-2 | `PushNotificationService` dispatches only to authorized team/supervised-thread recipients with enabled devices, excludes the message author, respects muted channels, blocked users, and disabled categories, and auto-disables `DeviceNotRegistered` tokens. | Test |
| FR-028-AC-3 | `teams-sync-worker.ts` dispatches push notifications for `WeatherAlertIssued`, `PracticeWeatherChanged`, `PracticeCancelled`, `UrgentAnnouncement`, and `ChatMessagePosted`, and CDK `InfraStack` EventBridge rule routes those detail types to the worker queue. | Test |
| FR-028-AC-4 | `/settings/account` displays a **Notifications** preferences card allowing users to toggle weather alerts, practice changes, urgent announcements, and team chat notifications via `GET/PUT /me/notification-preferences`. | Test |

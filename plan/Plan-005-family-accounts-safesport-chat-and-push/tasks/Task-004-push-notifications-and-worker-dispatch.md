---
id: Task-004
title: "FR-028 — Push notification device registry, preferences, worker dispatch & account UI"
type: Task
status: todo
track: D
priority: P0
relationships:
  - target: "ix://squadlogic/squadlogic/Task-001"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-028"
    type: "references"
---

# Task-004: Push notification device registry, preferences, worker dispatch & account UI

## Scope

Build `DeviceTokenEntity` & `NotificationPreferenceEntity`, `GET/POST/DELETE /me/devices` & `GET/PUT /me/notification-preferences`, `PushDispatchPort` (`ExpoPushAdapter`), `PushNotificationService`, wire EventBridge worker dispatch in `teams-sync-worker.ts` + CDK EventBridge rule in `infra-stack.ts`, and add the Notifications card in `/settings/account`.

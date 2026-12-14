---
id: FR-030
title: "Shared TypeScript SDK (@squadlogic/shared) and Expo / React Native mobile app (@squadlogic/mobile)"
type: FR
relationships:
  - target: "ix://squadlogic/squadlogic/US-008"
    type: "satisfies"
  - target: "ix://squadlogic/squadlogic/FR-025"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-026"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-027"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-028"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-029"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/NFR-007"
    type: "references"
  - target: "ix://squadlogic/squadlogic/ADR-006"
    type: "traces_to"
---

# [FR-030] Shared TypeScript SDK (@squadlogic/shared) and Expo / React Native mobile app (@squadlogic/mobile)

## Description

The system SHALL provide a shared TypeScript package (`packages/shared` / `@squadlogic/shared`) encapsulating SquadLogic's Uinta Pine & Sandstone design tokens, role hierarchy, typed REST API client, offline cache partitioning/TTL/quarantine core, and push deep-link router, alongside an Expo / React Native mobile application (`mobile/` / `@squadlogic/mobile`) delivering role-aware **Chat**, **Schedule**, **Trailhead Check-In (offline SQLite + Face ID medical cards)**, **Lap Tapper (offline + haptics)**, and **Account** (push device registration, notification preferences, appearance, legal links, and in-app account deletion).

## Inputs

- Authenticated user tokens stored via native secure storage (`expo-secure-store`)
- SquadLogic REST API endpoints (`/onboarding/status`, `/teams`, `/teams/:teamId/chat/*`, `/teams/:teamId/events`, `/teams/:teamId/trailhead/*`, `/teams/:teamId/race-events/*`, `/me/devices`, `/me/notification-preferences`, `/me/account`)
- Native OS capabilities (Face ID / Touch ID biometric check, Expo Push Token, Haptics, SQLite/Key-Value offline persistence)

## Outputs

- `packages/shared` (`@squadlogic/shared`): `SQUADLOGIC_TOKENS`, `ROLE_PRIORITY` / `getEffectiveTeamRole` / `isStaffRole`, `SquadLogicApiClient`, `OfflineStoreEngine` (`(userId, organizationId, teamId)` scoping, 24h TTL, `401`/`403`/`404` outbox quarantine, unauthorized-team purge), and `parsePushDeepLink`
- `mobile/` (`@squadlogic/mobile`): Expo Router app configured for `io.squadlogic.app` (`squadlogic://` scheme, `NSFaceIDUsageDescription`, Uinta Pine & Sandstone splash/icons) with native adapters (`BiometricMedicalGate`, `MobileOfflineStorage`, `MobilePushClient`, `LapHaptics`) and 5 role-aware feature modules (`Chat`, `Schedule`, `Trailhead`, `Lap Tapper`, `Account`)

## Behavior

- `@squadlogic/shared` `SquadLogicApiClient` SHALL omit `Content-Type: application/json` when no body is sent (preventing Fastify empty-body errors), attach `Authorization: Bearer <token>`, throw typed `ApiClientError(message, status)` on non-OK responses, and expose typed methods for onboarding, teams, chat, schedule, trailhead, race-day, devices, preferences, and account deletion.
- `@squadlogic/shared` `OfflineStoreEngine` SHALL key every cached pack/session and queued outbox mutation strictly by `(userId, organizationId, teamId)`, enforce 24-hour TTL on reads, quarantine non-retryable `401`/`403`/`404` outbox failures without silent data loss, and purge all unauthorized or cross-user caches on sign-out or membership refresh.
- `mobile/` `BiometricMedicalGate` SHALL require device biometric authentication (Face ID / Touch ID / Android Biometrics, with OS passcode fallback) before revealing cached youth athlete medical cards on Trailhead, automatically re-locking when the app backgrounds or switches teams.
- `mobile/` `MobilePushClient` SHALL request OS notification permission, obtain the Expo push token, register it via `POST /me/devices`, unregister it on sign-out via `DELETE /me/devices/:deviceId`, and route tapped push notifications via `parsePushDeepLink` directly into the target team chat thread, schedule, or trailhead screen.
- `mobile/` navigation SHALL show **Chat**, **Schedule**, and **Account** to all authorized roles (`Staff`, `Parent`, `13+ Athlete`), while gating **Trailhead** (attendance + biometric medical cards) and **Lap Tapper** (with haptic lap feedback) strictly to `RideLeader`+ staff roles; **Account** SHALL expose notification preferences, `/privacy` & `/terms`, and permanent **Delete Account** (`DELETE /me/account` + full local offline wipe).

## Acceptance Criteria

| ID | Criteria | Verification |
|---|---|---|
| FR-030-AC-1 | `@squadlogic/shared` exports Uinta Pine & Sandstone tokens, role precedence (`getEffectiveTeamRole`), bodyless-DELETE-safe `SquadLogicApiClient`, and `parsePushDeepLink` with passing unit tests. | Test |
| FR-030-AC-2 | `@squadlogic/shared` `OfflineStoreEngine` enforces `(userId, organizationId, teamId)` isolation, 24-hour TTL expiration, `401`/`403`/`404` outbox quarantine, and `purgeUnauthorizedTeams` / `wipeAll` cleanup. | Test |
| FR-030-AC-3 | `@squadlogic/mobile` `BiometricMedicalGate` gates cached youth medical card access behind biometric authentication and re-locks on background/team change, and `LapHaptics` triggers haptic feedback on lap taps. | Test |
| FR-030-AC-4 | `@squadlogic/mobile` `MobilePushClient` registers/unregisters push tokens with `/me/devices` and resolves notification taps via `parsePushDeepLink`, and mobile navigation gates `Trailhead` & `Lap Tapper` to `RideLeader`+ while exposing `Chat`, `Schedule`, and `Account` (including in-app account deletion) to all roles. | Test |

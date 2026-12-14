---
id: Task-003
title: "FR-030 — Expo mobile shell, native adapters (Offline/Face ID/Push/Haptics) & OAuth"
type: Task
status: todo
track: C
priority: P0
relationships:
  - target: "ix://squadlogic/squadlogic/Task-001"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/Task-002"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-030"
    type: "references"
---

# Task-003: Expo mobile shell, native adapters (Offline/Face ID/Push/Haptics) & OAuth

## Scope

Scaffold `mobile/` (`@squadlogic/mobile`) with `app.config.ts`, Uinta Pine & Sandstone theme provider, system-browser OAuth (`ASWebAuthenticationSession` / Chrome Custom Tabs) + SecureStore auth context, `BiometricMedicalGate`, `MobileOfflineStorage`, `MobilePushClient`, and `LapHaptics`.

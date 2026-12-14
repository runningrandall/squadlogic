---
id: Task-004
title: "FR-030 — Role-aware mobile screens (Chat, Schedule, Trailhead, Lap Tapper, Account)"
type: Task
status: todo
track: C
priority: P0
relationships:
  - target: "ix://squadlogic/squadlogic/Task-003"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-030"
    type: "references"
---

# Task-004: Role-aware mobile screens (Chat, Schedule, Trailhead, Lap Tapper, Account)

## Scope

Build the 5 role-aware Expo Router mobile tabs (`Chat`, `Schedule`, `Trailhead`, `Lap Tapper`, `Account`) consuming `@squadlogic/shared` and native adapters, gating `Trailhead` & `Lap Tapper` to `RideLeader`+ and exposing SafeSport Supervised Threads, Face ID medical cards, haptic lap tapping, notification preferences, and in-app account deletion.

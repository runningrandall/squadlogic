---
id: Task-003
title: "FR-027 — SafeSport threaded chat backend, supervised two-deep threads & moderation"
type: Task
status: todo
track: C
priority: P0
relationships:
  - target: "ix://squadlogic/squadlogic/Task-001"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-027"
    type: "references"
---

# Task-003: SafeSport threaded chat backend, supervised two-deep threads & moderation

## Scope

Build DynamoDB chat entities (`ChatChannel`, `ChatMessage`, `ChatReport`, `ChatMuteBlock`, `ChatReadCursor`), `ChatService` enforcing zero 1-on-1 adult↔minor DMs, auto-parent-CC supervised threads, immutable soft-delete audit retention, Apple 1.2 moderation queue, mute/block, read cursors, and `/teams/:teamId/chat/*` + `/me/chat-*` routes.

---
id: Task-005
title: "FR-027 — Team Chat web workspace (/teams/[teamId]/chat) & sidebar navigation"
type: Task
status: done
track: C
priority: P0
relationships:
  - target: "ix://squadlogic/squadlogic/Task-003"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-027"
    type: "references"
---

# Task-005: Team Chat web workspace (/teams/[teamId]/chat) & sidebar navigation

## Scope

Add `Chat` to **Team Workspace** sidebar (`team-navigation.ts`) and build `/teams/[teamId]/chat/page.tsx` using Uinta Pine & Sandstone UI primitives: channel list with unread counts, message timeline, threaded reply drawer, Supervised Thread creation/badge, mute/report/delete actions, and coach moderation queue.

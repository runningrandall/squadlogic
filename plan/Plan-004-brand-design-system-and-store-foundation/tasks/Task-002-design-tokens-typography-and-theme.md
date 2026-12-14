---
id: Task-002
title: "NFR-007 — Semantic design tokens, typography, and light/dark color-scheme infrastructure"
type: Task
status: done
track: A
priority: P0
relationships:
  - target: "ix://squadlogic/squadlogic/NFR-007"
    type: "references"
---

# Task-002: Semantic design tokens, typography, and light/dark color-scheme infrastructure

## Scope

Configure `Barlow`, `Inter`, and `JetBrains_Mono` via `next/font/google` in `frontend/src/app/layout.tsx`, declare `<meta name="color-scheme" content="light dark">` + FOUC-prevention inline script, define Uinta Pine & Sandstone Tailwind v4 `@theme` + `light-dark()` tokens and safe-area utilities in `frontend/src/app/globals.css`, and build `frontend/src/lib/theme.ts` with cross-tab `storage` sync.

---
id: Plan-004
title: "Uinta Pine & Sandstone Brand System, UI Primitives & Store-Compliance Foundation"
type: Plan
status: complete
relationships:
  - target: "ix://squadlogic/squadlogic/NFR-007"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-025"
    type: "references"
---

# Plan-004: Uinta Pine & Sandstone Brand System, UI Primitives & Store-Compliance Foundation

## Goals

1. Solidify SquadLogic's **Uinta Pine & Sandstone** brand identity (`docs/brand-and-design-guidelines.md`), logo mark, and PWA/store icons so web and future Expo/NativeWind mobile apps share one cohesive visual system.
2. Establish semantic CSS tokens (`light-dark()` + `prefers-color-scheme` fallback + forced-colors support), `Barlow` / `Inter` / `JetBrains Mono` typography, 44px mobile touch targets, safe-area inset utilities, and a shared UI primitive kit (`frontend/src/components/ui/*`).
3. Ship Apple App Store & Google Play web compliance prerequisites: public `/privacy` and `/terms` pages plus `/settings/account` with Appearance controls (`System` / `Light` / `Dark`) and permanent self-service account deletion (`DELETE /me/account`).

## Execution Tracks

- **Track A (Design System & Core UI — Tasks 001–003):** Brand docs/icons -> CSS tokens/typography/theme -> Shared UI primitives + shell/auth/Trailhead/Lap Tapper migration.
- **Track B (Compliance & Account Deletion — Task 004):** Backend `DELETE /me/account` + CDK `cognito-idp:AdminDeleteUser` IAM -> Public `/privacy`, `/terms`, and `/settings/account`.

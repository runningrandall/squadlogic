---
id: NFR-007
title: "SquadLogic Uinta Pine & Sandstone design system, accessibility, and mobile ergonomics"
type: NFR
relationships:
  - target: "ix://squadlogic/squadlogic/FR-011"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-016"
    type: "references"
  - target: "ix://squadlogic/squadlogic/ADR-004"
    type: "traces_to"
---

# [NFR-007] SquadLogic Uinta Pine & Sandstone design system, accessibility, and mobile ergonomics

## Description

All authenticated SquadLogic web surfaces SHALL adhere to the canonical **Uinta Pine & Sandstone** brand and design system documented in `docs/brand-and-design-guidelines.md`, exposing semantic CSS tokens with light/dark `color-scheme` support, WCAG 2.1 AA/AAA color contrast, native `<dialog>` modals, 44px minimum mobile touch targets, and iOS/Android safe-area inset utilities, while confining team white-label colors strictly to Public Team Hubs (`/t/[slug]`), Race Day exports, and PDFs.

## Constraints

- Authenticated platform surfaces SHALL use SquadLogic semantic design tokens (`--sl-bg`, `--sl-surface`, `--sl-ink`, `--sl-pine`, `--sl-sandstone`, etc.) and typography (`Barlow`, `Inter`, `JetBrains Mono`) rather than team white-label brand colors.
- Team brand colors (`FR-011`) SHALL apply strictly to Public Team Hubs (`/t/[slug]`), Race Day export views, and generated PDFs.
- Root `<head>` SHALL declare `<meta name="color-scheme" content="light dark">` with a FOUC-preventing inline script synchronized with `localStorage` (`color-scheme`) and mapped back to `:root` `color-scheme` in CSS so users follow OS preference by default and may override (`System` / `Light` / `Dark`) in `/settings/account`.
- Primary and accent foreground/background token pairs SHALL meet WCAG 2.1 AA (>= 4.5:1 normal text, >= 3:1 non-text UI boundaries) in both light and dark modes, and support `@media (forced-colors: active)`.
- Shared modal dialogs SHALL use native HTML `<dialog>` opened via `showModal()` with `overscroll-behavior: contain` scroll containment and Safari light-dismiss fallback (never `role="dialog"` on custom `div` overlays).
- PWA `manifest.json` and root metadata SHALL use SquadLogic Uinta Pine (`#1B5E3F`) and Charcoal Trail (`#181A1B`) theme/background colors with refreshed SquadLogic icon assets.

## Acceptance Criteria

| ID | Criteria | Verification |
|---|---|---|
| NFR-007-AC-1 | Light and dark semantic tokens for Uinta Pine & Sandstone (`#1B5E3F`/`#FFFFFF`, `#B5401F`/`#FFFFFF`, `#34A874`/`#0A1F15`, `#EF7B56`/`#1B0B06`, `#181A1B`/`#F6F5F1`, `#F4F3EE`/`#131615`, plus status foreground/background pairs including `--sl-on-success`, `--sl-on-warning`, `--sl-on-danger`) all achieve >= 4.5:1 WCAG contrast ratio, and `manifest.json` reflects `#1B5E3F` / `#181A1B`. | Test |
| NFR-007-AC-2 | Theme controller (`ThemeSelector` & storage helpers) defaults to `system` (`light dark`), persists explicit `light`/`dark` overrides in `localStorage`, updates `<meta name="color-scheme">`, removes stored override when returning to `system`, and stays synced on cross-tab `storage` events. | Test |
| NFR-007-AC-3 | Shared UI primitives (`Button`, `Card`, `Badge`, `Alert`, `Modal`, `PageHeader`, `EmptyState`, `BrandMark`) render accessible semantics (native `<dialog>` with `showModal()` for `Modal`, `min-h-[44px]` touch target on default `Button`, non-color-only state icons on `Alert`). | Test |
| NFR-007-AC-4 | Authenticated dashboard shell (`(dashboard)/layout.tsx`), login, onboarding, and Trailhead/Lap Tapper field views render the SquadLogic `BrandMark` and Uinta Pine & Sandstone chrome without leaking per-team white-label colors into platform navigation. | Test |

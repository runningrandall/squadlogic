# SquadLogic Brand & Design Guidelines

**Direction:** Uinta Pine & Sandstone — Rugged Mountain Heritage, Utah-Focused, Crisp Athletic  
**Applies to:** Next.js Web Application (`frontend/`) and Expo / React Native Mobile Application (`Plan-006`, via shared NativeWind tokens)  
**White-Label Boundary:** Team-specific colors and logos (`FR-011`) apply **strictly** to Public Team Hubs (`/t/[slug]`), Race Day exports, and generated PDFs. All authenticated SquadLogic web and mobile screens remain consistently SquadLogic-branded.

---

## 1. Brand Personality & Voice

- **Rugged Mountain Heritage:** Grounded in Utah singletrack, Uinta alpine pine, and red-rock sandstone — built for coaches, ride leaders, parents, and youth MTB athletes out in real weather.
- **Crisp Athletic Clarity:** Clean geometric typography, tabular numbers for lap timers and ratios, generous tap targets for gloved/outdoor hands, and zero visual clutter.
- **Calm Authority:** Reassuring for parents reading schedules and safety updates; high-contrast and decisive for trailhead check-in, medical cards, and urgent weather alerts.

---

## 2. Color System ("Uinta Pine & Sandstone")

All semantic tokens are defined once in `frontend/src/app/globals.css` using CSS `light-dark()` with `@media (prefers-color-scheme: dark)` fallbacks and mirrored 1:1 in NativeWind for mobile.

| Semantic Token | Light Mode (*Warm Limestone*) | Dark Mode (*Charcoal Trail*) | Usage & WCAG Notes |
|---|---|---|---|
| `--sl-bg` | `#F6F5F1` | `#131615` | Page canvas (reduces outdoor glare vs pure white) |
| `--sl-surface` | `#FFFFFF` | `#1C201E` | Cards, panels, modals, sidebars |
| `--sl-surface-subtle` | `#ECEAE2` | `#262B28` | Table headers, secondary panels, chips |
| `--sl-ink` | `#181A1B` | `#F4F3EE` | Primary headings & body copy (> 15:1 contrast) |
| `--sl-ink-muted` | `#525855` | `#B1B7B3` | Secondary copy, timestamps, captions (> 6.5:1) |
| `--sl-border` | `#D5D2C8` | `#353C38` | Card & section dividers |
| `--sl-border-strong` | `#767A75` | `#6E7772` | Form control borders (>= 3.5:1 WCAG 1.4.11) |
| `--sl-pine` *(Primary)* | `#1B5E3F` | `#34A874` | Primary CTAs, active nav, brand anchors |
| `--sl-pine-hover` | `#144730` | `#47BC88` | Hover/pressed state for primary actions |
| `--sl-on-pine` | `#FFFFFF` | `#0A1F15` | Foreground text/icons on primary (>= 7:1 AAA) |
| `--sl-pine-soft` | `#E6F2EC` | `#153325` | Active nav pills, positive status surfaces |
| `--sl-sandstone` *(Secondary)* | `#B5401F` | `#EF7B56` | Trailhead/Race Day CTAs, athletic highlights (>= 4.6:1 on subtle) |
| `--sl-sandstone-hover` | `#993518` | `#F49373` | Hover/pressed state for sandstone CTAs |
| `--sl-on-sandstone` | `#FFFFFF` | `#1B0B06` | Foreground on sandstone (>= 5.6:1 AA) |
| `--sl-sandstone-soft` | `#FDF1EC` | `#3B1E14` | Sandstone subtle badges & callouts |
| `--sl-success` | `#1F6E4A` | `#34D399` | Cleared status, active sync, pass states |
| `--sl-on-success` | `#FFFFFF` | `#0A1F15` | Foreground text/icons on success surfaces (>= 6.2:1) |
| `--sl-warning` | `#A14A07` | `#FBBF24` | Ratio/weather/license expiry warnings (>= 4.9:1 on subtle) |
| `--sl-on-warning` | `#FFFFFF` | `#1B1404` | Foreground text/icons on warning surfaces (>= 6.0:1) |
| `--sl-danger` | `#B91C1C` | `#F87171` | Revoke, destructive deletes, medical alerts |
| `--sl-on-danger` | `#FFFFFF` | `#1F0909` | Foreground text/icons on danger surfaces (>= 6.4:1) |

### Color Usage Rules
- **Never rely on color alone:** Pair status badges and alerts with clear text labels and/or icons (WCAG 1.4.1).
- **Respect OS preference by default:** Root sets `color-scheme: light dark`; users can pin `System`, `Light`, or `Dark` in `/settings/account`.
- **Forced Colors Mode:** Support `@media (forced-colors: active)` using system borders/outlines so Windows High Contrast remains fully legible.

---

## 3. Typography

Loaded via `next/font/google` (CSS variables `--font-display`, `--font-sans`, `--font-mono`):

| Role | Font Family | Weights | Usage |
|---|---|---|---|
| **Display / Athletic Headings** | `Barlow` | 600, 700, 800 | Page titles, hero numbers, section headings, Race Day waves |
| **Body & UI** | `Inter` | 400, 500, 600, 700 | Navigation, tables, forms, chat copy, long-form legal/docs |
| **Tabular / Data / Codes** | `JetBrains Mono` | 500, 600 | Lap Tapper timers (`tabular-nums`), bib numbers, invite codes |

- Always apply `font-variant-numeric: tabular-nums` on timers, lap splits, rider-to-leader ratios, and counts.

---

## 4. Logo, Mark & App Icons

- **Logomark (`frontend/public/icons/squadlogic-mark.svg`):** Geometric Utah mountain ridge + singletrack trail switchback shield in **Uinta Pine (`#1B5E3F`)** with a **Red Sandstone (`#B5401F`)** summit trail accent.
- **Wordmark:** `SquadLogic` in `Barlow` Bold (`Squad` in `--sl-ink`, `Logic` in `--sl-pine` on light / `#FFFFFF` + `#EF7B56` on dark surfaces).
- **Clear Space:** Minimum padding equal to 25% of the mark height on all sides.
- **PWA & Store Icons:** Generated from the canonical SVG into `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` (safe-zone padded for Android adaptive icons), and `apple-touch-icon.png` (180×180).

---

## 5. Layout, Mobile Ergonomics & Safe Areas

- **Minimum Touch Targets:** Interactive buttons, links, checkboxes, and nav rows MUST provide at least `44px × 44px` (`min-h-11`) hit area on mobile/field-ops views (`Trailhead`, `Lap Tapper`, mobile drawer, forms).
- **Safe-Area Insets:** Because `viewportFit: "cover"` is enabled, fixed headers, mobile drawers, and sticky action bars MUST apply `env(safe-area-inset-top)` and `env(safe-area-inset-bottom)` utility classes (`pt-safe`, `pb-safe`).
- **Native Top-Layer Modals:** Use the shared `Modal` primitive built on native `<dialog>` with `showModal()`, `closedby` (plus Safari pointer fallback), and `overscroll-behavior: contain` — never custom `div` overlays or `body { overflow: hidden }`.

---

## 6. Shared UI Primitive Kit (`frontend/src/components/ui/`)

New screens MUST compose from the shared primitives rather than repeating raw utility classes:
- `BrandMark` — Canonical SquadLogic mountain-trail mark + wordmark lockup
- `Button` — Variants: `primary` (Uinta Pine), `accent` (Red Sandstone), `secondary`, `ghost`, `danger`; sizes `sm`, `md`, `lg` (`min-h-[44px]` default)
- `Card` — Limestone-bordered elevated surface with optional header/footer slots
- `Badge` — Semantic tone pills (`pine`, `sandstone`, `neutral`, `success`, `warning`, `danger`) with optional icon slot
- `Alert` — Accessible status/error/warning banners with icon + `role="alert"` / `role="status"`
- `Input`, `Select` — Standardized form controls with 3:1+ borders and `:user-invalid` validation feedback
- `Modal` — Native `<dialog>` wrapper with backdrop scroll containment and light-dismiss fallback
- `PageHeader` — Consistent `Barlow` display title, scope badge (`Organization Directory` / `Team Roster`), subtitle, and actions slot
- `EmptyState` — Clear icon, title, explanation, and CTA button
- `ThemeSelector` — Three-state (`System`, `Light`, `Dark`) appearance control for `/settings/account`

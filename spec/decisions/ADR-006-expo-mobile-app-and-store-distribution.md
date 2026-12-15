---
id: ADR-006
title: "Expo / React Native mobile app, shared TypeScript SDK, Sign in with Apple, and EAS store distribution"
type: ADR
relationships:
  - target: "ix://squadlogic/squadlogic/FR-029"
    type: "realizes_requirement"
  - target: "ix://squadlogic/squadlogic/FR-030"
    type: "realizes_requirement"
  - target: "ix://squadlogic/squadlogic/FR-031"
    type: "realizes_requirement"
  - target: "ix://squadlogic/squadlogic/ADR-003"
    type: "relates_to"
  - target: "ix://squadlogic/squadlogic/ADR-004"
    type: "relates_to"
  - target: "ix://squadlogic/squadlogic/ADR-005"
    type: "relates_to"
---

# ADR-006: Expo / React Native mobile app, shared TypeScript SDK, Sign in with Apple, and EAS store distribution

## Status

Accepted, 2026-12-14. Extends [ADR-003](./ADR-003-offline-first-trailhead-pwa.md) and [ADR-005](./ADR-005-family-accounts-safesport-chat-and-push.md).

## Context

With SquadLogic supporting staff, parents, and COPPA-gated 13+ athletes (`ADR-005`) for threaded team chat, push notifications, offline trailhead check-in, and Race Day lap tapping, distribution via the Apple App Store and Google Play requires:
1. Native mobile UI and OS integrations (Apple Guideline 4.2 rejects remote-URL WebView wrappers, and chat/offline canyon ergonomics perform far better natively than in a WebView).
2. **Sign in with Apple** with equal prominence alongside Google Sign-In (Apple Guideline 4.8).
3. Durable native offline storage immune to iOS Safari's 7-day IndexedDB eviction, plus biometric (Face ID / Touch ID) protection for cached youth medical cards.
4. System-browser OAuth (`ASWebAuthenticationSession` / Chrome Custom Tabs) with custom URL schemes (`squadlogic://`) and Universal Links / App Links (`/.well-known/*`).
5. Automated TestFlight & Google Play Internal Testing builds via Expo EAS.

## Decision

1. **Dual-Surface Architecture (Next.js Web Admin + Expo Mobile App + `@squadlogic/shared`):**
   - Keep `frontend/` (Next.js) as the full administrative console and public team hub/web client.
   - Extract shared TypeScript types, Uinta Pine & Sandstone design tokens, role/capability precedence, typed API client, offline cache partitioning/TTL/quarantine core, and push deep-link router into `packages/shared` (`@squadlogic/shared`).
   - Build `mobile/` (`@squadlogic/mobile`) using Expo SDK 58 + React Native + Expo Router (`react@^19.3.0`, `react-native@0.88.2`, monorepo `metro.config.cjs`) consuming `@squadlogic/shared`, focusing on the 5 high-frequency mobile workflows: **Chat** (Slack-style slide-over channel drawer, SafeSport threaded chat, channel member management, and Apple 1.2 moderation), **Schedule & Race Day**, **Trailhead Check-In** (offline SQLite + Face ID medical cards), **Lap Tapper** (offline + haptics), and **Account** (push registration, notification preferences, appearance, privacy/terms, in-app account deletion, and zero-setup Simulator/Reviewer Demo Mode).
2. **Sign in with Apple & Deep Links:**
   - Extend `infra/lib/auth-stack.ts` with an optional `SignInWithApple` Cognito Identity Provider (`CfnUserPoolIdentityProvider`) and add `squadlogic://auth/callback` & `squadlogic://login` to Cognito OAuth callback/logout URLs.
   - Serve `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` from Next.js route handlers for Universal Links / App Links.
3. **CI & Store Distribution:**
   - Keep root CI fast and reliable on Node 26 by running Vitest unit/component tests for `@squadlogic/shared` and `@squadlogic/mobile` alongside `backend`, `frontend`, and `infra`, and add `.github/workflows/mobile-eas.yml` for on-demand / tag-triggered EAS Build & Submit to TestFlight and Google Play.

## Consequences

- **Positive:** Native chat, push notifications, haptics, Face ID medical card lock, and durable canyon offline storage; clean compliance with Apple Guidelines 1.2, 4.2, 4.8, and 5.1.1(v); zero duplication of domain/auth/token logic via `@squadlogic/shared`.
- **Trade-offs:** Two UI codebases to maintain (web admin + mobile field/family app), mitigated by shared tokens, types, and API SDK in `packages/shared`.

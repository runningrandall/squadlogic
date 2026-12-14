---
id: FR-031
title: "EAS Build & Submit CI pipeline and App Store / Google Play release readiness"
type: FR
relationships:
  - target: "ix://squadlogic/squadlogic/FR-029"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-030"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/NFR-005"
    type: "references"
  - target: "ix://squadlogic/squadlogic/ADR-006"
    type: "traces_to"
---

# [FR-031] EAS Build & Submit CI pipeline and App Store / Google Play release readiness

## Description

The repository SHALL include validated Expo EAS build and submission configuration (`mobile/eas.json`, `mobile/app.config.ts`), a GitHub Actions workflow (`.github/workflows/mobile-eas.yml`) for building and submitting iOS TestFlight and Android Google Play Internal Testing artifacts, CI test integration for `@squadlogic/shared` and `@squadlogic/mobile` in `.github/workflows/ci-cd.yml`, and a complete operational store submission runbook (`docs/runbooks/mobile-store-release.md`).

## Inputs

- Expo application configuration (`mobile/app.config.ts`) and build profiles (`mobile/eas.json`)
- GitHub Actions secrets (`EXPO_TOKEN`, `APPLE_TEAM_ID`, `ASC_APP_ID`, `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`)
- App Store Review Guidelines (1.2 UGC, 4.2 Minimum Functionality, 4.8 Sign in with Apple, 5.1.1(v) Account Deletion) & Google Play Data Safety declarations

## Outputs

- `mobile/eas.json` defining `development`, `preview`, and `production` profiles with `autoIncrement: true` and `submit.production` settings
- `.github/workflows/mobile-eas.yml` running shared/mobile lint & unit tests followed by `eas build` (and optional `eas submit` on `production`) for iOS and/or Android
- `.github/workflows/ci-cd.yml` running `@squadlogic/shared` and `@squadlogic/mobile` lint and unit tests on every PR
- `docs/runbooks/mobile-store-release.md` detailing Apple Developer & Google Play setup, Sign in with Apple Cognito CDK context, Privacy Nutrition Labels / Data Safety matrix, 12+/13+ age rating guidance, and demo reviewer account setup

## Behavior

- `mobile/app.config.ts` SHALL declare bundle identifier `io.squadlogic.app` (iOS) and package `io.squadlogic.app` (Android), scheme `squadlogic`, Uinta Pine (`#1B5E3F`) & Charcoal Trail (`#181A1B`) icon/splash settings, `NSFaceIDUsageDescription`, `usesAppleSignIn: true`, and `associatedDomains: ["applinks:squadlogic.io", "applinks:dev.squadlogic.io"]`.
- `.github/workflows/mobile-eas.yml` SHALL support manual `workflow_dispatch` (selecting platform `ios` | `android` | `all`, profile `preview` | `production`, and optional `submit: boolean`) as well as `mobile-v*` tag triggers, gating any EAS build behind passing `@squadlogic/shared` and `@squadlogic/mobile` tests.
- `.github/workflows/ci-cd.yml` SHALL run lint, typecheck, and Vitest tests for `@squadlogic/shared` and `@squadlogic/mobile` on every pull request and push to `main`.

## Acceptance Criteria

| ID | Criteria | Verification |
|---|---|---|
| FR-031-AC-1 | `mobile/app.config.ts` and `mobile/eas.json` validate `io.squadlogic.app`, `squadlogic` scheme, `usesAppleSignIn: true`, `NSFaceIDUsageDescription`, `associatedDomains`, and `development`/`preview`/`production` EAS profiles. | Test |
| FR-031-AC-2 | `.github/workflows/mobile-eas.yml` and `docs/runbooks/mobile-store-release.md` exist and cover gated EAS build/submit triggers, Sign in with Apple CDK context, Apple Privacy/Google Data Safety declarations, and reviewer compliance checks. | Test |

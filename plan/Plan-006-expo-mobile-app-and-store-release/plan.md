---
id: Plan-006
title: "Expo / React Native Mobile App, Shared SDK, Sign in with Apple & Store Release"
type: Plan
status: complete
relationships:
  - target: "ix://squadlogic/squadlogic/ADR-006"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-029"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-030"
    type: "references"
  - target: "ix://squadlogic/squadlogic/FR-031"
    type: "references"
---

# Plan-006: Expo / React Native Mobile App, Shared SDK, Sign in with Apple & Store Release

## Execution Waves

- **Wave 1 (Parallel Foundation):**
  - `Task-001` (`packages/shared` / `@squadlogic/shared` SDK)
  - `Task-002` (CDK Sign in with Apple IdP, `squadlogic://` callbacks, `/.well-known/*` Universal Links, `AppleAuthButton`)
- **Wave 2 (Mobile App Core + Screens):**
  - `Task-003` + `Task-004` (`mobile/` Expo Router app consuming `@squadlogic/shared`, native SecureStore / SQLite offline engine / Face ID medical card gate / Push registration / Haptics, and all 5 role-aware tabs: Chat, Schedule, Trailhead, Lap Tapper, Account)
- **Wave 3 (CI & Store Submission Readiness):**
  - `Task-005` (`mobile/eas.json`, `.github/workflows/mobile-eas.yml`, `.github/workflows/ci-cd.yml` integration, `docs/runbooks/mobile-store-release.md`, full Quoin verification & Plan-006 closure)

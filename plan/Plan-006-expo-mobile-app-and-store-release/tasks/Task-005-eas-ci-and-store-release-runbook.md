---
id: Task-005
title: "FR-031 — EAS Build & Submit CI pipeline, CI integration & store release runbook"
type: Task
status: done
track: D
priority: P0
relationships:
  - target: "ix://squadlogic/squadlogic/Task-004"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-031"
    type: "references"
---

# Task-005: EAS Build & Submit CI pipeline, CI integration & store release runbook

## Scope

Create `mobile/eas.json`, `.github/workflows/mobile-eas.yml`, wire `@squadlogic/shared` & `@squadlogic/mobile` into `.github/workflows/ci-cd.yml`, and publish `docs/runbooks/mobile-store-release.md` covering Apple Developer/Google Play setup, Privacy/Data Safety declarations, and TestFlight/Play submission.

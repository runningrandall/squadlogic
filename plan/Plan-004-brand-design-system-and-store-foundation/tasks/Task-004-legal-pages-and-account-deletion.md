---
id: Task-004
title: "FR-025 — Public /privacy & /terms pages and self-service DELETE /me/account flow"
type: Task
status: done
track: B
priority: P0
relationships:
  - target: "ix://squadlogic/squadlogic/FR-025"
    type: "references"
---

# Task-004: Public /privacy & /terms pages and self-service DELETE /me/account flow

## Scope

Implement `DELETE /me/account` (with `OrgAdmin` last-admin protection, `UserTeamAccess` soft-revocation, `Coach` unlinking/deactivation, Cognito `AdminUserGlobalSignOut` + `AdminDeleteUser`, CDK IAM grant), plus public `/privacy`, `/terms`, and authenticated `/settings/account` (profile, `ThemeSelector`, native `<dialog>` Delete Account flow with offline storage wipe).

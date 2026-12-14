---
id: Task-001
title: "FR-026 — Parent & Athlete Cognito/Cedar roles, UserTeamAccess, Athlete.userId, and GuardianLink"
type: Task
status: done
track: A
priority: P0
relationships:
  - target: "ix://squadlogic/squadlogic/FR-026"
    type: "references"
  - target: "ix://squadlogic/squadlogic/ADR-005"
    type: "references"
---

# Task-001: Parent & Athlete Cognito/Cedar roles, UserTeamAccess, Athlete.userId, and GuardianLink

## Scope

Add `Parent` to Cognito User Pool groups and fail-closed Cedar policies (`infra/lib/auth-stack.ts`, `LocalCedarPolicyAdapter`), update `ROLE_PRIORITY` & `UserTeamAccessEntity` (`Parent` | `Athlete`), add `userId` to `AthleteEntity`, create `GuardianLinkEntity` + `GuardianLinkDynamoRepository`, and add `Parent` parity to frontend `AuthContext`.

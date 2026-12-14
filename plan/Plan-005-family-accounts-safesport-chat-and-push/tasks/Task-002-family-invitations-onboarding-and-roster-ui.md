---
id: Task-002
title: "FR-026 — Family & 13+ Athlete invitations, onboarding provisioning, /me/athletes & roster UI"
type: Task
status: done
track: B
priority: P0
relationships:
  - target: "ix://squadlogic/squadlogic/Task-001"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-026"
    type: "references"
---

# Task-002: Family & 13+ Athlete invitations, onboarding provisioning, /me/athletes & roster UI

## Scope

Add `POST /teams/:teamId/family-invitations` (fail-closed COPPA `age >= 13` check for `Athlete`), atomic `POST /onboarding/join` provisioning of `GuardianLink` / `Athlete.userId` + `UserTeamAccess` (zero `Coach` creation), `GET /me/athletes`, and the `TeamManager`+-gated family invite UI on `/teams/[teamId]/roster`.

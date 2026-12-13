---
id: US-007
title: "Invite a coach or ride leader to multiple teams with per-team roles"
type: US
relationships:
  - target: "ix://squadlogic/squadlogic/StR-002"
    type: "traces_to"
---

# [US-007] Invite a coach or ride leader to multiple teams with per-team roles

## Story

**As an** organization admin or team manager
**I want** to select one or more teams and assign a specific staff role for each selected team within a single invitation
**So that** a coach or ride leader who spans multiple squads (including tracking trailhead attendance) receives one invite link instead of juggling separate invitations and manual follow-up assignments.

## Context

In multi-team clubs, coaches frequently serve as head coach or `TeamAdmin` on one squad while assisting as a `RideLeader` (tracking Trailhead attendance and safety) on another squad. Per [ADR-002](../decisions/ADR-002-zero-login-family-rbac.md), Cognito invitations are strictly for staff (`OrgAdmin`, `OrgManager`, `OrgUser`, `TeamAdmin`, `TeamManager`, `RideLeader`, `TeamUser`), while multi-team youth athletes remain zero-login and are assigned to multiple teams directly via team rosters and CSV sync. Previously, invitations accepted only one optional `teamId` and a single global role.

## Acceptance Examples (Illustrative)

### US-007-EX-1: Creating a multi-team staff invitation with distinct per-team roles

- **Given** an OrgAdmin is on the invitations panel
- **When** the OrgAdmin selects "Lehi High Pioneers" with role `TeamAdmin` and "Lehi Middle School" with role `RideLeader` for `maya@example.com`
- **Then** the system generates a single invitation code summarizing both team-role assignments

### US-007-EX-2: Preventing privilege escalation across teams

- **Given** a user holds `TeamAdmin` on Team A and `RideLeader` on Team B
- **When** the user attempts to invite someone as `TeamManager` on Team B or to Team C (where the inviter is not a member)
- **Then** the system rejects the invitation and explains which team assignment is unauthorized

### US-007-EX-3: Quick invite from inside a Team Workspace

- **Given** a TeamManager is viewing Team A's Coaches page
- **When** the TeamManager opens the invite workflow
- **Then** Team A is pre-selected while still allowing additional authorized teams to be added with per-team roles

## Dependencies (Contextual)

**Upstream**: [StR-002](../stakeholder/StR-002-team-workspace-segmentation-and-multi-team-access.md), [ADR-002](../decisions/ADR-002-zero-login-family-rbac.md). **Downstream**: [FR-019](../functional/FR-019-multi-team-invitations-with-per-team-roles.md).

## Priority and Risk (Informative)

Priority: **P0 (High)**. Risk if unmet: admins must send duplicate invitations and manually patch roles, or worse, team admins exploit mis-scoped invitations to escalate privileges onto sibling teams.

## Traceability (Informative)

Traces to [StR-002](../stakeholder/StR-002-team-workspace-segmentation-and-multi-team-access.md); drives [FR-019](../functional/FR-019-multi-team-invitations-with-per-team-roles.md).

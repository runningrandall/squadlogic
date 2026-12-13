---
id: US-007
title: "Invite a coach or athlete to multiple teams with per-team roles"
type: US
relationships:
  - target: "ix://squadlogic/squadlogic/StR-002"
    type: "traces_to"
---

# [US-007] Invite a coach or athlete to multiple teams with per-team roles

## Story

**As an** organization admin or team manager
**I want** to select one or more teams and assign a specific role for each selected team within a single invitation
**So that** a coach or athlete who spans multiple squads receives one invite link instead of juggling separate invitations and manual follow-up assignments.

## Context

In multi-team clubs, coaches frequently serve as head coach or `TeamAdmin` on one squad while assisting as a `RideLeader` on another squad, and athletes may be invited to both a primary squad and a specialty clinic squad. Previously, invitations accepted only one optional `teamId` and a single global role, forcing admins to create duplicate invites or manually edit memberships after onboarding.

## Acceptance Examples (Illustrative)

### US-007-EX-1: Creating a multi-team invitation with distinct per-team roles

- **Given** an OrgAdmin is on the invitations panel
- **When** the OrgAdmin selects "Lehi High Pioneers" with role `TeamAdmin` and "Lehi Middle School" with role `RideLeader` for `maya@example.com`
- **Then** the system generates a single invitation code summarizing both team-role assignments

### US-007-EX-2: Preventing privilege escalation across teams

- **Given** a user holds `TeamAdmin` on Team A and `RideLeader` on Team B
- **When** the user attempts to invite someone as `TeamManager` on Team B or to Team C (where the inviter is not a member)
- **Then** the system rejects the invitation and explains which team assignment is unauthorized

### US-007-EX-3: Quick invite from inside a Team Workspace

- **Given** a TeamManager is viewing Team A's Coaches or Roster page
- **When** the TeamManager opens the invite workflow
- **Then** Team A is pre-selected while still allowing additional authorized teams to be added with per-team roles

## Dependencies (Contextual)

**Upstream**: [StR-002](../stakeholder/StR-002-team-workspace-segmentation-and-multi-team-access.md). **Downstream**: [FR-019](../functional/FR-019-multi-team-invitations-with-per-team-roles.md).

## Traceability (Informative)

Traces to [StR-002](../stakeholder/StR-002-team-workspace-segmentation-and-multi-team-access.md); drives [FR-019](../functional/FR-019-multi-team-invitations-with-per-team-roles.md).

---
id: US-008
title: "Auto-provision multi-team profile and enforce per-team access on invitation acceptance"
type: US
relationships:
  - target: "ix://switchback/squadlogic/StR-002"
    type: "traces_to"
---

# [US-008] Auto-provision multi-team profile and enforce per-team access on invitation acceptance

## Story

**As an** invited coach or athlete accepting a multi-team invitation
**I want** my directory profile and memberships for every invited team to be created automatically and my workspace access to match my exact per-team roles
**So that** I can immediately start working in my assigned teams without waiting for manual admin setup, while the organization's other teams remain protected.

## Context

Previously, accepting an invitation only wrote a single `custom:teamId` attribute in Cognito and did not create a `Coach`/`Athlete` record or `TeamMember` links. As a result, newly onboarded coaches did not appear on team rosters, could not hold distinct roles on different teams, and non-OrgAdmin users could still list and query sibling teams inside the same organization.

## Acceptance Examples (Illustrative)

### US-008-EX-1: Accepting a two-team coach invitation

- **Given** `maya@example.com` has a pending invitation with `TeamAdmin` on Team A and `RideLeader` on Team B
- **When** Maya accepts the invitation
- **Then** Maya's org `Coach` profile is created or linked, active `TeamMember` records exist on both Team A and Team B, and Maya's workspace shows only Team A and Team B

### US-008-EX-2: Per-team role enforcement after acceptance

- **Given** Maya holds `TeamAdmin` on Team A and `RideLeader` on Team B
- **When** Maya attempts to update branding or invite coaches on Team A, it succeeds; when Maya attempts the same administrative write on Team B or attempts to read Team C, the system denies access

### US-008-EX-3: Accepting an invitation for a second team preserves existing memberships

- **Given** Coach Alex is already an active `RideLeader` on Team A
- **When** Alex accepts a new invitation adding `TeamManager` on Team B
- **Then** Alex retains membership on Team A and gains `TeamManager` access on Team B without duplicate `Coach` profiles

## Dependencies (Contextual)

**Upstream**: [StR-002](../stakeholder/StR-002-team-workspace-segmentation-and-multi-team-access.md), [US-007](./US-007-multi-team-per-team-role-invitations.md). **Downstream**: [FR-020](../functional/FR-020-invitation-acceptance-auto-provisioning.md), [FR-021](../functional/FR-021-per-team-authorization-and-scoping.md), [NFR-006](../non-functional/NFR-006-team-boundary-isolation-and-migration.md).

## Traceability (Informative)

Traces to [StR-002](../stakeholder/StR-002-team-workspace-segmentation-and-multi-team-access.md); drives [FR-020](../functional/FR-020-invitation-acceptance-auto-provisioning.md) and [FR-021](../functional/FR-021-per-team-authorization-and-scoping.md).

---
id: ADR-002
title: "Zero-login family access paired with Cognito and Cedar RBAC for staff"
type: ADR
relationships:
  - target: "ix://switchback/squadlogic/NFR-003"
    type: "realizes_requirement"
---

# ADR-002: Zero-login family access paired with Cognito and Cedar RBAC for staff

## Status

Accepted, 2026-03-23. Supersedes nothing.

## Context

Youth cycling parents and teen athletes already juggle PitZone, school portals, and team messaging apps. Forcing families to create and maintain another password causes low adoption, while coaches and ride leaders need strict role-scoped access to medical cards, attendance, and team settings.

## Decision

Only staff (Directors, Coaches, Ride Leaders, and Org/Team Admins) SHALL authenticate via Amazon Cognito (with Google OAuth and email linking) and Amazon Verified Permissions (Cedar policies). Families and athletes SHALL interact via zero-login surfaces: public `.ics` calendar feeds, public team hubs (`/t/[slug]`), and HMAC-SHA256 signed expiring links for guardian-consented Strava connection and goal intake.

## Consequences

- Eliminates parent/rider account friction while maintaining strict least-privilege RBAC for coaches and ride leaders.
- Public endpoints must remain strictly scoped under `/public/` with explicit cryptographic token validation where writes occur.

## Alternatives Considered

- **Full parent/athlete accounts:** Higher onboarding friction and support burden for volunteer coaches.
- **Shared team password:** Unacceptable security and auditability risk for youth medical records.

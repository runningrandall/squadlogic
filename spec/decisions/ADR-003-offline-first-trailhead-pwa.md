---
id: ADR-003
title: "Offline-first Next.js PWA with IndexedDB queues instead of native mobile apps"
type: ADR
relationships:
  - target: "ix://switchback/squadlogic/NFR-004"
    type: "realizes_requirement"
  - target: "ix://switchback/squadlogic/NFR-003"
    type: "realizes_requirement"
---

# ADR-003: Offline-first Next.js PWA with IndexedDB queues instead of native mobile apps

## Status

Accepted, 2026-04-04. Supersedes nothing.

## Context

Trailheads and NICA race venues frequently have little or no cellular connectivity. Coaches need reliable check-in, emergency medical card lookup, and feed-zone lap tapping on both iOS and Android without maintaining separate Swift/Kotlin codebases or Apple/Google store review cycles.

## Decision

SquadLogic SHALL deliver offline trailhead attendance (`/trailhead`) and race-day lap tapping (`/race-day/lap-tapper`) as an installable Next.js Progressive Web App backed by a Service Worker (`frontend/public/sw.js`) and IndexedDB mutation queues (`trailhead-offline-db.ts`, `lap-tapper-offline-db.ts`) with idempotent `clientMutationId` replay and a 24-hour TTL / sign-out wipe on cached medical cards.

## Consequences

- Single TypeScript/React codebase deployed immediately via CloudFront without app-store delays.
- Native mobile wrappers (e.g., Capacitor) remain an optional future escape hatch gated on explicit team demand.

## Alternatives Considered

- **Native iOS/Android apps:** Doubles engineering and release overhead for a small volunteer-oriented project.
- **Online-only web app:** Fails at remote mountain bike trailheads and race courses.

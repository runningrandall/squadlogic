---
id: FR-027
title: "SafeSport threaded team chat, supervised two-deep threads, and Apple 1.2 moderation"
type: FR
relationships:
  - target: "ix://squadlogic/squadlogic/US-008"
    type: "satisfies"
  - target: "ix://squadlogic/squadlogic/FR-021"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/FR-026"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/NFR-003"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/NFR-007"
    type: "references"
  - target: "ix://squadlogic/squadlogic/ADR-005"
    type: "traces_to"
---

# [FR-027] SafeSport threaded team chat, supervised two-deep threads, and Apple 1.2 moderation

## Description

The system SHALL provide team-scoped threaded chat for coaches, parents, and 13+ athletes with automatic default team channels (`#announcements`, `#general`), optional ride-group channels, SafeSport-compliant **Supervised Threads** (strictly forbidding private 1-on-1 adult-to-minor direct messages), immutable soft-delete audit retention, report/moderation queues, mute/block controls, read cursors, and a web chat workspace under `/teams/[teamId]/chat`.

## Inputs

- Verified Cognito identity (`userId`, `organizationId`, `userGroups`, `userEmail`) and resolved `TeamAccessContext` for `:teamId`
- Channel creation payload (`type`, `name`, `description?`, `groupId?`, `athleteId?`, `participantUserIds?`)
- Channel membership mutation payload (`userId`) for adding or removing participants on scoped or supervised channels
- Message payload (`body`, optional `parentMessageId` for threaded replies)
- Moderation payloads (`reason` on report, `status: 'reviewed' | 'dismissed'` on report triage, mute/block targets)

## Outputs

- `GET /teams/:teamId/chat/channels` (auto-seeding `#announcements` and `#general` if absent, returning only channels the caller is authorized to see, with `unreadCount` and `isMuted`)
- `POST /teams/:teamId/chat/channels` (coaches/managers create ride-group/custom channels, optionally seeded with initial `participantUserIds` deduplicated with the creator) and `POST /teams/:teamId/chat/supervised-threads` (creates a SafeSport two-deep / parent-CC'd thread for an athlete)
- `POST /teams/:teamId/chat/channels/:channelId/members` and `DELETE /teams/:teamId/chat/channels/:channelId/members/:userId` (`RideLeader`+ staff add or remove members on scoped `ride_group` and `supervised` channels, returning the updated `ChatChannel`)
- `GET/POST /teams/:teamId/chat/channels/:channelId/messages` (supports `?after=` incremental sync, `parentMessageId` threaded replies, increments `replyCount`, filters out messages from users blocked by the caller, emits `ChatMessagePosted` EventBridge event)
- `GET /teams/:teamId/chat/channels/:channelId/messages/:messageId/replies`
- `DELETE /teams/:teamId/chat/channels/:channelId/messages/:messageId` (author or `TeamManager`+; soft-deletes in UI while preserving `originalBody` in DynamoDB audit record)
- `POST /teams/:teamId/chat/channels/:channelId/messages/:messageId/report` and `GET/PUT /teams/:teamId/chat/reports` (Apple Guideline 1.2 moderation queue for `TeamManager`+)
- `PUT /teams/:teamId/chat/channels/:channelId/read`, `PUT/DELETE /me/chat-mutes/:channelId`, `PUT/DELETE /me/chat-blocks/:targetUserId`
- Web UI at `/teams/[teamId]/chat` linked in **Team Workspace** sidebar (`team-navigation.ts`)

## Behavior

- **Channel Authorization:** Only users with an active role on `:teamId` (`OrgRole` or `UserTeamAccess` including `Parent` and `Athlete`) may access `/teams/:teamId/chat/*`. For `supervised` channels, only explicit `participantUserIds` plus `OrgAdmin`/`TeamAdmin` audit reviewers may view messages.
- **Announcement Channel Rule:** On `announcements` channels, only `RideLeader`+ staff may post top-level messages (`parentMessageId` omitted); `Parent`, `Athlete`, and `TeamUser` members may reply in threads (`parentMessageId` set) and receive `403 Forbidden` if attempting a top-level post.
- **SafeSport Zero 1-on-1 Adult ↔ Minor Invariant:** Creating a `supervised` thread for an `athleteId` (or any thread including an `Athlete` participant) SHALL automatically attach all active linked `Parent` `userId`s from `GuardianLinkRepository.listByAthlete(orgId, athleteId)` and enforce that at least **two** distinct adult/guardian/coach participants (or at least one linked `Parent` plus one staff coach) are present before creation succeeds; if zero supervising parents AND fewer than two adult coaches are present, the API SHALL reject creation with `422 UnprocessableEntityError` (`SAFESPORT_SUPERVISION_REQUIRED`). Direct 2-party adult-to-minor channels are impossible by construction.
- **Immutable Audit Soft-Delete:** `DELETE .../messages/:messageId` SHALL set `deletedAt`, `deletedByUserId`, and mask returned `body` as `"[Message removed]"` while retaining `originalBody` in DynamoDB for org/league safety audits.
- **Apple 1.2 Reporting & User Blocking:** Any authorized participant may report a message (creating a `ChatReportEntity` and incrementing `reportedCount`) or block another user (hiding that user's messages from the blocker's feed without affecting SafeSport audit visibility). `TeamManager`+ can list and resolve reports (`reviewed` / `dismissed`).
- **Channel Membership Management & SafeSport Removal Guardrail:** `RideLeader`+ staff MAY add or remove members on scoped `ride_group` and `supervised` channels via `POST .../members` and `DELETE .../members/:userId` (non-staff roles receive `403 Forbidden`; missing channels return `404 NotFoundError`). Attempting to mutate membership on default team-wide channels (`announcements`, `general`) SHALL fail with `400 ValidationError`. On `supervised` channels, removing the minor athlete SHALL fail with `400 ValidationError`, and removing a linked `Parent` guardian when no other active linked guardian remains in `participantUserIds` SHALL fail with `422 UnprocessableEntityError` (`SAFESPORT_SUPERVISION_REQUIRED`).

## Acceptance Criteria

| ID | Criteria | Verification |
|---|---|---|
| FR-027-AC-1 | `GET /teams/:teamId/chat/channels` auto-seeds `#announcements` and `#general`, enforces team-membership isolation (`403` for non-members), and `#announcements` rejects top-level posts from `Parent`/`Athlete` (`403`) while allowing threaded replies. | Test |
| FR-027-AC-2 | `POST /teams/:teamId/chat/supervised-threads` automatically attaches linked `Parent` guardian(s) for the target athlete and rejects any attempt to create a 1-on-1 adult-to-minor thread with `422` (`SAFESPORT_SUPERVISION_REQUIRED`). | Test |
| FR-027-AC-3 | Threaded messaging (`POST`/`GET` messages with `parentMessageId`, `?after=` incremental sync, `replyCount` increment, and `PUT .../read` unread tracking) works end-to-end and publishes `ChatMessagePosted` events. | Test |
| FR-027-AC-4 | `DELETE .../messages/:messageId` soft-deletes in UI (`"[Message removed]"`) while preserving immutable `originalBody` in storage; `POST .../report`, `GET/PUT /teams/:teamId/chat/reports`, `PUT/DELETE /me/chat-blocks/:targetUserId`, and `PUT/DELETE /me/chat-mutes/:channelId` enforce Apple 1.2 moderation and user blocking. | Test |
| FR-027-AC-5 | `/teams/[teamId]/chat` renders channels, message feed, threaded reply panel, Supervised Thread creation/badge, message report/delete controls, and is linked in `team-navigation.ts`. | Test |
| FR-027-AC-6 | `POST /teams/:teamId/chat/channels` accepts deduplicated `participantUserIds`, and `POST`/`DELETE /teams/:teamId/chat/channels/:channelId/members` allow `RideLeader`+ staff to add/remove members on scoped & supervised channels while rejecting non-staff (`403`), rejecting default team-wide channels (`400`), blocking minor-athlete removal (`400`), and blocking removal of the last linked `Parent` guardian (`422 SAFESPORT_SUPERVISION_REQUIRED`). | Test |

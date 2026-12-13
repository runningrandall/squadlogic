---
id: SR-010
title: "EARS conformance analysis of Team Workspace Segmentation, Multi-Team Invites, and FR-022"
type: SpecReview
analysis: ears-conformance
scope: "StR-002, ADR-004, FR-016..FR-022, NFR-006"
review_set: subset
---

# EARS Conformance Analysis — Team Workspace Segmentation & Multi-Team Invitations

## Summary

**Verdict: FAIL** — Line-by-line EARS grammar analysis across `StR-002`, `FR-016`–`FR-022`, `NFR-006`, and `ADR-004` identified **3 high-severity**, **4 medium-severity**, and **1 low-severity** grammar defects: an intent-altering `While ... offline` trigger in `FR-017`, ambiguous multi-code rejection and non-singular statements in `FR-020` and `FR-018`, 9 additional multi-`SHALL` compound sentences, vague/unmeasurable verbs (`provide`, `reflect`, `clear`, `remain backward-compatible during rollout`), and non-system subjects.

**AssuranceProfile disposition:** None present (`spec/assurance/` does not exist); direct review mode applies.

### Review selection

- Scope: large (measured: 13 new spec artifacts + `spec/spec.md` + `Plan-003`)
- Methods: base, ears-conformance, integrity, failure-domain, scope-boundary, dependency, spec-security-analysis
- Reason: New normative requirements (`StR-002`, `FR-016`–`FR-022`, `NFR-006`) require EARS conformance verification to guarantee atomic, unambiguous, testable `SHALL` obligations.
- Skipped: evidence, risk-complexity, spec-object-review, spec-criterion-strength-analysis (see base review SR-009)

## Findings

| ID | Severity | Summary | Refs |
|---|---|---|---|
| FND-001 | high | `FR-017:37` uses `While running Trailhead Check-In or Feed-Zone Lap Tapper offline, ... SHALL key cached packs`, which mistakenly restricts IndexedDB keying to offline execution rather than online pack population; must be ubiquitous. | FR-017 |
| FND-002 | high | `FR-020:33` packs two `SHALL` obligations and returns `"HTTP 400, 403, or 404"` without mapping each failure condition to its exact HTTP status code. | FR-020 |
| FND-003 | high | `FR-018:37` uses a gerund subject (`removing them...`), packs two `SHALL` clauses, and leaves `"deactivate or remove"` ambiguous between soft-status update and deletion. | FR-018 |
| FND-004 | medium | Nine additional compound requirements violate EARS single-`SHALL` atomicity (`StR-002:20`, `FR-016:36`, `FR-017:18,34,45`, `FR-018:36`, `FR-019:38,40,42`, `FR-021:36`) and should be split into single-`SHALL` statements. | StR-002, FR-016, FR-017, FR-018, FR-019, FR-021 |
| FND-005 | medium | Vague or unmeasurable verbs appear in normative statements: banned verb `provide` (`FR-018:36`), subjective `clear` / `highlighting` (`FR-018:35`), `reflect` (`FR-021:40`, `FR-022:35`), and unbounded `remain backward-compatible during rollout` (`FR-017:46`). | FR-017, FR-018, FR-021, FR-022 |
| FND-006 | medium | Non-system subjects precede `SHALL` (`Existing single-teamId invitations`, `the next API request`, `subsequent ride-group coverage checks`, `Legacy top-level URLs`, `org-level admins`). | FR-019, FR-021, FR-022, ADR-004 |
| FND-007 | medium | Wrong EARS trigger pattern: `FR-017:36` and `FR-018:34` use `When` for unwanted error rejections (should be `If ... then`), while `FR-022:35` uses `If ... then` for a normal user update event (should be `When`). | FR-017, FR-018, FR-022 |
| FND-008 | low | Non-canonical leading triggers (`On /teams/...`, `For every entry...`, `In TeamInvitationsPanel...`) and trailing conditionals (`while`, `if`, `when`, `whenever`) appear across `FR-016`–`FR-021`; `FR-017:39` uses change-delta phrasing (`SHALL remove`) instead of steady-state behavior. | FR-016, FR-017, FR-018, FR-019, FR-020, FR-021 |

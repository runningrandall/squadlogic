## Summary

<!-- What does this PR change and why? -->

## Linked Issue / Spec

<!-- Link GitHub issue(s) and any Quoin spec artifacts (e.g., US-XXX, FR-XXX, NFR-XXX) -->

- Issue:
- Spec artifacts (if feature/domain change):

## Verification

- [ ] `pnpm check` passes (`lint` + `typecheck` + `quoin validate --strict`)
- [ ] Unit / integration tests added or updated (backend maintains >= 95% coverage)
- [ ] New acceptance criteria tagged with `trace("FR-XXX-AC-N")` where applicable

## Guardrails Check (when touching backend, infra, or PWA)

- [ ] Multi-tenant isolation preserved (`organizationId` leading key, zero DynamoDB table scans)
- [ ] Youth safety & privacy preserved (Two-Adult floor >= 2, zero raw GPS stored, 24h TTL on offline medical cards)
- [ ] No secrets or credentials committed

# Contributing to SquadLogic

Welcome to SquadLogic! This guide documents our streamlined, **two-environment (`dev` + `prod`) trunk-based development process** designed for fast solo iteration and seamless scaling to a team.

---

## 1. Branching & Release Workflow

SquadLogic uses **one long-lived branch (`main`)** and **two AWS environments (`dev` and `production`)**. There is no separate `dev` branch to keep in sync.

```mermaid
flowchart LR
    Branch["Short-Lived Branch<br/>(feat/*, fix/*, chore/*)"] --> PR["PR -> main<br/>CI: Lint + Quoin + Test + Build"]
    PR -->|"Squash Merge"| Main["main"]
    Main --> Dev["Auto Deploy Dev<br/>+ /health Smoke Test"]
    Dev --> Gate{"GitHub production<br/>Approval Gate"}
    Gate -->|"Approve & Deploy"| Prod["Deploy Prod + Smoke Test<br/>+ Semantic Release Tag"]
```

| Stage | Trigger | What Runs |
|---|---|---|
| **Pull Request → `main`** | Every PR push/update | `Lint` (ESLint + `quoin validate --strict`), `Test` (backend ≥95% coverage, frontend, infra), `Build` (`tsc`, `next build`, `cdk synth` for `dev` & `prod`). Stale PR runs cancel automatically. |
| **Merge to `main`** | Squash-merge PR into `main` | Full checks → **auto-deploys AWS `dev`** + `/health` smoke test → pauses cleanly at the `production` environment approval gate. |
| **Promote to Production** | Click **Approve and deploy** on the `production` environment in GitHub Actions (or run `workflow_dispatch` with `target_stage: prod`) | Deploys AWS `prod` + `/health` smoke test → runs `semantic-release` to cut the Git tag and GitHub Release notes. |

### Branch Naming & Commits

- Create short-lived branches directly off `origin/main`:
  - `feat/<short-slug>` — new user-facing capability
  - `fix/<short-slug>` — bug fix
  - `chore/<short-slug>` — tooling, deps, CI, refactors
  - `docs/<short-slug>` — documentation or spec-only updates
- Use **Conventional Commits** (enforced by Commitlint and consumed by `semantic-release`):
  - `feat(scope): ...` → minor version bump (`1.x.0`)
  - `fix(scope): ...` → patch version bump (`1.4.x`)
  - `chore(scope): ...` / `docs(scope): ...` → no version bump
  - Add `!` (e.g., `feat(api)!: ...`) or `BREAKING CHANGE:` for major bumps.
- Merged feature branches are deleted automatically on GitHub.

---

## 2. Spec-Driven Feature Flow (Quoin)

- **Small bug fixes, UI tweaks, docs, and chores:** Branch → implement + test → PR directly.
- **New features or domain/architecture changes:** Follow the Quoin loop before coding:
  1. `/specify` — author discrete `US-XXX`, `FR-XXX`, or `NFR-XXX` files in `spec/` (never hand-edit a test matrix).
  2. `/spec-review` — review spec completeness and resolve findings.
  3. `/spec-to-plan` — convert accepted requirements into a TDD plan under `plan/`.
  4. Implement code + tests, tagging acceptance criteria in Vitest `it(...)` tests with double-quoted IDs:
     ```ts
     import { trace } from '../../test-utils/trace.js'; // or '@/lib/quoin-trace'

     it('rejects empty upload', () => {
       trace("FR-012-AC-3");
       // assertions...
     });
     ```
  5. Run `pnpm quoin:validate` and `pnpm quoin:matrix` (or `/spec-matrix`) to verify traceability before opening your PR.

---

## 3. Local Development & Fast Feedback

See [docs/getting-started.md](docs/getting-started.md) for initial setup. Common day-to-day commands:

```bash
pnpm dev:local         # Start local DynamoDB + backend + frontend
pnpm check             # Fast pre-PR check: lint + typecheck + quoin validate --strict
pnpm test              # Run all workspace tests (backend, frontend, infra)
pnpm --filter backend run test:coverage  # Enforce >=95% coverage thresholds
pnpm quoin:matrix      # Inspect computed requirement-to-test traceability
```

### Local Git Hooks (Husky)

Hooks are path-aware to stay fast locally while GitHub Actions enforces the full matrix:

- **`commit-msg`**: Validates Conventional Commit format via `commitlint`.
- **`pre-commit`**: Runs ESLint only for workspaces (`backend/`, `frontend/`, `infra/`) that have staged files. Docs/spec-only commits skip ESLint.
- **`pre-push`**: Runs `quoin validate --strict` (when `spec/` or `.github/` changed) and unit tests only for workspaces modified since `origin/main`.

---

## 4. Code Review & Team Enablement

### Review Checklist

Every PR (human or agent-authored) should verify:

1. **Green CI checks** (`Lint`, `Test`, `Build`).
2. **Backend coverage ≥95%** across lines, branches, functions, and statements.
3. **Hexagonal & ElectroDB conventions**: Domain logic in `domain/` + `application/`, Zod validation at boundaries, `organizationId` leading partition keys, zero DynamoDB table scans.
4. **Youth-safety & privacy guardrails**:
   - Two-Adult floor (`minLeaders >= 2`) preserved across ride groups, channel sync, and league rulesets.
   - Zero raw GPS polylines/coordinates stored on Strava `RiderActivity`.
   - 24-hour TTL and sign-out wipe preserved on offline Trailhead medical cards.

### Scaling from Solo to a Multi-Developer Team

- **Right now (solo speed):** `main` branch protection requires green `Lint`, `Test`, and `Build` status checks (`0` required approving reviews), and the `production` GitHub Environment requires explicit approval before deploying to prod.
- **When teammates join:**
  1. Add teammates to [`.github/CODEOWNERS`](.github/CODEOWNERS) and to the `production` GitHub Environment reviewers list.
  2. Set `required_approving_review_count` on `main` branch protection from `0` → `1` in GitHub Settings → Branches.
  3. Everything else (PR checks, auto-deploy `dev`, approval-gated `prod`, Dependabot, Quoin validation) already works out of the box for a full team.

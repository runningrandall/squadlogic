---
id: NFR-005
title: "Serverless AWS CDK deployment topology and stage isolation"
type: NFR
quality_attribute: portability
relationships:
  - target: "ix://switchback/squadlogic/FR-015"
    type: "constrains"
---

# [NFR-005] Serverless AWS CDK deployment topology and stage isolation

## Statement

The system SHALL deploy as three stage-isolated AWS CDK v2 stacks (`AuthStack`, `InfraStack`, `FrontendStack`) supporting independent `dev` and `prod` environments from a single monorepo with zero cross-stage resource name collisions.

## Scope

- Applies to: `infra/` CDK application, GitHub Actions CI/CD workflow (`.github/workflows/ci-cd.yml`), and semantic-release production pipeline.

## Rationale

Clean stage isolation allows every merged PR on `main` to deploy and smoke-test automatically in live AWS `dev` infrastructure before manual approval promotes it to `prod` without risking production data, secrets, or user pools.

## Measurement and Evaluation

| Metric | Target | Threshold | Method |
|---|---|---|---|
| Stage-isolated CDK stacks (`dev` and `prod` synth cleanly) | 3 stacks | 3 stacks | Test |
| Cross-stage physical resource name collisions | 0 | 0 | Test |
| Per-team serverless AWS hosting cost | <= \$5/mo | <= \$10/mo | Inspection |

## Verification

`infra/` CDK Jest tests (`prod-synth.test.ts`, `auth-stack.test.ts`, `infra-stack.test.ts`, `frontend-stack.test.ts`) verify both `dev` and `prod` stack synthesis and isolation; CI runs `cdk synth` for both stages on every PR and push.

## Acceptance Criteria

| ID | Criteria | Verification |
|---|---|---|
| NFR-005-AC-1 | `cdk synth -c stageName=dev` and `cdk synth -c stageName=prod` both succeed with stage-qualified resource names and zero secret/table collisions. | Test |
| NFR-005-AC-2 | PRs targeting `main` run validation only; merging to `main` auto-deploys `dev`, and promoting to `prod` requires `production` environment approval before deploying and running `semantic-release`. | Inspection |
| NFR-005-AC-3 | All Lambda handlers bundle cleanly with Node.js 26 runtime and pass CDK unit assertions. | Test |

## Dependencies

- **Upstream**: [FR-015](../functional/FR-015-squadlogic-domain-model.md) multi-tenant domain model
- **Downstream**: `.github/workflows/ci-cd.yml`

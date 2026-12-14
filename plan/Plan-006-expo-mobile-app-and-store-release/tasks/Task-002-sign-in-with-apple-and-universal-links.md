---
id: Task-002
title: "FR-029 — Sign in with Apple Cognito IdP, mobile OAuth callbacks & Universal Links"
type: Task
status: done
track: B
priority: P0
relationships:
  - target: "ix://squadlogic/squadlogic/FR-029"
    type: "references"
---

# Task-002: Sign in with Apple Cognito IdP, mobile OAuth callbacks & Universal Links

## Scope

Add optional `SignInWithApple` Cognito IdP in `infra/lib/auth-stack.ts`, register `squadlogic://auth/callback` & `squadlogic://login` in `infra/bin/app.ts`, serve `/.well-known/apple-app-site-association` & `/.well-known/assetlinks.json` from Next.js, and add `AppleAuthButton` alongside `GoogleAuthButton` on `/login`.

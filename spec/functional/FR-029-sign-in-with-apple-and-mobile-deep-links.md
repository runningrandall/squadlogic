---
id: FR-029
title: "Sign in with Apple Cognito IdP, mobile OAuth deep links, and Universal Links verification"
type: FR
relationships:
  - target: "ix://squadlogic/squadlogic/US-008"
    type: "satisfies"
  - target: "ix://squadlogic/squadlogic/FR-025"
    type: "depends_on"
  - target: "ix://squadlogic/squadlogic/ADR-006"
    type: "traces_to"
---

# [FR-029] Sign in with Apple Cognito IdP, mobile OAuth deep links, and Universal Links verification

## Description

To satisfy Apple App Store Guideline 4.8 (requiring Sign in with Apple wherever third-party social sign-in such as Google is offered) and support system-browser OAuth and deep links on iOS and Android, the system SHALL configure an optional `SignInWithApple` Cognito Identity Provider in CDK `AuthStack`, register `squadlogic://` mobile callback/logout URLs on the Cognito User Pool Client, expose `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` endpoints, and render a **Sign in with Apple** button alongside Google Sign-In when enabled.

## Inputs

- CDK context parameters (`appleClientId`, `appleTeamId`, `appleKeyId`, `applePrivateKey`)
- Environment variables (`APPLE_TEAM_ID`, `ANDROID_SHA256_CERT_FINGERPRINTS`, `NEXT_PUBLIC_APPLE_AUTH_ENABLED`)
- Mobile OAuth scheme `squadlogic://auth/callback` and `squadlogic://login`

## Outputs

- `CfnUserPoolIdentityProvider` (`SignInWithApple`) and `UserPoolClientIdentityProvider.APPLE` in `infra/lib/auth-stack.ts` when Apple CDK context is configured
- `squadlogic://auth/callback` and `squadlogic://login` included in Cognito `callbackUrls` and `logoutUrls` in `infra/bin/app.ts`
- `GET /.well-known/apple-app-site-association` and `GET /.well-known/assetlinks.json` Next.js route handlers returning valid JSON verification documents
- `AppleAuthButton` component rendered alongside `GoogleAuthButton` on `/login` when Apple sign-in is enabled

## Behavior

- When `appleClientId`, `appleTeamId`, `appleKeyId`, and `applePrivateKey` CDK context values are provided, `AuthStack` SHALL provision a `SignInWithApple` `CfnUserPoolIdentityProvider` mapping `email` and `name`, attach `UserPoolClientIdentityProvider.APPLE` to `SLUserPoolClient`, and declare dependency ordering before the client. When omitted, `AuthStack` SHALL synthesize cleanly without Apple IdP resources.
- `infra/bin/app.ts` SHALL include `squadlogic://auth/callback` in `callbackUrls` and `squadlogic://login` in `logoutUrls` across both `dev` and `prod` stages so mobile system-browser OAuth returns cleanly to the Expo app.
- `GET /.well-known/apple-app-site-association` SHALL return `200 application/json` containing `applinks.details` referencing `${APPLE_TEAM_ID}.io.squadlogic.app` for `/login`, `/onboarding`, `/teams/*`, and `/t/*`.
- `GET /.well-known/assetlinks.json` SHALL return `200 application/json` containing Android `delegate_permission/common.handle_all_urls` target `io.squadlogic.app` with configured SHA-256 certificate fingerprints.
- `AppleAuthButton` SHALL trigger Cognito federated `signInWithRedirect({ provider: 'Apple' })` and render with equal prominence alongside `GoogleAuthButton` when `NEXT_PUBLIC_APPLE_AUTH_ENABLED === 'true'`.

## Acceptance Criteria

| ID | Criteria | Verification |
|---|---|---|
| FR-029-AC-1 | `AuthStack` provisions `SignInWithApple` `CfnUserPoolIdentityProvider` and adds `SignInWithApple` to `SupportedIdentityProviders` when Apple CDK context is supplied, and omits it cleanly when absent. | Test |
| FR-029-AC-2 | `infra/bin/app.ts` registers `squadlogic://auth/callback` and `squadlogic://login` in Cognito OAuth callback/logout URLs for both `dev` and `prod` stages. | Test |
| FR-029-AC-3 | `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json` return valid `application/json` Universal Links / App Links payloads for `io.squadlogic.app`. | Test |
| FR-029-AC-4 | `AppleAuthButton` invokes Cognito `Apple` sign-in redirect and renders alongside `GoogleAuthButton` when enabled. | Test |

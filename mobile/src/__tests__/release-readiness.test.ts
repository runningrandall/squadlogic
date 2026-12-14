import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildExpoConfig } from '../../app.config.js';
import { trace } from '../test-utils/trace.js';

const CURRENT_DIR = dirname(fileURLToPath(import.meta.url));
const MOBILE_ROOT = resolve(CURRENT_DIR, '../..');
const REPO_ROOT = resolve(MOBILE_ROOT, '..');

describe('EAS config, CI pipeline, and store release readiness (FR-031)', () => {
  it('validates mobile/app.config.ts and mobile/eas.json store metadata and profiles', () => {
    trace("FR-031-AC-1");

    const expoConfig = buildExpoConfig({
      EXPO_PUBLIC_API_URL: 'https://api.squadlogic.io',
      EAS_PROJECT_ID: '00000000-0000-4000-8000-000000000001',
    });

    expect(expoConfig.name).toBe('SquadLogic');
    expect(expoConfig.scheme).toBe('squadlogic');
    expect(expoConfig.splash.backgroundColor).toBe('#1B5E3F');
    expect(expoConfig.splash.dark.backgroundColor).toBe('#181A1B');

    expect(expoConfig.ios.bundleIdentifier).toBe('io.squadlogic.app');
    expect(expoConfig.ios.usesAppleSignIn).toBe(true);
    expect(expoConfig.ios.infoPlist.NSFaceIDUsageDescription).toContain('Face ID');
    expect(expoConfig.ios.associatedDomains).toEqual([
      'applinks:squadlogic.io',
      'applinks:dev.squadlogic.io',
    ]);

    expect(expoConfig.android.package).toBe('io.squadlogic.app');
    expect(expoConfig.android.adaptiveIcon.backgroundColor).toBe('#1B5E3F');
    expect(expoConfig.android.intentFilters[0]?.autoVerify).toBe(true);
    expect(expoConfig.extra.apiUrl).toBe('https://api.squadlogic.io');
    expect(expoConfig.extra.eas.projectId).toBe(
      '00000000-0000-4000-8000-000000000001',
    );

    const easRaw = readFileSync(resolve(MOBILE_ROOT, 'eas.json'), 'utf8');
    const easJson = JSON.parse(easRaw) as {
      cli: { appVersionSource: string };
      build: {
        development: { developmentClient: boolean; distribution: string };
        preview: { distribution: string };
        production: {
          autoIncrement: boolean;
          android: { buildType: string };
          env: { EXPO_PUBLIC_API_URL: string };
        };
      };
      submit: {
        production: {
          ios: { appleTeamId: string; ascAppId: string };
          android: { track: string; serviceAccountKeyPath: string };
        };
      };
    };

    expect(easJson.cli.appVersionSource).toBe('remote');
    expect(easJson.build.development.developmentClient).toBe(true);
    expect(easJson.build.development.distribution).toBe('internal');
    expect(easJson.build.preview.distribution).toBe('internal');
    expect(easJson.build.production.autoIncrement).toBe(true);
    expect(easJson.build.production.android.buildType).toBe('app-bundle');
    expect(easJson.build.production.env.EXPO_PUBLIC_API_URL).toBe(
      'https://api.squadlogic.io',
    );
    expect(easJson.submit.production.ios.appleTeamId).toBeTruthy();
    expect(easJson.submit.production.ios.ascAppId).toBeTruthy();
    expect(easJson.submit.production.android.track).toBe('internal');
    expect(easJson.submit.production.android.serviceAccountKeyPath).toContain(
      'google-play-service-account.json',
    );
  });

  it('verifies mobile-eas.yml, ci-cd.yml workspace integration, and mobile-store-release.md runbook', () => {
    trace("FR-031-AC-2");

    const easWorkflow = readFileSync(
      resolve(REPO_ROOT, '.github/workflows/mobile-eas.yml'),
      'utf8',
    );
    expect(easWorkflow).toContain('workflow_dispatch:');
    expect(easWorkflow).toContain("'mobile-v*'");
    expect(easWorkflow).toContain('pnpm --filter @squadlogic/shared run test');
    expect(easWorkflow).toContain('pnpm --filter @squadlogic/mobile run test');
    expect(easWorkflow).toContain('eas build --platform');
    expect(easWorkflow).toContain('eas submit --platform');
    expect(easWorkflow).toContain('EXPO_TOKEN');
    // GitHub Actions forbids referencing `secrets.*` inside step/job `if:` expressions.
    const ifBlocks = easWorkflow.match(/^\s*if:.*(?:\n\s{10,}.*)*/gm) ?? [];
    for (const block of ifBlocks) {
      expect(block).not.toContain('secrets.');
    }

    const ciWorkflow = readFileSync(
      resolve(REPO_ROOT, '.github/workflows/ci-cd.yml'),
      'utf8',
    );
    expect(ciWorkflow).toContain('pnpm --filter @squadlogic/shared run lint');
    expect(ciWorkflow).toContain('pnpm --filter @squadlogic/mobile run lint');
    expect(ciWorkflow).toContain('pnpm --filter @squadlogic/shared run test');
    expect(ciWorkflow).toContain('pnpm --filter @squadlogic/mobile run test');
    expect(ciWorkflow).toContain('NEXT_PUBLIC_APPLE_AUTH_ENABLED');

    const runbook = readFileSync(
      resolve(REPO_ROOT, 'docs/runbooks/mobile-store-release.md'),
      'utf8',
    );
    expect(runbook).toContain('io.squadlogic.app');
    expect(runbook).toContain('-c appleClientId=');
    expect(runbook).toContain('APPLE_TEAM_ID');
    expect(runbook).toContain('ANDROID_SHA256_CERT_FINGERPRINTS');
    expect(runbook).toContain('Privacy Nutrition Labels');
    expect(runbook).toContain('Data Safety');
    expect(runbook).toContain('Guideline 1.2');
    expect(runbook).toContain('Guideline 4.2');
    expect(runbook).toContain('Guideline 4.8');
    expect(runbook).toContain('Guideline 5.1.1(v)');
    expect(runbook).toContain('Demo Reviewer Account');
  });
});

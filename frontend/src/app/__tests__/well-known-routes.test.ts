import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { trace } from '@/lib/quoin-trace';
import { GET as getAppleAssociation } from '../.well-known/apple-app-site-association/route';
import { GET as getAssetLinks } from '../.well-known/assetlinks.json/route';

describe('Universal Links and Android App Links well-known routes (FR-029-AC-3)', () => {
  const originalAppleTeamId = process.env.APPLE_TEAM_ID;
  const originalAndroidFingerprints = process.env.ANDROID_SHA256_CERT_FINGERPRINTS;

  beforeEach(() => {
    delete process.env.APPLE_TEAM_ID;
    delete process.env.ANDROID_SHA256_CERT_FINGERPRINTS;
  });

  afterEach(() => {
    if (originalAppleTeamId === undefined) {
      delete process.env.APPLE_TEAM_ID;
    } else {
      process.env.APPLE_TEAM_ID = originalAppleTeamId;
    }
    if (originalAndroidFingerprints === undefined) {
      delete process.env.ANDROID_SHA256_CERT_FINGERPRINTS;
    } else {
      process.env.ANDROID_SHA256_CERT_FINGERPRINTS = originalAndroidFingerprints;
    }
  });

  it('serves valid apple-app-site-association JSON with configured APPLE_TEAM_ID and placeholder fallback', async () => {
    trace("FR-029-AC-3");

    // Fallback when APPLE_TEAM_ID is omitted
    const fallbackRes = getAppleAssociation();
    expect(fallbackRes.status).toBe(200);
    expect(fallbackRes.headers.get('content-type')).toContain('application/json');
    expect(fallbackRes.headers.get('cache-control')).toBe('public, max-age=3600');
    const fallbackBody = await fallbackRes.json();
    expect(fallbackBody).toEqual({
      applinks: {
        apps: [],
        details: [
          {
            appID: 'TEAMIDPLACEHOLDER.io.squadlogic.app',
            paths: ['/login', '/onboarding', '/teams/*', '/t/*'],
          },
        ],
      },
      webcredentials: {
        apps: ['TEAMIDPLACEHOLDER.io.squadlogic.app'],
      },
    });

    // Configured APPLE_TEAM_ID (trimmed)
    process.env.APPLE_TEAM_ID = '  ABCD123456  ';
    const configuredRes = getAppleAssociation();
    expect(configuredRes.status).toBe(200);
    expect(configuredRes.headers.get('content-type')).toContain('application/json');
    expect(configuredRes.headers.get('cache-control')).toBe('public, max-age=3600');
    const configuredBody = await configuredRes.json();
    expect(configuredBody).toEqual({
      applinks: {
        apps: [],
        details: [
          {
            appID: 'ABCD123456.io.squadlogic.app',
            paths: ['/login', '/onboarding', '/teams/*', '/t/*'],
          },
        ],
      },
      webcredentials: {
        apps: ['ABCD123456.io.squadlogic.app'],
      },
    });
  });

  it('serves valid Android assetlinks.json parsing comma-separated SHA-256 fingerprints cleanly', async () => {
    trace("FR-029-AC-3");

    // Empty when unset
    const emptyRes = getAssetLinks();
    expect(emptyRes.status).toBe(200);
    expect(emptyRes.headers.get('content-type')).toContain('application/json');
    expect(emptyRes.headers.get('cache-control')).toBe('public, max-age=3600');
    expect(await emptyRes.json()).toEqual([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'io.squadlogic.app',
          sha256_cert_fingerprints: [],
        },
      },
    ]);

    // Comma-separated with whitespace and trailing empty entry
    process.env.ANDROID_SHA256_CERT_FINGERPRINTS =
      ' AA:BB:CC:11 , , DD:EE:FF:22, ';
    const populatedRes = getAssetLinks();
    expect(populatedRes.status).toBe(200);
    expect(populatedRes.headers.get('content-type')).toContain('application/json');
    expect(await populatedRes.json()).toEqual([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'io.squadlogic.app',
          sha256_cert_fingerprints: ['AA:BB:CC:11', 'DD:EE:FF:22'],
        },
      },
    ]);
  });
});

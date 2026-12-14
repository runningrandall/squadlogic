import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { trace } from '@/lib/quoin-trace';

const PUBLIC_DIR = resolve(__dirname, '../../../public');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

interface ManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
}

interface WebAppManifest {
  id?: string;
  name: string;
  short_name: string;
  description?: string;
  start_url: string;
  scope?: string;
  display: string;
  orientation?: string;
  background_color?: string;
  theme_color?: string;
  icons: ManifestIcon[];
}

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = readFileSync(filePath);
  expect(buf.length).toBeGreaterThan(24);
  expect(buf.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
  expect(buf.subarray(12, 16).toString('ascii')).toBe('IHDR');
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

describe('Trailhead PWA manifest, icons, and service worker', () => {
  const manifestPath = resolve(PUBLIC_DIR, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf-8')) as WebAppManifest;

  it('has valid Trailhead standalone PWA manifest metadata', () => {
    expect(manifest.id).toBe('/trailhead');
    expect(manifest.start_url).toBe('/trailhead');
    expect(manifest.scope).toBe('/');
    expect(manifest.display).toBe('standalone');
    expect(manifest.orientation).toBe('portrait-primary');
    expect(manifest.name).toBe('SquadLogic Trailhead');
    expect(manifest.short_name).toBe('SquadLogic');
    expect(manifest.theme_color).toBe('#1B5E3F');
    expect(manifest.background_color).toBe('#181A1B');
  });

  it('declares 192x192, 512x512, and maskable PNG icons that exist with valid PNG headers and dimensions', () => {
    expect(Array.isArray(manifest.icons)).toBe(true);
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);

    const has192 = manifest.icons.some((i) => i.sizes === '192x192');
    const has512 = manifest.icons.some(
      (i) => i.sizes === '512x512' && i.purpose !== 'maskable',
    );
    const hasMaskable = manifest.icons.some(
      (i) => i.sizes === '512x512' && i.purpose?.includes('maskable'),
    );

    expect(has192).toBe(true);
    expect(has512).toBe(true);
    expect(hasMaskable).toBe(true);

    for (const icon of manifest.icons) {
      expect(icon.src.startsWith('/')).toBe(true);
      expect(icon.type).toBe('image/png');
      const diskPath = resolve(PUBLIC_DIR, icon.src.replace(/^\//, ''));
      expect(existsSync(diskPath)).toBe(true);

      const { width, height } = readPngDimensions(diskPath);
      expect(`${width}x${height}`).toBe(icon.sizes);
    }
  });

  it('includes a valid 180x180 apple-touch-icon.png for iOS Safari Add to Home Screen', () => {
    const appleIconPath = resolve(PUBLIC_DIR, 'icons/apple-touch-icon.png');
    expect(existsSync(appleIconPath)).toBe(true);
    const { width, height } = readPngDimensions(appleIconPath);
    expect(width).toBe(180);
    expect(height).toBe(180);
  });

  it('pre-caches PWA icons and team-scoped Trailhead/Lap Tapper shells in sw.js with bumped cache version and excludes /api/ from CacheStorage', () => {
    trace("FR-017-AC-8");
    const swPath = resolve(PUBLIC_DIR, 'sw.js');
    expect(existsSync(swPath)).toBe(true);
    const sw = readFileSync(swPath, 'utf-8');

    expect(sw).toContain("const CACHE_NAME = 'squadlogic-pwa-v4'");
    expect(sw).toContain("'/trailhead'");
    expect(sw).toContain("'/race-day/lap-tapper'");
    expect(sw).toContain('TEAM_TRAILHEAD_ROUTE');
    expect(sw).toContain('TEAM_LAP_TAPPER_ROUTE');
    expect(sw).toContain('/teams\\/');
    expect(sw).toContain("'/icons/icon-192.png'");
    expect(sw).toContain("'/icons/icon-512.png'");
    expect(sw).toContain("'/icons/icon-maskable-512.png'");
    expect(sw).toContain("'/icons/apple-touch-icon.png'");
    expect(sw).toContain("'/api/'");
  });
});

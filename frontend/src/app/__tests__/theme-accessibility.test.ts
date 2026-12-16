import { readdirSync, readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { getContrastRatio } from '@/lib/brand-theme';
import { trace } from '@/lib/quoin-trace';
import { SQUADLOGIC_PALETTE } from '@/lib/theme';

const FRONTEND_SRC_DIR = resolve(__dirname, '../..');
const GLOBALS_CSS_PATH = resolve(__dirname, '../globals.css');

export interface UnthemedClassFinding {
  file: string;
  line: number;
  kind: 'dark-text-without-dark-variant' | 'light-bg-without-dark-variant';
  snippet: string;
}

const UNTHEMED_DARK_TEXT_RE =
  /(?<![:\-\w])text-(?:slate|gray|zinc|neutral|stone)-(?:700|800|900|950)\b/;
const UNTHEMED_LIGHT_BG_RE =
  /(?<![:\-\w])bg-(?:white|slate-50|gray-50|slate-100|gray-100)(?![/\-\w])/;

function parseGlobalsCssTokens(css: string): {
  light: Record<string, string>;
  dark: Record<string, string>;
} {
  const light: Record<string, string> = {};
  const dark: Record<string, string> = {};
  const tokenRe = /--sl-([a-z0-9-]+)-(light|dark)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g;

  for (const match of css.matchAll(tokenRe)) {
    const [, name, mode, hex] = match;
    if (mode === 'light') {
      light[name] = hex.toUpperCase();
    } else {
      dark[name] = hex.toUpperCase();
    }
  }

  return { light, dark };
}

function collectTsxFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') {
        continue;
      }
      collectTsxFiles(fullPath, out);
    } else if (
      entry.name.endsWith('.tsx') &&
      !entry.name.includes('.test.') &&
      !entry.name.includes('.spec.')
    ) {
      out.push(fullPath);
    }
  }
  return out;
}

/**
 * Strips embedded print/PDF HTML document template literals (e.g. `<!DOCTYPE html>...`)
 * while preserving line count so reported line numbers remain exact.
 */
function stripPrintHtmlDocuments(source: string): string {
  return source.replace(/`[^`]*<!DOCTYPE\s+html[\s\S]*?`/gi, (block) =>
    block.replace(/[^\n]/g, ' '),
  );
}

/**
 * Scans `frontend/src/app/**\/*.tsx` and `frontend/src/components/**\/*.tsx`
 * (excluding test files and print/PDF HTML generators) for hardcoded dark-on-dark
 * text classes or light-only background classes missing a paired `dark:` variant.
 */
export function scanFrontendUnthemedColorClasses(
  srcRoot: string = FRONTEND_SRC_DIR,
): UnthemedClassFinding[] {
  const roots = [resolve(srcRoot, 'app'), resolve(srcRoot, 'components')];
  const files = roots.flatMap((dir) => collectTsxFiles(dir));
  const findings: UnthemedClassFinding[] = [];

  for (const filePath of files) {
    const raw = readFileSync(filePath, 'utf-8');
    const cleaned = stripPrintHtmlDocuments(raw);
    const lines = cleaned.split('\n');
    const relPath = relative(srcRoot, filePath);

    for (let idx = 0; idx < lines.length; idx++) {
      const line = lines[idx];
      const trimmed = line.trim();
      if (
        !trimmed ||
        trimmed.startsWith('//') ||
        trimmed.startsWith('*') ||
        trimmed.startsWith('/*') ||
        trimmed.includes('print:')
      ) {
        continue;
      }

      if (UNTHEMED_DARK_TEXT_RE.test(line) && !/\bdark:text-/.test(line)) {
        findings.push({
          file: relPath,
          line: idx + 1,
          kind: 'dark-text-without-dark-variant',
          snippet: trimmed.slice(0, 140),
        });
      }

      if (UNTHEMED_LIGHT_BG_RE.test(line) && !/\bdark:bg-/.test(line)) {
        findings.push({
          file: relPath,
          line: idx + 1,
          kind: 'light-bg-without-dark-variant',
          snippet: trimmed.slice(0, 140),
        });
      }
    }
  }

  return findings;
}

describe('SquadLogic WCAG 2.1 AA theme tokens & dark-mode accessibility (NFR-007)', () => {
  it('verifies every globals.css light and dark foreground/background pair passes WCAG 2.1 AA and required CSS directives exist', () => {
    trace("NFR-007-AC-1");

    const globalsCss = readFileSync(GLOBALS_CSS_PATH, 'utf-8');
    const parsed = parseGlobalsCssTokens(globalsCss);

    const expectedCssToPaletteKeys: ReadonlyArray<
      readonly [string, keyof (typeof SQUADLOGIC_PALETTE)['light']]
    > = [
      ['bg', 'bg'],
      ['surface', 'surface'],
      ['surface-subtle', 'surfaceSubtle'],
      ['ink', 'ink'],
      ['ink-muted', 'inkMuted'],
      ['border', 'border'],
      ['border-strong', 'borderStrong'],
      ['pine', 'pine'],
      ['pine-hover', 'pineHover'],
      ['on-pine', 'onPine'],
      ['pine-soft', 'pineSoft'],
      ['sandstone', 'sandstone'],
      ['sandstone-hover', 'sandstoneHover'],
      ['on-sandstone', 'onSandstone'],
      ['sandstone-soft', 'sandstoneSoft'],
      ['success', 'success'],
      ['on-success', 'onSuccess'],
      ['warning', 'warning'],
      ['on-warning', 'onWarning'],
      ['danger', 'danger'],
      ['on-danger', 'onDanger'],
    ];

    // Confirm 1:1 parity between globals.css raw tokens and SQUADLOGIC_PALETTE
    for (const mode of ['light', 'dark'] as const) {
      for (const [cssKey, paletteKey] of expectedCssToPaletteKeys) {
        expect(
          parsed[mode][cssKey],
          `globals.css --sl-${cssKey}-${mode} must match SQUADLOGIC_PALETTE.${mode}.${paletteKey}`,
        ).toBe(SQUADLOGIC_PALETTE[mode][paletteKey].toUpperCase());
      }
    }

    // Mathematical WCAG 2.1 AA verification (>= 4.5:1 normal text)
    const textPairs: ReadonlyArray<readonly [string, string]> = [
      ['ink', 'bg'],
      ['ink', 'surface'],
      ['ink', 'surface-subtle'],
      ['ink-muted', 'bg'],
      ['ink-muted', 'surface'],
      ['ink-muted', 'surface-subtle'],
      ['pine', 'bg'],
      ['pine', 'surface'],
      ['pine', 'surface-subtle'],
      ['pine', 'pine-soft'],
      ['on-pine', 'pine'],
      ['on-pine', 'pine-hover'],
      ['sandstone', 'bg'],
      ['sandstone', 'surface'],
      ['sandstone', 'surface-subtle'],
      ['sandstone', 'sandstone-soft'],
      ['on-sandstone', 'sandstone'],
      ['on-sandstone', 'sandstone-hover'],
      ['success', 'bg'],
      ['success', 'surface'],
      ['success', 'surface-subtle'],
      ['on-success', 'success'],
      ['warning', 'bg'],
      ['warning', 'surface'],
      ['warning', 'surface-subtle'],
      ['on-warning', 'warning'],
      ['danger', 'bg'],
      ['danger', 'surface'],
      ['danger', 'surface-subtle'],
      ['on-danger', 'danger'],
    ];

    // Non-text UI boundaries & scrollbar thumb contrast (>= 3.0:1 WCAG 1.4.11)
    const uiPairs: ReadonlyArray<readonly [string, string]> = [
      ['border-strong', 'bg'],
      ['border-strong', 'surface'],
      ['border-strong', 'surface-subtle'],
    ];

    for (const mode of ['light', 'dark'] as const) {
      const tokens = parsed[mode];
      for (const [fg, bg] of textPairs) {
        const ratio = getContrastRatio(tokens[fg], tokens[bg]);
        expect(
          ratio,
          `${mode}: --sl-${fg} (${tokens[fg]}) on --sl-${bg} (${tokens[bg]}) = ${ratio.toFixed(2)}:1 (requires >= 4.5:1)`,
        ).toBeGreaterThanOrEqual(4.5);
      }

      for (const [fg, bg] of uiPairs) {
        const ratio = getContrastRatio(tokens[fg], tokens[bg]);
        expect(
          ratio,
          `${mode}: --sl-${fg} (${tokens[fg]}) on --sl-${bg} (${tokens[bg]}) = ${ratio.toFixed(2)}:1 (requires >= 3.0:1)`,
        ).toBeGreaterThanOrEqual(3.0);
      }
    }

    // Required Tailwind v4 dark variant, color-scheme, scrollbar, forced-colors, and focus-visible rules
    expect(globalsCss).toContain('@custom-variant dark');
    expect(globalsCss).toContain('meta[name="color-scheme"][content="dark"]');
    expect(globalsCss).toContain('meta[name="color-scheme"][content="light"]');
    expect(globalsCss).toContain('color-scheme: light dark;');
    expect(globalsCss).toContain('@media (forced-colors: active)');
    expect(globalsCss).toContain(':focus-visible');
    expect(globalsCss).toContain('scrollbar-color:');
    expect(globalsCss).toContain('@supports not (scrollbar-color: auto)');
    expect(globalsCss).not.toMatch(/transition[^;]*scrollbar-color/);
    expect(globalsCss).toContain('--color-sl-on-success: var(--sl-on-success);');
    expect(globalsCss).toContain('--color-sl-on-warning: var(--sl-on-warning);');
    expect(globalsCss).toContain('--color-sl-on-danger: var(--sl-on-danger);');
  });

  it('has zero un-themed dark-text or light-background utility classes across frontend app and components', () => {
    trace("NFR-007-AC-2");

    const findings = scanFrontendUnthemedColorClasses();
    const summary = findings
      .slice(0, 15)
      .map((f) => `${f.file}:${f.line} [${f.kind}] ${f.snippet}`)
      .join('\n');

    expect(
      findings.length,
      `Found ${findings.length} un-themed utility class occurrences across ${new Set(findings.map((f) => f.file)).size} files:\n${summary}`,
    ).toBe(0);
  });
});

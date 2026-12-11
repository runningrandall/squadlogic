import { describe, expect, it } from 'vitest';
import {
  buildBrandCssVariables,
  buildCalendarSubscribeUrls,
  buildPublicHubPath,
  buildPublicHubUrl,
  DEFAULT_BRAND_COLORS,
  getContrastRatio,
  getContrastTextColor,
  getRelativeLuminance,
  isValidPublicSlug,
  normalizePublicSlug,
  sanitizeHexColor,
  sanitizeHttpUrl,
} from '../brand-theme';

describe('brand-theme helpers', () => {
  describe('sanitizeHexColor', () => {
    it('accepts valid 6-digit hex colors and normalizes to lowercase', () => {
      expect(sanitizeHexColor('#1D4ED8')).toBe('#1d4ed8');
      expect(sanitizeHexColor('  #0f172a  ')).toBe('#0f172a');
    });

    it('expands valid 3-digit shorthand hex colors', () => {
      expect(sanitizeHexColor('#AbC')).toBe('#aabbcc');
      expect(sanitizeHexColor('#0f8')).toBe('#00ff88');
    });

    it('falls back safely on invalid, empty, or unsafe CSS values', () => {
      expect(sanitizeHexColor(null, '#2563eb')).toBe('#2563eb');
      expect(sanitizeHexColor(undefined, '#0f172a')).toBe('#0f172a');
      expect(sanitizeHexColor('', '#2563eb')).toBe('#2563eb');
      expect(sanitizeHexColor('red; background:url(javascript:alert(1))', '#2563eb')).toBe(
        '#2563eb',
      );
      expect(sanitizeHexColor('#12345g', '#2563eb')).toBe('#2563eb');
    });
  });

  describe('sanitizeHttpUrl', () => {
    it('allows http and https URLs and blocks unsafe schemes', () => {
      expect(sanitizeHttpUrl('https://lehimtb.com/logo.png')).toBe('https://lehimtb.com/logo.png');
      expect(sanitizeHttpUrl('http://localhost:3000/logo.svg')).toBe(
        'http://localhost:3000/logo.svg',
      );
      expect(sanitizeHttpUrl('javascript:alert(1)')).toBeNull();
      expect(sanitizeHttpUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
      expect(sanitizeHttpUrl('not-a-url')).toBeNull();
      expect(sanitizeHttpUrl('')).toBeNull();
      expect(sanitizeHttpUrl(null)).toBeNull();
    });
  });

  describe('WCAG contrast helpers', () => {
    it('computes relative luminance and contrast ratios accurately', () => {
      expect(getRelativeLuminance('#000000')).toBeCloseTo(0, 4);
      expect(getRelativeLuminance('#ffffff')).toBeCloseTo(1, 4);
      expect(getContrastRatio('#000000', '#ffffff')).toBe(21);
      expect(getContrastRatio('#2563eb', '#2563eb')).toBe(1);
    });

    it('chooses accessible light or dark foreground text color for dynamic brand colors', () => {
      expect(getContrastTextColor('#0f172a')).toBe('#ffffff');
      expect(getContrastTextColor('#1d4ed8')).toBe('#ffffff');
      expect(getContrastTextColor('#f8fafc')).toBe('#0f172a');
      expect(getContrastTextColor('#facc15')).toBe('#0f172a');
    });
  });

  describe('public slug and URL helpers', () => {
    it('normalizes and validates public team hub slugs', () => {
      expect(normalizePublicSlug('  Lehi Composite MTB 2027!  ')).toBe('lehi-composite-mtb-2027');
      expect(normalizePublicSlug('___Alpine___Riders___')).toBe('alpine-riders');
      expect(normalizePublicSlug('a'.repeat(60))).toHaveLength(48);

      expect(isValidPublicSlug('lehi-mtb')).toBe(true);
      expect(isValidPublicSlug('team-1')).toBe(true);
      expect(isValidPublicSlug('ab')).toBe(false);
      expect(isValidPublicSlug('bad--slug')).toBe(false);
      expect(isValidPublicSlug('-leading')).toBe(false);
      expect(isValidPublicSlug('trailing-')).toBe(false);
    });

    it('builds relative and absolute Public Team Hub URLs', () => {
      expect(buildPublicHubPath('Lehi-MTB')).toBe('/t/lehi-mtb');
      expect(buildPublicHubUrl('lehi-mtb')).toBe('/t/lehi-mtb');
      expect(buildPublicHubUrl('lehi-mtb', 'https://app.squadlogic.io/')).toBe(
        'https://app.squadlogic.io/t/lehi-mtb',
      );
    });

    it('builds https, webcal, and download calendar subscription URLs', () => {
      expect(
        buildCalendarSubscribeUrls('/public/calendars/org-1/team-1.ics', 'https://api.squadlogic.io/'),
      ).toEqual({
        httpsUrl: 'https://api.squadlogic.io/public/calendars/org-1/team-1.ics',
        webcalUrl: 'webcal://api.squadlogic.io/public/calendars/org-1/team-1.ics',
        downloadUrl: 'https://api.squadlogic.io/public/calendars/org-1/team-1.ics',
      });

      expect(buildCalendarSubscribeUrls('public/calendars/org-1/team-1.ics', '')).toEqual({
        httpsUrl: '/public/calendars/org-1/team-1.ics',
        webcalUrl: '/public/calendars/org-1/team-1.ics',
        downloadUrl: '/public/calendars/org-1/team-1.ics',
      });
    });
  });

  describe('buildBrandCssVariables', () => {
    it('returns sanitized CSS variables with defaults and contrast foregrounds', () => {
      expect(buildBrandCssVariables(null)).toEqual({
        '--brand-primary': DEFAULT_BRAND_COLORS.primaryColor,
        '--brand-accent': DEFAULT_BRAND_COLORS.accentColor,
        '--brand-surface': DEFAULT_BRAND_COLORS.tertiaryColor,
        '--brand-on-primary': '#ffffff',
        '--brand-on-accent': '#ffffff',
      });

      expect(
        buildBrandCssVariables({
          primaryColor: '#FACC15',
          accentColor: '#1E293B',
          tertiaryColor: 'invalid-color',
        }),
      ).toEqual({
        '--brand-primary': '#facc15',
        '--brand-accent': '#1e293b',
        '--brand-surface': DEFAULT_BRAND_COLORS.tertiaryColor,
        '--brand-on-primary': '#0f172a',
        '--brand-on-accent': '#ffffff',
      });
    });
  });
});

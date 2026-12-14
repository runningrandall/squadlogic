import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { trace } from '@/lib/quoin-trace';
import { getContrastRatio } from '@/lib/brand-theme';
import {
  SQUADLOGIC_PALETTE,
  THEME_STORAGE_KEY,
  applyThemePreference,
  getStoredThemePreference,
} from '@/lib/theme';
import {
  Alert,
  Badge,
  BrandMark,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  Select,
  ThemeSelector,
} from '@/components/ui';
import DashboardLayout from '@/app/(dashboard)/layout';
import LoginPage from '@/app/(auth)/login/page';

// Mock Next.js and app providers for shell & login brand-consistency tests
vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    className,
    onClick,
  }: {
    children: React.ReactNode;
    href: string;
    className?: string;
    onClick?: () => void;
  }) => (
    <a href={href} className={className} onClick={onClick}>
      {children}
    </a>
  ),
}));

vi.mock('aws-amplify/auth', () => ({
  signOut: vi.fn(),
}));

vi.mock('@/components/google-auth-button', () => ({
  PENDING_INVITE_STORAGE_KEY: 'squadlogic:pendingInviteCode',
  GoogleAuthButton: ({ label }: { label: string }) => (
    <button type="button">{label}</button>
  ),
}));

vi.mock('@/components/auth-guard', () => ({
  AuthGuard: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    user: {
      userId: 'user-1',
      email: 'coach@squadlogic.io',
      role: 'TeamAdmin',
      organizationId: 'org-1',
    },
    isLoading: false,
    isAuthenticated: false,
    organizationId: 'org-1',
    hasOrganization: true,
    orgRole: null,
    teamMemberships: [],
    signIn: vi.fn(),
    confirmNewPassword: vi.fn(),
    signOut: vi.fn(),
  }),
}));

vi.mock('@/lib/nav-context', () => ({
  NavProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useNav: () => ({
    teams: [{ teamId: 'team-a', name: 'Lehi Pioneers', sport: 'Mountain Biking' }],
    selectedTeam: { teamId: 'team-a', name: 'Lehi Pioneers', sport: 'Mountain Biking' },
    lastSelectedTeamId: 'team-a',
    selectTeam: vi.fn(),
    setSelectedTeam: vi.fn(),
    isLoadingTeams: false,
    teamsLoaded: true,
    teamsLoadError: false,
    refreshTeams: vi.fn(),
  }),
}));

// Return an aggressively custom white-label team brand to prove platform chrome ignores it (NFR-007-AC-4)
vi.mock('@/lib/brand-theme-context', () => ({
  TeamBrandProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useTeamBrand: () => ({
    brandProfile: {
      configured: true,
      teamDisplayName: 'Custom Neon Flyers',
      logoUrl: 'https://example.com/custom-logo.png',
      primaryColor: '#ff00ff',
      accentColor: '#00ff00',
      tertiaryColor: '#ffff00',
    },
    cssVariables: { '--brand-primary': '#ff00ff' },
  }),
}));

const PUBLIC_DIR = resolve(__dirname, '../../../../public');
const APP_DIR = resolve(__dirname, '../../../app');

function installDialogMock() {
  const showModalSpy = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  });
  const closeSpy = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  });

  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    writable: true,
    value: showModalSpy,
  });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true,
    writable: true,
    value: closeSpy,
  });

  return { showModalSpy, closeSpy };
}

describe('SquadLogic Uinta Pine & Sandstone Design System (NFR-007)', () => {
  let mediaListeners: Array<(e: MediaQueryListEvent) => void> = [];
  let currentSystemDark = false;

  beforeEach(() => {
    window.localStorage.clear();
    document.head.innerHTML = '<meta name="color-scheme" content="light dark" />';
    mediaListeners = [];
    currentSystemDark = false;

    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query.includes('dark') ? currentSystemDark : false,
        media: query,
        onchange: null,
        addEventListener: (_event: string, listener: (e: MediaQueryListEvent) => void) => {
          mediaListeners.push(listener);
        },
        removeEventListener: (_event: string, listener: (e: MediaQueryListEvent) => void) => {
          mediaListeners = mediaListeners.filter((l) => l !== listener);
        },
        dispatchEvent: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('meets >= 4.5:1 WCAG contrast on all light and dark Uinta Pine & Sandstone pairs and configures manifest & CSS tokens', () => {
    trace("NFR-007-AC-1");

    const { light, dark } = SQUADLOGIC_PALETTE;

    // Required pairs from NFR-007-AC-1
    expect(getContrastRatio(light.pine, light.onPine)).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio(light.sandstone, light.onSandstone)).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio(dark.pine, dark.onPine)).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio(dark.sandstone, dark.onSandstone)).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio(light.ink, light.bg)).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio(dark.ink, dark.bg)).toBeGreaterThanOrEqual(4.5);

    // Muted body text contrast in both modes
    expect(getContrastRatio(light.inkMuted, light.bg)).toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio(dark.inkMuted, dark.bg)).toBeGreaterThanOrEqual(4.5);

    // Manifest colors & canonical SVG mark
    const manifest = JSON.parse(
      readFileSync(resolve(PUBLIC_DIR, 'manifest.json'), 'utf-8'),
    ) as { theme_color: string; background_color: string };
    expect(manifest.theme_color).toBe('#1B5E3F');
    expect(manifest.background_color).toBe('#181A1B');
    expect(existsSync(resolve(PUBLIC_DIR, 'icons/squadlogic-mark.svg'))).toBe(true);

    // Verify globals.css implements color-scheme, light-dark(), prefers-color-scheme fallback, forced-colors, and dialog containment
    const globalsCss = readFileSync(resolve(APP_DIR, 'globals.css'), 'utf-8');
    expect(globalsCss).toContain('color-scheme: light dark;');
    expect(globalsCss).toContain('@media (prefers-color-scheme: dark)');
    expect(globalsCss).toContain('@supports (color: light-dark(white, black))');
    expect(globalsCss).toContain('@media (forced-colors: active)');
    expect(globalsCss).toContain('dialog:modal');
    expect(globalsCss).toContain('overscroll-behavior: contain;');
    expect(globalsCss).toContain('.pt-safe');
    expect(globalsCss).toContain('.pb-safe');
  });

  it('defaults ThemeSelector to system, persists light/dark overrides, clears storage on system, and syncs cross-tab storage events', () => {
    trace("NFR-007-AC-2");

    render(<ThemeSelector />);

    const systemRadio = screen.getByRole('radio', { name: /System \(Currently light\)/i });
    const lightRadio = screen.getByRole('radio', { name: /^Light/i });
    const darkRadio = screen.getByRole('radio', { name: /^Dark/i });

    expect(systemRadio).toHaveAttribute('aria-checked', 'true');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(
      document.querySelector('meta[name="color-scheme"]')?.getAttribute('content'),
    ).toBe('light dark');

    // Pin Dark
    fireEvent.click(darkRadio);
    expect(darkRadio).toHaveAttribute('aria-checked', 'true');
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(
      document.querySelector('meta[name="color-scheme"]')?.getAttribute('content'),
    ).toBe('dark');

    // System preference changing to dark MUST NOT delete the stored dark override
    act(() => {
      currentSystemDark = true;
      mediaListeners.forEach((fn) =>
        fn({ matches: true } as MediaQueryListEvent),
      );
    });
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(
      screen.getByRole('radio', { name: /System \(Currently dark\)/i }),
    ).toBeInTheDocument();

    // Cross-tab storage event switching to light updates meta + UI
    act(() => {
      window.localStorage.setItem(THEME_STORAGE_KEY, 'light');
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: THEME_STORAGE_KEY,
          newValue: 'light',
        }),
      );
    });
    expect(lightRadio).toHaveAttribute('aria-checked', 'true');
    expect(
      document.querySelector('meta[name="color-scheme"]')?.getAttribute('content'),
    ).toBe('light');

    // Return to System removes localStorage entry and resets meta to "light dark"
    fireEvent.click(screen.getByRole('radio', { name: /System \(Currently dark\)/i }));
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
    expect(getStoredThemePreference()).toBe('system');
    expect(
      document.querySelector('meta[name="color-scheme"]')?.getAttribute('content'),
    ).toBe('light dark');

    // Direct helper check
    act(() => {
      applyThemePreference('dark');
    });
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    act(() => {
      applyThemePreference('system');
    });
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBeNull();
  });

  it('renders accessible semantics for shared UI primitives including native <dialog> Modal, 44px Button, and icon-backed Alert', () => {
    trace("NFR-007-AC-3");
    const { showModalSpy, closeSpy } = installDialogMock();
    const handleClose = vi.fn();

    render(
      <div>
        <BrandMark />
        <PageHeader
          scopeLabel="Team Roster"
          title="Lehi Pioneers"
          subtitle="Utah NICA squad"
          actions={<Button>Add Rider</Button>}
        />
        <Card>
          <CardHeader>
            <CardTitle>Summary</CardTitle>
            <Badge tone="sandstone">Varsity</Badge>
          </CardHeader>
          <CardContent>
            <Alert variant="warning" title="Weather advisory">
              Lightning detected 8 miles away.
            </Alert>
            <Input label="Rider Name" placeholder="Alex Rivera" />
            <Select label="Division">
              <option value="varsity">Varsity</option>
            </Select>
          </CardContent>
        </Card>
        <EmptyState
          title="No practices scheduled"
          description="Create your first team practice."
          action={<Button variant="accent">New Practice</Button>}
        />
        <Modal
          open
          dismissible
          onClose={handleClose}
          title="Confirm Rider Update"
        >
          <p>Update rider details?</p>
        </Modal>
      </div>,
    );

    // BrandMark
    expect(document.querySelector('[data-sl-brand-mark="true"]')).toBeInTheDocument();

    // Button default >= 44px touch target
    const addRiderBtn = screen.getByRole('button', { name: 'Add Rider' });
    expect(addRiderBtn.className).toContain('min-h-[44px]');

    // Alert has role="alert" and visible non-color-only SVG icon
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Lightning detected 8 miles away.');
    expect(alert.querySelector('[data-sl-alert-icon="warning"]')).toBeInTheDocument();

    // Modal uses native <dialog> opened via showModal(), NO role="dialog" or aria-modal
    const dialog = document.querySelector('dialog');
    expect(dialog).not.toBeNull();
    expect(showModalSpy).toHaveBeenCalledTimes(1);
    expect(dialog?.getAttribute('role')).toBeNull();
    expect(dialog?.getAttribute('aria-modal')).toBeNull();
    expect(dialog?.getAttribute('closedby')).toBe('any');
    const labelledBy = dialog?.getAttribute('aria-labelledby');
    expect(labelledBy).toBeTruthy();
    expect(document.getElementById(labelledBy!)).toHaveTextContent('Confirm Rider Update');

    // Close button closes native dialog
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    expect(closeSpy).toHaveBeenCalledTimes(1);
    expect(handleClose).toHaveBeenCalledTimes(1);
  });

  it('renders SquadLogic BrandMark and Uinta Pine & Sandstone chrome on dashboard shell and login without leaking team white-label colors', () => {
    trace("NFR-007-AC-4");

    const dash = render(
      <DashboardLayout>
        <div>Workspace Body</div>
      </DashboardLayout>,
    );

    // Renders SquadLogic BrandMark in sidebar & mobile header
    const marks = document.querySelectorAll('[data-sl-brand-mark="true"]');
    expect(marks.length).toBeGreaterThanOrEqual(2);

    // Includes Account Settings link in sidebar footer
    expect(
      screen.getByRole('link', { name: 'Account Settings' }),
    ).toHaveAttribute('href', '/settings/account');

    // Never leaks custom team white-label name, logo, or --brand-primary into platform shell chrome
    expect(screen.queryByText('Custom Neon Flyers')).not.toBeInTheDocument();
    expect(screen.queryByText('Powered by SquadLogic')).not.toBeInTheDocument();
    const shell = document.querySelector('[data-sl-shell="true"]') as HTMLElement;
    expect(shell.style.getPropertyValue('--brand-primary')).toBe('');
    dash.unmount();

    // Login page renders BrandMark + Privacy & Terms links
    const login = render(<LoginPage />);
    expect(document.querySelector('[data-sl-brand-mark="true"]')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute(
      'href',
      '/privacy',
    );
    expect(screen.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute(
      'href',
      '/terms',
    );
    login.unmount();
  });
});

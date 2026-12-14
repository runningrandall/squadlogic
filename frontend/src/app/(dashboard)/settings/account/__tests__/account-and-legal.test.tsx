import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { trace } from '@/lib/quoin-trace';
import { ApiError } from '@/lib/api';

const mockReplace = vi.fn();
const mockApiGet = vi.fn();
const mockApiPut = vi.fn();
const mockApiDelete = vi.fn();
const mockSignOut = vi.fn();
const mockClearAllOfflineData = vi.fn();
const mockClearLapTapperOfflineData = vi.fn();
const mockClearAllLastSelectedTeamIds = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace, push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    className,
  }: {
    children: React.ReactNode;
    href: string;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return {
    ...actual,
    api: {
      ...actual.api,
      get: (...args: unknown[]) => mockApiGet(...args),
      put: (...args: unknown[]) => mockApiPut(...args),
      delete: (...args: unknown[]) => mockApiDelete(...args),
    },
  };
});

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    user: {
      userId: 'user-coach-1',
      email: 'headcoach@lehi-mtb.org',
      name: 'Jordan Trail',
      organizationId: 'org-lehi',
      role: 'OrgAdmin',
      groups: ['OrgAdmin'],
    },
    organizationId: 'org-lehi',
    orgRole: 'OrgAdmin',
    teamMemberships: [
      { teamId: 'team-pioneers', teamName: 'Lehi Pioneers', role: 'TeamAdmin' },
      { teamId: 'team-devo', teamName: 'Lehi Devo', role: 'RideLeader' },
    ],
    signOut: mockSignOut,
  }),
}));

vi.mock('@/lib/trailhead-offline-db', () => ({
  clearAllOfflineData: (...args: unknown[]) => mockClearAllOfflineData(...args),
}));

vi.mock('@/lib/lap-tapper-offline-db', () => ({
  clearLapTapperOfflineData: (...args: unknown[]) =>
    mockClearLapTapperOfflineData(...args),
}));

vi.mock('@/lib/team-selection-storage', () => ({
  clearAllLastSelectedTeamIds: (...args: unknown[]) =>
    mockClearAllLastSelectedTeamIds(...args),
}));

import PrivacyPolicyPage from '@/app/privacy/page';
import TermsOfServicePage from '@/app/terms/page';
import AccountSettingsPage from '../page';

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

describe('Legal pages & Account Settings / Self-Service Deletion (FR-025)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    document.head.innerHTML = '<meta name="color-scheme" content="light dark" />';
    mockClearAllOfflineData.mockResolvedValue(undefined);
    mockClearLapTapperOfflineData.mockResolvedValue(undefined);
    mockSignOut.mockResolvedValue(undefined);
    mockApiGet.mockResolvedValue({
      weatherAlerts: true,
      practiceChanges: true,
      urgentAnnouncements: true,
      chatMessages: true,
    });
    mockApiPut.mockImplementation(async (_path: string, body: unknown) => body);

    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('renders public /privacy and /terms pages with youth-data, COPPA 13+, Strava, offline medical-card, NICA/SafeSport, and account-deletion policies without authentication', () => {
    trace("FR-025-AC-4");

    const privacy = render(<PrivacyPolicyPage />);
    expect(
      screen.getByRole('heading', { name: /SquadLogic Privacy Policy/i }),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/COPPA/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/13\+ age eligibility/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Strava/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/emergency\/medical cards/i)).toBeInTheDocument();
    expect(screen.getByText(/24 hours/i)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Account Settings \(\/settings\/account\)/i }),
    ).toHaveAttribute('href', '/settings/account');
    privacy.unmount();

    const terms = render(<TermsOfServicePage />);
    expect(
      screen.getByRole('heading', { name: /SquadLogic Terms of Service/i }),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/SafeSport/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/PitZone/i)).toBeInTheDocument();
    const privacyLinks = screen.getAllByRole('link', { name: /^Privacy Policy$/i });
    expect(privacyLinks.length).toBeGreaterThanOrEqual(1);
    expect(privacyLinks[0]).toHaveAttribute('href', '/privacy');
    terms.unmount();
  });

  it('renders profile, memberships, ThemeSelector, legal links, handles 409 last-OrgAdmin error, and completes self-service account deletion with offline wipe', async () => {
    trace("FR-025-AC-5");
    const { showModalSpy } = installDialogMock();

    render(<AccountSettingsPage />);

    // Profile, org role, and active team memberships
    expect(
      screen.getAllByText('headcoach@lehi-mtb.org').length,
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('org-lehi')).toBeInTheDocument();
    expect(screen.getByText(/Lehi Pioneers · TeamAdmin/)).toBeInTheDocument();
    expect(screen.getByText(/Lehi Devo · RideLeader/)).toBeInTheDocument();

    // Appearance ThemeSelector
    expect(
      screen.getByRole('radiogroup', { name: /Appearance preference/i }),
    ).toBeInTheDocument();

    // Links to /privacy and /terms
    expect(screen.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute(
      'href',
      '/privacy',
    );
    expect(screen.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute(
      'href',
      '/terms',
    );

    // Open native <dialog> Delete Account confirmation modal
    fireEvent.click(screen.getByRole('button', { name: 'Delete Account' }));
    const dialog = document.querySelector('dialog');
    expect(dialog).not.toBeNull();
    expect(showModalSpy).toHaveBeenCalledTimes(1);
    expect(dialog?.getAttribute('closedby')).toBe('closerequest');

    const confirmBtn = screen.getByRole('button', {
      name: 'Permanently Delete Account',
    });
    expect(confirmBtn).toBeDisabled();

    // Typing wrong text keeps button disabled
    const input = screen.getByLabelText(/Type DELETE to confirm/i);
    fireEvent.change(input, { target: { value: 'delete' } });
    expect(confirmBtn).toBeDisabled();

    // Typing exact DELETE enables button
    fireEvent.change(input, { target: { value: 'DELETE' } });
    expect(confirmBtn).toBeEnabled();

    // First attempt returns 409 Conflict (last remaining OrgAdmin)
    mockApiDelete.mockRejectedValueOnce(
      new ApiError(
        'Cannot delete the last remaining Organization Admin. Promote another OrgAdmin first.',
        409,
      ),
    );
    fireEvent.click(confirmBtn);

    expect(
      await screen.findByText(/last remaining Organization Admin/i),
    ).toBeInTheDocument();
    expect(mockClearAllOfflineData).not.toHaveBeenCalled();
    expect(mockSignOut).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();

    // Second attempt succeeds -> clears offline caches, signs out, redirects to /login
    mockApiDelete.mockResolvedValueOnce({ deleted: true });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(mockApiDelete).toHaveBeenLastCalledWith('/me/account', {
        confirmation: 'DELETE',
      });
      expect(mockClearAllOfflineData).toHaveBeenCalledTimes(1);
      expect(mockClearLapTapperOfflineData).toHaveBeenCalledTimes(1);
      expect(mockClearAllLastSelectedTeamIds).toHaveBeenCalledTimes(1);
      expect(mockSignOut).toHaveBeenCalledTimes(1);
      expect(mockReplace).toHaveBeenCalledWith('/login');
    });
  });

  it('loads and updates push notification preferences via GET/PUT /me/notification-preferences and handles save/load errors (FR-028-AC-4)', async () => {
    trace("FR-028-AC-4");

    mockApiGet.mockResolvedValueOnce({
      weatherAlerts: true,
      practiceChanges: false,
      urgentAnnouncements: true,
      chatMessages: true,
    });

    render(<AccountSettingsPage />);

    const weatherSwitch = await screen.findByRole('switch', {
      name: /Weather Alerts/i,
    });
    const practiceSwitch = screen.getByRole('switch', {
      name: /Practice Schedule Changes/i,
    });
    const urgentSwitch = screen.getByRole('switch', {
      name: /Urgent Announcements/i,
    });
    const chatSwitch = screen.getByRole('switch', {
      name: /Team Chat Messages/i,
    });

    await waitFor(() => {
      expect(mockApiGet).toHaveBeenCalledWith('/me/notification-preferences');
      expect(weatherSwitch).toBeChecked();
      expect(practiceSwitch).not.toBeChecked();
      expect(urgentSwitch).toBeChecked();
      expect(chatSwitch).toBeChecked();
    });

    // Toggle Team Chat Messages off -> calls PUT and shows saved confirmation
    mockApiPut.mockResolvedValueOnce({
      weatherAlerts: true,
      practiceChanges: false,
      urgentAnnouncements: true,
      chatMessages: false,
    });
    fireEvent.click(chatSwitch);

    await waitFor(() => {
      expect(mockApiPut).toHaveBeenCalledWith('/me/notification-preferences', {
        weatherAlerts: true,
        practiceChanges: false,
        urgentAnnouncements: true,
        chatMessages: false,
      });
      expect(chatSwitch).not.toBeChecked();
      expect(
        screen.getByText(/Notification preferences saved\./i),
      ).toBeInTheDocument();
    });

    // Failed PUT reverts the toggle and shows an error alert
    mockApiPut.mockRejectedValueOnce(new Error('Network offline'));
    fireEvent.click(weatherSwitch);

    await waitFor(() => {
      expect(screen.getByText(/Network offline/i)).toBeInTheDocument();
      expect(weatherSwitch).toBeChecked();
    });
  });
});

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { trace } from '@/lib/quoin-trace';
import nextConfig from '../../../../../next.config';
import PublicStravaConnectPage from '../page';

let mockParams = new URLSearchParams('orgId=org-1&token=signed-token-123');

vi.mock('next/navigation', () => ({
  useSearchParams: () => mockParams,
}));

describe('PublicStravaConnectPage security and anti-leakage headers', () => {
  const originalLocation = window.location;

  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    window.localStorage.clear();
    mockParams = new URLSearchParams('orgId=org-1&token=signed-token-123');
    Object.defineProperty(window, 'location', {
      writable: true,
      value: { origin: 'https://app.squadlogic.io', href: 'https://app.squadlogic.io/connect/strava' },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    Object.defineProperty(window, 'location', {
      writable: true,
      value: originalLocation,
    });
  });

  it('stores OAuth consent context exclusively in sessionStorage and writes zero tokens to localStorage', async () => {
    trace("FR-023-AC-8");
    const localSetSpy = vi.spyOn(Storage.prototype, 'setItem');
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        organizationId: 'org-1',
        teamId: 'team-1',
        athleteId: 'ath-1',
        athleteFirstName: 'Alex',
        ageEligible: true,
        minimumAge: 13,
        stravaClientId: 'strava-client-99',
        alreadyConnected: false,
        teamBranding: null,
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<PublicStravaConnectPage />);

    const nameInput = await screen.findByLabelText(/Parent \/ Guardian Full Name/i);
    const consentBox = screen.getByRole('checkbox');
    const submitBtn = screen.getByRole('button', { name: /Continue to Strava Authorization/i });

    fireEvent.change(nameInput, { target: { value: 'Pat Rider' } });
    fireEvent.click(consentBox);
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(window.location.href).toContain('https://www.strava.com/oauth/authorize');
    });

    expect(window.sessionStorage.getItem('squadlogic_strava_connect_ctx')).toContain(
      'signed-token-123',
    );
    expect(window.localStorage.getItem('squadlogic_strava_connect_ctx')).toBeNull();
    expect(window.localStorage.length).toBe(0);
    // Only sessionStorage.setItem was called (exactly once)
    expect(localSetSpy).toHaveBeenCalledTimes(1);
    expect(localSetSpy.mock.instances[0]).toBe(window.sessionStorage);
  });

  it('configures Cache-Control: no-store and Referrer-Policy: no-referrer on /connect/strava and /goals/intake in next.config.ts', async () => {
    trace("FR-023-AC-8");
    expect(typeof nextConfig.headers).toBe('function');
    const headerRules = await nextConfig.headers!();

    for (const route of ['/connect/strava', '/goals/intake']) {
      const rule = headerRules.find((r) => r.source === route);
      expect(rule).toBeDefined();
      expect(rule?.headers).toEqual(
        expect.arrayContaining([
          { key: 'Cache-Control', value: 'no-store' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
        ]),
      );
    }
  });
});

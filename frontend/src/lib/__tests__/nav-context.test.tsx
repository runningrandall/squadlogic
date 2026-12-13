import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { trace } from '@/lib/quoin-trace';
import { getLastSelectedTeamStorageKey } from '@/lib/team-selection-storage';

let mockPathname = '/dashboard';
const mockApiGet = vi.fn();

const mockAuthState: {
  user: {
    userId: string;
    email: string;
    organizationId?: string;
    role: string;
    groups: string[];
  } | null;
  organizationId: string | null;
  hasOrganization: boolean;
  onboardingStatusLoaded: boolean;
} = {
  user: {
    userId: 'user-1',
    email: 'coach@squadlogic.io',
    organizationId: 'org-1',
    role: 'TeamAdmin',
    groups: ['TeamAdmin'],
  },
  organizationId: 'org-1',
  hasOrganization: true,
  onboardingStatusLoaded: true,
};

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
}));

vi.mock('@/lib/api', () => ({
  api: {
    get: (...args: unknown[]) => mockApiGet(...args),
  },
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => mockAuthState,
}));

import { NavProvider, useNav } from '../nav-context';

function NavConsumer() {
  const {
    teams,
    selectedTeam,
    lastSelectedTeamId,
    selectTeam,
    teamsLoaded,
    teamsLoadError,
  } = useNav();
  return (
    <div>
      <span data-testid="teams-loaded">{String(teamsLoaded)}</span>
      <span data-testid="teams-error">{String(teamsLoadError)}</span>
      <span data-testid="teams-count">{teams.length}</span>
      <span data-testid="selected-team">{selectedTeam?.teamId ?? 'none'}</span>
      <span data-testid="last-selected">{lastSelectedTeamId ?? 'none'}</span>
      <button
        type="button"
        onClick={() => selectTeam(teams[1] ?? null)}
      >
        Select second team
      </button>
      <button type="button" onClick={() => selectTeam(null)}>
        Clear selection
      </button>
    </div>
  );
}

describe('NavProvider validated lastSelectedTeamId persistence (FR-016-AC-6)', () => {
  const originalNavigatorOnLine = Object.getOwnPropertyDescriptor(
    window.navigator,
    'onLine',
  );

  beforeEach(() => {
    window.localStorage.clear();
    mockPathname = '/dashboard';
    mockAuthState.user = {
      userId: 'user-1',
      email: 'coach@squadlogic.io',
      organizationId: 'org-1',
      role: 'TeamAdmin',
      groups: ['TeamAdmin'],
    };
    mockAuthState.organizationId = 'org-1';
    mockAuthState.hasOrganization = true;
    mockAuthState.onboardingStatusLoaded = true;
    mockApiGet.mockReset().mockResolvedValue({
      items: [
        { teamId: 'team-a', name: 'Alpha MTB', sport: 'Mountain Biking' },
        { teamId: 'team-b', name: 'Beta MTB', sport: 'Mountain Biking' },
      ],
    });
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value: true,
    });
  });

  afterEach(() => {
    window.localStorage.clear();
    if (originalNavigatorOnLine) {
      Object.defineProperty(window.navigator, 'onLine', originalNavigatorOnLine);
    }
    vi.clearAllMocks();
  });

  it('persists lastSelectedTeamId keyed by (userId, organizationId) and restores it when authorized', async () => {
    trace("FR-016-AC-6");
    const storageKey = getLastSelectedTeamStorageKey('user-1', 'org-1');

    const { unmount } = render(
      <NavProvider>
        <NavConsumer />
      </NavProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('teams-loaded')).toHaveTextContent('true');
    });

    // Does NOT auto-select teams[0] when no stored selection exists
    expect(screen.getByTestId('selected-team')).toHaveTextContent('none');

    await act(async () => {
      screen.getByRole('button', { name: 'Select second team' }).click();
    });

    expect(screen.getByTestId('selected-team')).toHaveTextContent('team-b');
    expect(window.localStorage.getItem(storageKey)).toBe('team-b');

    unmount();

    // Re-mounting restores team-b because it is still present in GET /teams
    render(
      <NavProvider>
        <NavConsumer />
      </NavProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('selected-team')).toHaveTextContent('team-b');
    });
    expect(screen.getByTestId('last-selected')).toHaveTextContent('team-b');
  });

  it('discards stale lastSelectedTeamId absent from GET /teams and never auto-selects teams[0]', async () => {
    trace("FR-016-AC-6");
    const storageKey = getLastSelectedTeamStorageKey('user-1', 'org-1');
    window.localStorage.setItem(storageKey, 'team-revoked');

    render(
      <NavProvider>
        <NavConsumer />
      </NavProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('teams-loaded')).toHaveTextContent('true');
    });

    expect(screen.getByTestId('selected-team')).toHaveTextContent('none');
    expect(screen.getByTestId('last-selected')).toHaveTextContent('none');
    expect(window.localStorage.getItem(storageKey)).toBeNull();
  });

  it('clears persisted lastSelectedTeamId from localStorage when user signs out', async () => {
    trace("FR-016-AC-6");
    const storageKey = getLastSelectedTeamStorageKey('user-1', 'org-1');
    window.localStorage.setItem(storageKey, 'team-a');

    const { rerender } = render(
      <NavProvider>
        <NavConsumer />
      </NavProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('selected-team')).toHaveTextContent('team-a');
    });

    mockAuthState.user = null;
    mockAuthState.organizationId = null;
    rerender(
      <NavProvider>
        <NavConsumer />
      </NavProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('selected-team')).toHaveTextContent('none');
    });
    expect(window.localStorage.getItem(storageKey)).toBeNull();
  });

  it('syncs selectedTeam and localStorage when navigating to /teams/[teamId]/*', async () => {
    trace("FR-016-AC-6");
    const storageKey = getLastSelectedTeamStorageKey('user-1', 'org-1');
    mockPathname = '/teams/team-b/strava';

    render(
      <NavProvider>
        <NavConsumer />
      </NavProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('selected-team')).toHaveTextContent('team-b');
    });
    expect(window.localStorage.getItem(storageKey)).toBe('team-b');
  });

  it('preserves cached lastSelectedTeamId when offline without clearing storage', async () => {
    trace("FR-017-AC-8");
    const storageKey = getLastSelectedTeamStorageKey('user-1', 'org-1');
    window.localStorage.setItem(storageKey, 'team-a');
    Object.defineProperty(window.navigator, 'onLine', {
      configurable: true,
      value: false,
    });

    render(
      <NavProvider>
        <NavConsumer />
      </NavProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('teams-loaded')).toHaveTextContent('true');
    });

    expect(mockApiGet).not.toHaveBeenCalled();
    expect(screen.getByTestId('teams-error')).toHaveTextContent('true');
    expect(screen.getByTestId('last-selected')).toHaveTextContent('team-a');
    expect(window.localStorage.getItem(storageKey)).toBe('team-a');
  });
});

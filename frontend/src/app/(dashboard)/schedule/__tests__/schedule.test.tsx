import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { trace } from '@/lib/quoin-trace';
import SchedulePage from '../page';

const mockUser = { email: 'coach@squadlogic.io', role: 'TeamManager', organizationId: 'org-1' };
const mockSignOut = vi.fn();
const mockTeam = { teamId: 'team-cx', name: 'Junior CX Squad' };
const mockTeams = [mockTeam];

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    user: mockUser,
    signOut: mockSignOut,
  }),
}));

vi.mock('@/lib/nav-context', () => ({
  useNav: () => ({
    selectedTeam: mockTeam,
    teams: mockTeams,
  }),
}));

const mockApi = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
}));

vi.mock('@/lib/api', () => ({
  api: mockApi,
}));

describe('SchedulePage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('displays dynamic 8:1 staffing banner labels and zero hardcoded 6:1 strings for an 8:1 ruleset', async () => {
    trace("FR-022-AC-5");
    mockApi.get.mockImplementation((path: string) => {
      if (path.startsWith('/teams/team-cx/events')) {
        return Promise.resolve({ items: [] });
      }
      if (path === '/practice-templates') {
        return Promise.resolve({ items: [] });
      }
      if (path.startsWith('/teams/team-cx/turnout-forecast')) {
        return Promise.resolve({
          effectiveMaxRiderToLeaderRatio: 8,
          summary: {
            upcomingEventCount: 1,
            criticalAlertCount: 0,
            warningAlertCount: 0,
            eventsNeedingStaffing: 0,
            eventsMissingSessionPlan: 0,
          },
          upcomingEvents: [],
        });
      }
      return Promise.resolve({});
    });

    const { container, unmount } = render(<SchedulePage />);

    await waitFor(() => {
      expect(screen.getByText('8:1 & Two-Adult Staffing OK')).toBeInTheDocument();
    });
    expect(container.textContent).not.toContain('6:1');
    unmount();

    // Also verify alert state renders dynamic 8:1 alert text with zero 6:1 strings
    mockApi.get.mockImplementation((path: string) => {
      if (path.startsWith('/teams/team-cx/events')) {
        return Promise.resolve({ items: [] });
      }
      if (path === '/practice-templates') {
        return Promise.resolve({ items: [] });
      }
      if (path.startsWith('/teams/team-cx/turnout-forecast')) {
        return Promise.resolve({
          effectiveMaxRiderToLeaderRatio: 8,
          summary: {
            upcomingEventCount: 1,
            criticalAlertCount: 0,
            warningAlertCount: 1,
            eventsNeedingStaffing: 1,
            eventsMissingSessionPlan: 0,
          },
          upcomingEvents: [],
        });
      }
      return Promise.resolve({});
    });

    const alertRender = render(<SchedulePage />);
    await waitFor(() => {
      expect(
        screen.getByText(/active Two-Adult Rule or 8:1 rider-to-leader ratio alerts/i),
      ).toBeInTheDocument();
    });
    expect(alertRender.container.textContent).not.toContain('6:1');
  });
});

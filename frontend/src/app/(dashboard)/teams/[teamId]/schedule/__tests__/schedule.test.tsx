import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { trace } from '@/lib/quoin-trace';
import TeamSchedulePage from '../page';

vi.mock('next/navigation', () => ({
  useParams: () => ({ teamId: 'team-cx' }),
}));

const mockUser = {
  userId: 'u-1',
  email: 'coach@squadlogic.io',
  role: 'TeamAdmin',
  organizationId: 'org-1',
};
const mockSignOut = vi.fn();
const mockTeam = { teamId: 'team-cx', name: 'Junior CX Squad' };
const mockTeams = [mockTeam];

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    user: mockUser,
    getEffectiveRole: () => 'TeamAdmin',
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

describe('TeamSchedulePage', () => {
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
      if (path === '/teams/team-cx/calendar-token') {
        return Promise.resolve({
          calendarToken: 'opaque-token-1',
          calendarFeedPath: '/public/calendars/opaque-token-1.ics',
          createdAt: '2027-06-01T00:00:00.000Z',
        });
      }
      return Promise.resolve({});
    });

    const { container, unmount } = render(<TeamSchedulePage />);

    await waitFor(() => {
      expect(screen.getByText('8:1 & Two-Adult Staffing OK')).toBeInTheDocument();
    });
    expect(container.textContent).not.toContain('6:1');
    unmount();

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
      if (path === '/teams/team-cx/calendar-token') {
        return Promise.resolve({
          calendarToken: 'opaque-token-1',
          calendarFeedPath: '/public/calendars/opaque-token-1.ics',
          createdAt: '2027-06-01T00:00:00.000Z',
        });
      }
      return Promise.resolve({});
    });

    const alertRender = render(<TeamSchedulePage />);
    await waitFor(() => {
      expect(
        screen.getByText(/active Two-Adult Rule or 8:1 rider-to-leader ratio alerts/i),
      ).toBeInTheDocument();
    });
    expect(alertRender.container.textContent).not.toContain('6:1');
  });

  it('uses opaque calendarToken .ics feed URL and supports token rotation without leaking raw org/team IDs', async () => {
    trace("FR-017-AC-1");
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    mockApi.get.mockImplementation((path: string) => {
      if (path.startsWith('/teams/team-cx/events')) {
        return Promise.resolve({
          items: [
            {
              eventId: 'ev-1',
              teamId: 'team-cx',
              type: 'practice',
              title: 'Thursday CX Practice',
              startsAt: '2027-06-03T17:30:00.000Z',
              endsAt: '2027-06-03T19:00:00.000Z',
              locationName: 'Trailhead Park',
              trailSyncBooked: false,
              weatherStatus: 'scheduled',
            },
          ],
        });
      }
      if (path === '/practice-templates') {
        return Promise.resolve({ items: [] });
      }
      if (path.startsWith('/teams/team-cx/turnout-forecast')) {
        return Promise.resolve(null);
      }
      if (path === '/teams/team-cx/calendar-token') {
        return Promise.resolve({
          calendarToken: 'opaque-tok-initial',
          calendarFeedPath: '/public/calendars/opaque-tok-initial.ics',
          createdAt: '2027-06-01T00:00:00.000Z',
        });
      }
      return Promise.resolve({});
    });

    mockApi.post.mockResolvedValueOnce({
      calendarToken: 'opaque-tok-rotated',
      calendarFeedPath: '/public/calendars/opaque-tok-rotated.ics',
      createdAt: '2027-06-02T00:00:00.000Z',
    });

    render(<TeamSchedulePage />);

    const copyBtn = await screen.findByRole('button', { name: /Copy \.ics Calendar Feed/i });
    fireEvent.click(copyBtn);
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining('/public/calendars/opaque-tok-initial.ics'));
    expect(writeText.mock.calls[0][0]).not.toContain('org-1/team-cx');

    // Trailhead Check-In link points to canonical /teams/team-cx/trailhead
    const trailheadLink = screen.getByRole('link', { name: 'Trailhead Check-In' });
    expect(trailheadLink).toHaveAttribute('href', '/teams/team-cx/trailhead?eventId=ev-1');

    // Rotate calendar link updates to new opaque token
    fireEvent.click(screen.getByRole('button', { name: 'Rotate Calendar Link' }));
    await waitFor(() => {
      expect(mockApi.post).toHaveBeenCalledWith('/teams/team-cx/calendar-token/rotate', {});
      expect(screen.getByText(/Rotated opaque \.ics calendar feed link/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Copy \.ics Calendar Feed|Copied \.ics Feed URL!/i }));
    expect(writeText).toHaveBeenLastCalledWith(
      expect.stringContaining('/public/calendars/opaque-tok-rotated.ics'),
    );
  });
});

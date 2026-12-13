import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { trace } from '@/lib/quoin-trace';
import PracticePlansPage, {
  type PracticeTemplate,
  type TeamAttendanceStreaksReport,
  type TeamTurnoutForecast,
} from '../page';

vi.mock('next/navigation', () => ({
  useParams: () => ({ teamId: 'team-1' }),
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    user: { email: 'coach@squadlogic.io', role: 'TeamManager', organizationId: 'org-1' },
    signOut: vi.fn(),
  }),
}));

const mockApi = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
}));

vi.mock('@/lib/api', () => ({
  api: mockApi,
}));

const builtInTemplate: PracticeTemplate = {
  organizationId: 'NICA_BUILT_IN',
  templateId: 'nica-neutral-ready',
  title: 'Neutral/Ready Position & Bike-Body Separation',
  category: 'skills_fundamentals',
  skillLevel: 'beginner',
  durationMinutes: 75,
  summary: 'Foundational NICA On-the-Bike Skills progression.',
  equipmentNeeded: ['12 flat cones', 'Whistle'],
  drills: [
    {
      name: 'Neutral to Ready Progression',
      durationMinutes: 25,
      focus: 'Balanced standing posture',
      coachingCues: ['Level pedals, heavy feet and light hands', 'Chin over stem'],
    },
  ],
  safetyNotes: 'Run cone drills off vehicle lanes.',
  createdBy: 'NICA Starter Library',
  isBuiltIn: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const customTemplate: PracticeTemplate = {
  organizationId: 'org-1',
  templateId: 'tpl-custom-1',
  title: 'Corner Canyon Switchbacks',
  category: 'cornering_switchbacks',
  skillLevel: 'intermediate',
  durationMinutes: 90,
  summary: 'Custom team switchback progression.',
  equipmentNeeded: ['10 cones'],
  drills: [
    {
      name: 'Wide Entry Hairpins',
      durationMinutes: 45,
      focus: 'Stay high before the apex',
      coachingCues: ['Look through exit'],
    },
  ],
  safetyNotes: null,
  createdBy: 'coach-1',
  isBuiltIn: false,
  createdAt: '2026-04-01T00:00:00.000Z',
  updatedAt: '2026-04-01T00:00:00.000Z',
};

const sampleForecast: TeamTurnoutForecast = {
  teamId: 'team-1',
  lookaheadDays: 21,
  generatedAt: '2026-05-10T12:00:00.000Z',
  activeRosterSize: 20,
  historicalAttendanceRatePct: 80,
  rateSource: 'historical_rolling',
  historicalSessionsSampled: 4,
  totalAssignedLeaders: 3,
  upcomingEvents: [
    {
      eventId: 'ev-1',
      title: 'Tuesday Skills Practice',
      type: 'skills',
      startsAt: '2026-05-12T23:30:00.000Z',
      endsAt: '2026-05-13T01:30:00.000Z',
      locationName: 'Corner Canyon Trailhead',
      weatherStatus: 'scheduled',
      trailSyncBooked: false,
      hasSessionPlan: false,
      sessionPlanTitle: null,
      expectedTotalRiders: 16,
      totalAssignedLeaders: 3,
      teamMaxRiderCapacity: 18,
      totalAdditionalLeadersNeeded: 1,
      status: 'critical',
      groups: [
        {
          groupId: 'grp-1',
          groupName: 'Devo Red',
          rosterCount: 15,
          expectedRiders: 12,
          assignedLeaders: 1,
          minLeaders: 2,
          targetRatio: 6,
          maxRiderCapacity: 6,
          additionalLeadersNeeded: 1,
          meetsTwoAdultRule: false,
          meetsRatio: false,
        },
      ],
      alerts: [
        {
          code: 'TWO_ADULT_RULE',
          severity: 'critical',
          scope: 'group',
          groupId: 'grp-1',
          groupName: 'Devo Red',
          additionalLeadersNeeded: 1,
          message:
            'Devo Red has 1 ride leader(s) — NICA Two-Adult Rule requires at least 2 (+1 needed).',
        },
        {
          code: 'RATIO_EXCEEDED',
          severity: 'warning',
          scope: 'group',
          groupId: 'grp-1',
          groupName: 'Devo Red',
          additionalLeadersNeeded: 1,
          message:
            'Devo Red forecasted for 12 riders with 1 leader(s) (exceeds 6:1 capacity of 6; +1 leader(s) needed).',
        },
      ],
    },
  ],
  summary: {
    upcomingEventCount: 1,
    criticalAlertCount: 1,
    warningAlertCount: 1,
    eventsNeedingStaffing: 1,
    eventsMissingSessionPlan: 1,
    eventsMissingTrailSync: 1,
  },
};

const sampleStreaks: TeamAttendanceStreaksReport = {
  teamId: 'team-1',
  generatedAt: '2026-05-10T12:00:00.000Z',
  totalCompletedSessions: 5,
  activeRiderCount: 2,
  averageTurnoutRatePct: 80,
  averageRidersPerSession: 1.6,
  topStreakLeaders: [
    {
      athleteId: 'ath-1',
      firstName: 'Maya',
      lastName: 'Reyes',
      grade: 10,
      groupName: 'Varsity Blue',
      currentStreak: 5,
      longestStreak: 5,
      attendedCount: 5,
      totalSessions: 5,
      attendanceRatePct: 100,
      lastAttendedDate: '2026-05-08',
    },
  ],
  riders: [
    {
      athleteId: 'ath-1',
      firstName: 'Maya',
      lastName: 'Reyes',
      grade: 10,
      groupName: 'Varsity Blue',
      currentStreak: 5,
      longestStreak: 5,
      attendedCount: 5,
      totalSessions: 5,
      attendanceRatePct: 100,
      lastAttendedDate: '2026-05-08',
    },
    {
      athleteId: 'ath-2',
      firstName: 'Liam',
      lastName: 'Chen',
      grade: 8,
      groupName: 'Devo Red',
      currentStreak: 0,
      longestStreak: 3,
      attendedCount: 3,
      totalSessions: 5,
      attendanceRatePct: 60,
      lastAttendedDate: '2026-05-01',
    },
  ],
};

function setupDefaultMocks(templates = [customTemplate, builtInTemplate]) {
  mockApi.get.mockImplementation((path: string) => {
    if (path.startsWith('/practice-templates')) {
      return Promise.resolve({ items: templates, customCount: 1, builtInCount: 1 });
    }
    if (path.startsWith('/teams/team-1/turnout-forecast')) {
      return Promise.resolve(sampleForecast);
    }
    if (path === '/teams/team-1/attendance-streaks') {
      return Promise.resolve(sampleStreaks);
    }
    return Promise.resolve({});
  });
}

describe('PracticePlansPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupDefaultMocks();
  });

  it('renders template library, inspects drill cues, clones built-in template, and applies template to an upcoming practice', async () => {
    mockApi.post.mockResolvedValueOnce({
      ...builtInTemplate,
      templateId: 'tpl-cloned-1',
      title: 'Neutral/Ready Position & Bike-Body Separation (Custom)',
      isBuiltIn: false,
    });

    render(<PracticePlansPage />);

    await waitFor(() => {
      expect(
        screen.getByText('Neutral/Ready Position & Bike-Body Separation'),
      ).toBeInTheDocument();
      expect(screen.getByText('Corner Canyon Switchbacks')).toBeInTheDocument();
    });

    // Inspect drills & coaching cues on built-in template
    const inspectButtons = screen.getAllByRole('button', { name: /Inspect 1 Drills & Cues/i });
    fireEvent.click(inspectButtons[1]);
    expect(screen.getByText('Level pedals, heavy feet and light hands')).toBeInTheDocument();

    // Clone built-in template
    const cloneButtons = screen.getAllByRole('button', { name: 'Clone' });
    fireEvent.click(cloneButtons[1]);

    await waitFor(() => {
      expect(mockApi.post).toHaveBeenCalledWith('/practice-templates', {
        cloneFromTemplateId: 'nica-neutral-ready',
      });
    });

    // Apply template to upcoming practice via modal
    mockApi.post.mockResolvedValueOnce({ eventId: 'ev-1' });
    const applyButtons = screen.getAllByRole('button', { name: 'Apply to Upcoming Practice' });
    fireEvent.click(applyButtons[1]);

    expect(screen.getByText('Apply Practice Template')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Apply' }));

    await waitFor(() => {
      expect(mockApi.post).toHaveBeenCalledWith('/events/ev-1/apply-template', {
        templateId: 'nica-neutral-ready',
      });
      expect(
        screen.getByText(/Applied "Neutral\/Ready Position & Bike-Body Separation"/i),
      ).toBeInTheDocument();
    });
  });

  it('creates and deletes custom templates in the Template Library tab', async () => {
    mockApi.post.mockResolvedValueOnce({
      ...customTemplate,
      templateId: 'tpl-new-1',
      title: 'Race Start Openers',
    });
    mockApi.delete.mockResolvedValueOnce(undefined);

    render(<PracticePlansPage />);

    await waitFor(() => {
      expect(screen.getByText('Corner Canyon Switchbacks')).toBeInTheDocument();
    });

    // Create custom template
    fireEvent.click(screen.getByRole('button', { name: 'New Custom Template' }));
    fireEvent.change(screen.getByLabelText('Template Title'), {
      target: { value: 'Race Start Openers' },
    });
    fireEvent.change(screen.getByLabelText('Summary'), {
      target: { value: 'High cadence race starts and passing etiquette.' },
    });
    fireEvent.change(screen.getByLabelText('Drill Name'), {
      target: { value: 'Whistle Sprint Starts' },
    });
    fireEvent.change(screen.getByLabelText('Focus'), {
      target: { value: 'Clean clip-in acceleration' },
    });
    fireEvent.change(screen.getByLabelText('Coaching Cues (one per line)'), {
      target: { value: 'Power foot at 2 o’clock\nEyes down chute' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Save Template' }));

    await waitFor(() => {
      expect(mockApi.post).toHaveBeenCalledWith(
        '/practice-templates',
        expect.objectContaining({
          title: 'Race Start Openers',
          drills: [
            expect.objectContaining({
              name: 'Whistle Sprint Starts',
              coachingCues: ['Power foot at 2 o’clock', 'Eyes down chute'],
            }),
          ],
        }),
      );
    });

    // Delete custom template
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => {
      expect(mockApi.delete).toHaveBeenCalledWith('/practice-templates/tpl-custom-1');
    });
  });

  it('switches to Turnout Forecast & Ratio Alerts tab and Attendance Streaks tab', async () => {
    render(<PracticePlansPage />);

    await waitFor(() => {
      expect(screen.getByText('Corner Canyon Switchbacks')).toBeInTheDocument();
    });

    // Switch to Turnout Forecast tab
    fireEvent.click(screen.getByRole('tab', { name: /Turnout Forecast & Ratio Alerts/i }));
    expect(screen.getByText('Tuesday Skills Practice')).toBeInTheDocument();
    expect(screen.getByText('Two-Adult Rule Alert')).toBeInTheDocument();
    expect(screen.getByText(/Devo Red has 1 ride leader\(s\)/i)).toBeInTheDocument();
    expect(screen.getByText(/exceeds 6:1 capacity of 6/i)).toBeInTheDocument();
    expect(screen.getAllByText(/\+1 leader needed/i).length).toBeGreaterThanOrEqual(1);

    // Switch to Attendance Streaks tab
    fireEvent.click(screen.getByRole('tab', { name: 'Attendance Streaks' }));
    expect(screen.getByText('Top Active Streak Leaders')).toBeInTheDocument();
    expect(screen.getAllByText(/Maya Reyes/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Liam Chen/i)).toBeInTheDocument();
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.getByText('60%')).toBeInTheDocument();
  });

  it('renders 8:1 dynamic ratio labels and zero hardcoded 6:1 strings for an 8:1 team ruleset', async () => {
    trace("FR-022-AC-5");
    const eightToOneForecast: TeamTurnoutForecast = {
      ...sampleForecast,
      effectiveMaxRiderToLeaderRatio: 8,
      effectiveMinLeadersPerGroup: 2,
      upcomingEvents: [
        {
          ...sampleForecast.upcomingEvents[0],
          status: 'warning',
          teamMaxRiderCapacity: 24,
          groups: [
            {
              groupId: 'grp-1',
              groupName: 'CX Varsity',
              rosterCount: 22,
              expectedRiders: 18,
              assignedLeaders: 2,
              minLeaders: 2,
              targetRatio: 8,
              maxRiderCapacity: 16,
              additionalLeadersNeeded: 1,
              meetsTwoAdultRule: true,
              meetsRatio: false,
            },
          ],
          alerts: [
            {
              code: 'RATIO_EXCEEDED',
              severity: 'warning',
              scope: 'group',
              groupId: 'grp-1',
              groupName: 'CX Varsity',
              additionalLeadersNeeded: 1,
              message:
                'CX Varsity forecasted for 18 riders with 2 leader(s) (exceeds 8:1 capacity of 16; +1 leader(s) needed).',
            },
          ],
        },
      ],
    };

    mockApi.get.mockImplementation((path: string) => {
      if (path.startsWith('/practice-templates')) {
        return Promise.resolve({ items: [customTemplate], customCount: 1, builtInCount: 0 });
      }
      if (path.startsWith('/teams/team-1/turnout-forecast')) {
        return Promise.resolve(eightToOneForecast);
      }
      if (path === '/teams/team-1/attendance-streaks') {
        return Promise.resolve(sampleStreaks);
      }
      return Promise.resolve({});
    });

    const { container } = render(<PracticePlansPage />);

    await waitFor(() => {
      expect(screen.getByText(/pre-practice 8:1/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: /Turnout Forecast & Ratio Alerts/i }));
    expect(screen.getByText('8:1 Ratio Warning')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: '8:1 Ratio' })).toBeInTheDocument();
    expect(screen.getByText(/exceeds 8:1 capacity of 16/i)).toBeInTheDocument();
    expect(container.textContent).not.toContain('6:1');
  });
});

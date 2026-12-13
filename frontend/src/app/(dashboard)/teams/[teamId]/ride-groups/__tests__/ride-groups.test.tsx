import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { trace } from '@/lib/quoin-trace';
import RideGroupsBoardPage from '../page';

vi.mock('next/navigation', () => ({
  useParams: () => ({ teamId: 'team-cx' }),
}));

const mockUser = { email: 'coach@squadlogic.io', role: 'TeamManager', organizationId: 'org-1' };
const mockSignOut = vi.fn();

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    user: mockUser,
    signOut: mockSignOut,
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

describe('RideGroupsBoardPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('displays dynamic 8:1 ratio labels and zero hardcoded 6:1 strings for an 8:1 team ruleset', async () => {
    trace("FR-022-AC-5");
    mockApi.get.mockResolvedValue({
      teamId: 'team-cx',
      latestTimeTrialName: 'Fall CX Qualifier',
      effectiveMaxRiderToLeaderRatio: 8,
      effectiveMinLeadersPerGroup: 2,
      groups: [
        {
          group: {
            groupId: 'grp-1',
            name: 'CX Varsity',
            description: 'High school varsity CX',
            leaderCoachIds: ['c1', 'c2'],
          },
          riders: Array.from({ length: 16 }, (_, idx) => ({
            athleteId: `ath-${idx + 1}`,
            firstName: `Rider${idx + 1}`,
            lastName: `Test${idx + 1}`,
            grade: 11,
            latestTimeTrialSeconds: 700 + idx,
            latestSkillAverage: 3.5,
            latestSkillLabel: 'Baseline',
          })),
          leaders: [
            { coachId: 'c1', firstName: 'Alex', lastName: 'Coach', roleType: 'head_coach', nicaLicenseLevel: '3' },
            { coachId: 'c2', firstName: 'Sam', lastName: 'Lead', roleType: 'ride_leader', nicaLicenseLevel: '2' },
          ],
          coverage: {
            riderCount: 16,
            leaderCount: 2,
            targetRatio: 8,
            minLeaders: 2,
            requiredLeaders: 2,
            ratio: 8,
            meetsRatio: true,
            meetsTwoAdultRule: true,
            headcountForTrailSync: 18,
          },
        },
      ],
      unassignedAthletes: [],
      availableCoaches: [],
      trailSyncSummary: {
        totalRiders: 16,
        totalLeaders: 2,
        totalHeadcount: 18,
        groupsCompliant: 1,
        totalGroups: 1,
      },
    });

    const { container } = render(<RideGroupsBoardPage />);

    await waitFor(() => {
      expect(screen.getByText('Ride Group Board')).toBeInTheDocument();
    });

    expect(screen.getByText(/enforce 8:1 leader coverage/i)).toBeInTheDocument();
    expect(screen.getByText('8:1 Ratio Compliant')).toBeInTheDocument();
    expect(screen.getByText('8:1 OK')).toBeInTheDocument();
    expect(screen.getByText(/Max 8:1/i)).toBeInTheDocument();
    expect(container.textContent).not.toContain('6:1');
  });
});

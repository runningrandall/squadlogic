import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import TeamPetitionsPage, {
  buildNicaPetitionSummary,
  type Petition,
} from '../page';

vi.mock('next/navigation', () => ({
  useParams: () => ({ teamId: 'team-1' }),
}));

const mockAuth = {
  user: { email: 'coach@squadlogic.io', role: 'OrgAdmin' as const },
  signOut: vi.fn(),
};

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => mockAuth,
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

const sampleBoard = {
  teamId: 'team-1',
  groups: [
    {
      group: { groupId: 'grp-1', name: 'Varsity Fast' },
      riders: [
        { athleteId: 'ath-2', firstName: 'Liam', lastName: 'Chen', grade: 11 },
      ],
    },
    {
      group: { groupId: 'grp-2', name: 'JV Endurance' },
      riders: [
        { athleteId: 'ath-1', firstName: 'Maya', lastName: 'Lin', grade: 10 },
      ],
    },
  ],
  unassignedAthletes: [],
};

const sampleDraftPetition: Petition = {
  organizationId: 'org-1',
  petitionId: 'pet-1',
  teamId: 'team-1',
  athleteId: 'ath-1',
  athleteName: 'Maya Lin',
  petitionType: 'ride_group_move',
  status: 'draft',
  currentGroupId: 'grp-2',
  currentGroupName: 'JV Endurance',
  requestedGroupId: 'grp-1',
  requestedGroupName: 'Varsity Fast',
  rationale: 'Top-3 TT time and strong cornering skills.',
  evidenceSnapshot: {
    capturedAt: '2026-08-20T12:00:00.000Z',
    timeTrials: [
      {
        timeTrialId: 'tt-1',
        timeTrialName: 'Preseason Loop',
        recordedDate: '2026-08-10',
        durationSeconds: 785,
        lapsCompleted: 1,
        rank: 2,
        totalParticipants: 18,
      },
    ],
    latestTimeTrial: {
      timeTrialId: 'tt-1',
      timeTrialName: 'Preseason Loop',
      recordedDate: '2026-08-10',
      durationSeconds: 785,
      lapsCompleted: 1,
      rank: 2,
      totalParticipants: 18,
    },
    skillAssessments: [
      {
        assessmentId: 'sk-1',
        assessedAt: '2026-08-14',
        label: 'August Skills Check',
        averageScore: 3.75,
        scores: { cornering: 4, braking: 3.5 },
      },
    ],
    latestSkillAverage: 3.75,
    strava: {
      connected: true,
      miles7d: 28.4,
      elevationFeet7d: 2100,
      rides7d: 3,
      miles30d: 114.2,
      elevationFeet30d: 9400,
      rides30d: 12,
      pmc: { ctl: 34.2, atl: 38.5, tsb: -4.3 },
    },
  },
  createdBy: 'coach-1',
  appliedToGroup: false,
  createdAt: '2026-08-20T12:00:00.000Z',
  updatedAt: '2026-08-20T12:00:00.000Z',
};

const sampleSubmittedPetition: Petition = {
  ...sampleDraftPetition,
  petitionId: 'pet-2',
  athleteId: 'ath-2',
  athleteName: 'Liam Chen',
  petitionType: 'category_upgrade',
  status: 'submitted',
  currentGroupId: null,
  currentGroupName: null,
  requestedGroupId: null,
  requestedGroupName: null,
  currentCategory: 'JV2 Boys',
  requestedCategory: 'JV1 Boys',
  rationale: 'Back-to-back top-5 league finishes.',
  submittedAt: '2026-08-20T13:00:00.000Z',
  submittedBy: 'admin-1',
};

function mockInitialLoad(
  petitions: Petition[] = [sampleDraftPetition, sampleSubmittedPetition],
  customCategories?: { id: string; name: string; rank: number }[],
) {
  mockApi.get.mockImplementation(async (path: string) => {
    if (path.startsWith('/league-rulesets/effective')) {
      if (customCategories) {
        return {
          ruleset: {
            leagueName: 'Junior Cyclocross',
            sportDiscipline: 'cyclocross',
            categoryLadder: customCategories,
          },
          source: 'team',
        };
      }
      return { ruleset: { categoryLadder: [] }, source: 'default' };
    }
    if (path.endsWith('/petitions')) {
      return { items: petitions };
    }
    if (path.endsWith('/ride-group-board')) {
      return sampleBoard;
    }
    return {};
  });
}

describe('TeamPetitionsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads petitions, filters by status and type, and expands Supporting Evidence Packet', async () => {
    mockInitialLoad();

    render(<TeamPetitionsPage />);

    await waitFor(() => {
      expect(screen.getByText('Group & Category Petitions')).toBeInTheDocument();
      expect(screen.getByText('Maya Lin')).toBeInTheDocument();
      expect(screen.getByText('Liam Chen')).toBeInTheDocument();
    });

    // Filter to Submitted tab
    fireEvent.click(screen.getByRole('tab', { name: /Submitted \(1\)/i }));
    expect(screen.queryByText('Maya Lin')).not.toBeInTheDocument();
    expect(screen.getByText('Liam Chen')).toBeInTheDocument();

    // Filter back to All and filter by type
    fireEvent.click(screen.getByRole('tab', { name: /All \(2\)/i }));
    fireEvent.change(screen.getByLabelText(/Type:/i), {
      target: { value: 'ride_group_move' },
    });
    expect(screen.getByText('Maya Lin')).toBeInTheDocument();
    expect(screen.queryByText('Liam Chen')).not.toBeInTheDocument();

    // Expand Maya Lin's petition and verify evidence packet details
    fireEvent.click(screen.getByRole('button', { name: /Maya Lin/i }));
    expect(screen.getByText('Supporting Evidence Packet')).toBeInTheDocument();
    expect(screen.getAllByText('13:05').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Rank #2 of 18')).toBeInTheDocument();
    expect(screen.getByText('3.75 / 4.0')).toBeInTheDocument();
    expect(screen.getByText('CTL 34.2')).toBeInTheDocument();
    expect(screen.getByText('TSB -4.3')).toBeInTheDocument();
  });

  it('creates a new ride-group petition with auto-detected current group', async () => {
    let currentPetitions: Petition[] = [];
    mockApi.get.mockImplementation(async (path: string) => {
      if (path.startsWith('/league-rulesets/effective')) {
        return { ruleset: { categoryLadder: [] }, source: 'default' };
      }
      if (path.endsWith('/petitions')) {
        return { items: currentPetitions };
      }
      if (path.endsWith('/ride-group-board')) {
        return sampleBoard;
      }
      return {};
    });
    mockApi.post.mockImplementationOnce(async () => {
      currentPetitions = [sampleDraftPetition];
      return sampleDraftPetition;
    });

    render(<TeamPetitionsPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '+ New Petition' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: '+ New Petition' }));
    fireEvent.change(screen.getByLabelText('Athlete'), {
      target: { value: 'ath-1' },
    });
    fireEvent.change(screen.getByLabelText('Requested Ride Group'), {
      target: { value: 'grp-1' },
    });
    fireEvent.change(screen.getByLabelText('Coach Rationale'), {
      target: { value: 'Ready for Varsity Fast pace.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create Draft Petition' }));

    await waitFor(() => {
      expect(mockApi.post).toHaveBeenCalledWith('/teams/team-1/petitions', {
        athleteId: 'ath-1',
        petitionType: 'ride_group_move',
        currentGroupId: 'grp-2',
        requestedGroupId: 'grp-1',
        rationale: 'Ready for Varsity Fast pace.',
        submitImmediately: false,
      });
      expect(
        screen.getByText(/Petition created for Maya Lin with supporting evidence attached/i),
      ).toBeInTheDocument();
    });
  });

  it('refreshes evidence, submits a draft, and approves a ride-group petition with auto-move', async () => {
    const submittedMove: Petition = {
      ...sampleDraftPetition,
      status: 'submitted',
    };
    mockInitialLoad([sampleDraftPetition]);

    render(<TeamPetitionsPage />);

    await waitFor(() => {
      expect(screen.getByText('Maya Lin')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Maya Lin/i }));

    // Refresh evidence
    mockApi.post.mockResolvedValueOnce(sampleDraftPetition);
    mockInitialLoad([sampleDraftPetition]);
    fireEvent.click(screen.getByRole('button', { name: 'Refresh Evidence' }));

    await waitFor(() => {
      expect(mockApi.post).toHaveBeenCalledWith(
        '/teams/team-1/petitions/pet-1/refresh-evidence',
        {},
      );
    });

    // Submit draft
    mockApi.post.mockResolvedValueOnce(submittedMove);
    mockInitialLoad([submittedMove]);
    fireEvent.click(screen.getByRole('button', { name: 'Submit Petition' }));

    await waitFor(() => {
      expect(mockApi.post).toHaveBeenCalledWith(
        '/teams/team-1/petitions/pet-1/submit',
        { refreshEvidence: false },
      );
    });

    // Approve submitted ride-group move with notes and auto-move checked
    mockApi.post.mockResolvedValueOnce({
      ...submittedMove,
      status: 'approved',
      appliedToGroup: true,
    });
    mockInitialLoad([
      { ...submittedMove, status: 'approved', appliedToGroup: true },
    ]);

    fireEvent.change(screen.getByLabelText(/Decision Notes/i), {
      target: { value: 'Approved for next practice' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Approve Petition' }));

    await waitFor(() => {
      expect(mockApi.post).toHaveBeenCalledWith(
        '/teams/team-1/petitions/pet-1/decide',
        {
          decision: 'approved',
          decisionNotes: 'Approved for next practice',
          applyRideGroupMove: true,
        },
      );
      expect(
        screen.getByText(/Petition approved and Maya Lin moved to Varsity Fast/i),
      ).toBeInTheDocument();
    });
  });

  it('formats a complete NICA League Petition Summary string', () => {
    const text = buildNicaPetitionSummary(sampleSubmittedPetition);
    expect(text).toContain('Athlete: Liam Chen');
    expect(text).toContain('Category Change: JV2 Boys -> JV1 Boys');
    expect(text).toContain('Rank #2 of 18');
    expect(text).toContain('Skill Rubric Average: 3.75 / 4.0');
    expect(text).toContain('CTL 34.2 | ATL 38.5 | TSB -4.3');
  });

  it('populates category petition datalist from effective team league ruleset', async () => {
    mockInitialLoad([], [
      { id: 'cx-1', name: 'Junior 13-14', rank: 1 },
      { id: 'cx-2', name: 'Junior 15-16', rank: 2 },
      { id: 'cx-3', name: 'Cat 4', rank: 3 },
    ]);

    render(<TeamPetitionsPage />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '+ New Petition' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: '+ New Petition' }));
    fireEvent.change(screen.getByLabelText('Petition Type'), {
      target: { value: 'category_upgrade' },
    });

    await waitFor(() => {
      const options = Array.from(
        document.querySelectorAll('#nica-categories option'),
      ).map((el) => el.getAttribute('value'));
      expect(options).toEqual(['Junior 13-14', 'Junior 15-16', 'Cat 4']);
    });
  });
});

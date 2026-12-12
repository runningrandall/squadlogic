import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import TeamLeagueRulesetsPage, {
  type LeagueRuleset,
  type LeagueRulesetPreset,
} from '../page';

vi.mock('next/navigation', () => ({
  useParams: () => ({ teamId: 'team-1' }),
}));

const mockAuth = {
  user: { email: 'admin@squadlogic.io', role: 'OrgAdmin' as const },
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

const utahPreset: LeagueRulesetPreset = {
  presetId: 'utah-nica',
  description: 'Default Utah NICA league settings.',
  leagueName: 'Utah High School Cycling League (NICA)',
  sportDiscipline: 'mtb_nica',
  registrationSystemLabel: 'PitZone',
  requireRegistrationVerified: true,
  requiredTrailWorkHours: 3,
  requiredTeamShifts: 1,
  requiredLeagueShifts: 1,
  maxRiderToLeaderRatio: 6,
  minLeadersPerGroup: 2,
  categoryLadder: [
    { id: 'utah-frosh', name: 'Freshman', division: 'high_school', rank: 1, defaultLaps: 2 },
    { id: 'utah-varsity', name: 'Varsity', division: 'high_school', rank: 2, defaultLaps: 4 },
  ],
  seriesStages: [
    { key: 'region_1', label: 'Region 1', order: 1, isChampionship: false },
    { key: 'state', label: 'State Championships', order: 2, isChampionship: true },
  ],
  defaultWaveTemplates: [
    {
      waveName: 'HS Wave',
      entries: [
        { categoryName: 'Varsity', stageTime: '12:30', startTime: '12:45', laps: 4 },
      ],
    },
  ],
  scoringRules: {
    topScorersCount: 4,
    requireMixedGender: true,
    notes: 'Utah NICA scoring.',
  },
};

const cxPreset: LeagueRulesetPreset = {
  presetId: 'junior-cx',
  description: 'USA Cycling junior cyclocross club template.',
  leagueName: 'Junior Cyclocross (USA Cycling / Club)',
  sportDiscipline: 'cyclocross',
  registrationSystemLabel: 'USA Cycling',
  requireRegistrationVerified: true,
  requiredTrailWorkHours: 0,
  requiredTeamShifts: 1,
  requiredLeagueShifts: 0,
  maxRiderToLeaderRatio: 8,
  minLeadersPerGroup: 2,
  categoryLadder: [
    { id: 'cx-jr-13-14', name: 'Junior 13-14', division: 'junior', rank: 1, defaultLaps: 4 },
    { id: 'cx-cat-4', name: 'Cat 4', division: 'open', rank: 2, defaultLaps: 5 },
  ],
  seriesStages: [
    { key: 'cx_1', label: 'CX Series 1', order: 1, isChampionship: false },
    { key: 'regionals', label: 'Regional Championships', order: 2, isChampionship: true },
  ],
  defaultWaveTemplates: [
    {
      waveName: 'Junior CX Morning Wave',
      entries: [
        { categoryName: 'Junior 13-14', stageTime: '08:15', startTime: '08:30', laps: 4 },
      ],
    },
  ],
  scoringRules: {
    topScorersCount: 3,
    requireMixedGender: false,
    notes: 'Top 3 CX finishers.',
  },
};

const utahRuleset: LeagueRuleset = {
  organizationId: 'org-1',
  teamId: 'ORG_DEFAULT',
  ...utahPreset,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const cxTeamRuleset: LeagueRuleset = {
  organizationId: 'org-1',
  teamId: 'team-1',
  ...cxPreset,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

function mockInitialLoad(
  effective: { ruleset: LeagueRuleset; source: 'team' | 'organization' | 'default' } = {
    ruleset: utahRuleset,
    source: 'default',
  },
) {
  mockApi.get.mockImplementation(async (path: string) => {
    if (path.startsWith('/league-rulesets/effective')) {
      return effective;
    }
    if (path === '/league-rulesets/presets') {
      return { presets: [utahPreset, cxPreset] };
    }
    return {};
  });
}

describe('TeamLeagueRulesetsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('loads effective ruleset and presets, and applies a preset with wave template seeding', async () => {
    mockInitialLoad();
    mockApi.post.mockResolvedValueOnce({
      ruleset: cxTeamRuleset,
      source: 'team',
      seededWaveConfigsCount: 1,
    });

    render(<TeamLeagueRulesetsPage />);

    await waitFor(() => {
      expect(screen.getByText('League Rulesets')).toBeInTheDocument();
      expect(screen.getByText('Utah NICA Default')).toBeInTheDocument();
      expect(screen.getByText('Junior Cyclocross (USA Cycling / Club)')).toBeInTheDocument();
    });

    // Enable wave seeding and apply Junior CX preset
    fireEvent.click(
      screen.getByLabelText(/Also seed Race Day wave templates/i),
    );
    const applyButtons = screen.getAllByRole('button', { name: 'Apply Preset' });
    fireEvent.click(applyButtons[1]);

    await waitFor(() => {
      expect(mockApi.post).toHaveBeenCalledWith(
        '/teams/team-1/league-ruleset/apply-preset',
        { presetId: 'junior-cx', seedWaveConfigs: true },
      );
      expect(screen.getByText('Team Override')).toBeInTheDocument();
      expect(
        screen.getByText(/Seeded 1 Race Day wave template\./i),
      ).toBeInTheDocument();
      expect(screen.getByLabelText('Registration System Label')).toHaveValue(
        'USA Cycling',
      );
    });
  });

  it('edits thresholds, categories, and stages, enforces Two-Adult Rule floor, and saves team override', async () => {
    mockInitialLoad();
    mockApi.put.mockResolvedValueOnce({
      ruleset: {
        ...utahRuleset,
        teamId: 'team-1',
        registrationSystemLabel: 'BikeReg',
        requiredTrailWorkHours: 2,
      },
      source: 'team',
    });

    render(<TeamLeagueRulesetsPage />);

    await waitFor(() => {
      expect(screen.getByLabelText('Registration System Label')).toHaveValue('PitZone');
    });

    // Test Two-Adult Rule validation when < 2
    fireEvent.change(
      screen.getByLabelText(/Min Leaders per Group/i),
      { target: { value: '1' } },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save as Team Override' }));
    expect(
      screen.getByText(/Two-Adult Rule requires at least 2 leaders per group/i),
    ).toBeInTheDocument();
    expect(mockApi.put).not.toHaveBeenCalled();

    // Fix min leaders to 2, update fields, add a category & stage, and save
    fireEvent.change(
      screen.getByLabelText(/Min Leaders per Group/i),
      { target: { value: '2' } },
    );
    fireEvent.change(screen.getByLabelText('Registration System Label'), {
      target: { value: 'BikeReg' },
    });
    fireEvent.change(screen.getByLabelText('Required Trail Work Hours'), {
      target: { value: '2' },
    });

    fireEvent.click(screen.getByRole('button', { name: '+ Add Category' }));
    fireEvent.change(screen.getByLabelText('Category 3 name'), {
      target: { value: 'Single Speed' },
    });

    fireEvent.click(screen.getByRole('button', { name: '+ Add Stage' }));

    fireEvent.click(screen.getByRole('button', { name: 'Save as Team Override' }));

    await waitFor(() => {
      expect(mockApi.put).toHaveBeenCalledWith(
        '/teams/team-1/league-ruleset',
        expect.objectContaining({
          registrationSystemLabel: 'BikeReg',
          requiredTrailWorkHours: 2,
          minLeadersPerGroup: 2,
          categoryLadder: expect.arrayContaining([
            expect.objectContaining({ name: 'Single Speed', rank: 3 }),
          ]),
        }),
      );
      expect(
        screen.getByText('Saved team league ruleset override.'),
      ).toBeInTheDocument();
    });
  });

  it('resets active team override back to organization default', async () => {
    mockInitialLoad({ ruleset: cxTeamRuleset, source: 'team' });
    mockApi.delete.mockResolvedValueOnce(undefined);

    render(<TeamLeagueRulesetsPage />);

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Reset to Org Default' }),
      ).toBeInTheDocument();
    });

    // After delete, reload returns org default
    mockInitialLoad({ ruleset: utahRuleset, source: 'organization' });
    fireEvent.click(
      screen.getByRole('button', { name: 'Reset to Org Default' }),
    );

    await waitFor(() => {
      expect(mockApi.delete).toHaveBeenCalledWith(
        '/teams/team-1/league-ruleset',
      );
      expect(screen.getByTestId('active-ruleset-source')).toHaveTextContent(
        'Org Default',
      );
      expect(
        screen.getByText(/Team override removed/i),
      ).toBeInTheDocument();
    });
  });
});

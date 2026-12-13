import type { Athlete } from '../../domain/athlete.js';
import {
  ORG_DEFAULT_TEAM_ID,
  buildDefaultLeagueRuleset,
  type LeagueRuleset,
} from '../../domain/league-ruleset.js';
import type { ObligationRecord } from '../../domain/obligation.js';
import type { LeagueRulesetRepository } from '../../ports/league-ruleset-repository.js';
import type { TeamMemberRepository } from '../../ports/team-member-repository.js';
import { trace } from '../../test-utils/trace.js';
import { RaceEligibilityService } from '../race-eligibility-service.js';

function makeAthlete(overrides: Partial<Athlete> = {}): Athlete {
  return {
    athleteId: 'ath-1',
    organizationId: 'org-1',
    firstName: 'John',
    lastName: 'Adams',
    email: 'john@example.com',
    phone: '',
    dateOfBirth: null,
    positions: [],
    jerseyNumber: null,
    status: 'active',
    emergencyContactName: null,
    emergencyContactPhone: null,
    pitzoneStatus: 'verified',
    duesStatus: 'paid',
    notes: null,
    createdAt: '2027-01-01T00:00:00Z',
    updatedAt: '2027-01-01T00:00:00Z',
    ...overrides,
  };
}

function makeObligation(overrides: Partial<ObligationRecord> = {}): ObligationRecord {
  return {
    organizationId: 'org-1',
    seasonYear: 2027,
    athleteId: 'ath-1',
    teamId: 'team-1',
    pitzoneVerified: true,
    trailWorkHours: 4,
    teamShiftsCompleted: 2,
    leagueShiftsCompleted: 1,
    notes: null,
    createdAt: '2027-01-01T00:00:00Z',
    updatedAt: '2027-01-01T00:00:00Z',
    ...overrides,
  };
}

describe('RaceEligibilityService', () => {
  const athleteRepo = {
    create: vi.fn(),
    getById: vi.fn(),
    listByOrganization: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  };
  const obligationRepo = {
    upsert: vi.fn(),
    getByAthleteAndSeason: vi.fn(),
    listBySeason: vi.fn(),
    delete: vi.fn(),
  };

  let service: RaceEligibilityService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new RaceEligibilityService(athleteRepo, obligationRepo);
  });

  it('classifies call-up riders as eligible, action_needed, or unmatched against Roster and Obligations', async () => {
    athleteRepo.listByOrganization.mockResolvedValueOnce({
      items: [
        makeAthlete({ athleteId: 'ath-1', firstName: 'John', lastName: 'Adams', status: 'inactive' }),
        makeAthlete({ athleteId: 'ath-1b', firstName: 'John', lastName: 'Adams', status: 'active', pitzoneStatus: 'verified', duesStatus: 'scholarship' }),
        makeAthlete({ athleteId: 'ath-2', firstName: 'Jane', lastName: 'Smith', pitzoneStatus: 'pending', duesStatus: undefined }),
        makeAthlete({ athleteId: 'ath-3', firstName: 'No', lastName: 'Obligation', pitzoneStatus: 'verified', duesStatus: 'paid' }),
      ],
    });
    obligationRepo.listBySeason.mockResolvedValueOnce({
      items: [
        makeObligation({ athleteId: 'ath-1b', pitzoneVerified: true, trailWorkHours: 4, teamShiftsCompleted: 2, leagueShiftsCompleted: 1 }),
        makeObligation({ athleteId: 'ath-2', pitzoneVerified: false, trailWorkHours: 1, teamShiftsCompleted: 0, leagueShiftsCompleted: 0 }),
      ],
    });

    const report = await service.checkEligibility('org-1', {
      seasonYear: 2027,
      athletes: [
        { firstName: ' John ', lastName: 'ADAMS' },
        { firstName: 'Jane', lastName: 'Smith' },
        { firstName: 'No', lastName: 'Obligation' },
        { firstName: 'Mystery', lastName: 'Rider' },
      ],
    });

    expect(report.seasonYear).toBe(2027);
    expect(report.summary).toEqual({ total: 4, eligible: 1, actionNeeded: 2, unmatched: 1 });
    expect(report.results['adams|john']).toMatchObject({
      matched: true,
      athleteId: 'ath-1b',
      status: 'eligible',
      issues: [],
    });
    expect(report.results['smith|jane']).toMatchObject({
      matched: true,
      status: 'action_needed',
      issues: ['PitZone pending', 'Dues unpaid', 'Trail work / shifts incomplete'],
    });
    expect(report.results['rider|mystery']).toMatchObject({
      matched: false,
      status: 'unmatched',
    });
  });

  it('defaults seasonYear to current UTC year when omitted', async () => {
    athleteRepo.listByOrganization.mockResolvedValueOnce({ items: [] });
    obligationRepo.listBySeason.mockResolvedValueOnce({ items: [] });

    const report = await service.checkEligibility('org-1', { athletes: [] });
    expect(report.seasonYear).toBe(new Date().getUTCFullYear());
  });

  it('uses configured league ruleset thresholds and registration system label', async () => {
    const rulesetRepo: vi.Mocked<LeagueRulesetRepository> = {
      get: vi.fn(),
      listByOrganization: vi.fn(),
      upsert: vi.fn(),
      delete: vi.fn(),
    };
    const customService = new RaceEligibilityService(
      athleteRepo,
      obligationRepo,
      rulesetRepo,
    );

    const cxRuleset: LeagueRuleset = {
      ...buildDefaultLeagueRuleset('org-1', 'team-cx'),
      registrationSystemLabel: 'USA Cycling',
      requireRegistrationVerified: true,
      requiredTrailWorkHours: 0,
      requiredTeamShifts: 1,
      requiredLeagueShifts: 0,
    };

    athleteRepo.listByOrganization.mockResolvedValueOnce({
      items: [
        makeAthlete({
          athleteId: 'ath-1',
          firstName: 'Alex',
          lastName: 'Racer',
          pitzoneStatus: 'verified',
          duesStatus: 'paid',
        }),
        makeAthlete({
          athleteId: 'ath-2',
          firstName: 'Sam',
          lastName: 'Pending',
          pitzoneStatus: 'pending',
          duesStatus: 'paid',
        }),
      ],
    });
    obligationRepo.listBySeason.mockResolvedValueOnce({
      items: [
        makeObligation({
          athleteId: 'ath-1',
          pitzoneVerified: true,
          trailWorkHours: 0,
          teamShiftsCompleted: 1,
          leagueShiftsCompleted: 0,
        }),
        makeObligation({
          athleteId: 'ath-2',
          pitzoneVerified: false,
          trailWorkHours: 0,
          teamShiftsCompleted: 1,
          leagueShiftsCompleted: 0,
        }),
      ],
    });
    rulesetRepo.get.mockResolvedValueOnce(cxRuleset);

    const report = await customService.checkEligibility('org-1', {
      seasonYear: 2027,
      teamId: 'team-cx',
      athletes: [
        { firstName: 'Alex', lastName: 'Racer' },
        { firstName: 'Sam', lastName: 'Pending' },
      ],
    });

    expect(report.summary).toEqual({ total: 2, eligible: 1, actionNeeded: 1, unmatched: 0 });
    expect(report.results['racer|alex'].status).toBe('eligible');
    expect(report.results['pending|sam'].issues).toEqual([
      'USA Cycling pending',
      'Trail work / shifts incomplete',
    ]);

    // Org default with requireRegistrationVerified: false and zero thresholds allows unverified rider with no obligation record
    const relaxedOrgRuleset: LeagueRuleset = {
      ...buildDefaultLeagueRuleset('org-1', ORG_DEFAULT_TEAM_ID),
      registrationSystemLabel: 'Club Waiver',
      requireRegistrationVerified: false,
      requiredTrailWorkHours: 0,
      requiredTeamShifts: 0,
      requiredLeagueShifts: 0,
    };
    athleteRepo.listByOrganization.mockResolvedValueOnce({
      items: [
        makeAthlete({
          athleteId: 'ath-3',
          firstName: 'Open',
          lastName: 'Rider',
          pitzoneStatus: 'pending',
          duesStatus: 'paid',
        }),
      ],
    });
    obligationRepo.listBySeason.mockResolvedValueOnce({ items: [] });
    rulesetRepo.get.mockResolvedValueOnce(null);
    rulesetRepo.get.mockResolvedValueOnce(relaxedOrgRuleset);

    const relaxedReport = await customService.checkEligibility('org-1', {
      seasonYear: 2027,
      teamId: 'team-missing',
      athletes: [{ firstName: 'Open', lastName: 'Rider' }],
    });
    expect(relaxedReport.results['rider|open'].status).toBe('eligible');
    expect(relaxedReport.results['rider|open'].issues).toEqual([]);

    // Falls back to default Utah NICA when neither team nor org ruleset exists
    athleteRepo.listByOrganization.mockResolvedValueOnce({ items: [] });
    obligationRepo.listBySeason.mockResolvedValueOnce({ items: [] });
    rulesetRepo.get.mockResolvedValueOnce(null);
    const fallbackReport = await customService.checkEligibility('org-1', {
      athletes: [],
    });
    expect(fallbackReport.summary.total).toBe(0);
  });

  it('intersects athlete reads with active TeamMemberRepository memberships when teamId is provided', async () => {
    trace("FR-017-AC-4");
    const teamMemberRepo = {
      listByTeam: vi.fn(),
    } as unknown as TeamMemberRepository & { listByTeam: ReturnType<typeof vi.fn> };

    const scopedService = new RaceEligibilityService(
      athleteRepo,
      obligationRepo,
      undefined,
      teamMemberRepo,
    );

    athleteRepo.listByOrganization.mockResolvedValueOnce({
      items: [
        makeAthlete({
          athleteId: 'ath-a',
          firstName: 'Alice',
          lastName: 'TeamA',
          pitzoneStatus: 'verified',
          duesStatus: 'paid',
        }),
        makeAthlete({
          athleteId: 'ath-b',
          firstName: 'Bob',
          lastName: 'TeamB',
          pitzoneStatus: 'pending',
          duesStatus: 'unpaid',
        }),
        makeAthlete({
          athleteId: 'ath-inactive-member',
          firstName: 'Carol',
          lastName: 'FormerA',
          pitzoneStatus: 'pending',
          duesStatus: 'unpaid',
        }),
      ],
    });
    obligationRepo.listBySeason.mockResolvedValueOnce({
      items: [
        makeObligation({ athleteId: 'ath-a', teamId: 'team-a' }),
        makeObligation({ athleteId: 'ath-b', teamId: 'team-b', pitzoneVerified: false }),
      ],
    });
    teamMemberRepo.listByTeam
      .mockResolvedValueOnce({
        items: [
          {
            teamMemberId: 'tm-1',
            organizationId: 'org-1',
            teamId: 'team-a',
            memberId: 'ath-a',
            memberType: 'athlete',
            status: 'active',
            joinedAt: '2027-01-01T00:00:00Z',
          },
        ],
        cursor: 'page-2',
      })
      .mockResolvedValueOnce({
        items: [
          {
            teamMemberId: 'tm-2',
            organizationId: 'org-1',
            teamId: 'team-a',
            memberId: 'ath-inactive-member',
            memberType: 'athlete',
            status: 'inactive',
            joinedAt: '2027-01-01T00:00:00Z',
          },
          {
            teamMemberId: 'tm-3',
            organizationId: 'org-1',
            teamId: 'team-a',
            memberId: 'coach-1',
            memberType: 'coach',
            status: 'active',
            joinedAt: '2027-01-01T00:00:00Z',
          },
        ],
        cursor: undefined,
      });

    const report = await scopedService.checkEligibility('org-1', {
      seasonYear: 2027,
      teamId: 'team-a',
      athletes: [
        { firstName: 'Alice', lastName: 'TeamA' },
        { firstName: 'Bob', lastName: 'TeamB' },
        { firstName: 'Carol', lastName: 'FormerA' },
      ],
    });

    expect(teamMemberRepo.listByTeam).toHaveBeenCalledTimes(2);
    expect(report.summary).toEqual({ total: 3, eligible: 1, actionNeeded: 0, unmatched: 2 });
    expect(report.results['teama|alice']).toMatchObject({
      matched: true,
      athleteId: 'ath-a',
      status: 'eligible',
    });
    expect(report.results['teamb|bob']).toMatchObject({
      matched: false,
      athleteId: null,
      status: 'unmatched',
      issues: ['Not found on SquadLogic roster'],
    });
    expect(report.results['formera|carol']).toMatchObject({
      matched: false,
      athleteId: null,
      status: 'unmatched',
    });
  });
});

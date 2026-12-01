import type { Athlete } from '../../domain/athlete.js';
import type { ObligationRecord } from '../../domain/obligation.js';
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
});

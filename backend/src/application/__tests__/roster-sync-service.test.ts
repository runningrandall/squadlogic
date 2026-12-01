import { RosterSyncService } from '../roster-sync-service.js';
import type { AthleteRepository } from '../../ports/athlete-repository.js';
import type { CoachRepository } from '../../ports/coach-repository.js';
import type { EventPublisher } from '../../ports/event-publisher.js';
import type { ObligationRepository } from '../../ports/obligation-repository.js';
import type { Athlete } from '../../domain/athlete.js';
import type { Coach } from '../../domain/coach.js';

const athleteRepo: vi.Mocked<AthleteRepository> = {
  create: vi.fn(),
  getById: vi.fn(),
  listByOrganization: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
};

const coachRepo: vi.Mocked<CoachRepository> = {
  create: vi.fn(),
  getById: vi.fn(),
  listByOrganization: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
};

const obligationRepo: vi.Mocked<ObligationRepository> = {
  upsert: vi.fn(),
  getByAthleteAndSeason: vi.fn(),
  listBySeason: vi.fn(),
  delete: vi.fn(),
};

const eventPublisher: vi.Mocked<EventPublisher> = {
  publish: vi.fn(),
};

const existingAthlete: Athlete = {
  athleteId: 'ath-1',
  organizationId: 'org-1',
  firstName: 'Alex',
  lastName: 'Rider',
  email: 'alex@example.com',
  phone: '555-1111',
  dateOfBirth: null,
  grade: 10,
  positions: [],
  jerseyNumber: null,
  status: 'active',
  emergencyContactName: 'Pat Rider',
  emergencyContactPhone: '555-2222',
  guardians: [{ name: 'Pat Rider', email: 'pat@example.com', phone: '555-2222', isPrimary: true }],
  allergies: 'Peanuts',
  dietaryNotes: 'Gluten-free',
  pitzoneStatus: 'verified',
  duesStatus: 'paid',
  kitOrdered: true,
  kitPickedUp: false,
  notes: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const existingCoach: Coach = {
  coachId: 'coach-1',
  organizationId: 'org-1',
  firstName: 'Steve',
  lastName: 'Coach',
  email: 'steve@example.com',
  phone: '555-3333',
  certifications: [],
  specialties: [],
  status: 'active',
  notes: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('RosterSyncService', () => {
  let service: RosterSyncService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new RosterSyncService(athleteRepo, coachRepo, obligationRepo, eventPublisher);
  });

  describe('importZeffyCsv', () => {
    it('creates new athletes, updates existing ones, and skips invalid rows', async () => {
      athleteRepo.listByOrganization
        .mockResolvedValueOnce({ items: [existingAthlete], cursor: 'p2' })
        .mockResolvedValueOnce({ items: [], cursor: undefined });

      athleteRepo.update.mockResolvedValue(existingAthlete);
      athleteRepo.create.mockImplementation(async (dto) => ({
        ...existingAthlete,
        athleteId: dto.athleteId,
        firstName: dto.firstName,
        lastName: dto.lastName,
        email: dto.email,
      }));

      const csv = [
        'Rider First Name,Rider Last Name,Rider Email,Grade,Guardian Name,Guardian Email,Guardian Phone,Allergies,Dietary,Medical,Medications,Payment Status',
        'Alex,Rider,alex@example.com,11,Pat Rider,pat@example.com,555-2222,Peanuts,GF,Asthma,Inhaler,Paid',
        'Jamie,New,jamie@example.com,9,Kim New,kim@example.com,555-9999,,,, ,Partial',
        'Morgan,Aid,,10,,,,,,,,Scholarship',
        'Taylor,Unpaid,,badgrade,,,,,,,,Pending',
        ',MissingFirst,,,,,,,,,,,Paid',
      ].join('\n');

      const summary = await service.importZeffyCsv('org-1', 2027, csv);
      expect(summary).toEqual({
        created: 3,
        updated: 1,
        skipped: 1,
        errors: ['Row 6: missing rider first or last name'],
      });
      expect(athleteRepo.update).toHaveBeenCalledTimes(1);
      expect(athleteRepo.create).toHaveBeenCalledTimes(3);
      expect(eventPublisher.publish).toHaveBeenCalledWith('ZeffyRosterImported', {
        organizationId: 'org-1',
        seasonYear: 2027,
        created: 3,
        updated: 1,
        skipped: 1,
      });
    });

    it('defaults duesStatus to paid when status column is absent', async () => {
      athleteRepo.listByOrganization.mockResolvedValueOnce({ items: [], cursor: undefined });
      athleteRepo.create.mockResolvedValueOnce(existingAthlete);

      const csv = 'First Name,Last Name\nNew,Rider\n';
      const summary = await service.importZeffyCsv('org-1', 2027, csv);
      expect(summary.created).toBe(1);
      expect(athleteRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ duesStatus: 'paid', pitzoneStatus: 'pending' }),
      );
    });
  });

  describe('reconcilePitzoneCsv', () => {
    it('verifies matched athletes, updates coaches, and reports unmatched rows', async () => {
      athleteRepo.listByOrganization.mockResolvedValueOnce({ items: [existingAthlete], cursor: undefined });
      coachRepo.listByOrganization
        .mockResolvedValueOnce({ items: [existingCoach], cursor: 'c2' })
        .mockResolvedValueOnce({ items: [], cursor: undefined });
      obligationRepo.listBySeason
        .mockResolvedValueOnce({
          items: [
            {
              organizationId: 'org-1',
              seasonYear: 2027,
              athleteId: 'ath-1',
              teamId: 'team-1',
              pitzoneVerified: false,
              trailWorkHours: 2,
              teamShiftsCompleted: 1,
              leagueShiftsCompleted: 0,
              notes: 'Note',
              createdAt: '',
              updatedAt: '',
            },
          ],
          cursor: 'o2',
        })
        .mockResolvedValueOnce({ items: [], cursor: undefined });

      const csv = [
        'First Name,Last Name,Email,Role,Grade,License Level,License Expiration',
        'Alex,Rider,alex@example.com,Student,10,,',
        'Steve,Coach,steve@example.com,Coach,,Level 3,2027-12-31',
        'Unknown,Coach,uc@example.com,Ride Leader,,Level 1,invalid-date',
        'Ghost,Rider,ghost@example.com,Student,9,,',
      ].join('\n');

      const summary = await service.reconcilePitzoneCsv('org-1', 2027, csv);
      expect(summary).toEqual({
        athletesVerified: 1,
        coachesUpdated: 1,
        unmatchedRows: ['Unknown Coach (coach)', 'Ghost Rider'],
      });
      expect(coachRepo.update).toHaveBeenCalledWith('org-1', 'coach-1', {
        nicaLicenseLevel: '3',
        licenseExpiresAt: '2027-12-31',
      });
      expect(obligationRepo.upsert).toHaveBeenCalledWith(
        'org-1',
        2027,
        'ath-1',
        expect.objectContaining({ pitzoneVerified: true, trailWorkHours: 2 }),
      );
    });

    it('creates obligation defaults when matched athlete has no obligation record yet', async () => {
      athleteRepo.listByOrganization.mockResolvedValueOnce({ items: [existingAthlete], cursor: undefined });
      coachRepo.listByOrganization.mockResolvedValueOnce({ items: [], cursor: undefined });
      obligationRepo.listBySeason.mockResolvedValueOnce({ items: [], cursor: undefined });

      const csv = 'First Name,Last Name,Role\nAlex,Rider,Student\n';
      const summary = await service.reconcilePitzoneCsv('org-1', 2027, csv);
      expect(summary.athletesVerified).toBe(1);
      expect(obligationRepo.upsert).toHaveBeenCalledWith('org-1', 2027, 'ath-1', {
        teamId: '',
        pitzoneVerified: true,
        trailWorkHours: 0,
        teamShiftsCompleted: 0,
        leagueShiftsCompleted: 0,
        notes: undefined,
      });
    });
  });

  describe('CSV exports', () => {
    it('exports full roster CSV with obligations and fallback fields', async () => {
      const minimalAthlete: Athlete = {
        athleteId: 'ath-2',
        organizationId: 'org-1',
        firstName: 'Sam',
        lastName: 'Trail',
        email: '',
        phone: '',
        dateOfBirth: null,
        positions: [],
        jerseyNumber: null,
        status: 'active',
        emergencyContactName: null,
        emergencyContactPhone: null,
        notes: null,
        createdAt: '',
        updatedAt: '',
      };

      athleteRepo.listByOrganization.mockResolvedValueOnce({
        items: [existingAthlete, minimalAthlete],
        cursor: undefined,
      });
      obligationRepo.listBySeason.mockResolvedValueOnce({
        items: [
          {
            organizationId: 'org-1',
            seasonYear: 2027,
            athleteId: 'ath-1',
            teamId: 'team-1',
            pitzoneVerified: true,
            trailWorkHours: 4,
            teamShiftsCompleted: 1,
            leagueShiftsCompleted: 1,
            notes: null,
            createdAt: '',
            updatedAt: '',
          },
        ],
        cursor: undefined,
      });

      const csv = await service.exportRosterCsv('org-1', 2027);
      expect(csv).toContain('Alex,Rider,10,alex@example.com');
      expect(csv).toContain('Yes,Pat Rider,pat@example.com,555-2222');
      expect(csv).toContain('Sam,Trail,,');
    });

    it('exports dietary CSV restricted to athletes with allergies or dietary notes', async () => {
      const noAllergies: Athlete = {
        ...existingAthlete,
        athleteId: 'ath-2',
        firstName: 'Clear',
        allergies: null,
        dietaryNotes: null,
      };
      const dietaryOnly: Athlete = {
        ...existingAthlete,
        athleteId: 'ath-3',
        firstName: 'Veggie',
        grade: null,
        allergies: null,
        dietaryNotes: 'Vegetarian',
        emergencyContactName: null,
        emergencyContactPhone: null,
      };

      athleteRepo.listByOrganization.mockResolvedValueOnce({
        items: [existingAthlete, noAllergies, dietaryOnly],
        cursor: undefined,
      });

      const csv = await service.exportDietaryCsv('org-1');
      expect(csv).toContain('Alex,Rider,10,Peanuts,Gluten-free,Pat Rider,555-2222');
      expect(csv).toContain('Veggie,Rider,,,Vegetarian,,');
      expect(csv).not.toContain('Clear');
    });
  });
});

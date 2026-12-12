import { RaceResultService } from '../race-result-service.js';
import type { Athlete } from '../../domain/athlete.js';
import type { RaceResult } from '../../domain/race-result.js';
import type { RiderActivity } from '../../domain/strava-sync.js';
import { NotFoundError } from '../../lib/errors.js';
import type { AthleteRepository } from '../../ports/athlete-repository.js';
import type { RaceResultRepository, UpsertRaceResultRecord } from '../../ports/race-result-repository.js';
import type { RiderActivityRepository } from '../../ports/rider-activity-repository.js';

function makeAthlete(overrides: Partial<Athlete> = {}): Athlete {
  return {
    athleteId: 'ath-1',
    organizationId: 'org-1',
    firstName: 'Maya',
    lastName: 'Jensen',
    email: 'maya@example.com',
    phone: '',
    dateOfBirth: '2010-05-01',
    grade: 11,
    positions: [],
    jerseyNumber: '104',
    status: 'active',
    emergencyContactName: null,
    emergencyContactPhone: null,
    stravaAthleteId: 'strava-99',
    notes: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeRaceResult(overrides: Partial<RaceResult> = {}): RaceResult {
  return {
    organizationId: 'org-1',
    teamId: 'team-1',
    raceId: 'race-1',
    raceName: 'Region 1 — Soldier Hollow',
    raceDate: '2026-08-29',
    seasonYear: 2026,
    seriesStage: 'region_1',
    athleteId: 'ath-1',
    athleteName: 'Maya Jensen',
    category: 'JV A Girls',
    status: 'finished',
    finishPlace: 4,
    categorySize: 36,
    callUpPosition: 18,
    teamPoints: 500,
    totalTimeSeconds: 2420,
    lapSplitsSeconds: [1200, 1220],
    source: 'manual',
    createdAt: '2026-08-29T20:00:00.000Z',
    updatedAt: '2026-08-29T20:00:00.000Z',
    ...overrides,
  };
}

function makeActivity(date: string, trainingLoad = 65): RiderActivity {
  return {
    organizationId: 'org-1',
    athleteId: 'ath-1',
    teamId: 'team-1',
    externalId: `act-${date}`,
    activityDate: date,
    sportType: 'MountainBikeRide',
    distanceMeters: 20000,
    elevationGainMeters: 400,
    movingTimeSeconds: 3600,
    trainingLoad,
    loadSource: 'duration_climbing',
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
  };
}

describe('RaceResultService', () => {
  let raceResultRepo: {
    upsert: ReturnType<typeof vi.fn>;
    getByRaceAndAthlete: ReturnType<typeof vi.fn>;
    listByRace: ReturnType<typeof vi.fn>;
    listByTeam: ReturnType<typeof vi.fn>;
    listByAthlete: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
  let athleteRepo: {
    getById: ReturnType<typeof vi.fn>;
    listByOrganization: ReturnType<typeof vi.fn>;
  };
  let activityRepo: {
    listByAthlete: ReturnType<typeof vi.fn>;
  };
  let service: RaceResultService;

  beforeEach(() => {
    raceResultRepo = {
      upsert: vi.fn(async (record: UpsertRaceResultRecord) => ({
        ...record,
        createdAt: '2026-08-29T20:00:00.000Z',
        updatedAt: '2026-08-29T20:00:00.000Z',
      })),
      getByRaceAndAthlete: vi.fn(),
      listByRace: vi.fn(),
      listByTeam: vi.fn(),
      listByAthlete: vi.fn(),
      delete: vi.fn(),
    };
    athleteRepo = {
      getById: vi.fn(),
      listByOrganization: vi.fn(),
    };
    activityRepo = {
      listByAthlete: vi.fn(),
    };
    service = new RaceResultService(
      raceResultRepo as unknown as RaceResultRepository,
      athleteRepo as unknown as AthleteRepository,
      activityRepo as unknown as RiderActivityRepository,
    );
  });

  describe('upsertResult', () => {
    it('auto-computes totalTimeSeconds from lap splits and resolves athleteName when omitted', async () => {
      athleteRepo.getById.mockResolvedValueOnce(makeAthlete());

      const res = await service.upsertResult('org-1', 'team-1', {
        raceId: 'race-1',
        raceName: 'Region 1',
        raceDate: '2026-08-29',
        seasonYear: 2026,
        seriesStage: 'region_1',
        athleteId: 'ath-1',
        category: 'JV A Girls',
        status: 'finished',
        teamPoints: 500,
        lapSplitsSeconds: [720, 745.5],
        source: 'manual',
      });

      expect(res.athleteName).toBe('Maya Jensen');
      expect(res.totalTimeSeconds).toBe(1465.5);
      expect(raceResultRepo.upsert).toHaveBeenCalledTimes(1);
    });

    it('throws NotFoundError when athleteName is omitted and athlete does not exist', async () => {
      athleteRepo.getById.mockResolvedValueOnce(null);

      await expect(
        service.upsertResult('org-1', 'team-1', {
          raceId: 'race-1',
          raceName: 'Region 1',
          raceDate: '2026-08-29',
          seasonYear: 2026,
          seriesStage: 'region_1',
          athleteId: 'missing',
          category: 'JV A Girls',
          status: 'finished',
          teamPoints: 0,
          lapSplitsSeconds: [],
          source: 'manual',
        }),
      ).rejects.toThrow(NotFoundError);
    });
  });

  describe('importResultsCsv', () => {
    it('matches athletes by id or case-insensitive name, upserts matched rows, and reports unmatched/errors', async () => {
      athleteRepo.listByOrganization
        .mockResolvedValueOnce({ items: [makeAthlete({ athleteId: 'ath-1', firstName: 'Maya', lastName: 'Jensen' })], cursor: 'next' })
        .mockResolvedValueOnce({ items: [makeAthlete({ athleteId: 'ath-2', firstName: 'Leo', lastName: 'Park' })], cursor: undefined });

      const csvText = [
        'athleteId,athleteName,category,status,finishPlace,categorySize,callUpPosition,teamPoints,totalTime,lapSplits',
        ',maya jensen,JV A Girls,finished,2,40,12,540,38:30,"19:00;19:30"',
        'ath-2,,Freshman Boys,finished,5,35,9,490,,14:00;14:30',
        ',Unknown Rider,Varsity Boys,finished,1,20,1,575,55:00,',
        ',Bad Row,Varsity Boys,invalid_status,1,20,1,575,55:00,',
      ].join('\n');

      const report = await service.importResultsCsv('org-1', 'team-1', {
        raceId: 'race-1',
        raceName: 'Region 1',
        raceDate: '2026-08-29',
        seasonYear: 2026,
        seriesStage: 'region_1',
        csvText,
      });

      expect(report.imported).toBe(2);
      expect(report.unmatchedRows).toEqual([
        { row: 4, athleteId: undefined, athleteName: 'Unknown Rider', category: 'Varsity Boys' },
      ]);
      expect(report.errors).toHaveLength(1);
      expect(raceResultRepo.upsert).toHaveBeenCalledTimes(2);
    });

    it('returns early when CSV has no valid rows', async () => {
      const report = await service.importResultsCsv('org-1', 'team-1', {
        raceId: 'race-1',
        raceName: 'Region 1',
        raceDate: '2026-08-29',
        seasonYear: 2026,
        seriesStage: 'region_1',
        csvText: 'onlyheader',
      });

      expect(report.imported).toBe(0);
      expect(report.errors).toHaveLength(1);
      expect(athleteRepo.listByOrganization).not.toHaveBeenCalled();
    });
  });

  describe('syncLapTapperBatch', () => {
    it('syncs laps idempotently, preserves callUpPosition/teamPoints, and handles DNS/DNF', async () => {
      const existing = makeRaceResult({
        athleteId: 'ath-1',
        category: 'JV A Girls',
        callUpPosition: 14,
        teamPoints: 525,
        finishPlace: 3,
        categorySize: 40,
        clientMutationId: 'mut-old',
      });

      raceResultRepo.getByRaceAndAthlete
        .mockResolvedValueOnce(existing) // ath-1 new mutation
        .mockResolvedValueOnce(null) // ath-2 new record
        .mockResolvedValueOnce(null); // ath-3 dns without athlete in DB

      athleteRepo.getById
        .mockResolvedValueOnce(makeAthlete({ athleteId: 'ath-2', firstName: 'Leo', lastName: 'Park' }))
        .mockResolvedValueOnce(null);

      const report = await service.syncLapTapperBatch('org-1', 'team-1', {
        raceId: 'race-1',
        raceName: 'Region 1',
        raceDate: '2026-08-29',
        seasonYear: 2026,
        seriesStage: 'region_1',
        laps: [
          {
            athleteId: 'ath-1',
            category: 'Unassigned',
            lapSplitsSeconds: [700, 715],
            clientMutationId: 'mut-new-1',
          },
          // Duplicate mutation in same batch -> skipped idempotently
          {
            athleteId: 'ath-1',
            category: 'Unassigned',
            lapSplitsSeconds: [700, 715],
            clientMutationId: 'mut-new-1',
          },
          // DNF with no new laps -> preserves existing laps from cached write
          {
            athleteId: 'ath-1',
            category: 'Unassigned',
            status: 'dnf',
            lapSplitsSeconds: [],
            clientMutationId: 'mut-dnf-1',
            notes: 'Mechanical on lap 3',
          },
          // Brand-new athlete looked up from repo
          {
            athleteId: 'ath-2',
            category: 'Freshman Boys',
            lapSplitsSeconds: [810],
            clientMutationId: 'mut-ath-2',
          },
          // DNS rider not found in repo -> falls back to athleteId & clears total time
          {
            athleteId: 'ath-3',
            category: 'Sophomore Boys',
            status: 'dns',
            lapSplitsSeconds: [],
            clientMutationId: 'mut-ath-3',
          },
        ],
      });

      expect(report.synced).toBe(4);
      expect(report.skipped).toBe(1);
      expect(report.results[0]).toMatchObject({
        athleteId: 'ath-1',
        category: 'JV A Girls',
        callUpPosition: 14,
        teamPoints: 525,
        totalTimeSeconds: 1415,
        source: 'lap_tapper',
      });
      expect(report.results[2]).toMatchObject({
        athleteId: 'ath-1',
        status: 'dnf',
        lapSplitsSeconds: [700, 715],
        totalTimeSeconds: 1415,
        notes: 'Mechanical on lap 3',
      });
      expect(report.results[3]).toMatchObject({
        athleteId: 'ath-2',
        athleteName: 'Leo Park',
        totalTimeSeconds: 810,
      });
      expect(report.results[4]).toMatchObject({
        athleteId: 'ath-3',
        athleteName: 'ath-3',
        status: 'dns',
        totalTimeSeconds: undefined,
        lapSplitsSeconds: [],
      });
    });

    it('preserves existing totalTimeSeconds when syncing status update with empty splits and no existing splits', async () => {
      raceResultRepo.getByRaceAndAthlete.mockResolvedValueOnce(
        makeRaceResult({
          athleteId: 'ath-9',
          lapSplitsSeconds: [],
          totalTimeSeconds: 1900,
        }),
      );

      const report = await service.syncLapTapperBatch('org-1', 'team-1', {
        raceId: 'race-1',
        raceName: 'Region 1',
        raceDate: '2026-08-29',
        seasonYear: 2026,
        seriesStage: 'region_1',
        laps: [
          {
            athleteId: 'ath-9',
            category: 'Unassigned',
            status: 'dnf',
            lapSplitsSeconds: [],
            clientMutationId: 'mut-9',
          },
        ],
      });

      expect(report.results[0].totalTimeSeconds).toBe(1900);
    });
  });

  describe('getTeamSeasonOverview', () => {
    it('loads team results across pages, filters by seasonYear, and computes overview', async () => {
      raceResultRepo.listByTeam
        .mockResolvedValueOnce({
          items: [
            makeRaceResult({ raceId: 'r2025', seasonYear: 2025, raceDate: '2025-09-01', teamPoints: 400 }),
          ],
          cursor: 'p2',
        })
        .mockResolvedValueOnce({
          items: [
            makeRaceResult({ raceId: 'r1', seasonYear: 2026, raceDate: '2026-08-29', seriesStage: 'region_1', callUpPosition: 18, teamPoints: 500 }),
            makeRaceResult({ raceId: 'r2', seasonYear: 2026, raceDate: '2026-09-12', seriesStage: 'region_2', callUpPosition: 10, teamPoints: 540 }),
          ],
          cursor: undefined,
        });

      const overview = await service.getTeamSeasonOverview('org-1', 'team-1', { seasonYear: 2026 });
      expect(overview.availableSeasons).toEqual([2026, 2025]);
      expect(overview.teamSeasonPoints).toBe(1040);
      expect(overview.races).toHaveLength(2);
      expect(overview.callUpProgression[0].callUpChange).toBe(8);
    });

    it('supports filtering by raceId and unfiltered season', async () => {
      raceResultRepo.listByRace.mockResolvedValueOnce({
        items: [
          makeRaceResult({ teamId: 'team-1', raceId: 'r1' }),
          makeRaceResult({ teamId: 'other-team', raceId: 'r1', athleteId: 'ath-other' }),
        ],
        cursor: undefined,
      });

      const overview = await service.getTeamSeasonOverview('org-1', 'team-1', { raceId: 'r1' });
      expect(overview.results).toHaveLength(1);
      expect(overview.raceId).toBe('r1');
      expect(overview.seasonYear).toBeNull();
    });
  });

  describe('getAthleteRaceHistoryWithCorrelation', () => {
    it('returns chronological race history with call-up deltas and PMC load correlation', async () => {
      athleteRepo.getById.mockResolvedValueOnce(makeAthlete());
      raceResultRepo.listByAthlete.mockResolvedValueOnce({
        items: [
          makeRaceResult({
            raceId: 'r2',
            raceDate: '2026-09-12',
            seriesStage: 'region_2',
            callUpPosition: 10,
            finishPlace: 2,
            teamPoints: 540,
          }),
          makeRaceResult({
            raceId: 'r1',
            raceDate: '2026-08-29',
            seriesStage: 'region_1',
            callUpPosition: 18,
            finishPlace: 5,
            teamPoints: 490,
          }),
          makeRaceResult({
            raceId: 'r-old',
            raceDate: '2025-09-01',
            seasonYear: 2025,
            seriesStage: 'region_1',
            callUpPosition: 25,
          }),
        ],
        cursor: undefined,
      });
      activityRepo.listByAthlete.mockResolvedValueOnce({
        items: [
          makeActivity('2026-08-20', 80),
          makeActivity('2026-08-24', 90),
          makeActivity('2026-08-27', 60),
          makeActivity('2026-09-05', 85),
          makeActivity('2026-09-10', 40),
        ],
        cursor: undefined,
      });

      const history = await service.getAthleteRaceHistoryWithCorrelation('org-1', 'ath-1', 2026);
      expect(history.athlete.stravaConnected).toBe(true);
      expect(history.races).toHaveLength(2);
      expect(history.races[0].raceId).toBe('r1');
      expect(history.races[0].callUpDelta).toBeNull();
      expect(history.races[0].trainingLoadAtRace).not.toBeNull();
      expect(history.races[0].trainingLoadAtRace?.date).toBe('2026-08-29');
      expect(history.races[0].trainingLoadAtRace?.ctl).toBeGreaterThan(0);

      expect(history.races[1].raceId).toBe('r2');
      expect(history.races[1].callUpDelta).toBe(8);
      expect(history.races[1].trainingLoadAtRace?.date).toBe('2026-09-12');

      expect(history.summary).toEqual({
        totalRaces: 2,
        finishedRaces: 2,
        bestFinishPlace: 2,
        totalTeamPoints: 1030,
        latestCallUp: 10,
        seasonCallUpChange: 8,
      });
    });

    it('handles athletes without Strava activities or call-up numbers and throws NotFoundError for missing athlete', async () => {
      athleteRepo.getById.mockResolvedValueOnce(null);
      await expect(
        service.getAthleteRaceHistoryWithCorrelation('org-1', 'missing'),
      ).rejects.toThrow(NotFoundError);

      athleteRepo.getById.mockResolvedValueOnce(makeAthlete({ stravaAthleteId: null }));
      raceResultRepo.listByAthlete.mockResolvedValueOnce({
        items: [
          makeRaceResult({ callUpPosition: undefined, status: 'dnf', finishPlace: undefined, teamPoints: 0 }),
        ],
        cursor: undefined,
      });
      activityRepo.listByAthlete.mockResolvedValueOnce({ items: [], cursor: undefined });

      const history = await service.getAthleteRaceHistoryWithCorrelation('org-1', 'ath-1');
      expect(history.races[0].trainingLoadAtRace).toBeNull();
      expect(history.summary.seasonCallUpChange).toBeNull();
      expect(history.summary.bestFinishPlace).toBeNull();
    });
  });

  describe('deleteResult', () => {
    it('deletes existing team race result and throws NotFoundError when missing or different team', async () => {
      raceResultRepo.getByRaceAndAthlete.mockResolvedValueOnce(makeRaceResult());
      await service.deleteResult('org-1', 'team-1', 'race-1', 'ath-1');
      expect(raceResultRepo.delete).toHaveBeenCalledWith('org-1', 'race-1', 'ath-1');

      raceResultRepo.getByRaceAndAthlete.mockResolvedValueOnce(null);
      await expect(service.deleteResult('org-1', 'team-1', 'race-1', 'missing')).rejects.toThrow(
        NotFoundError,
      );

      raceResultRepo.getByRaceAndAthlete.mockResolvedValueOnce(
        makeRaceResult({ teamId: 'other-team' }),
      );
      await expect(service.deleteResult('org-1', 'team-1', 'race-1', 'ath-1')).rejects.toThrow(
        NotFoundError,
      );
    });
  });
});

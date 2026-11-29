import { ObligationService } from '../obligation-service.js';
import { NotFoundError } from '../../lib/errors.js';
import type { ObligationRepository } from '../../ports/obligation-repository.js';
import type { EventPublisher } from '../../ports/event-publisher.js';

const mockRepo: vi.Mocked<ObligationRepository> = {
  upsert: vi.fn(),
  getByAthleteAndSeason: vi.fn(),
  listBySeason: vi.fn(),
  delete: vi.fn(),
};

const mockPublisher: vi.Mocked<EventPublisher> = {
  publish: vi.fn(),
};

const baseRecord = {
  organizationId: 'org-1',
  seasonYear: 2027,
  athleteId: 'ath-1',
  teamId: 'team-1',
  pitzoneVerified: true,
  trailWorkHours: 3,
  teamShiftsCompleted: 1,
  leagueShiftsCompleted: 1,
  notes: 'Initial',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('ObligationService', () => {
  let service: ObligationService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new ObligationService(mockRepo, mockPublisher);
  });

  it('upserts obligation, computes raceEligible, and publishes event', async () => {
    mockRepo.upsert.mockResolvedValueOnce(baseRecord);
    const res = await service.upsertObligation('org-1', 2027, 'ath-1', {
      teamId: 'team-1',
      pitzoneVerified: true,
      trailWorkHours: 3,
      teamShiftsCompleted: 1,
      leagueShiftsCompleted: 1,
    });
    expect(res.raceEligible).toBe(true);
    expect(mockPublisher.publish).toHaveBeenCalledWith('ObligationUpdated', {
      organizationId: 'org-1',
      seasonYear: 2027,
      athleteId: 'ath-1',
      raceEligible: true,
    });
  });

  it('gets obligation or throws NotFoundError', async () => {
    mockRepo.getByAthleteAndSeason.mockResolvedValueOnce(baseRecord);
    const found = await service.getObligation('org-1', 2027, 'ath-1');
    expect(found.raceEligible).toBe(true);

    mockRepo.getByAthleteAndSeason.mockResolvedValueOnce(null);
    await expect(service.getObligation('org-1', 2027, 'missing')).rejects.toThrow(NotFoundError);
  });

  it('lists obligations by season with raceEligible computed', async () => {
    mockRepo.listBySeason.mockResolvedValueOnce({ items: [baseRecord], cursor: undefined });
    const res = await service.listBySeason('org-1', 2027);
    expect(res.items[0].raceEligible).toBe(true);
  });

  it('logs trail hours for both existing and new obligations', async () => {
    mockRepo.getByAthleteAndSeason.mockResolvedValueOnce(baseRecord);
    mockRepo.upsert.mockResolvedValueOnce({ ...baseRecord, trailWorkHours: 5, notes: 'Initial\nCorner Canyon' });
    const updated = await service.logTrailHours('org-1', 2027, 'ath-1', {
      hours: 2,
      note: 'Corner Canyon',
    });
    expect(updated.trailWorkHours).toBe(5);
    expect(mockRepo.upsert).toHaveBeenCalledWith(
      'org-1',
      2027,
      'ath-1',
      expect.objectContaining({ trailWorkHours: 5, notes: 'Initial\nCorner Canyon' }),
    );

    mockRepo.getByAthleteAndSeason.mockResolvedValueOnce(null);
    mockRepo.upsert.mockResolvedValueOnce({
      ...baseRecord,
      pitzoneVerified: false,
      trailWorkHours: 1.5,
      teamShiftsCompleted: 0,
      leagueShiftsCompleted: 0,
      notes: null,
    });
    const created = await service.logTrailHours('org-1', 2027, 'ath-2', { hours: 1.5 });
    expect(created.raceEligible).toBe(false);
  });

  it('deletes obligation or throws NotFoundError', async () => {
    mockRepo.getByAthleteAndSeason.mockResolvedValueOnce(baseRecord);
    await service.deleteObligation('org-1', 2027, 'ath-1');
    expect(mockRepo.delete).toHaveBeenCalledWith('org-1', 2027, 'ath-1');

    mockRepo.getByAthleteAndSeason.mockResolvedValueOnce(null);
    await expect(service.deleteObligation('org-1', 2027, 'missing')).rejects.toThrow(NotFoundError);
  });
});

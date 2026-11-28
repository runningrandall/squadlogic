import { TimeTrialService } from '../time-trial-service.js';
import { NotFoundError } from '../../lib/errors.js';
import type { EventPublisher } from '../../ports/event-publisher.js';
import type { TimeTrialRepository } from '../../ports/time-trial-repository.js';

const repo: vi.Mocked<TimeTrialRepository> = {
  create: vi.fn(),
  getById: vi.fn(),
  listByTeam: vi.fn(),
  delete: vi.fn(),
  upsertResult: vi.fn(),
  listResultsByTimeTrial: vi.fn(),
  listResultsByAthlete: vi.fn(),
};

const publisher: vi.Mocked<EventPublisher> = { publish: vi.fn() };

const trial = {
  timeTrialId: 'tt-1',
  organizationId: 'org-1',
  teamId: 'team-1',
  name: 'TT #1',
  courseName: 'Eagle Mountain',
  date: '2027-05-15',
  laps: 1,
  createdAt: '',
  updatedAt: '',
};

describe('TimeTrialService', () => {
  let service: TimeTrialService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new TimeTrialService(repo, publisher);
  });

  it('creates, gets, lists, and deletes time trials', async () => {
    repo.create.mockResolvedValueOnce(trial);
    const created = await service.createTimeTrial('org-1', 'team-1', {
      name: 'TT #1',
      courseName: 'Eagle Mountain',
      date: '2027-05-15',
      laps: 1,
    });
    expect(created.name).toBe('TT #1');
    expect(publisher.publish).toHaveBeenCalledWith('TimeTrialCreated', expect.any(Object));

    repo.getById.mockResolvedValueOnce(null);
    await expect(service.getTimeTrial('org-1', 'missing')).rejects.toThrow(NotFoundError);

    repo.listByTeam.mockResolvedValueOnce({ items: [trial], cursor: undefined });
    expect((await service.listTimeTrialsByTeam('org-1', 'team-1')).items).toHaveLength(1);

    repo.getById.mockResolvedValueOnce(trial);
    await service.deleteTimeTrial('org-1', 'tt-1');
    expect(repo.delete).toHaveBeenCalledWith('org-1', 'tt-1');

    repo.getById.mockResolvedValueOnce(null);
    await expect(service.deleteTimeTrial('org-1', 'missing')).rejects.toThrow(NotFoundError);
  });

  it('records results, ranks leaderboard, and computes athlete progression deltas', async () => {
    repo.getById.mockResolvedValue(trial);
    repo.upsertResult.mockResolvedValueOnce({
      organizationId: 'org-1',
      timeTrialId: 'tt-1',
      teamId: 'team-1',
      athleteId: 'ath-1',
      recordedDate: '2027-05-15',
      durationSeconds: 900,
      lapsCompleted: 1,
      createdAt: '',
      updatedAt: '',
    });

    const recorded = await service.recordResult('org-1', 'tt-1', 'ath-1', {
      durationSeconds: 900,
      lapsCompleted: 1,
    });
    expect(recorded.durationSeconds).toBe(900);

    repo.listResultsByTimeTrial.mockResolvedValueOnce({
      items: [
        { organizationId: 'org-1', timeTrialId: 'tt-1', teamId: 'team-1', athleteId: 'ath-2', recordedDate: '2027-05-15', durationSeconds: 945, lapsCompleted: 1, createdAt: '', updatedAt: '' },
        { organizationId: 'org-1', timeTrialId: 'tt-1', teamId: 'team-1', athleteId: 'ath-1', recordedDate: '2027-05-15', durationSeconds: 900, lapsCompleted: 1, createdAt: '', updatedAt: '' },
      ],
      cursor: undefined,
    });
    const ranked = await service.listRankedResults('org-1', 'tt-1');
    expect(ranked[0]).toMatchObject({ athleteId: 'ath-1', rank: 1, deltaFromLeaderSeconds: 0 });
    expect(ranked[1]).toMatchObject({ athleteId: 'ath-2', rank: 2, deltaFromLeaderSeconds: 45 });

    repo.listResultsByTimeTrial.mockResolvedValueOnce({ items: [], cursor: undefined });
    expect(await service.listRankedResults('org-1', 'tt-1')).toEqual([]);

    repo.listResultsByAthlete.mockResolvedValueOnce({
      items: [
        { organizationId: 'org-1', timeTrialId: 'tt-2', teamId: 'team-1', athleteId: 'ath-1', recordedDate: '2027-07-05', durationSeconds: 860, lapsCompleted: 1, createdAt: '', updatedAt: '' },
        { organizationId: 'org-1', timeTrialId: 'tt-1', teamId: 'team-1', athleteId: 'ath-1', recordedDate: '2027-05-15', durationSeconds: 900, lapsCompleted: 1, createdAt: '', updatedAt: '' },
      ],
      cursor: undefined,
    });
    const history = await service.listAthleteHistory('org-1', 'ath-1');
    expect(history[0].deltaFromPreviousSeconds).toBeNull();
    expect(history[1].deltaFromPreviousSeconds).toBe(-40);
  });
});

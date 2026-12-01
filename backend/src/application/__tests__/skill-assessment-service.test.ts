import { SkillAssessmentService } from '../skill-assessment-service.js';
import type { EventPublisher } from '../../ports/event-publisher.js';
import type { SkillAssessmentRepository } from '../../ports/skill-assessment-repository.js';

const repo: vi.Mocked<SkillAssessmentRepository> = {
  create: vi.fn(),
  listByTeam: vi.fn(),
  listByAthlete: vi.fn(),
  delete: vi.fn(),
};

const publisher: vi.Mocked<EventPublisher> = { publish: vi.fn() };

describe('SkillAssessmentService', () => {
  let service: SkillAssessmentService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new SkillAssessmentService(repo, publisher);
  });

  it('records assessment with computed averageScore and publishes event', async () => {
    repo.create.mockImplementation(async (input) => ({
      ...input,
      createdAt: '',
      updatedAt: '',
    }));

    const res = await service.recordAssessment('org-1', 'team-1', 'coach-1', {
      athleteId: 'ath-1',
      assessedAt: '2027-04-20',
      label: 'Baseline',
      scores: { cornering: 3, braking: 4, climbing: 2 },
    });

    expect(res.averageScore).toBe(3);
    expect(publisher.publish).toHaveBeenCalledWith(
      'SkillAssessmentRecorded',
      expect.objectContaining({ averageScore: 3, athleteId: 'ath-1' }),
    );
  });

  it('lists by team, lists by athlete, and deletes assessments', async () => {
    repo.listByTeam.mockResolvedValueOnce({ items: [], cursor: undefined });
    expect((await service.listByTeam('org-1', 'team-1')).items).toEqual([]);

    repo.listByAthlete.mockResolvedValueOnce({ items: [], cursor: undefined });
    expect((await service.listByAthlete('org-1', 'ath-1')).items).toEqual([]);

    await service.deleteAssessment('org-1', 'ath-1', '2027-04-20', 'sa-1');
    expect(repo.delete).toHaveBeenCalledWith('org-1', 'ath-1', '2027-04-20', 'sa-1');
  });
});

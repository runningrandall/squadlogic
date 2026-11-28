const mockGo = vi.fn();

vi.mock('../../entities/skill-assessment.js', () => ({
  SkillAssessmentEntity: {
    create: vi.fn(() => ({ go: mockGo })),
    query: {
      byTeam: vi.fn(() => ({ go: mockGo })),
      primary: vi.fn(() => ({ go: mockGo })),
    },
    delete: vi.fn(() => ({ go: mockGo })),
  },
}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));

const { SkillAssessmentDynamoRepository } = await import(
  '../skill-assessment-dynamo-repository.js'
);

const mockAssessment = {
  assessmentId: 'sa-1',
  organizationId: 'org-1',
  teamId: 'team-1',
  athleteId: 'ath-1',
  assessedAt: '2027-04-20',
  label: 'Baseline',
  scores: { cornering: 3, braking: 3 },
  averageScore: 3,
  assessedBy: 'coach-1',
  notes: 'Solid form',
  createdAt: '',
  updatedAt: '',
};

describe('SkillAssessmentDynamoRepository', () => {
  let repo: InstanceType<typeof SkillAssessmentDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new SkillAssessmentDynamoRepository();
  });

  it('creates, lists by team and athlete, and deletes assessments', async () => {
    mockGo.mockResolvedValueOnce({ data: mockAssessment });
    expect(await repo.create(mockAssessment)).toEqual(mockAssessment);

    mockGo.mockResolvedValueOnce({ data: { ...mockAssessment, notes: undefined } });
    await repo.create({
      ...mockAssessment,
      notes: undefined,
    });

    mockGo.mockResolvedValueOnce({ data: [mockAssessment], cursor: 'c1' });
    expect(await repo.listByTeam('org-1', 'team-1', { limit: 10, cursor: 'c0' })).toEqual({
      items: [mockAssessment],
      cursor: 'c1',
    });

    mockGo.mockResolvedValueOnce({ data: [], cursor: null });
    expect(await repo.listByTeam('org-1', 'team-1')).toEqual({ items: [], cursor: undefined });

    mockGo.mockResolvedValueOnce({ data: [mockAssessment], cursor: 'a1' });
    expect(await repo.listByAthlete('org-1', 'ath-1', { limit: 10, cursor: 'c0' })).toEqual({
      items: [mockAssessment],
      cursor: 'a1',
    });

    mockGo.mockResolvedValueOnce({ data: [], cursor: null });
    expect(await repo.listByAthlete('org-1', 'ath-1')).toEqual({ items: [], cursor: undefined });

    mockGo.mockResolvedValueOnce({});
    await repo.delete('org-1', 'ath-1', '2027-04-20', 'sa-1');
  });
});

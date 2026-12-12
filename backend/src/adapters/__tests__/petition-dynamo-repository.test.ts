import { NotFoundError } from '../../lib/errors.js';

const mockGo = vi.fn();
const mockSet = vi.fn(() => ({ go: mockGo }));

vi.mock('../../entities/petition.js', () => ({
  PetitionEntity: {
    create: vi.fn(() => ({ go: mockGo })),
    get: vi.fn(() => ({ go: mockGo })),
    query: {
      byTeam: vi.fn(() => ({ go: mockGo })),
      byAthlete: vi.fn(() => ({ go: mockGo })),
    },
    patch: vi.fn(() => ({ set: mockSet })),
  },
}));
vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));

const { PetitionDynamoRepository } = await import('../petition-dynamo-repository.js');

const sampleEvidence = {
  capturedAt: '2026-08-15T12:00:00.000Z',
  timeTrials: [],
  latestTimeTrial: null,
  skillAssessments: [],
  latestSkillAverage: null,
  strava: {
    connected: false,
    miles7d: 0,
    elevationFeet7d: 0,
    rides7d: 0,
    miles30d: 0,
    elevationFeet30d: 0,
    rides30d: 0,
    pmc: null,
  },
};

const samplePetition = {
  organizationId: 'org-1',
  petitionId: 'pet-1',
  teamId: 'team-1',
  athleteId: 'ath-1',
  athleteName: 'Maya Lin',
  petitionType: 'ride_group_move' as const,
  status: 'draft' as const,
  currentGroupId: 'grp-2',
  currentGroupName: 'Group 2',
  requestedGroupId: 'grp-1',
  requestedGroupName: 'Group 1',
  currentCategory: 'JV2 Girls',
  requestedCategory: 'JV1 Girls',
  rationale: 'Ready for faster pace',
  evidenceSnapshot: sampleEvidence,
  createdBy: 'coach-1',
  submittedAt: '2026-08-15T13:00:00.000Z',
  submittedBy: 'coach-1',
  appliedToGroup: false,
  createdAt: '2026-08-15T12:00:00.000Z',
  updatedAt: '2026-08-15T12:00:00.000Z',
};

describe('PetitionDynamoRepository', () => {
  let repo: InstanceType<typeof PetitionDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new PetitionDynamoRepository();
  });

  it('creates, gets, lists by team and athlete, and updates petitions', async () => {
    mockGo.mockResolvedValueOnce({ data: samplePetition });
    expect(await repo.create(samplePetition)).toEqual(samplePetition);

    mockGo.mockResolvedValueOnce({ data: samplePetition });
    await repo.create({
      organizationId: 'org-1',
      petitionId: 'pet-2',
      teamId: 'team-1',
      athleteId: 'ath-1',
      athleteName: 'Maya Lin',
      petitionType: 'category_upgrade',
      status: 'draft',
      rationale: 'Strong results',
      evidenceSnapshot: sampleEvidence,
      createdBy: 'coach-1',
    });

    mockGo.mockResolvedValueOnce({ data: samplePetition });
    expect(await repo.getById('org-1', 'pet-1')).toEqual(samplePetition);

    mockGo.mockResolvedValueOnce({ data: null });
    expect(await repo.getById('org-1', 'missing')).toBeNull();

    mockGo.mockResolvedValueOnce({ data: [samplePetition], cursor: 'c1' });
    expect(
      await repo.listByTeam('org-1', 'team-1', { limit: 10, cursor: 'c0' }),
    ).toEqual({
      items: [samplePetition],
      cursor: 'c1',
    });

    mockGo.mockResolvedValueOnce({ data: [], cursor: null });
    expect(await repo.listByTeam('org-1', 'team-1')).toEqual({
      items: [],
      cursor: undefined,
    });

    mockGo.mockResolvedValueOnce({ data: [samplePetition], cursor: 'c2' });
    expect(
      await repo.listByAthlete('org-1', 'ath-1', { limit: 5, cursor: 'c1' }),
    ).toEqual({
      items: [samplePetition],
      cursor: 'c2',
    });

    mockGo.mockResolvedValueOnce({ data: [], cursor: null });
    expect(await repo.listByAthlete('org-1', 'ath-1')).toEqual({
      items: [],
      cursor: undefined,
    });

    mockGo.mockResolvedValueOnce({
      data: { ...samplePetition, status: 'submitted' },
    });
    expect(
      (await repo.update('org-1', 'pet-1', { status: 'submitted' })).status,
    ).toBe('submitted');

    mockGo.mockResolvedValueOnce({ data: null });
    await expect(
      repo.update('org-1', 'missing', { status: 'submitted' }),
    ).rejects.toThrow(NotFoundError);
  });
});

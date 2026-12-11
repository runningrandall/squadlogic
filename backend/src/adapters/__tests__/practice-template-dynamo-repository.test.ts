import { NotFoundError } from '../../lib/errors.js';

const mockGo = vi.fn();
const mockSet = vi.fn(() => ({ go: mockGo }));

vi.mock('../../entities/practice-template.js', () => ({
  PracticeTemplateEntity: {
    create: vi.fn(() => ({ go: mockGo })),
    get: vi.fn(() => ({ go: mockGo })),
    query: { byOrganization: vi.fn(() => ({ go: mockGo })) },
    patch: vi.fn(() => ({ set: mockSet })),
    delete: vi.fn(() => ({ go: mockGo })),
  },
}));
vi.mock('../../lib/dynamodb.js', () => ({ tableConfig: { table: 'TestTable', client: {} } }));

const { PracticeTemplateDynamoRepository } = await import(
  '../practice-template-dynamo-repository.js'
);
const { PracticeTemplateEntity } = await import('../../entities/practice-template.js');

const rawTemplate = {
  organizationId: 'org-1',
  templateId: 'tpl-1',
  title: 'Custom Skills Loop',
  category: 'skills_fundamentals' as const,
  skillLevel: 'beginner' as const,
  durationMinutes: 75,
  summary: 'Custom beginner skills circuit',
  equipmentNeeded: ['Cones'],
  drills: [
    {
      name: 'Ready Position',
      durationMinutes: 20,
      focus: 'Level pedals',
      coachingCues: ['Heavy feet, light hands'],
    },
  ],
  safetyNotes: 'Helmet check first',
  createdBy: 'coach-1',
  createdAt: '2026-04-01T00:00:00.000Z',
  updatedAt: '2026-04-01T00:00:00.000Z',
};

describe('PracticeTemplateDynamoRepository', () => {
  let repo: InstanceType<typeof PracticeTemplateDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new PracticeTemplateDynamoRepository();
  });

  it('creates, gets, lists (with and without category), updates, and deletes templates', async () => {
    mockGo.mockResolvedValueOnce({ data: rawTemplate });
    const created = await repo.create(rawTemplate);
    expect(created).toEqual({ ...rawTemplate, isBuiltIn: false });

    mockGo.mockResolvedValueOnce({ data: { ...rawTemplate, safetyNotes: undefined } });
    await repo.create({
      organizationId: 'org-1',
      templateId: 'tpl-2',
      title: 'No Safety Notes',
      category: 'endurance_trail',
      skillLevel: 'all',
      durationMinutes: 60,
      summary: 'Easy trail loop',
      equipmentNeeded: [],
      drills: rawTemplate.drills,
      createdBy: 'coach-1',
    });

    mockGo.mockResolvedValueOnce({ data: rawTemplate });
    expect(await repo.getById('org-1', 'tpl-1')).toEqual({ ...rawTemplate, isBuiltIn: false });

    mockGo.mockResolvedValueOnce({ data: null });
    expect(await repo.getById('org-1', 'missing')).toBeNull();

    mockGo.mockResolvedValueOnce({ data: [rawTemplate], cursor: 'next-1' });
    expect(
      await repo.listByOrganization('org-1', {
        limit: 25,
        cursor: 'cur-0',
        category: 'skills_fundamentals',
      }),
    ).toEqual({
      items: [{ ...rawTemplate, isBuiltIn: false }],
      cursor: 'next-1',
    });
    expect(PracticeTemplateEntity.query.byOrganization).toHaveBeenCalledWith({
      organizationId: 'org-1',
      category: 'skills_fundamentals',
    });

    mockGo.mockResolvedValueOnce({ data: [], cursor: null });
    expect(await repo.listByOrganization('org-1')).toEqual({
      items: [],
      cursor: undefined,
    });
    expect(PracticeTemplateEntity.query.byOrganization).toHaveBeenLastCalledWith({
      organizationId: 'org-1',
    });

    mockGo.mockResolvedValueOnce({ data: { ...rawTemplate, title: 'Updated Title' } });
    expect(await repo.update('org-1', 'tpl-1', { title: 'Updated Title' })).toEqual({
      ...rawTemplate,
      title: 'Updated Title',
      isBuiltIn: false,
    });

    mockGo.mockResolvedValueOnce({ data: null });
    await expect(repo.update('org-1', 'missing', { title: 'Nope' })).rejects.toThrow(
      NotFoundError,
    );

    mockGo.mockResolvedValueOnce({});
    await repo.delete('org-1', 'tpl-1');
    expect(PracticeTemplateEntity.delete).toHaveBeenCalledWith({
      organizationId: 'org-1',
      templateId: 'tpl-1',
    });
  });
});

import { NotFoundError } from '../../lib/errors.js';

const mockGo = vi.fn();
const mockRemove = vi.fn(() => ({ go: mockGo }));
const mockSet = vi.fn(() => ({ go: mockGo, remove: mockRemove }));

vi.mock('../../entities/coach.js', () => ({
  CoachEntity: {
    create: vi.fn(() => ({ go: mockGo })),
    get: vi.fn(() => ({ go: mockGo })),
    query: {
      byOrganization: vi.fn(() => ({ go: mockGo })),
    },
    patch: vi.fn(() => ({ set: mockSet, remove: mockRemove })),
    delete: vi.fn(() => ({ go: mockGo })),
  },
}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));

const { CoachDynamoRepository } = await import(
  '../coach-dynamo-repository.js'
);
const { CoachEntity } = await import(
  '../../entities/coach.js'
);

const mockCoach = {
  coachId: 'coach-123',
  organizationId: 'org-123',
  firstName: 'Jane',
  lastName: 'Smith',
  email: 'jane@example.com',
  phone: '555-0100',
  certifications: ['CPR', 'First Aid'],
  specialties: ['Offense'],
  status: 'active' as const,
  notes: 'Great coach',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('CoachDynamoRepository', () => {
  let repo: InstanceType<typeof CoachDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new CoachDynamoRepository();
  });

  describe('create', () => {
    it('creates coach via ElectroDB entity including optional userId', async () => {
      const linkedCoach = { ...mockCoach, userId: 'cognito-sub-1' };
      mockGo.mockResolvedValueOnce({ data: linkedCoach });
      const result = await repo.create({ ...linkedCoach });
      expect(CoachEntity.create).toHaveBeenCalledWith(
        expect.objectContaining({ userId: 'cognito-sub-1' }),
      );
      expect(result).toEqual(linkedCoach);
    });

    it('creates coach without certifications/specialties/phone (uses ?? defaults)', async () => {
      const noDefaults = {
        coachId: 'coach-789',
        organizationId: 'org-123',
        firstName: 'Bob',
        lastName: 'Brown',
        email: 'bob@example.com',
      };
      mockGo.mockResolvedValueOnce({ data: mockCoach });
      await repo.create(noDefaults as any);
      expect(CoachEntity.create).toHaveBeenCalled();
    });

    it('creates coach with minimal fields (no optional values)', async () => {
      const minimalCoach = {
        coachId: 'coach-456',
        organizationId: 'org-123',
        firstName: 'John',
        lastName: 'Doe',
        email: 'john@example.com',
        certifications: [],
        specialties: [],
      };
      const minimalResult = {
        ...minimalCoach,
        phone: '',
        status: 'active',
        notes: null,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      };
      mockGo.mockResolvedValueOnce({ data: minimalResult });
      const result = await repo.create(minimalCoach as any);
      expect(CoachEntity.create).toHaveBeenCalled();
      expect(result).toEqual(minimalResult);
    });
  });

  describe('getById', () => {
    it('returns coach when found', async () => {
      mockGo.mockResolvedValueOnce({ data: mockCoach });
      const result = await repo.getById('org-123', 'coach-123');
      expect(CoachEntity.get).toHaveBeenCalledWith({
        organizationId: 'org-123',
        coachId: 'coach-123',
      });
      expect(result).toEqual(mockCoach);
    });

    it('returns null when not found', async () => {
      mockGo.mockResolvedValueOnce({ data: null });
      const result = await repo.getById('org-123', 'non-existent');
      expect(result).toBeNull();
    });
  });

  describe('listByOrganization', () => {
    it('returns paginated results', async () => {
      mockGo.mockResolvedValueOnce({ data: [mockCoach], cursor: 'next-page' });
      const result = await repo.listByOrganization('org-123', { limit: 10 });
      expect(result.items).toEqual([mockCoach]);
      expect(result.cursor).toBe('next-page');
    });

    it('uses default limit when not specified', async () => {
      mockGo.mockResolvedValueOnce({ data: [], cursor: null });
      const result = await repo.listByOrganization('org-123');
      expect(result.items).toEqual([]);
      expect(result.cursor).toBeUndefined();
    });

    it('passes cursor when provided', async () => {
      mockGo.mockResolvedValueOnce({ data: [], cursor: null });
      await repo.listByOrganization('org-123', { cursor: 'abc', limit: 5 });
      expect(CoachEntity.query.byOrganization).toHaveBeenCalledWith({
        organizationId: 'org-123',
      });
    });
  });

  describe('update', () => {
    it('updates coach', async () => {
      const updated = { ...mockCoach, firstName: 'Updated' };
      mockGo.mockResolvedValueOnce({ data: updated });
      const result = await repo.update('org-123', 'coach-123', { firstName: 'Updated' });
      expect(CoachEntity.patch).toHaveBeenCalledWith({
        organizationId: 'org-123',
        coachId: 'coach-123',
      });
      expect(mockSet).toHaveBeenCalledWith({ firstName: 'Updated' });
      expect(result).toEqual(updated);
    });

    it('throws NotFoundError when update returns no data', async () => {
      mockGo.mockResolvedValueOnce({ data: null });
      await expect(repo.update('org-123', 'missing', { firstName: 'X' })).rejects.toThrow(NotFoundError);
    });

    it('updates non-null userId via set', async () => {
      const updated = { ...mockCoach, userId: 'user-99' };
      mockGo.mockResolvedValueOnce({ data: updated });
      const result = await repo.update('org-123', 'coach-123', { userId: 'user-99' });
      expect(mockSet).toHaveBeenCalledWith({ userId: 'user-99' });
      expect(mockRemove).not.toHaveBeenCalled();
      expect(result).toEqual(updated);
    });

    it('removes userId attribute when userId is null alongside other updates', async () => {
      const updated = { ...mockCoach, status: 'inactive' as const };
      mockGo.mockResolvedValueOnce({ data: updated });
      const result = await repo.update('org-123', 'coach-123', {
        userId: null,
        status: 'inactive',
      });
      expect(mockSet).toHaveBeenCalledWith({ status: 'inactive' });
      expect(mockRemove).toHaveBeenCalledWith(['userId']);
      expect(result).toEqual(updated);
    });

    it('removes userId attribute directly when userId: null is the only field', async () => {
      const updated = { ...mockCoach };
      mockGo.mockResolvedValueOnce({ data: updated });
      const result = await repo.update('org-123', 'coach-123', { userId: null });
      expect(mockSet).not.toHaveBeenCalled();
      expect(mockRemove).toHaveBeenCalledWith(['userId']);
      expect(result).toEqual(updated);
    });
  });

  describe('delete', () => {
    it('deletes coach', async () => {
      mockGo.mockResolvedValueOnce({});
      await repo.delete('org-123', 'coach-123');
      expect(CoachEntity.delete).toHaveBeenCalledWith({
        organizationId: 'org-123',
        coachId: 'coach-123',
      });
    });
  });
});

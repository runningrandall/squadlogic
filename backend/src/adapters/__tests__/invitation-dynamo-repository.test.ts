import { NotFoundError } from '../../lib/errors.js';

const mockGo = vi.fn();
const mockSet = vi.fn(() => ({ go: mockGo }));

vi.mock('../../entities/invitation.js', () => ({
  InvitationEntity: {
    create: vi.fn(() => ({ go: mockGo })),
    get: vi.fn(() => ({ go: mockGo })),
    query: {
      byCode: vi.fn(() => ({ go: mockGo })),
      byEmail: vi.fn(() => ({ go: mockGo })),
      primary: vi.fn(() => ({ go: mockGo })),
    },
    patch: vi.fn(() => ({ set: mockSet })),
  },
}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: {} },
}));

const { InvitationDynamoRepository } = await import(
  '../invitation-dynamo-repository.js'
);
const { InvitationEntity } = await import('../../entities/invitation.js');

const mockInvitation = {
  invitationId: 'inv-1',
  organizationId: 'org-1',
  organizationName: 'Lehi MTB',
  teamId: 'team-1',
  teamName: 'Lehi Pioneers',
  email: 'coach@example.com',
  code: 'ABCD-1234',
  role: 'RideLeader' as const,
  status: 'pending' as const,
  maxUses: 1,
  useCount: 0,
  invitedByUserId: 'admin-1',
  expiresAt: '2027-01-01T00:00:00.000Z',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

describe('InvitationDynamoRepository', () => {
  let repo: InstanceType<typeof InvitationDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new InvitationDynamoRepository();
  });

  it('creates an invitation with optional team and email', async () => {
    mockGo.mockResolvedValueOnce({ data: mockInvitation });
    const res = await repo.create({
      invitationId: 'inv-1',
      organizationId: 'org-1',
      organizationName: 'Lehi MTB',
      teamId: 'team-1',
      teamName: 'Lehi Pioneers',
      email: 'COACH@EXAMPLE.COM',
      code: 'abcd-1234',
      role: 'RideLeader',
      status: 'pending',
      maxUses: 1,
      useCount: 0,
      invitedByUserId: 'admin-1',
      expiresAt: '2027-01-01T00:00:00.000Z',
    });
    expect(InvitationEntity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'coach@example.com',
        code: 'ABCD-1234',
        teamId: 'team-1',
      }),
    );
    expect(res).toEqual(mockInvitation);
  });

  it('creates an invitation without optional team or email', async () => {
    mockGo.mockResolvedValueOnce({ data: mockInvitation });
    await repo.create({
      invitationId: 'inv-2',
      organizationId: 'org-1',
      organizationName: 'Lehi MTB',
      code: 'WXYZ-9999',
      role: 'TeamUser',
      status: 'pending',
      maxUses: 10,
      useCount: 0,
      invitedByUserId: 'admin-1',
      expiresAt: '2027-01-01T00:00:00.000Z',
    });
    expect(InvitationEntity.create).toHaveBeenCalledWith(
      expect.not.objectContaining({ email: expect.anything(), teamId: expect.anything() }),
    );
  });

  it('gets invitation by ID or returns null', async () => {
    mockGo.mockResolvedValueOnce({ data: mockInvitation });
    expect(await repo.getById('org-1', 'inv-1')).toEqual(mockInvitation);

    mockGo.mockResolvedValueOnce({ data: null });
    expect(await repo.getById('org-1', 'missing')).toBeNull();
  });

  it('gets invitation by code or returns null', async () => {
    mockGo.mockResolvedValueOnce({ data: [mockInvitation] });
    expect(await repo.getByCode('abcd-1234')).toEqual(mockInvitation);

    mockGo.mockResolvedValueOnce({ data: [] });
    expect(await repo.getByCode('NONE-0000')).toBeNull();
  });

  it('lists invitations by email and returns empty for blank email', async () => {
    expect(await repo.listByEmail('   ')).toEqual([]);
    mockGo.mockResolvedValueOnce({ data: [mockInvitation] });
    expect(await repo.listByEmail(' Coach@Example.com ')).toEqual([mockInvitation]);
  });

  it('lists invitations by organization', async () => {
    mockGo.mockResolvedValueOnce({ data: [mockInvitation] });
    expect(await repo.listByOrganization('org-1')).toEqual([mockInvitation]);
  });

  it('records acceptance and throws NotFoundError if missing', async () => {
    mockGo.mockResolvedValueOnce({
      data: { ...mockInvitation, useCount: 1, status: 'accepted' },
    });
    const res = await repo.recordAcceptance('org-1', 'inv-1', 'user-2', 1, 'accepted');
    expect(res.status).toBe('accepted');

    mockGo.mockResolvedValueOnce({ data: null });
    await expect(
      repo.recordAcceptance('org-1', 'missing', 'user-2', 1, 'accepted'),
    ).rejects.toThrow(NotFoundError);
  });

  it('revokes invitation and throws NotFoundError if missing', async () => {
    mockGo.mockResolvedValueOnce({
      data: { ...mockInvitation, status: 'revoked' },
    });
    const res = await repo.revoke('org-1', 'inv-1');
    expect(res.status).toBe('revoked');

    mockGo.mockResolvedValueOnce({ data: null });
    await expect(repo.revoke('org-1', 'missing')).rejects.toThrow(NotFoundError);
  });
});

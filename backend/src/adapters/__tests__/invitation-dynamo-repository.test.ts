import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { NotFoundError, ValidationError } from '../../lib/errors.js';
import { trace } from '../../test-utils/trace.js';

const mockGo = vi.fn();
const mockParams = vi.fn(() => ({ TableName: 'TestTable', Key: { pk: 'p', sk: 's' } }));
const mockWhere = vi.fn(() => ({ params: mockParams, go: mockGo }));
const mockSet = vi.fn(() => ({ go: mockGo, where: mockWhere, params: mockParams }));
const mockReceiptGo = vi.fn();
const mockReceiptParams = vi.fn(() => ({ TableName: 'TestTable', Item: { pk: 'rp', sk: 'rs' } }));
const mockCoachCreateParams = vi.fn(() => ({ TableName: 'TestTable', Item: { pk: 'cp', sk: 'cs' } }));
const mockCoachPatchWhere = vi.fn(() => ({ params: vi.fn(() => ({ TableName: 'TestTable', Key: { pk: 'cp', sk: 'cs' } })) }));
const mockCoachPatchSet = vi.fn(() => ({ where: mockCoachPatchWhere }));
const mockTmCreateParams = vi.fn(() => ({ TableName: 'TestTable', Item: { pk: 'tmp', sk: 'tms' } }));
const mockTmPatchSet = vi.fn(() => ({ params: vi.fn(() => ({ TableName: 'TestTable', Key: { pk: 'tmp', sk: 'tms' } })) }));
const mockUtaPutParams = vi.fn(() => ({ TableName: 'TestTable', Item: { pk: 'up', sk: 'us' } }));
const mockGuardianLinkPutParams = vi.fn(() => ({ TableName: 'TestTable', Item: { pk: 'gp', sk: 'gs' } }));
const mockAthletePatchWhere = vi.fn(() => ({ params: vi.fn(() => ({ TableName: 'TestTable', Key: { pk: 'ap', sk: 'as' } })) }));
const mockAthletePatchSet = vi.fn(() => ({ where: mockAthletePatchWhere }));
const mockDocSend = vi.fn();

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

vi.mock('../../entities/invitation-receipt.js', () => ({
  InvitationReceiptEntity: {
    get: vi.fn(() => ({ go: mockReceiptGo })),
    create: vi.fn(() => ({ params: mockReceiptParams })),
  },
}));

vi.mock('../../entities/coach.js', () => ({
  CoachEntity: {
    create: vi.fn(() => ({ params: mockCoachCreateParams })),
    patch: vi.fn(() => ({ set: mockCoachPatchSet })),
  },
}));

vi.mock('../../entities/team-member.js', () => ({
  TeamMemberEntity: {
    create: vi.fn(() => ({ params: mockTmCreateParams })),
    patch: vi.fn(() => ({ set: mockTmPatchSet })),
  },
}));

vi.mock('../../entities/user-team-access.js', () => ({
  UserTeamAccessEntity: {
    put: vi.fn(() => ({ params: mockUtaPutParams })),
  },
}));

vi.mock('../../entities/guardian-link.js', () => ({
  GuardianLinkEntity: {
    put: vi.fn(() => ({ params: mockGuardianLinkPutParams })),
  },
}));

vi.mock('../../entities/athlete.js', () => ({
  AthleteEntity: {
    patch: vi.fn(() => ({ set: mockAthletePatchSet })),
  },
}));

vi.mock('../../lib/dynamodb.js', () => ({
  tableConfig: { table: 'TestTable', client: { send: mockDocSend } },
}));

const { InvitationDynamoRepository } = await import(
  '../invitation-dynamo-repository.js'
);
const { InvitationEntity } = await import('../../entities/invitation.js');
const { InvitationReceiptEntity } = await import('../../entities/invitation-receipt.js');
const { CoachEntity } = await import('../../entities/coach.js');
const { TeamMemberEntity } = await import('../../entities/team-member.js');
const { UserTeamAccessEntity } = await import('../../entities/user-team-access.js');
const { GuardianLinkEntity } = await import('../../entities/guardian-link.js');
const { AthleteEntity } = await import('../../entities/athlete.js');

const mockLegacyInvitation = {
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

const normalizedMockInvitation = {
  ...mockLegacyInvitation,
  teamAssignments: [
    { teamId: 'team-1', teamName: 'Lehi Pioneers', role: 'RideLeader' as const },
  ],
};

describe('InvitationDynamoRepository', () => {
  let repo: InstanceType<typeof InvitationDynamoRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repo = new InvitationDynamoRepository();
  });

  it('creates a multi-team invitation with orgRole and teamAssignments', async () => {
    const multiTeamRecord = {
      ...mockLegacyInvitation,
      teamId: undefined,
      teamName: undefined,
      orgRole: 'OrgUser' as const,
      teamAssignments: [
        { teamId: 'team-a', teamName: 'Team A', role: 'TeamAdmin' as const },
        { teamId: 'team-b', teamName: 'Team B', role: 'RideLeader' as const },
      ],
      role: 'OrgUser' as const,
    };
    mockGo.mockResolvedValueOnce({ data: multiTeamRecord });

    const res = await repo.create({
      invitationId: 'inv-1',
      organizationId: 'org-1',
      organizationName: 'Lehi MTB',
      orgRole: 'OrgUser',
      teamAssignments: multiTeamRecord.teamAssignments,
      email: 'COACH@EXAMPLE.COM',
      code: 'abcd-1234',
      role: 'OrgUser',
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
        orgRole: 'OrgUser',
        teamAssignments: multiTeamRecord.teamAssignments,
      }),
    );
    expect(res.teamAssignments).toHaveLength(2);
    expect(res.orgRole).toBe('OrgUser');
  });

  it('creates an invitation with optional legacy teamId/teamName and without optional fields', async () => {
    mockGo.mockResolvedValueOnce({ data: mockLegacyInvitation });
    const res = await repo.create({
      invitationId: 'inv-1',
      organizationId: 'org-1',
      organizationName: 'Lehi MTB',
      teamId: 'team-1',
      teamName: 'Lehi Pioneers',
      code: 'abcd-1234',
      role: 'RideLeader',
      status: 'pending',
      maxUses: 1,
      useCount: 0,
      invitedByUserId: 'admin-1',
      expiresAt: '2027-01-01T00:00:00.000Z',
    });
    expect(res).toEqual(normalizedMockInvitation);

    mockGo.mockResolvedValueOnce({
      data: {
        ...mockLegacyInvitation,
        teamId: undefined,
        teamName: undefined,
        email: undefined,
        role: 'OrgAdmin',
      },
    });
    await repo.create({
      invitationId: 'inv-2',
      organizationId: 'org-1',
      organizationName: 'Lehi MTB',
      code: 'WXYZ-9999',
      role: 'OrgAdmin',
      status: 'pending',
      maxUses: 10,
      useCount: 0,
      invitedByUserId: 'admin-1',
      expiresAt: '2027-01-01T00:00:00.000Z',
    });
    expect(InvitationEntity.create).toHaveBeenLastCalledWith(
      expect.not.objectContaining({
        email: expect.anything(),
        teamId: expect.anything(),
        orgRole: expect.anything(),
        teamAssignments: expect.anything(),
      }),
    );
  });

  it('transparently normalizes legacy single-teamId records on getById, getByCode, listByEmail, and listByOrganization', async () => {
    trace("FR-019-AC-6");
    mockGo.mockResolvedValueOnce({ data: mockLegacyInvitation });
    expect(await repo.getById('org-1', 'inv-1')).toEqual(normalizedMockInvitation);

    mockGo.mockResolvedValueOnce({ data: null });
    expect(await repo.getById('org-1', 'missing')).toBeNull();

    mockGo.mockResolvedValueOnce({ data: [mockLegacyInvitation] });
    expect(await repo.getByCode('abcd-1234')).toEqual(normalizedMockInvitation);

    mockGo.mockResolvedValueOnce({ data: [] });
    expect(await repo.getByCode('NONE-0000')).toBeNull();

    expect(await repo.listByEmail('   ')).toEqual([]);
    mockGo.mockResolvedValueOnce({ data: [mockLegacyInvitation] });
    expect(await repo.listByEmail(' Coach@Example.com ')).toEqual([
      normalizedMockInvitation,
    ]);

    mockGo.mockResolvedValueOnce({ data: [mockLegacyInvitation] });
    expect(await repo.listByOrganization('org-1')).toEqual([
      normalizedMockInvitation,
    ]);
  });

  it('records acceptance and throws NotFoundError if missing', async () => {
    mockGo.mockResolvedValueOnce({
      data: { ...mockLegacyInvitation, useCount: 1, status: 'accepted' },
    });
    const res = await repo.recordAcceptance('org-1', 'inv-1', 'user-2', 1, 'accepted');
    expect(res.status).toBe('accepted');
    expect(res.teamAssignments).toHaveLength(1);

    mockGo.mockResolvedValueOnce({ data: null });
    await expect(
      repo.recordAcceptance('org-1', 'missing', 'user-2', 1, 'accepted'),
    ).rejects.toThrow(NotFoundError);
  });

  it('gets acceptance receipt by (organizationId, invitationId, userId)', async () => {
    const receipt = {
      organizationId: 'org-1',
      invitationId: 'inv-1',
      userId: 'user-2',
      coachId: 'coach-1',
      acceptedAt: '2026-12-13T00:00:00.000Z',
    };
    mockReceiptGo.mockResolvedValueOnce({ data: receipt });
    expect(await repo.getAcceptanceReceipt('org-1', 'inv-1', 'user-2')).toEqual(
      receipt,
    );
    expect(InvitationReceiptEntity.get).toHaveBeenCalledWith({
      organizationId: 'org-1',
      invitationId: 'inv-1',
      userId: 'user-2',
    });

    mockReceiptGo.mockResolvedValueOnce({ data: null });
    expect(await repo.getAcceptanceReceipt('org-1', 'inv-1', 'missing')).toBeNull();
  });

  it('executes atomic TransactWriteCommand creating coach, receipt, team members, and team access', async () => {
    trace("FR-020-AC-1");
    mockDocSend.mockResolvedValueOnce({});

    await repo.acceptAtomically({
      organizationId: 'org-1',
      invitationId: 'inv-1',
      userId: 'u-maya',
      expectedUseCount: 0,
      newUseCount: 1,
      newStatus: 'accepted',
      nowIso: '2026-12-13T03:00:00.000Z',
      coachAction: {
        mode: 'create',
        coachId: 'coach-new',
        organizationId: 'org-1',
        userId: 'u-maya',
        firstName: 'Maya',
        lastName: 'Chen',
        email: 'maya@example.com',
        roleType: 'head_coach',
      },
      teamMembers: [
        {
          mode: 'create',
          teamMemberId: 'tm-1',
          organizationId: 'org-1',
          teamId: 'team-a',
          memberId: 'coach-new',
          role: 'head_coach',
          joinedAt: '2026-12-13T03:00:00.000Z',
        },
        {
          mode: 'create',
          teamMemberId: 'tm-2',
          organizationId: 'org-1',
          teamId: 'team-b',
          memberId: 'coach-new',
          role: 'assistant_coach',
          joinedAt: '2026-12-13T03:00:00.000Z',
        },
      ],
      teamAccesses: [
        {
          organizationId: 'org-1',
          userId: 'u-maya',
          teamId: 'team-a',
          role: 'TeamAdmin',
          linkedCoachId: 'coach-new',
        },
        {
          organizationId: 'org-1',
          userId: 'u-maya',
          teamId: 'team-b',
          role: 'RideLeader',
          linkedCoachId: 'coach-new',
        },
      ],
    });

    // Execute the ElectroDB .where() callback to verify condition construction
    const whereCallback = mockWhere.mock.calls[0]?.[0] as (
      attr: Record<string, string>,
      op: {
        eq: (a: string, b: unknown) => string;
        gt: (a: string, b: unknown) => string;
        name: (a: string) => string;
      },
    ) => string;
    const expr = whereCallback(
      { status: 'status', useCount: 'useCount', maxUses: 'maxUses', expiresAt: 'expiresAt' },
      {
        eq: (a, b) => `${a}=${String(b)}`,
        gt: (a, b) => `${a}>${String(b)}`,
        name: (a) => `#${a}`,
      },
    );
    expect(expr).toContain('status=pending');
    expect(expr).toContain('useCount=0');
    expect(expr).toContain('#useCount < #maxUses');
    expect(expr).toContain('expiresAt>2026-12-13T03:00:00.000Z');

    expect(mockDocSend).toHaveBeenCalledTimes(1);
    const cmd = mockDocSend.mock.calls[0]?.[0];
    expect(cmd).toBeInstanceOf(TransactWriteCommand);
    // 1 invitation update + 1 receipt put + 1 coach create + 2 teamMember creates + 2 userTeamAccess puts = 7 items
    expect(cmd.input.TransactItems).toHaveLength(7);
    expect(CoachEntity.create).toHaveBeenCalledTimes(1);
    expect(TeamMemberEntity.create).toHaveBeenCalledTimes(2);
    expect(UserTeamAccessEntity.put).toHaveBeenCalledTimes(2);
  });

  it('supports coach link and existing coach modes plus teamMember update in atomic transaction', async () => {
    mockDocSend.mockResolvedValue({});

    // Mode: link coach + update teamMember
    await repo.acceptAtomically({
      organizationId: 'org-1',
      invitationId: 'inv-2',
      userId: 'u-alex',
      expectedUseCount: 0,
      newUseCount: 1,
      newStatus: 'accepted',
      nowIso: '2026-12-13T03:00:00.000Z',
      coachAction: {
        mode: 'link',
        coachId: 'coach-existing',
        organizationId: 'org-1',
        userId: 'u-alex',
      },
      teamMembers: [
        {
          mode: 'update',
          teamMemberId: 'tm-existing',
          organizationId: 'org-1',
          teamId: 'team-b',
          memberId: 'coach-existing',
          role: 'manager',
          joinedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      teamAccesses: [
        {
          organizationId: 'org-1',
          userId: 'u-alex',
          teamId: 'team-b',
          role: 'TeamManager',
          linkedCoachId: 'coach-existing',
        },
      ],
    });

    expect(CoachEntity.patch).toHaveBeenCalledWith({
      organizationId: 'org-1',
      coachId: 'coach-existing',
    });
    // Exercise coach link where callback
    const linkWhereCb = mockCoachPatchWhere.mock.calls[0]?.[0] as (
      attr: Record<string, string>,
      op: { notExists: (a: string) => string },
    ) => string;
    expect(linkWhereCb({ userId: 'userId' }, { notExists: (a) => `attribute_not_exists(${a})` })).toBe(
      'attribute_not_exists(userId)',
    );
    expect(TeamMemberEntity.patch).toHaveBeenCalledWith({
      organizationId: 'org-1',
      teamMemberId: 'tm-existing',
    });

    // Mode: existing coach (already linked by userId -> no coach write item)
    vi.clearAllMocks();
    mockDocSend.mockResolvedValueOnce({});
    await repo.acceptAtomically({
      organizationId: 'org-1',
      invitationId: 'inv-3',
      userId: 'u-alex',
      expectedUseCount: 0,
      newUseCount: 1,
      newStatus: 'accepted',
      nowIso: '2026-12-13T03:00:00.000Z',
      coachAction: { mode: 'existing', coachId: 'coach-existing' },
      teamMembers: [],
      teamAccesses: [],
    });

    expect(CoachEntity.create).not.toHaveBeenCalled();
    expect(CoachEntity.patch).not.toHaveBeenCalled();
    const cmd = mockDocSend.mock.calls[0]?.[0];
    expect(cmd.input.TransactItems).toHaveLength(2); // invitation update + receipt put
  });

  it('maps DynamoDB TransactionCanceledException to ValidationError and rethrows unexpected errors', async () => {
    trace("FR-020-AC-6");
    const canceled = new Error('Transaction cancelled');
    canceled.name = 'TransactionCanceledException';
    mockDocSend.mockRejectedValueOnce(canceled);

    await expect(
      repo.acceptAtomically({
        organizationId: 'org-1',
        invitationId: 'inv-1',
        userId: 'u-2',
        expectedUseCount: 0,
        newUseCount: 1,
        newStatus: 'accepted',
        nowIso: '2026-12-13T03:00:00.000Z',
        coachAction: { mode: 'existing', coachId: 'c-1' },
        teamMembers: [],
        teamAccesses: [],
      }),
    ).rejects.toThrow(ValidationError);

    mockDocSend.mockRejectedValueOnce(new Error('Network timeout'));
    await expect(
      repo.acceptAtomically({
        organizationId: 'org-1',
        invitationId: 'inv-1',
        userId: 'u-2',
        expectedUseCount: 0,
        newUseCount: 1,
        newStatus: 'accepted',
        nowIso: '2026-12-13T03:00:00.000Z',
        coachAction: { mode: 'existing', coachId: 'c-1' },
        teamMembers: [],
        teamAccesses: [],
      }),
    ).rejects.toThrow('Network timeout');
  });

  it('revokes invitation and throws NotFoundError if missing', async () => {
    mockGo.mockResolvedValueOnce({
      data: { ...mockLegacyInvitation, status: 'revoked' },
    });
    const res = await repo.revoke('org-1', 'inv-1');
    expect(res.status).toBe('revoked');

    mockGo.mockResolvedValueOnce({ data: null });
    await expect(repo.revoke('org-1', 'missing')).rejects.toThrow(NotFoundError);
  });

  it('creates family invitations with familyRole and linkedAthleteIds and executes atomic Parent/Athlete transactions (FR-026-AC-3)', async () => {
    trace("FR-026-AC-3");
    const familyRecord = {
      ...mockLegacyInvitation,
      role: 'Parent' as const,
      familyRole: 'Parent' as const,
      linkedAthleteIds: ['ath-1', 'ath-2'],
      email: 'parent@example.com',
    };
    mockGo.mockResolvedValueOnce({ data: familyRecord });

    const created = await repo.create({
      invitationId: 'inv-fam-1',
      organizationId: 'org-1',
      organizationName: 'Lehi MTB',
      teamId: 'team-1',
      teamName: 'Lehi Pioneers',
      familyRole: 'Parent',
      linkedAthleteIds: ['ath-1', 'ath-2'],
      email: 'Parent@Example.com',
      code: 'fam1-2345',
      role: 'Parent',
      status: 'pending',
      maxUses: 1,
      useCount: 0,
      invitedByUserId: 'tm-1',
      expiresAt: '2027-01-01T00:00:00.000Z',
    });

    expect(InvitationEntity.create).toHaveBeenCalledWith(
      expect.objectContaining({
        familyRole: 'Parent',
        linkedAthleteIds: ['ath-1', 'ath-2'],
        email: 'parent@example.com',
        role: 'Parent',
      }),
    );
    expect(created.familyRole).toBe('Parent');
    expect(created.linkedAthleteIds).toEqual(['ath-1', 'ath-2']);

    // Parent atomic acceptance: invitation + receipt + UserTeamAccess + 2 GuardianLinks = 5 items (0 Coach, 0 TeamMember)
    vi.clearAllMocks();
    mockDocSend.mockResolvedValueOnce({});
    await repo.acceptFamilyAtomically({
      organizationId: 'org-1',
      invitationId: 'inv-fam-1',
      userId: 'u-parent',
      expectedUseCount: 0,
      newUseCount: 1,
      newStatus: 'accepted',
      nowIso: '2026-12-14T00:00:00.000Z',
      teamAccess: {
        organizationId: 'org-1',
        userId: 'u-parent',
        teamId: 'team-1',
        role: 'Parent',
      },
      guardianLinks: [
        {
          organizationId: 'org-1',
          parentUserId: 'u-parent',
          athleteId: 'ath-1',
          relationship: 'parent',
        },
        {
          organizationId: 'org-1',
          parentUserId: 'u-parent',
          athleteId: 'ath-2',
          relationship: 'parent',
        },
      ],
    });

    const whereCallback = mockWhere.mock.calls[0]?.[0] as (
      attr: Record<string, string>,
      op: {
        eq: (a: string, b: unknown) => string;
        gt: (a: string, b: unknown) => string;
        name: (a: string) => string;
      },
    ) => string;
    const invCondition = whereCallback(
      { status: 'status', useCount: 'useCount', maxUses: 'maxUses', expiresAt: 'expiresAt' },
      {
        eq: (a, b) => `${a}=${String(b)}`,
        gt: (a, b) => `${a}>${String(b)}`,
        name: (a) => `#${a}`,
      },
    );
    expect(invCondition).toContain('status=pending');
    expect(invCondition).toContain('useCount=0');

    const parentCmd = mockDocSend.mock.calls[0]?.[0];
    expect(parentCmd).toBeInstanceOf(TransactWriteCommand);
    expect(parentCmd.input.TransactItems).toHaveLength(5);
    expect(CoachEntity.create).not.toHaveBeenCalled();
    expect(CoachEntity.patch).not.toHaveBeenCalled();
    expect(TeamMemberEntity.create).not.toHaveBeenCalled();
    expect(GuardianLinkEntity.put).toHaveBeenCalledTimes(2);
    expect(AthleteEntity.patch).not.toHaveBeenCalled();
    expect(UserTeamAccessEntity.put).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'u-parent',
        teamId: 'team-1',
        role: 'Parent',
        status: 'active',
      }),
    );

    // 13+ Athlete atomic acceptance: invitation + receipt + UserTeamAccess + Athlete patch = 4 items
    vi.clearAllMocks();
    mockDocSend.mockResolvedValueOnce({});
    await repo.acceptFamilyAtomically({
      organizationId: 'org-1',
      invitationId: 'inv-ath-1',
      userId: 'u-teen',
      expectedUseCount: 0,
      newUseCount: 1,
      newStatus: 'accepted',
      nowIso: '2026-12-14T00:00:00.000Z',
      teamAccess: {
        organizationId: 'org-1',
        userId: 'u-teen',
        teamId: 'team-1',
        role: 'Athlete',
        linkedCoachId: 'preserved-coach-id',
      },
      athleteLink: {
        organizationId: 'org-1',
        athleteId: 'ath-13plus',
        userId: 'u-teen',
      },
    });

    const athleteCmd = mockDocSend.mock.calls[0]?.[0];
    expect(athleteCmd.input.TransactItems).toHaveLength(4);
    expect(GuardianLinkEntity.put).not.toHaveBeenCalled();
    expect(AthleteEntity.patch).toHaveBeenCalledWith({
      organizationId: 'org-1',
      athleteId: 'ath-13plus',
    });
    expect(mockAthletePatchSet).toHaveBeenCalledWith({ userId: 'u-teen' });
    const athleteWhereCb = mockAthletePatchWhere.mock.calls[0]?.[0] as (
      attr: Record<string, string>,
      op: {
        notExists: (a: string) => string;
        eq: (a: string, b: unknown) => string;
      },
    ) => string;
    expect(
      athleteWhereCb(
        { userId: 'userId' },
        {
          notExists: (a) => `attribute_not_exists(${a})`,
          eq: (a, b) => `${a}=${String(b)}`,
        },
      ),
    ).toBe('(attribute_not_exists(userId) OR userId=u-teen)');
    expect(UserTeamAccessEntity.put).toHaveBeenCalledWith(
      expect.objectContaining({
        linkedCoachId: 'preserved-coach-id',
      }),
    );

    // TransactionCanceledException -> ValidationError; unexpected error -> rethrown
    const canceled = new Error('Transaction cancelled');
    canceled.name = 'TransactionCanceledException';
    mockDocSend.mockRejectedValueOnce(canceled);
    await expect(
      repo.acceptFamilyAtomically({
        organizationId: 'org-1',
        invitationId: 'inv-ath-1',
        userId: 'u-teen',
        expectedUseCount: 0,
        newUseCount: 1,
        newStatus: 'accepted',
        nowIso: '2026-12-14T00:00:00.000Z',
        teamAccess: {
          organizationId: 'org-1',
          userId: 'u-teen',
          teamId: 'team-1',
          role: 'Athlete',
        },
      }),
    ).rejects.toThrow(ValidationError);

    mockDocSend.mockRejectedValueOnce(new Error('DynamoDB unavailable'));
    await expect(
      repo.acceptFamilyAtomically({
        organizationId: 'org-1',
        invitationId: 'inv-ath-1',
        userId: 'u-teen',
        expectedUseCount: 0,
        newUseCount: 1,
        newStatus: 'accepted',
        nowIso: '2026-12-14T00:00:00.000Z',
        teamAccess: {
          organizationId: 'org-1',
          userId: 'u-teen',
          teamId: 'team-1',
          role: 'Athlete',
        },
      }),
    ).rejects.toThrow('DynamoDB unavailable');
  });
});

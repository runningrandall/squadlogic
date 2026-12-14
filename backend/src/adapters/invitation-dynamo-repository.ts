import {
  TransactWriteCommand,
  type DynamoDBDocumentClient,
  type TransactWriteCommandInput,
} from '@aws-sdk/lib-dynamodb';
import {
  normalizeInvitation,
  type Invitation,
  type InvitationReceipt,
  type InvitationStatus,
} from '../domain/invitation.js';
import { AthleteEntity } from '../entities/athlete.js';
import { CoachEntity } from '../entities/coach.js';
import { GuardianLinkEntity } from '../entities/guardian-link.js';
import { InvitationEntity } from '../entities/invitation.js';
import { InvitationReceiptEntity } from '../entities/invitation-receipt.js';
import { TeamMemberEntity } from '../entities/team-member.js';
import { UserTeamAccessEntity } from '../entities/user-team-access.js';
import { tableConfig } from '../lib/dynamodb.js';
import { NotFoundError, ValidationError } from '../lib/errors.js';
import type {
  AtomicFamilyInvitationAcceptanceParams,
  AtomicInvitationAcceptanceParams,
  CreateInvitationRecord,
  InvitationRepository,
} from '../ports/invitation-repository.js';

type TransactItem = NonNullable<TransactWriteCommandInput['TransactItems']>[number];

export class InvitationDynamoRepository implements InvitationRepository {
  private readonly docClient: Pick<DynamoDBDocumentClient, 'send'>;

  constructor(docClient?: Pick<DynamoDBDocumentClient, 'send'>) {
    this.docClient = docClient ?? tableConfig.client;
  }

  async create(record: CreateInvitationRecord): Promise<Invitation> {
    const result = await InvitationEntity.create({
      invitationId: record.invitationId,
      organizationId: record.organizationId,
      organizationName: record.organizationName,
      ...(record.teamId ? { teamId: record.teamId } : {}),
      ...(record.teamName ? { teamName: record.teamName } : {}),
      ...(record.orgRole ? { orgRole: record.orgRole } : {}),
      ...(record.teamAssignments && record.teamAssignments.length > 0
        ? { teamAssignments: record.teamAssignments }
        : {}),
      ...(record.familyRole ? { familyRole: record.familyRole } : {}),
      ...(record.linkedAthleteIds && record.linkedAthleteIds.length > 0
        ? { linkedAthleteIds: record.linkedAthleteIds }
        : {}),
      ...(record.email ? { email: record.email.toLowerCase() } : {}),
      code: record.code.toUpperCase(),
      role: record.role,
      status: record.status,
      maxUses: record.maxUses,
      useCount: record.useCount,
      invitedByUserId: record.invitedByUserId,
      expiresAt: record.expiresAt,
    }).go();

    return normalizeInvitation(result.data as unknown as Invitation);
  }

  async getById(
    organizationId: string,
    invitationId: string,
  ): Promise<Invitation | null> {
    const result = await InvitationEntity.get({
      organizationId,
      invitationId,
    }).go();

    if (!result.data) {
      return null;
    }

    return normalizeInvitation(result.data as unknown as Invitation);
  }

  async getByCode(code: string): Promise<Invitation | null> {
    const result = await InvitationEntity.query
      .byCode({ code: code.toUpperCase() })
      .go();

    if (result.data.length === 0) {
      return null;
    }

    return normalizeInvitation(result.data[0] as unknown as Invitation);
  }

  async listByEmail(email: string): Promise<Invitation[]> {
    const normalized = email.trim().toLowerCase();
    if (!normalized) return [];

    const result = await InvitationEntity.query
      .byEmail({ email: normalized })
      .go();

    return (result.data as unknown as Invitation[]).map(normalizeInvitation);
  }

  async listByOrganization(organizationId: string): Promise<Invitation[]> {
    const result = await InvitationEntity.query
      .primary({ organizationId })
      .go();

    return (result.data as unknown as Invitation[]).map(normalizeInvitation);
  }

  async recordAcceptance(
    organizationId: string,
    invitationId: string,
    acceptedByUserId: string,
    newUseCount: number,
    newStatus: InvitationStatus,
  ): Promise<Invitation> {
    const result = await InvitationEntity.patch({
      organizationId,
      invitationId,
    })
      .set({
        useCount: newUseCount,
        status: newStatus,
        acceptedByUserId,
        acceptedAt: new Date().toISOString(),
      })
      .go({ response: 'all_new' });

    if (!result.data) {
      throw new NotFoundError(`Invitation ${invitationId} not found`);
    }

    return normalizeInvitation(result.data as unknown as Invitation);
  }

  async getAcceptanceReceipt(
    organizationId: string,
    invitationId: string,
    userId: string,
  ): Promise<InvitationReceipt | null> {
    const result = await InvitationReceiptEntity.get({
      organizationId,
      invitationId,
      userId,
    }).go();

    return (result.data as unknown as InvitationReceipt) ?? null;
  }

  async acceptAtomically(
    params: AtomicInvitationAcceptanceParams,
  ): Promise<void> {
    const transactItems: TransactItem[] = [];

    // 1. Conditional invitation claim: status = 'pending' AND useCount = :prev AND useCount < maxUses AND expiresAt > :now
    const invitationUpdateParams = InvitationEntity.patch({
      organizationId: params.organizationId,
      invitationId: params.invitationId,
    })
      .set({
        useCount: params.newUseCount,
        status: params.newStatus,
        acceptedByUserId: params.userId,
        acceptedAt: params.nowIso,
      })
      .where(
        (attr, op) =>
          `${op.eq(attr.status, 'pending')} AND ${op.eq(attr.useCount, params.expectedUseCount)} AND ${op.name(attr.useCount)} < ${op.name(attr.maxUses)} AND ${op.gt(attr.expiresAt, params.nowIso)}`,
      )
      .params();

    transactItems.push({
      Update: invitationUpdateParams as TransactItem['Update'],
    });

    // 2. Per-user acceptance receipt (invitationId, userId) with attribute_not_exists guard
    const receiptCreateParams = InvitationReceiptEntity.create({
      organizationId: params.organizationId,
      invitationId: params.invitationId,
      userId: params.userId,
      coachId: params.coachAction.coachId,
      acceptedAt: params.nowIso,
    }).params();

    transactItems.push({
      Put: receiptCreateParams as TransactItem['Put'],
    });

    // 3. Coach create or link (no-op if coach is already linked by userId)
    if (params.coachAction.mode === 'create') {
      const coachCreateParams = CoachEntity.create({
        coachId: params.coachAction.coachId,
        organizationId: params.coachAction.organizationId,
        firstName: params.coachAction.firstName,
        lastName: params.coachAction.lastName,
        email: params.coachAction.email,
        phone: '',
        roleType: params.coachAction.roleType,
        userId: params.coachAction.userId,
        status: 'active',
        certifications: [],
        specialties: [],
      }).params();
      transactItems.push({
        Put: coachCreateParams as TransactItem['Put'],
      });
    } else if (params.coachAction.mode === 'link') {
      const coachLinkParams = CoachEntity.patch({
        organizationId: params.coachAction.organizationId,
        coachId: params.coachAction.coachId,
      })
        .set({ userId: params.coachAction.userId })
        .where((attr, op) => op.notExists(attr.userId))
        .params();
      transactItems.push({
        Update: coachLinkParams as TransactItem['Update'],
      });
    }

    // 4. TeamMember upserts for each invited team
    for (const tm of params.teamMembers) {
      if (tm.mode === 'create') {
        const tmCreateParams = TeamMemberEntity.create({
          teamMemberId: tm.teamMemberId,
          organizationId: tm.organizationId,
          teamId: tm.teamId,
          memberId: tm.memberId,
          memberType: 'coach',
          role: tm.role,
          status: 'active',
          joinedAt: tm.joinedAt,
        }).params();
        transactItems.push({
          Put: tmCreateParams as TransactItem['Put'],
        });
      } else {
        const tmUpdateParams = TeamMemberEntity.patch({
          organizationId: tm.organizationId,
          teamMemberId: tm.teamMemberId,
        })
          .set({
            role: tm.role,
            status: 'active',
          })
          .params();
        transactItems.push({
          Update: tmUpdateParams as TransactItem['Update'],
        });
      }
    }

    // 5. UserTeamAccess upserts for each invited team (preserving higher role computed by service)
    for (const uta of params.teamAccesses) {
      const utaPutParams = UserTeamAccessEntity.put({
        organizationId: uta.organizationId,
        userId: uta.userId,
        teamId: uta.teamId,
        role: uta.role,
        status: 'active',
        linkedCoachId: uta.linkedCoachId,
      }).params();
      transactItems.push({
        Put: utaPutParams as TransactItem['Put'],
      });
    }

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: transactItems,
        }),
      );
    } catch (error) {
      if (
        error instanceof Error &&
        error.name === 'TransactionCanceledException'
      ) {
        throw new ValidationError(
          'This invitation is no longer available or has already been claimed',
        );
      }
      throw error;
    }
  }

  async acceptFamilyAtomically(
    params: AtomicFamilyInvitationAcceptanceParams,
  ): Promise<void> {
    const transactItems: TransactItem[] = [];

    // 1. Conditional invitation claim: status = 'pending' AND useCount = :prev AND useCount < maxUses AND expiresAt > :now
    const invitationUpdateParams = InvitationEntity.patch({
      organizationId: params.organizationId,
      invitationId: params.invitationId,
    })
      .set({
        useCount: params.newUseCount,
        status: params.newStatus,
        acceptedByUserId: params.userId,
        acceptedAt: params.nowIso,
      })
      .where(
        (attr, op) =>
          `${op.eq(attr.status, 'pending')} AND ${op.eq(attr.useCount, params.expectedUseCount)} AND ${op.name(attr.useCount)} < ${op.name(attr.maxUses)} AND ${op.gt(attr.expiresAt, params.nowIso)}`,
      )
      .params();

    transactItems.push({
      Update: invitationUpdateParams as TransactItem['Update'],
    });

    // 2. Per-user acceptance receipt (invitationId, userId) with attribute_not_exists guard (no coachId)
    const receiptCreateParams = InvitationReceiptEntity.create({
      organizationId: params.organizationId,
      invitationId: params.invitationId,
      userId: params.userId,
      acceptedAt: params.nowIso,
    }).params();

    transactItems.push({
      Put: receiptCreateParams as TransactItem['Put'],
    });

    // 3. Upsert UserTeamAccess (Parent/Athlete or preserved higher staff role) — NEVER creating Coach or TeamMember
    const utaPutParams = UserTeamAccessEntity.put({
      organizationId: params.teamAccess.organizationId,
      userId: params.teamAccess.userId,
      teamId: params.teamAccess.teamId,
      role: params.teamAccess.role,
      status: 'active',
      ...(params.teamAccess.linkedCoachId
        ? { linkedCoachId: params.teamAccess.linkedCoachId }
        : {}),
    }).params();

    transactItems.push({
      Put: utaPutParams as TransactItem['Put'],
    });

    // 4. Parent: upsert GuardianLink rows for every linked athlete
    for (const link of params.guardianLinks ?? []) {
      const guardianLinkPutParams = GuardianLinkEntity.put({
        organizationId: link.organizationId,
        parentUserId: link.parentUserId,
        athleteId: link.athleteId,
        relationship: link.relationship,
        status: 'active',
      }).params();
      transactItems.push({
        Put: guardianLinkPutParams as TransactItem['Put'],
      });
    }

    // 5. 13+ Athlete: link AthleteEntity.userId with hijack-prevention condition
    if (params.athleteLink) {
      const targetUserId = params.athleteLink.userId;
      const athleteLinkParams = AthleteEntity.patch({
        organizationId: params.athleteLink.organizationId,
        athleteId: params.athleteLink.athleteId,
      })
        .set({ userId: targetUserId })
        .where(
          (attr, op) =>
            `(${op.notExists(attr.userId)} OR ${op.eq(attr.userId, targetUserId)})`,
        )
        .params();
      transactItems.push({
        Update: athleteLinkParams as TransactItem['Update'],
      });
    }

    try {
      await this.docClient.send(
        new TransactWriteCommand({
          TransactItems: transactItems,
        }),
      );
    } catch (error) {
      if (
        error instanceof Error &&
        error.name === 'TransactionCanceledException'
      ) {
        throw new ValidationError(
          'This invitation is no longer available or has already been claimed',
        );
      }
      throw error;
    }
  }

  async revoke(
    organizationId: string,
    invitationId: string,
  ): Promise<Invitation> {
    const result = await InvitationEntity.patch({
      organizationId,
      invitationId,
    })
      .set({ status: 'revoked' })
      .go({ response: 'all_new' });

    if (!result.data) {
      throw new NotFoundError(`Invitation ${invitationId} not found`);
    }

    return normalizeInvitation(result.data as unknown as Invitation);
  }
}

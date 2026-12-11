import type { Invitation, InvitationStatus } from '../domain/invitation.js';
import { InvitationEntity } from '../entities/invitation.js';
import { NotFoundError } from '../lib/errors.js';
import type {
  CreateInvitationRecord,
  InvitationRepository,
} from '../ports/invitation-repository.js';

export class InvitationDynamoRepository implements InvitationRepository {
  async create(record: CreateInvitationRecord): Promise<Invitation> {
    const result = await InvitationEntity.create({
      invitationId: record.invitationId,
      organizationId: record.organizationId,
      organizationName: record.organizationName,
      ...(record.teamId ? { teamId: record.teamId } : {}),
      ...(record.teamName ? { teamName: record.teamName } : {}),
      ...(record.email ? { email: record.email.toLowerCase() } : {}),
      code: record.code.toUpperCase(),
      role: record.role,
      status: record.status,
      maxUses: record.maxUses,
      useCount: record.useCount,
      invitedByUserId: record.invitedByUserId,
      expiresAt: record.expiresAt,
    }).go();

    return result.data as unknown as Invitation;
  }

  async getById(
    organizationId: string,
    invitationId: string,
  ): Promise<Invitation | null> {
    const result = await InvitationEntity.get({
      organizationId,
      invitationId,
    }).go();

    return (result.data as unknown as Invitation) ?? null;
  }

  async getByCode(code: string): Promise<Invitation | null> {
    const result = await InvitationEntity.query
      .byCode({ code: code.toUpperCase() })
      .go();

    if (result.data.length === 0) {
      return null;
    }

    return result.data[0] as unknown as Invitation;
  }

  async listByEmail(email: string): Promise<Invitation[]> {
    const normalized = email.trim().toLowerCase();
    if (!normalized) return [];

    const result = await InvitationEntity.query
      .byEmail({ email: normalized })
      .go();

    return result.data as unknown as Invitation[];
  }

  async listByOrganization(organizationId: string): Promise<Invitation[]> {
    const result = await InvitationEntity.query
      .primary({ organizationId })
      .go();

    return result.data as unknown as Invitation[];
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

    return result.data as unknown as Invitation;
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

    return result.data as unknown as Invitation;
  }
}

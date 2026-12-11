import type { Invitation, InvitationStatus } from '../domain/invitation.js';

export interface CreateInvitationRecord {
  invitationId: string;
  organizationId: string;
  organizationName: string;
  teamId?: string;
  teamName?: string;
  email?: string;
  code: string;
  role: Invitation['role'];
  status: InvitationStatus;
  maxUses: number;
  useCount: number;
  invitedByUserId: string;
  expiresAt: string;
}

export interface InvitationRepository {
  create(record: CreateInvitationRecord): Promise<Invitation>;
  getById(organizationId: string, invitationId: string): Promise<Invitation | null>;
  getByCode(code: string): Promise<Invitation | null>;
  listByEmail(email: string): Promise<Invitation[]>;
  listByOrganization(organizationId: string): Promise<Invitation[]>;
  recordAcceptance(
    organizationId: string,
    invitationId: string,
    acceptedByUserId: string,
    newUseCount: number,
    newStatus: InvitationStatus,
  ): Promise<Invitation>;
  revoke(organizationId: string, invitationId: string): Promise<Invitation>;
}

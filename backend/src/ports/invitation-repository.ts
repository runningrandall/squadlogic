import type { StaffTeamRole } from '../domain/auth.js';
import type { CoachRoleType } from '../domain/coach.js';
import type {
  InvitableOrgRole,
  Invitation,
  InvitationReceipt,
  InvitationStatus,
  InvitationTeamAssignment,
} from '../domain/invitation.js';

export interface CreateInvitationRecord {
  invitationId: string;
  organizationId: string;
  organizationName: string;
  teamId?: string;
  teamName?: string;
  orgRole?: InvitableOrgRole;
  teamAssignments?: InvitationTeamAssignment[];
  email?: string;
  code: string;
  role: Invitation['role'];
  status: InvitationStatus;
  maxUses: number;
  useCount: number;
  invitedByUserId: string;
  expiresAt: string;
}

export interface AtomicCoachCreateAction {
  mode: 'create';
  coachId: string;
  organizationId: string;
  userId: string;
  firstName: string;
  lastName: string;
  email: string;
  roleType: CoachRoleType;
}

export interface AtomicCoachLinkAction {
  mode: 'link';
  coachId: string;
  organizationId: string;
  userId: string;
}

export interface AtomicCoachExistingAction {
  mode: 'existing';
  coachId: string;
}

export type AtomicCoachAction =
  | AtomicCoachCreateAction
  | AtomicCoachLinkAction
  | AtomicCoachExistingAction;

export interface AtomicTeamMemberUpsert {
  mode: 'create' | 'update';
  teamMemberId: string;
  organizationId: string;
  teamId: string;
  memberId: string;
  role: 'head_coach' | 'assistant_coach' | 'manager';
  joinedAt: string;
}

export interface AtomicUserTeamAccessUpsert {
  organizationId: string;
  userId: string;
  teamId: string;
  role: StaffTeamRole;
  linkedCoachId: string;
}

export interface AtomicInvitationAcceptanceParams {
  organizationId: string;
  invitationId: string;
  userId: string;
  expectedUseCount: number;
  newUseCount: number;
  newStatus: InvitationStatus;
  nowIso: string;
  coachAction: AtomicCoachAction;
  teamMembers: AtomicTeamMemberUpsert[];
  teamAccesses: AtomicUserTeamAccessUpsert[];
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
  getAcceptanceReceipt?(
    organizationId: string,
    invitationId: string,
    userId: string,
  ): Promise<InvitationReceipt | null>;
  acceptAtomically?(params: AtomicInvitationAcceptanceParams): Promise<void>;
  revoke(organizationId: string, invitationId: string): Promise<Invitation>;
}

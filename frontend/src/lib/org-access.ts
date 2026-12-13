import type {
  InvitableOrgRole,
  InvitationItem,
  StaffTeamRole,
} from '@/components/team-invitations-panel';

export type ManageableOrgRole = InvitableOrgRole;

export interface OrgAccessMember {
  userId: string;
  username: string;
  email: string;
  enabled: boolean;
  orgRole: ManageableOrgRole | null;
  coachId?: string;
  coachName?: string;
  teamRoles: Record<string, StaffTeamRole>;
}

export interface ResendInvitationResponse {
  invitationId: string;
  email: string;
  emailSent: boolean;
  messageId?: string;
  emailError?: string;
}

export interface CoachMatchTarget {
  coachId: string;
  userId?: string | null;
  email?: string | null;
}

export function matchCoachToOrgMember(
  coach: CoachMatchTarget,
  orgMembers: OrgAccessMember[],
): OrgAccessMember | undefined {
  const coachEmail = coach.email?.trim().toLowerCase();
  return orgMembers.find(
    (member) =>
      (Boolean(coach.userId) && member.userId === coach.userId) ||
      member.coachId === coach.coachId ||
      (Boolean(coachEmail) &&
        Boolean(member.email) &&
        member.email.trim().toLowerCase() === coachEmail),
  );
}

export function matchCoachToPendingInvite(
  email: string | null | undefined,
  invitations: InvitationItem[],
): InvitationItem | undefined {
  const normalizedEmail = email?.trim().toLowerCase();
  if (!normalizedEmail) return undefined;
  return invitations.find(
    (inv) =>
      inv.status === 'pending' &&
      Boolean(inv.email) &&
      inv.email!.trim().toLowerCase() === normalizedEmail,
  );
}

export function buildInviteLinkUrl(code: string): string {
  if (typeof window === 'undefined') {
    return `/login?invite=${encodeURIComponent(code)}`;
  }
  return `${window.location.origin}/login?invite=${encodeURIComponent(code)}`;
}

import { z } from 'zod';
import {
  FAMILY_TEAM_ROLES,
  getHighestRole,
  isStaffTeamRole,
  STAFF_TEAM_ROLES,
  type FamilyTeamRole,
  type StaffTeamRole,
} from './auth.js';
import type { CoachRoleType } from './coach.js';

export const INVITABLE_ORG_ROLES = [
  'OrgAdmin',
  'OrgManager',
  'OrgUser',
] as const;

export const InvitableOrgRoleSchema = z.enum(INVITABLE_ORG_ROLES);
export type InvitableOrgRole = z.infer<typeof InvitableOrgRoleSchema>;

export const StaffTeamRoleSchema = z.enum(STAFF_TEAM_ROLES);

export const INVITABLE_STAFF_ROLES = [
  ...INVITABLE_ORG_ROLES,
  ...STAFF_TEAM_ROLES,
] as const;

export const StaffInvitableRoleSchema = z.enum(INVITABLE_STAFF_ROLES);
export type StaffInvitableRole = z.infer<typeof StaffInvitableRoleSchema>;

export const FamilyRoleSchema = z.enum(FAMILY_TEAM_ROLES);

/**
 * Full persisted role union including family roles ('Parent' and 'Athlete') so
 * family invitations and legacy 'Athlete' records deserialize cleanly (FR-019-CON-2, FR-026).
 * Staff creation schemas strictly reject 'Parent' and 'Athlete' via StaffInvitableRoleSchema.
 */
export const INVITABLE_ROLES = [
  ...INVITABLE_STAFF_ROLES,
  'Parent',
  'Athlete',
] as const;

export const InvitableRoleSchema = z.enum(INVITABLE_ROLES);
export type InvitableRole = z.infer<typeof InvitableRoleSchema>;

export const MAX_INVITATION_TEAM_ASSIGNMENTS = 25;
export const MAX_FAMILY_LINKED_ATHLETES = 10;

const INVITABLE_ORG_ROLE_SET: ReadonlySet<string> = new Set(INVITABLE_ORG_ROLES);

export function isInvitableOrgRole(
  role: string | undefined,
): role is InvitableOrgRole {
  return role !== undefined && INVITABLE_ORG_ROLE_SET.has(role);
}

export const InvitationStatusSchema = z.enum([
  'pending',
  'accepted',
  'revoked',
  'expired',
]);
export type InvitationStatus = z.infer<typeof InvitationStatusSchema>;

export const InvitationTeamAssignmentInputSchema = z.object({
  teamId: z.string().trim().min(1, 'teamId is required'),
  role: StaffTeamRoleSchema,
});

export type InvitationTeamAssignmentInput = z.infer<
  typeof InvitationTeamAssignmentInputSchema
>;

export interface InvitationTeamAssignment {
  teamId: string;
  teamName: string;
  role: StaffTeamRole;
}

export const CreateInvitationSchema = z
  .object({
    email: z
      .string()
      .trim()
      .email('Invalid email address')
      .transform((v) => v.toLowerCase())
      .optional(),
    orgRole: InvitableOrgRoleSchema.optional(),
    teamAssignments: z
      .array(InvitationTeamAssignmentInputSchema)
      .min(1, 'teamAssignments must contain at least 1 assignment')
      .max(
        MAX_INVITATION_TEAM_ASSIGNMENTS,
        `A single invitation may contain at most ${MAX_INVITATION_TEAM_ASSIGNMENTS} teamAssignments`,
      )
      .optional(),
    teamId: z.string().trim().min(1).optional(),
    role: StaffInvitableRoleSchema.optional(),
    maxUses: z.number().int().min(1).max(100).default(1),
    expiresInDays: z.number().int().min(1).max(90).default(14),
  })
  .superRefine((data, ctx) => {
    const hasLegacyFields = data.teamId !== undefined || data.role !== undefined;
    const hasNewFields =
      data.teamAssignments !== undefined || data.orgRole !== undefined;

    if (hasLegacyFields && hasNewFields) {
      ctx.addIssue({
        code: 'custom',
        message:
          'Cannot mix legacy teamId/role fields with teamAssignments or orgRole',
        path: ['teamAssignments'],
      });
      return;
    }

    if (!hasNewFields && !hasLegacyFields) {
      ctx.addIssue({
        code: 'custom',
        message:
          'Must supply orgRole, at least one teamAssignment, or legacy role',
        path: ['teamAssignments'],
      });
      return;
    }

    if (hasLegacyFields) {
      if (!data.role) {
        ctx.addIssue({
          code: 'custom',
          message: 'Legacy teamId requires a staff role',
          path: ['role'],
        });
        return;
      }
      if (data.teamId && !isStaffTeamRole(data.role)) {
        ctx.addIssue({
          code: 'custom',
          message:
            'Organization-wide role cannot be paired with legacy teamId; use orgRole and teamAssignments',
          path: ['role'],
        });
        return;
      }
      if (!data.teamId && isStaffTeamRole(data.role)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Legacy team-scoped role requires teamId',
          path: ['teamId'],
        });
        return;
      }
    }

    if (data.teamAssignments) {
      const seen = new Set<string>();
      for (let i = 0; i < data.teamAssignments.length; i++) {
        const id = data.teamAssignments[i]!.teamId;
        if (seen.has(id)) {
          ctx.addIssue({
            code: 'custom',
            message: `Duplicate teamId "${id}" in teamAssignments`,
            path: ['teamAssignments', i, 'teamId'],
          });
        }
        seen.add(id);
      }
    }
  });

export type CreateInvitationDto = z.infer<typeof CreateInvitationSchema>;

export const CreateFamilyInvitationSchema = z
  .object({
    email: z
      .string()
      .trim()
      .email('Invalid email address')
      .transform((v) => v.toLowerCase()),
    familyRole: FamilyRoleSchema,
    athleteIds: z
      .array(z.string().trim().min(1, 'athleteId is required'))
      .min(1, 'At least one athleteId is required')
      .max(
        MAX_FAMILY_LINKED_ATHLETES,
        `A single family invitation may link at most ${MAX_FAMILY_LINKED_ATHLETES} athletes`,
      ),
    expiresInDays: z.number().int().min(1).max(90).default(14),
  })
  .superRefine((data, ctx) => {
    if (data.familyRole === 'Athlete' && data.athleteIds.length !== 1) {
      ctx.addIssue({
        code: 'custom',
        message: 'Athlete invitations must link exactly one athlete',
        path: ['athleteIds'],
      });
    }

    const seen = new Set<string>();
    for (let i = 0; i < data.athleteIds.length; i++) {
      const id = data.athleteIds[i]!;
      if (seen.has(id)) {
        ctx.addIssue({
          code: 'custom',
          message: `Duplicate athleteId "${id}" in athleteIds`,
          path: ['athleteIds', i],
        });
      }
      seen.add(id);
    }
  });

export type CreateFamilyInvitationDto = z.infer<
  typeof CreateFamilyInvitationSchema
>;

export const CreateOnboardingOrgSchema = z.object({
  organizationName: z
    .string()
    .trim()
    .min(2, 'Organization name must be at least 2 characters')
    .max(100, 'Organization name must be at most 100 characters'),
  teamName: z
    .string()
    .trim()
    .min(2, 'Team name must be at least 2 characters')
    .max(100, 'Team name must be at most 100 characters'),
  sport: z.string().trim().min(1).max(50).default('Mountain Biking'),
  season: z.string().trim().min(1).max(50).default('2027'),
  timezone: z.string().trim().min(1).max(50).default('America/Denver'),
});

export type CreateOnboardingOrgDto = z.infer<typeof CreateOnboardingOrgSchema>;

export const JoinOnboardingSchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(4, 'Invite code is too short')
      .max(32)
      .transform((v) => v.toUpperCase())
      .optional(),
    invitationId: z.string().trim().min(1).optional(),
  })
  .refine((data) => Boolean(data.code || data.invitationId), {
    message: 'Either an invite code or an invitation ID is required',
  });

export type JoinOnboardingDto = z.infer<typeof JoinOnboardingSchema>;

export interface Invitation {
  invitationId: string;
  organizationId: string;
  organizationName: string;
  teamId?: string;
  teamName?: string;
  orgRole?: InvitableOrgRole;
  teamAssignments?: InvitationTeamAssignment[];
  familyRole?: FamilyTeamRole;
  linkedAthleteIds?: string[];
  email?: string;
  code: string;
  role: InvitableRole;
  status: InvitationStatus;
  maxUses: number;
  useCount: number;
  invitedByUserId: string;
  expiresAt: string;
  acceptedByUserId?: string;
  acceptedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface NormalizedInvitation extends Invitation {
  teamAssignments: InvitationTeamAssignment[];
}

export interface InvitationReceipt {
  organizationId: string;
  invitationId: string;
  userId: string;
  coachId?: string;
  acceptedAt: string;
  createdAt?: string;
  updatedAt?: string;
}

/**
 * Transparently normalizes both multi-team invitations and legacy single-teamId
 * records into a consistent shape with populated `teamAssignments` and optional `orgRole`
 * without dropping legacy fields (FR-019-AC-6, FR-019-CON-2).
 */
export function normalizeInvitation(raw: Invitation): NormalizedInvitation {
  const existingAssignments = Array.isArray(raw.teamAssignments)
    ? raw.teamAssignments
    : [];

  if (existingAssignments.length > 0) {
    const roles: string[] = [
      ...(raw.orgRole ? [raw.orgRole] : []),
      ...existingAssignments.map((a) => a.role),
    ];
    return {
      ...raw,
      ...(raw.orgRole ? { orgRole: raw.orgRole } : {}),
      teamAssignments: existingAssignments,
      role: (raw.role ?? getHighestRole(roles)) as InvitableRole,
    };
  }

  if (raw.orgRole) {
    return {
      ...raw,
      orgRole: raw.orgRole,
      teamAssignments: [],
    };
  }

  if (raw.teamId && isStaffTeamRole(raw.role)) {
    return {
      ...raw,
      teamAssignments: [
        {
          teamId: raw.teamId,
          teamName: raw.teamName ?? raw.teamId,
          role: raw.role,
        },
      ],
    };
  }

  if (!raw.teamId && isInvitableOrgRole(raw.role)) {
    return {
      ...raw,
      orgRole: raw.role,
      teamAssignments: [],
    };
  }

  return {
    ...raw,
    teamAssignments: [],
  };
}

export function mapStaffRoleToTeamMemberRole(
  role: StaffTeamRole,
): 'head_coach' | 'assistant_coach' | 'manager' {
  switch (role) {
    case 'TeamAdmin':
      return 'head_coach';
    case 'RideLeader':
      return 'assistant_coach';
    case 'TeamManager':
    case 'TeamUser':
      return 'manager';
  }
}

export function mapStaffRoleToCoachRoleType(
  role: StaffInvitableRole,
): CoachRoleType {
  switch (role) {
    case 'OrgAdmin':
    case 'TeamAdmin':
      return 'head_coach';
    case 'OrgManager':
    case 'TeamManager':
      return 'assistant_coach';
    case 'RideLeader':
      return 'ride_leader';
    case 'OrgUser':
    case 'TeamUser':
      return 'role_lead';
  }
}

/**
 * Returns true if the coach roleType qualifies as an adult ride leader
 * under NICA Two-Adult staffing calculations (excludes non-riding `role_lead`).
 */
export function isAdultRideLeaderRoleType(
  roleType: CoachRoleType | undefined,
): boolean {
  return roleType !== 'role_lead';
}

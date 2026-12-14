import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AthleteDynamoRepository } from '../../adapters/athlete-dynamo-repository.js';
import { CoachDynamoRepository } from '../../adapters/coach-dynamo-repository.js';
import { CognitoIdentityAdapter } from '../../adapters/cognito-identity-adapter.js';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { InvitationDynamoRepository } from '../../adapters/invitation-dynamo-repository.js';
import { OrganizationDynamoRepository } from '../../adapters/organization-dynamo-repository.js';
import { SecretsManagerOrgSecretsAdapter } from '../../adapters/secrets-manager-org-secrets-adapter.js';
import { SesEmailAdapter } from '../../adapters/ses-email-adapter.js';
import { TeamDynamoRepository } from '../../adapters/team-dynamo-repository.js';
import { TeamMemberDynamoRepository } from '../../adapters/team-member-dynamo-repository.js';
import { UserTeamAccessDynamoRepository } from '../../adapters/user-team-access-dynamo-repository.js';
import { OnboardingService } from '../../application/onboarding-service.js';
import type { TeamAuthorizationService } from '../../application/team-authorization-service.js';
import {
  CreateFamilyInvitationSchema,
  CreateInvitationSchema,
  CreateOnboardingOrgSchema,
  JoinOnboardingSchema,
} from '../../domain/invitation.js';
import { ForbiddenError } from '../../lib/errors.js';
import { requireOrgContext } from '../../lib/middleware.js';
import { created, success } from '../../lib/response.js';
import { authorizeTeamAction, MANAGER_ROLES } from '../../lib/team-scoping.js';
import { validate } from '../../lib/validation.js';

export interface OnboardingRoutesOptions {
  teamAuthorizationService?: TeamAuthorizationService;
}

const INVITATION_ADMIN_ROLES: ReadonlySet<string> = new Set([
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
]);

const ORG_INVITATION_ADMIN_ROLES: ReadonlySet<string> = new Set([
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
]);

const TEAM_INVITATION_ADMIN_ROLES: ReadonlySet<string> = new Set([
  'TeamAdmin',
  'TeamManager',
]);

function requireInvitationAdmin() {
  return async (request: FastifyRequest) => {
    const access = request.teamAccess ?? (await request.resolveTeamAccess());
    const hasOrgAuthority =
      access.orgRole !== undefined &&
      ORG_INVITATION_ADMIN_ROLES.has(access.orgRole);
    const hasTeamAuthority = Object.values(access.teamRoles).some((role) =>
      TEAM_INVITATION_ADMIN_ROLES.has(role),
    );
    const hasFallbackRole =
      !request.hasTeamAccessService &&
      INVITATION_ADMIN_ROLES.has(request.userRole);

    if (!hasOrgAuthority && !hasTeamAuthority && !hasFallbackRole) {
      throw new ForbiddenError(
        'One of [SuperAdmin, OrgAdmin, OrgManager, TeamAdmin, TeamManager] role required',
      );
    }
  };
}

function createOnboardingService(
  teamAuthorizationService?: TeamAuthorizationService,
): OnboardingService {
  return new OnboardingService(
    new InvitationDynamoRepository(),
    new OrganizationDynamoRepository(),
    new TeamDynamoRepository(),
    new CognitoIdentityAdapter(),
    new EventBridgePublisher(),
    teamAuthorizationService,
    new CoachDynamoRepository(),
    new TeamMemberDynamoRepository(),
    new UserTeamAccessDynamoRepository(),
    new SesEmailAdapter(),
    new SecretsManagerOrgSecretsAdapter(),
    new AthleteDynamoRepository(),
  );
}

export default async function onboardingRoutes(
  fastify: FastifyInstance,
  options: OnboardingRoutesOptions = {},
): Promise<void> {
  const service = createOnboardingService(options.teamAuthorizationService);

  // ── Self-service onboarding routes (authenticated, no org required yet) ──

  fastify.get('/onboarding/status', async (request, reply) => {
    const teamAccess = request.organizationId
      ? await request.resolveTeamAccess()
      : undefined;
    const status = await service.getStatus({
      userId: request.userId,
      username: request.cognitoUsername,
      email: request.userEmail,
      organizationId: request.organizationId,
      teamId: request.teamId,
      role: request.userRole,
      userGroups: request.userGroups,
      teamAccess,
    });
    return success(reply, status);
  });

  fastify.post(
    '/onboarding/create-org',
    async (request: FastifyRequest<{ Body: unknown }>, reply) => {
      const dto = validate(CreateOnboardingOrgSchema, request.body);
      const result = await service.createOrganizationWithTeam(
        {
          userId: request.userId,
          username: request.cognitoUsername,
          email: request.userEmail,
          organizationId: request.organizationId,
          teamId: request.teamId,
          role: request.userRole,
          userGroups: request.userGroups,
        },
        dto,
      );
      return created(reply, result);
    },
  );

  fastify.post(
    '/onboarding/join',
    async (request: FastifyRequest<{ Body: unknown }>, reply) => {
      const dto = validate(JoinOnboardingSchema, request.body);
      const result = await service.acceptInvitation(
        {
          userId: request.userId,
          username: request.cognitoUsername,
          email: request.userEmail,
          organizationId: request.organizationId,
          teamId: request.teamId,
          role: request.userRole,
          userGroups: request.userGroups,
        },
        dto,
      );
      return success(reply, result);
    },
  );

  // ── Admin invitation management routes (require org context + admin/manager role) ──

  const adminPreHandlers = [requireOrgContext(), requireInvitationAdmin()];

  fastify.get(
    '/invitations',
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const teamAccess = await request.resolveTeamAccess();
      const items = await service.listInvitations(
        request.organizationId,
        teamAccess,
      );
      return success(reply, { items });
    },
  );

  fastify.post<{ Body: unknown }>(
    '/invitations',
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const dto = validate(CreateInvitationSchema, request.body);
      const teamAccess = await request.resolveTeamAccess();
      const invitation = await service.createInvitation(
        request.organizationId,
        request.userId,
        request.userRole,
        dto,
        teamAccess,
      );
      return created(reply, invitation);
    },
  );

  fastify.delete<{ Params: { id: string } }>(
    '/invitations/:id',
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const teamAccess = await request.resolveTeamAccess();
      const invitation = await service.revokeInvitation(
        request.organizationId,
        request.params.id,
        teamAccess,
      );
      return success(reply, invitation);
    },
  );

  fastify.post<{ Params: { id: string } }>(
    '/invitations/:id/resend',
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const teamAccess = await request.resolveTeamAccess();
      const result = await service.resendInvitationEmail(
        request.organizationId,
        request.params.id,
        teamAccess,
      );
      return success(reply, result);
    },
  );

  // ── Family & COPPA-gated 13+ Athlete invitations (TeamManager+ on :teamId) ──

  fastify.post<{ Params: { teamId: string }; Body: unknown }>(
    '/teams/:teamId/family-invitations',
    { preHandler: [requireOrgContext()] },
    async (request, reply) => {
      const { teamId } = request.params;
      await authorizeTeamAction(request, {
        teamId,
        allowedRoles: MANAGER_ROLES,
        cedarAction: 'Create',
      });
      const dto = validate(CreateFamilyInvitationSchema, request.body);
      const teamAccess = await request.resolveTeamAccess();
      const invitation = await service.createFamilyInvitation(
        request.organizationId,
        teamId,
        request.userId,
        dto,
        teamAccess,
      );
      return created(reply, invitation);
    },
  );
}

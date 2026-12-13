import type { FastifyInstance, FastifyRequest } from 'fastify';
import { CognitoIdentityAdapter } from '../../adapters/cognito-identity-adapter.js';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { InvitationDynamoRepository } from '../../adapters/invitation-dynamo-repository.js';
import { OrganizationDynamoRepository } from '../../adapters/organization-dynamo-repository.js';
import { TeamDynamoRepository } from '../../adapters/team-dynamo-repository.js';
import { OnboardingService } from '../../application/onboarding-service.js';
import type { TeamAuthorizationService } from '../../application/team-authorization-service.js';
import {
  CreateInvitationSchema,
  CreateOnboardingOrgSchema,
  JoinOnboardingSchema,
} from '../../domain/invitation.js';
import { requireOrgContext, requireRole } from '../../lib/middleware.js';
import { created, success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';

export interface OnboardingRoutesOptions {
  teamAuthorizationService?: TeamAuthorizationService;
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
        },
        dto,
      );
      return success(reply, result);
    },
  );

  // ── Admin invitation management routes (require org context + admin role) ──

  const adminPreHandlers = [
    requireOrgContext(),
    requireRole('SuperAdmin', 'OrgAdmin', 'OrgManager', 'TeamAdmin'),
  ];

  fastify.get(
    '/invitations',
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const items = await service.listInvitations(request.organizationId);
      return success(reply, { items });
    },
  );

  fastify.post<{ Body: unknown }>(
    '/invitations',
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const dto = validate(CreateInvitationSchema, request.body);
      const invitation = await service.createInvitation(
        request.organizationId,
        request.userId,
        request.userRole,
        dto,
      );
      return created(reply, invitation);
    },
  );

  fastify.delete<{ Params: { id: string } }>(
    '/invitations/:id',
    { preHandler: adminPreHandlers },
    async (request, reply) => {
      const invitation = await service.revokeInvitation(
        request.organizationId,
        request.params.id,
      );
      return success(reply, invitation);
    },
  );
}

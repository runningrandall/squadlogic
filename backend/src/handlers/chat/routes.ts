import type { FastifyInstance, FastifyRequest } from 'fastify';
import { AthleteDynamoRepository } from '../../adapters/athlete-dynamo-repository.js';
import { ChatDynamoRepository } from '../../adapters/chat-dynamo-repository.js';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { GuardianLinkDynamoRepository } from '../../adapters/guardian-link-dynamo-repository.js';
import { TeamMemberDynamoRepository } from '../../adapters/team-member-dynamo-repository.js';
import { ChatService } from '../../application/chat-service.js';
import {
  CreateChatChannelSchema,
  CreateSupervisedThreadSchema,
  ListChatMessagesQuerySchema,
  ListChatReportsQuerySchema,
  ManageChatChannelMemberSchema,
  MarkChannelReadSchema,
  PostChatMessageSchema,
  ReportChatMessageSchema,
  ResolveChatReportSchema,
} from '../../domain/chat.js';
import { requireOrgContext } from '../../lib/middleware.js';
import { created, noContent, success } from '../../lib/response.js';
import {
  ALL_TEAM_READ_ROLES,
  authorizeTeamAction,
  COACH_ROLES,
  MANAGER_ROLES,
} from '../../lib/team-scoping.js';
import { validate } from '../../lib/validation.js';

function createChatService(): ChatService {
  return new ChatService(
    new ChatDynamoRepository(),
    new AthleteDynamoRepository(),
    new TeamMemberDynamoRepository(),
    new GuardianLinkDynamoRepository(),
    new EventBridgePublisher(),
  );
}

function resolveAuthorName(request: FastifyRequest): string {
  return request.userEmail || request.cognitoUsername || request.userId;
}

export default async function chatRoutes(
  fastify: FastifyInstance,
): Promise<void> {
  const service = createChatService();

  fastify.addHook('preHandler', requireOrgContext());

  fastify.get(
    '/teams/:teamId/chat/channels',
    async (request: FastifyRequest<{ Params: { teamId: string } }>, reply) => {
      const effectiveRole = await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
      });

      const items = await service.listChannels(
        request.organizationId,
        request.params.teamId,
        request.userId,
        effectiveRole,
      );

      return success(reply, { items });
    },
  );

  fastify.post(
    '/teams/:teamId/chat/channels',
    async (
      request: FastifyRequest<{ Params: { teamId: string }; Body: unknown }>,
      reply,
    ) => {
      const effectiveRole = await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: COACH_ROLES,
        cedarAction: 'Create',
      });

      const dto = validate(CreateChatChannelSchema, request.body);
      const channel = await service.createChannel(
        request.organizationId,
        request.params.teamId,
        request.userId,
        effectiveRole,
        dto,
      );

      return created(reply, channel);
    },
  );

  fastify.post(
    '/teams/:teamId/chat/channels/:channelId/members',
    async (
      request: FastifyRequest<{
        Params: { teamId: string; channelId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      const effectiveRole = await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: COACH_ROLES,
        cedarAction: 'Update',
        resourceId: request.params.channelId,
      });

      const dto = validate(ManageChatChannelMemberSchema, request.body);
      const updated = await service.addChannelMember(
        request.organizationId,
        request.params.teamId,
        request.params.channelId,
        request.userId,
        effectiveRole,
        dto.userId,
      );

      return success(reply, updated);
    },
  );

  fastify.delete(
    '/teams/:teamId/chat/channels/:channelId/members/:userId',
    async (
      request: FastifyRequest<{
        Params: { teamId: string; channelId: string; userId: string };
      }>,
      reply,
    ) => {
      const effectiveRole = await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: COACH_ROLES,
        cedarAction: 'Update',
        resourceId: request.params.channelId,
      });

      const updated = await service.removeChannelMember(
        request.organizationId,
        request.params.teamId,
        request.params.channelId,
        request.userId,
        effectiveRole,
        request.params.userId,
      );

      return success(reply, updated);
    },
  );

  fastify.post(
    '/teams/:teamId/chat/supervised-threads',
    async (
      request: FastifyRequest<{ Params: { teamId: string }; Body: unknown }>,
      reply,
    ) => {
      const effectiveRole = await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
      });

      const dto = validate(CreateSupervisedThreadSchema, request.body);
      const thread = await service.createSupervisedThread(
        request.organizationId,
        request.params.teamId,
        request.userId,
        effectiveRole,
        dto,
      );

      return created(reply, thread);
    },
  );

  fastify.get(
    '/teams/:teamId/chat/channels/:channelId/messages',
    async (
      request: FastifyRequest<{
        Params: { teamId: string; channelId: string };
        Querystring: Record<string, unknown>;
      }>,
      reply,
    ) => {
      const effectiveRole = await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
        resourceId: request.params.channelId,
      });

      const query = validate(ListChatMessagesQuerySchema, request.query);
      const result = await service.listMessages(
        request.organizationId,
        request.params.teamId,
        request.params.channelId,
        request.userId,
        effectiveRole,
        query,
      );

      return success(reply, result);
    },
  );

  fastify.post(
    '/teams/:teamId/chat/channels/:channelId/messages',
    async (
      request: FastifyRequest<{
        Params: { teamId: string; channelId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      const effectiveRole = await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
        resourceId: request.params.channelId,
      });

      const dto = validate(PostChatMessageSchema, request.body);
      const message = await service.postMessage(
        request.organizationId,
        request.params.teamId,
        request.params.channelId,
        {
          userId: request.userId,
          name: resolveAuthorName(request),
          role: effectiveRole,
        },
        dto,
      );

      return created(reply, message);
    },
  );

  fastify.get(
    '/teams/:teamId/chat/channels/:channelId/messages/:messageId/replies',
    async (
      request: FastifyRequest<{
        Params: { teamId: string; channelId: string; messageId: string };
      }>,
      reply,
    ) => {
      const effectiveRole = await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
        resourceId: request.params.messageId,
      });

      const result = await service.listReplies(
        request.organizationId,
        request.params.teamId,
        request.params.channelId,
        request.params.messageId,
        request.userId,
        effectiveRole,
      );

      return success(reply, result);
    },
  );

  fastify.delete(
    '/teams/:teamId/chat/channels/:channelId/messages/:messageId',
    async (
      request: FastifyRequest<{
        Params: { teamId: string; channelId: string; messageId: string };
      }>,
      reply,
    ) => {
      const effectiveRole = await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
        resourceId: request.params.messageId,
      });

      const deleted = await service.deleteMessage(
        request.organizationId,
        request.params.teamId,
        request.params.channelId,
        request.params.messageId,
        request.userId,
        effectiveRole,
      );

      return success(reply, deleted);
    },
  );

  fastify.post(
    '/teams/:teamId/chat/channels/:channelId/messages/:messageId/report',
    async (
      request: FastifyRequest<{
        Params: { teamId: string; channelId: string; messageId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      const effectiveRole = await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
        resourceId: request.params.messageId,
      });

      const dto = validate(ReportChatMessageSchema, request.body);
      const report = await service.reportMessage(
        request.organizationId,
        request.params.teamId,
        request.params.channelId,
        request.params.messageId,
        request.userId,
        effectiveRole,
        dto,
      );

      return created(reply, report);
    },
  );

  fastify.put(
    '/teams/:teamId/chat/channels/:channelId/read',
    async (
      request: FastifyRequest<{
        Params: { teamId: string; channelId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      const effectiveRole = await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
        resourceId: request.params.channelId,
      });

      const dto = validate(MarkChannelReadSchema, request.body);
      const cursor = await service.markChannelRead(
        request.organizationId,
        request.params.teamId,
        request.params.channelId,
        request.userId,
        effectiveRole,
        dto.lastReadMessageId,
      );

      return success(reply, cursor);
    },
  );

  fastify.get(
    '/teams/:teamId/chat/reports',
    async (
      request: FastifyRequest<{
        Params: { teamId: string };
        Querystring: Record<string, unknown>;
      }>,
      reply,
    ) => {
      const effectiveRole = await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: MANAGER_ROLES,
        cedarAction: 'View',
      });

      const query = validate(ListChatReportsQuerySchema, request.query);
      const items = await service.listReports(
        request.organizationId,
        request.params.teamId,
        effectiveRole,
        query.status,
      );

      return success(reply, { items });
    },
  );

  fastify.put(
    '/teams/:teamId/chat/reports/:reportId',
    async (
      request: FastifyRequest<{
        Params: { teamId: string; reportId: string };
        Body: unknown;
      }>,
      reply,
    ) => {
      const effectiveRole = await authorizeTeamAction(request, {
        teamId: request.params.teamId,
        allowedRoles: MANAGER_ROLES,
        cedarAction: 'Update',
        resourceId: request.params.reportId,
      });

      const dto = validate(ResolveChatReportSchema, request.body);
      const updated = await service.resolveReport(
        request.organizationId,
        request.params.teamId,
        request.params.reportId,
        request.userId,
        effectiveRole,
        dto,
      );

      return success(reply, updated);
    },
  );

  fastify.put(
    '/me/chat-mutes/:channelId',
    async (
      request: FastifyRequest<{ Params: { channelId: string } }>,
      reply,
    ) => {
      const record = await service.setChannelMute(
        request.organizationId,
        request.userId,
        request.params.channelId,
      );
      return success(reply, record);
    },
  );

  fastify.delete(
    '/me/chat-mutes/:channelId',
    async (
      request: FastifyRequest<{ Params: { channelId: string } }>,
      reply,
    ) => {
      await service.removeChannelMute(
        request.organizationId,
        request.userId,
        request.params.channelId,
      );
      return noContent(reply);
    },
  );

  fastify.get('/me/chat-blocks', async (request, reply) => {
    const items = await service.listBlockedUsers(
      request.organizationId,
      request.userId,
    );
    return success(reply, { items });
  });

  fastify.put(
    '/me/chat-blocks/:targetUserId',
    async (
      request: FastifyRequest<{ Params: { targetUserId: string } }>,
      reply,
    ) => {
      const record = await service.blockUser(
        request.organizationId,
        request.userId,
        request.params.targetUserId,
      );
      return success(reply, record);
    },
  );

  fastify.delete(
    '/me/chat-blocks/:targetUserId',
    async (
      request: FastifyRequest<{ Params: { targetUserId: string } }>,
      reply,
    ) => {
      await service.unblockUser(
        request.organizationId,
        request.userId,
        request.params.targetUserId,
      );
      return noContent(reply);
    },
  );
}

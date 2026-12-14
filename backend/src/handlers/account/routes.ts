import type { FastifyInstance, FastifyRequest } from 'fastify';
import { CoachDynamoRepository } from '../../adapters/coach-dynamo-repository.js';
import { CognitoIdentityAdapter } from '../../adapters/cognito-identity-adapter.js';
import { EventBridgePublisher } from '../../adapters/eventbridge-publisher.js';
import { TeamMemberDynamoRepository } from '../../adapters/team-member-dynamo-repository.js';
import { UserTeamAccessDynamoRepository } from '../../adapters/user-team-access-dynamo-repository.js';
import { AccountService } from '../../application/account-service.js';
import { DeleteAccountSchema } from '../../domain/account.js';
import { success } from '../../lib/response.js';
import { validate } from '../../lib/validation.js';

export interface AccountRoutesOptions {
  service?: AccountService;
}

function createAccountService(): AccountService {
  return new AccountService(
    new CognitoIdentityAdapter(),
    new UserTeamAccessDynamoRepository(),
    new CoachDynamoRepository(),
    new TeamMemberDynamoRepository(),
    new EventBridgePublisher(),
  );
}

export default async function accountRoutes(
  fastify: FastifyInstance,
  options: AccountRoutesOptions = {},
): Promise<void> {
  const service = options.service ?? createAccountService();

  // Authenticated self-service account deletion (no org context required so users
  // who have not completed onboarding can still delete their account).
  fastify.delete(
    '/me/account',
    async (request: FastifyRequest<{ Body: unknown }>, reply) => {
      validate(DeleteAccountSchema, request.body);
      const result = await service.deleteOwnAccount({
        userId: request.userId,
        username: request.cognitoUsername || request.userId,
        organizationId: request.organizationId || undefined,
        email: request.userEmail || undefined,
      });
      return success(reply, result);
    },
  );
}

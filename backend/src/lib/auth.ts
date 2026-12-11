import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import fp from 'fastify-plugin';
import { CognitoJwtVerifier } from 'aws-jwt-verify';

const ROLE_PRIORITY = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'OrgUser',
  'TeamAdmin',
  'TeamManager',
  'RideLeader',
  'TeamUser',
  'Athlete',
] as const;

export type UserRole = typeof ROLE_PRIORITY[number];

declare module 'fastify' {
  interface FastifyRequest {
    userId: string;
    userEmail: string;
    cognitoUsername: string;
    organizationId: string;
    userRole: string;
    userGroups: string[];
    teamId?: string;
  }
}

interface RequestWithUserGroups extends FastifyRequest {
  _userGroups?: string[];
}

function getHighestRole(groups: string[]): string {
  for (const role of ROLE_PRIORITY) {
    if (groups.includes(role)) return role;
  }
  return 'Athlete';
}

async function authPlugin(fastify: FastifyInstance): Promise<void> {
  /* v8 ignore next */
  const isDev = process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test';

  // In dev/test mode, use header-based auth as fallback
  let verifier: ReturnType<typeof CognitoJwtVerifier.create> | null = null;
  /* v8 ignore start */
  if (!isDev && process.env.COGNITO_USER_POOL_ID && process.env.COGNITO_CLIENT_ID) {
    verifier = CognitoJwtVerifier.create({
      userPoolId: process.env.COGNITO_USER_POOL_ID,
      tokenUse: 'access',
      clientId: process.env.COGNITO_CLIENT_ID,
    });
  }
  /* v8 ignore stop */

  fastify.decorateRequest('userId', '');
  fastify.decorateRequest('userEmail', '');
  fastify.decorateRequest('cognitoUsername', '');
  fastify.decorateRequest('organizationId', '');
  fastify.decorateRequest('userRole', '');
  fastify.decorateRequest('userGroups', {
    /* v8 ignore next */
    getter() { return (this as RequestWithUserGroups)._userGroups ?? []; },
    setter(val: string[]) { (this as RequestWithUserGroups)._userGroups = val; },
  });
  fastify.decorateRequest('teamId', undefined);

  fastify.addHook('onRequest', async (request: FastifyRequest, reply: FastifyReply) => {
    // Skip auth for health check and public calendar feeds
    if (request.url === '/health' || request.url.startsWith('/public/')) return;

    const authHeader = request.headers.authorization;

    /* v8 ignore start */
    if (verifier && authHeader?.startsWith('Bearer ')) {
      // JWT-based auth (production)
      const token = authHeader.slice(7);
      try {
        const payload = await verifier.verify(token);
        request.userId = payload.sub;
        request.cognitoUsername = (payload['username'] as string) || payload.sub;
        request.userEmail =
          (payload['email'] as string) ||
          (request.headers['x-user-email'] as string) ||
          '';
        request.userGroups = (payload['cognito:groups'] as string[]) ?? [];
        request.userRole = getHighestRole(request.userGroups);
        // Try JWT claim first, fall back to header (for cases where token hasn't refreshed yet)
        request.organizationId =
          (payload['custom:organizationId'] as string) ||
          (request.headers['x-organization-id'] as string) ||
          '';
        request.teamId =
          (payload['custom:teamId'] as string) ||
          (request.headers['x-team-id'] as string) ||
          undefined;
      } catch {
        return reply.status(401).send({ error: 'Unauthorized', message: 'Invalid or expired token', statusCode: 401 });
      }
    } else
    /* v8 ignore stop */
    if (isDev) {
      // Header-based auth fallback for development
      const orgId = (request.headers['x-organization-id'] as string) ?? '';
      const role = (request.headers['x-user-role'] as string) ?? 'OrgAdmin';
      const userId = (request.headers['x-user-id'] as string) ?? 'dev-user';
      const userEmail = (request.headers['x-user-email'] as string) ?? 'dev@squadlogic.io';
      const cognitoUsername = (request.headers['x-cognito-username'] as string) ?? userId;
      const teamId = request.headers['x-team-id'] as string | undefined;

      request.userId = userId;
      request.userEmail = userEmail;
      request.cognitoUsername = cognitoUsername;
      request.organizationId = orgId;
      request.userRole = role;
      request.userGroups = [role];
      request.teamId = teamId;
    } else /* v8 ignore next */ {
      return reply.status(401).send({ error: 'Unauthorized', message: 'Missing authorization header', statusCode: 401 });
    }
  });
}

export default fp(authPlugin, { name: 'auth' });
export { getHighestRole, ROLE_PRIORITY };

import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import fp from 'fastify-plugin';
import { CognitoJwtVerifier } from 'aws-jwt-verify';
import {
  createTeamAccessContext,
  TeamAuthorizationService,
} from '../application/team-authorization-service.js';
import {
  getHighestOrgRole,
  getHighestRole,
  ROLE_PRIORITY,
  type UserRole,
} from '../domain/auth.js';
import type { TeamAccessContext } from '../domain/user-team-access.js';

export type { UserRole };

export interface AuthPluginOptions {
  teamAuthorizationService?: TeamAuthorizationService;
}

declare module 'fastify' {
  interface FastifyRequest {
    userId: string;
    userEmail: string;
    cognitoUsername: string;
    organizationId: string;
    userRole: string;
    userGroups: string[];
    teamId?: string;
    teamAccess?: TeamAccessContext;
    resolveTeamAccess: () => Promise<TeamAccessContext>;
    hasTeamAccessService: boolean;
  }
}

interface RequestWithAuthInternals extends FastifyRequest {
  _userGroups?: string[];
  _teamAccessPromise?: Promise<TeamAccessContext>;
}

function buildFallbackTeamAccess(request: FastifyRequest): TeamAccessContext {
  const effectiveGroups =
    request.userGroups.length > 0
      ? request.userGroups
      : request.userRole
        ? [request.userRole]
        : [];
  const orgRole = getHighestOrgRole(effectiveGroups);
  const teamRoles: Record<string, UserRole> = {};
  if (!orgRole && request.teamId) {
    teamRoles[request.teamId] = getHighestRole(effectiveGroups);
  }
  return createTeamAccessContext({
    orgRole,
    teamRoles,
    usedLegacyFallback: Boolean(!orgRole && request.teamId),
  });
}

async function authPlugin(
  fastify: FastifyInstance,
  options: AuthPluginOptions = {},
): Promise<void> {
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

  /* v8 ignore start */
  let teamAuthService = options.teamAuthorizationService;
  if (!teamAuthService && !isDev) {
    const { UserTeamAccessDynamoRepository } = await import(
      '../adapters/user-team-access-dynamo-repository.js'
    );
    teamAuthService = new TeamAuthorizationService(new UserTeamAccessDynamoRepository());
  }
  /* v8 ignore stop */

  fastify.decorateRequest('userId', '');
  fastify.decorateRequest('userEmail', '');
  fastify.decorateRequest('cognitoUsername', '');
  fastify.decorateRequest('organizationId', '');
  fastify.decorateRequest('userRole', '');
  fastify.decorateRequest('userGroups', {
    /* v8 ignore next */
    getter() { return (this as RequestWithAuthInternals)._userGroups ?? []; },
    setter(val: string[]) { (this as RequestWithAuthInternals)._userGroups = val; },
  });
  fastify.decorateRequest('teamId', undefined);
  fastify.decorateRequest('teamAccess', undefined);
  fastify.decorateRequest('hasTeamAccessService', Boolean(teamAuthService));
  fastify.decorateRequest('resolveTeamAccess', async function resolveTeamAccess(this: FastifyRequest) {
    const internal = this as RequestWithAuthInternals;
    if (internal.teamAccess) {
      return internal.teamAccess;
    }
    if (!internal._teamAccessPromise) {
      internal._teamAccessPromise = (
        teamAuthService
          ? teamAuthService.resolveTeamAccess({
              organizationId: this.organizationId,
              userId: this.userId,
              userGroups: this.userGroups,
              userRole: this.userRole,
              legacyTeamId: this.teamId,
            })
          : Promise.resolve(buildFallbackTeamAccess(this))
      ).then((ctx) => {
        this.teamAccess = ctx;
        return ctx;
      });
    }
    return internal._teamAccessPromise;
  });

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
        // Derive userEmail strictly from verified Cognito JWT claims (never trust x-user-email header in production)
        request.userEmail = (payload['email'] as string) || '';
        request.userGroups = (payload['cognito:groups'] as string[]) ?? [];
        request.userRole = getHighestRole(request.userGroups);
        // Resolve tenant claims strictly from verified Cognito JWT payload (never trust client headers in production)
        request.organizationId = (payload['custom:organizationId'] as string) || '';
        request.teamId = (payload['custom:teamId'] as string) || undefined;
      } catch {
        return reply.status(401).send({ error: 'Unauthorized', message: 'Invalid or expired token', statusCode: 401 });
      }
    } else
    /* v8 ignore stop */
    if (isDev) {
      // Header-based auth fallback for development/test only
      const orgId = (request.headers['x-organization-id'] as string) ?? '';
      const role = (request.headers['x-user-role'] as string) ?? 'OrgAdmin';
      const rawGroups = request.headers['x-user-groups'] as string | undefined;
      const groups = rawGroups
        ? rawGroups.split(',').map((g) => g.trim()).filter(Boolean)
        : [role];
      const userId = (request.headers['x-user-id'] as string) ?? 'dev-user';
      const userEmail = (request.headers['x-user-email'] as string) ?? 'dev@squadlogic.io';
      const cognitoUsername = (request.headers['x-cognito-username'] as string) ?? userId;
      const teamId = request.headers['x-team-id'] as string | undefined;

      request.userId = userId;
      request.userEmail = userEmail;
      request.cognitoUsername = cognitoUsername;
      request.organizationId = orgId;
      request.userGroups = groups;
      request.userRole = rawGroups ? getHighestRole(groups) : role;
      request.teamId = teamId;
    } else /* v8 ignore next */ {
      return reply.status(401).send({ error: 'Unauthorized', message: 'Missing authorization header', statusCode: 401 });
    }
  });
}

export default fp(authPlugin, { name: 'auth' });
export { getHighestRole, ROLE_PRIORITY };

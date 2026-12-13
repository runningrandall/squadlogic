import type { FastifyRequest } from 'fastify';
import { ForbiddenError } from './errors.js';

export type TeamIdResolver = (request: FastifyRequest) => string | undefined;

export function requireRole(...allowedRoles: string[]) {
  return async (request: FastifyRequest) => {
    if (!allowedRoles.includes(request.userRole)) {
      throw new ForbiddenError(`One of [${allowedRoles.join(', ')}] role required`);
    }
  };
}

export function requireOrgContext() {
  return async (request: FastifyRequest) => {
    if (!request.organizationId) {
      throw new ForbiddenError('Organization context required');
    }
  };
}

export function requireTeamRole(
  allowedRoles: readonly string[],
  getTeamId?: TeamIdResolver,
): (request: FastifyRequest) => Promise<void>;
export function requireTeamRole(
  ...allowedRoles: string[]
): (request: FastifyRequest) => Promise<void>;
export function requireTeamRole(
  first: readonly string[] | string,
  ...rest: unknown[]
): (request: FastifyRequest) => Promise<void> {
  const allowedRoles: readonly string[] = Array.isArray(first)
    ? first
    : [first as string, ...(rest as string[])];
  const getTeamId: TeamIdResolver | undefined = Array.isArray(first)
    ? (rest[0] as TeamIdResolver | undefined)
    : undefined;

  return async (request: FastifyRequest) => {
    const teamId = getTeamId
      ? getTeamId(request)
      : (request.params as { teamId?: string } | undefined)?.teamId;

    if (!teamId) {
      throw new ForbiddenError('Team context required');
    }

    const access = request.teamAccess ?? (await request.resolveTeamAccess());
    const effectiveRole = access.resolveRole(teamId);

    if (!effectiveRole || !allowedRoles.includes(effectiveRole)) {
      throw new ForbiddenError(
        `One of [${allowedRoles.join(', ')}] role required for team ${teamId}`,
      );
    }
  };
}

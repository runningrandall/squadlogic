import type { FastifyRequest } from 'fastify';
import { LocalCedarPolicyAdapter } from '../adapters/local-cedar-policy-adapter.js';
import { VerifiedPermissionsAdapter } from '../adapters/verified-permissions-adapter.js';
import { ForbiddenError } from './errors.js';
import type { AuthorizationEntity, AuthorizationPort } from '../ports/authorization.js';

let cachedPolicyStoreId: string | undefined;
let cachedAdapter: AuthorizationPort | undefined;

export function createAuthorizationAdapter(): AuthorizationPort {
  const policyStoreId = process.env.POLICY_STORE_ID?.trim() ?? '';
  if (cachedAdapter && cachedPolicyStoreId === policyStoreId) {
    return cachedAdapter;
  }
  cachedPolicyStoreId = policyStoreId;
  cachedAdapter = policyStoreId
    ? new VerifiedPermissionsAdapter(policyStoreId)
    : new LocalCedarPolicyAdapter();
  return cachedAdapter;
}

export function resetAuthorizationAdapterCache(): void {
  cachedPolicyStoreId = undefined;
  cachedAdapter = undefined;
}

function buildEntities(request: FastifyRequest): AuthorizationEntity[] {
  const entities: AuthorizationEntity[] = [];

  const userAttrs: Record<string, { string?: string }> = {
    organizationId: { string: request.organizationId },
    teamId: { string: request.teamId ?? '' },
    email: { string: request.userEmail || '' },
  };

  entities.push({
    entityType: 'SquadLogic::User',
    entityId: request.userId,
    attributes: userAttrs,
    parents: request.userGroups.map((group) => ({
      entityType: 'SquadLogic::Role',
      entityId: group,
    })),
  });

  for (const group of request.userGroups) {
    entities.push({
      entityType: 'SquadLogic::Role',
      entityId: group,
      attributes: {
        organizationId: { string: request.organizationId },
        teamId: { string: request.teamId ?? '' },
      },
    });
  }

  return entities;
}

export function requirePermission(
  action: string,
  resourceType: string,
  getResourceId: (request: FastifyRequest) => string,
  getResourceOrgId?: (request: FastifyRequest) => string,
  getResourceTeamId?: (request: FastifyRequest) => string | undefined,
  adapter?: AuthorizationPort,
) {
  return async (request: FastifyRequest) => {
    const authzAdapter = adapter ?? createAuthorizationAdapter();
    const resourceOrgId = getResourceOrgId ? getResourceOrgId(request) : request.organizationId;
    const resourceTeamId = getResourceTeamId ? getResourceTeamId(request) : undefined;
    const resourceId = getResourceId(request);

    const resourceAttrs: Record<string, { string?: string }> = {
      organizationId: { string: resourceOrgId },
      teamId: { string: resourceTeamId ?? '' },
    };

    const entities = buildEntities(request);
    entities.push({
      entityType: `SquadLogic::${resourceType}`,
      entityId: resourceId,
      attributes: resourceAttrs,
    });

    const allowed = await authzAdapter.isAuthorized({
      principal: {
        entityType: 'SquadLogic::User',
        entityId: request.userId,
      },
      action: {
        actionType: 'SquadLogic::Action',
        actionId: action,
      },
      resource: {
        entityType: `SquadLogic::${resourceType}`,
        entityId: resourceId,
      },
      entities,
    });

    if (!allowed) {
      throw new ForbiddenError('You do not have permission to perform this action');
    }
  };
}

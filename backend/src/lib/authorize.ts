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

function buildEntities(
  request: FastifyRequest,
  roles: string[],
  principalTeamId: string,
): AuthorizationEntity[] {
  const entities: AuthorizationEntity[] = [];

  const userAttrs: Record<string, { string?: string }> = {
    organizationId: { string: request.organizationId },
    teamId: { string: principalTeamId },
    email: { string: request.userEmail || '' },
  };

  entities.push({
    entityType: 'SquadLogic::User',
    entityId: request.userId,
    attributes: userAttrs,
    parents: roles.map((group) => ({
      entityType: 'SquadLogic::Role',
      entityId: group,
    })),
  });

  for (const group of roles) {
    entities.push({
      entityType: 'SquadLogic::Role',
      entityId: group,
      attributes: {
        organizationId: { string: request.organizationId },
        teamId: { string: principalTeamId },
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
    const targetTeamId = getResourceTeamId ? getResourceTeamId(request) : undefined;
    const resourceId = getResourceId(request);

    const access = request.teamAccess ?? (await request.resolveTeamAccess());

    // Compatibility shim exclusively for standalone route unit tests that register
    // authPlugin without a TeamAuthorizationService and without an x-team-id header.
    // Never active in production, buildApp(), or any test providing TeamAuthorizationService or x-team-id.
    const isUnscopedLegacyTestHarness =
      process.env.NODE_ENV === 'test' &&
      !request.hasTeamAccessService &&
      !request.teamId &&
      !access.isOrgWide;

    let effectiveRole: string | undefined;
    let principalTeamId: string;
    let effectiveResourceTeamId: string;

    if (targetTeamId) {
      effectiveRole = access.resolveRole(targetTeamId);
      if (!effectiveRole && isUnscopedLegacyTestHarness && request.userRole) {
        effectiveRole = request.userRole;
      }
      if (!effectiveRole) {
        throw new ForbiddenError('You do not have permission to perform this action');
      }
      principalTeamId = targetTeamId;
      effectiveResourceTeamId = targetTeamId;
    } else if (access.orgRole) {
      effectiveRole = access.orgRole;
      principalTeamId = '';
      effectiveResourceTeamId = '';
    } else if (isUnscopedLegacyTestHarness && request.userRole) {
      effectiveRole = request.userRole;
      principalTeamId = '__test_unscoped__';
      effectiveResourceTeamId = '__test_unscoped__';
    } else {
      effectiveRole = undefined;
      principalTeamId = '';
      effectiveResourceTeamId = '';
    }

    const roles = effectiveRole ? [effectiveRole] : [];
    const resourceAttrs: Record<string, { string?: string }> = {
      organizationId: { string: resourceOrgId },
      teamId: { string: effectiveResourceTeamId },
    };

    const entities = buildEntities(request, roles, principalTeamId);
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

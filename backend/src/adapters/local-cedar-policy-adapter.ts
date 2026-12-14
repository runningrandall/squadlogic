import type {
  AuthorizationEntity,
  AuthorizationPort,
  AuthorizationRequest,
} from '../ports/authorization.js';

const VIEW_ONLY_ACTIONS = new Set(['View']);
const MANAGER_ACTIONS = new Set(['View', 'Create', 'Update']);
const FIELD_OPS_ACTIONS = new Set(['Create', 'Update']);

function getStringAttr(entity: AuthorizationEntity | undefined, key: string): string {
  return entity?.attributes?.[key]?.string ?? '';
}

function getPrincipalRoles(
  request: AuthorizationRequest,
  principalEntity: AuthorizationEntity | undefined,
): Set<string> {
  const roles = new Set<string>();
  if (request.principal.entityType === 'SquadLogic::Role') {
    roles.add(request.principal.entityId);
  }
  for (const parent of principalEntity?.parents ?? []) {
    if (parent.entityType === 'SquadLogic::Role') {
      roles.add(parent.entityId);
    }
  }
  return roles;
}

/**
 * In-memory Cedar policy evaluator mirroring the 11 static Cedar policies deployed
 * in `infra/lib/auth-stack.ts`. Used in local development and unit tests when
 * `POLICY_STORE_ID` is not configured.
 */
export class LocalCedarPolicyAdapter implements AuthorizationPort {
  async isAuthorized(request: AuthorizationRequest): Promise<boolean> {
    const entities = request.entities ?? [];
    const principalEntity = entities.find(
      (e) =>
        e.entityType === request.principal.entityType &&
        e.entityId === request.principal.entityId,
    );
    const resourceEntity = entities.find(
      (e) =>
        e.entityType === request.resource.entityType &&
        e.entityId === request.resource.entityId,
    );

    const roles = getPrincipalRoles(request, principalEntity);
    if (roles.size === 0) {
      return false;
    }

    // 1. PolicySuperAdmin: permit all actions on all resources
    if (roles.has('SuperAdmin')) {
      return true;
    }

    const principalOrgId = getStringAttr(principalEntity, 'organizationId');
    const resourceOrgId = getStringAttr(resourceEntity, 'organizationId');
    const orgMatches = principalOrgId.length > 0 && principalOrgId === resourceOrgId;
    if (!orgMatches) {
      return false;
    }

    const actionId = request.action.actionId;

    // 2. PolicyOrgAdmin: all actions within own org
    if (roles.has('OrgAdmin')) {
      return true;
    }

    // 3. PolicyOrgManager: View, Create, Update within own org
    if (roles.has('OrgManager') && MANAGER_ACTIONS.has(actionId)) {
      return true;
    }

    // 4. PolicyOrgUser: View only within own org
    if (roles.has('OrgUser') && VIEW_ONLY_ACTIONS.has(actionId)) {
      return true;
    }

    const principalTeamId = getStringAttr(principalEntity, 'teamId');
    const resourceTeamId = getStringAttr(resourceEntity, 'teamId');
    const teamMatches =
      resourceTeamId.length > 0 &&
      principalTeamId === resourceTeamId;

    if (!teamMatches) {
      return false;
    }

    // 5. PolicyTeamAdmin: all actions within own team
    if (roles.has('TeamAdmin')) {
      return true;
    }

    // 6. PolicyTeamManager: View, Create, Update within own team
    if (roles.has('TeamManager') && MANAGER_ACTIONS.has(actionId)) {
      return true;
    }

    // 7. PolicyTeamUser: View within own team
    if (roles.has('TeamUser') && VIEW_ONLY_ACTIONS.has(actionId)) {
      return true;
    }

    // 8. PolicyAthlete: View within own team
    if (roles.has('Athlete') && VIEW_ONLY_ACTIONS.has(actionId)) {
      return true;
    }

    // 9. PolicyRideLeaderView: View within own team
    if (roles.has('RideLeader') && VIEW_ONLY_ACTIONS.has(actionId)) {
      return true;
    }

    // 10. PolicyRideLeaderFieldOps: Create and Update on SquadLogic::Resource within own team
    if (
      roles.has('RideLeader') &&
      FIELD_OPS_ACTIONS.has(actionId) &&
      request.resource.entityType === 'SquadLogic::Resource'
    ) {
      return true;
    }

    // 11. PolicyParent: View within own team
    if (roles.has('Parent') && VIEW_ONLY_ACTIONS.has(actionId)) {
      return true;
    }

    return false;
  }
}

import { LocalCedarPolicyAdapter } from '../local-cedar-policy-adapter.js';
import type { AuthorizationRequest } from '../../ports/authorization.js';
import { trace } from '../../test-utils/trace.js';

function makeRequest(opts: {
  roles: string[];
  action: string;
  resourceType?: string;
  principalOrgId?: string;
  resourceOrgId?: string;
  principalTeamId?: string;
  resourceTeamId?: string;
  principalType?: 'SquadLogic::User' | 'SquadLogic::Role';
}): AuthorizationRequest {
  const resourceType = opts.resourceType ?? 'SquadLogic::Resource';
  const principalType = opts.principalType ?? 'SquadLogic::User';
  const principalId = principalType === 'SquadLogic::Role' ? (opts.roles[0] ?? 'Unknown') : 'user-1';

  return {
    principal: { entityType: principalType, entityId: principalId },
    action: { actionType: 'SquadLogic::Action', actionId: opts.action },
    resource: { entityType: resourceType, entityId: 'res-1' },
    entities: [
      {
        entityType: principalType,
        entityId: principalId,
        attributes: {
          organizationId: { string: opts.principalOrgId ?? 'org-1' },
          teamId: { string: opts.principalTeamId ?? '' },
          email: { string: 'user@example.com' },
        },
        parents:
          principalType === 'SquadLogic::User'
            ? opts.roles.map((r) => ({ entityType: 'SquadLogic::Role', entityId: r }))
            : [],
      },
      {
        entityType: resourceType,
        entityId: 'res-1',
        attributes: {
          organizationId: { string: opts.resourceOrgId ?? 'org-1' },
          teamId: { string: opts.resourceTeamId ?? '' },
        },
      },
    ],
  };
}

describe('LocalCedarPolicyAdapter', () => {
  const adapter = new LocalCedarPolicyAdapter();

  it('denies requests with no roles or missing entities', async () => {
    expect(await adapter.isAuthorized(makeRequest({ roles: [], action: 'View' }))).toBe(false);
    expect(
      await adapter.isAuthorized({
        principal: { entityType: 'SquadLogic::User', entityId: 'u1' },
        action: { actionType: 'SquadLogic::Action', actionId: 'View' },
        resource: { entityType: 'SquadLogic::Resource', entityId: 'r1' },
      }),
    ).toBe(false);
  });

  it('permits SuperAdmin for all actions across any organization', async () => {
    for (const action of ['View', 'Create', 'Update', 'Delete', 'Manage']) {
      expect(
        await adapter.isAuthorized(
          makeRequest({
            roles: ['SuperAdmin'],
            action,
            principalOrgId: '',
            resourceOrgId: 'org-other',
          }),
        ),
      ).toBe(true);
    }
  });

  it('supports Role entity directly as principal', async () => {
    expect(
      await adapter.isAuthorized(
        makeRequest({
          principalType: 'SquadLogic::Role',
          roles: ['SuperAdmin'],
          action: 'Delete',
        }),
      ),
    ).toBe(true);
  });

  it('denies cross-organization access for non-SuperAdmin roles', async () => {
    for (const role of [
      'OrgAdmin',
      'OrgManager',
      'OrgUser',
      'TeamAdmin',
      'TeamManager',
      'RideLeader',
      'TeamUser',
      'Parent',
      'Athlete',
    ]) {
      expect(
        await adapter.isAuthorized(
          makeRequest({
            roles: [role],
            action: 'View',
            principalOrgId: 'org-1',
            resourceOrgId: 'org-2',
          }),
        ),
      ).toBe(false);
    }
  });

  it('denies when principal organizationId is empty for non-SuperAdmin', async () => {
    expect(
      await adapter.isAuthorized(
        makeRequest({
          roles: ['OrgAdmin'],
          action: 'View',
          principalOrgId: '',
          resourceOrgId: '',
        }),
      ),
    ).toBe(false);
  });

  it('enforces OrgAdmin, OrgManager, and OrgUser action boundaries within own org', async () => {
    expect(await adapter.isAuthorized(makeRequest({ roles: ['OrgAdmin'], action: 'Delete' }))).toBe(true);

    expect(await adapter.isAuthorized(makeRequest({ roles: ['OrgManager'], action: 'View' }))).toBe(true);
    expect(await adapter.isAuthorized(makeRequest({ roles: ['OrgManager'], action: 'Create' }))).toBe(true);
    expect(await adapter.isAuthorized(makeRequest({ roles: ['OrgManager'], action: 'Update' }))).toBe(true);
    expect(await adapter.isAuthorized(makeRequest({ roles: ['OrgManager'], action: 'Delete' }))).toBe(false);

    expect(await adapter.isAuthorized(makeRequest({ roles: ['OrgUser'], action: 'View' }))).toBe(true);
    expect(await adapter.isAuthorized(makeRequest({ roles: ['OrgUser'], action: 'Create' }))).toBe(false);
  });

  it('enforces TeamAdmin, TeamManager, TeamUser, and Athlete policies with team isolation', async () => {
    // Matching team -> allowed
    expect(
      await adapter.isAuthorized(
        makeRequest({
          roles: ['TeamAdmin'],
          action: 'Delete',
          principalTeamId: 'team-1',
          resourceTeamId: 'team-1',
        }),
      ),
    ).toBe(true);

    // Cross-team -> denied
    expect(
      await adapter.isAuthorized(
        makeRequest({
          roles: ['TeamAdmin'],
          action: 'View',
          principalTeamId: 'team-1',
          resourceTeamId: 'team-2',
        }),
      ),
    ).toBe(false);

    // TeamManager: View/Create/Update allowed, Delete denied
    expect(
      await adapter.isAuthorized(
        makeRequest({
          roles: ['TeamManager'],
          action: 'Update',
          principalTeamId: 'team-1',
          resourceTeamId: 'team-1',
        }),
      ),
    ).toBe(true);
    expect(
      await adapter.isAuthorized(
        makeRequest({
          roles: ['TeamManager'],
          action: 'Delete',
          principalTeamId: 'team-1',
          resourceTeamId: 'team-1',
        }),
      ),
    ).toBe(false);

    // TeamUser & Athlete: View allowed within matching team, Create/Update denied
    expect(
      await adapter.isAuthorized(
        makeRequest({
          roles: ['TeamUser'],
          action: 'View',
          principalTeamId: 'team-1',
          resourceTeamId: 'team-1',
        }),
      ),
    ).toBe(true);
    expect(
      await adapter.isAuthorized(
        makeRequest({
          roles: ['TeamUser'],
          action: 'Create',
          principalTeamId: 'team-1',
          resourceTeamId: 'team-1',
        }),
      ),
    ).toBe(false);
    expect(
      await adapter.isAuthorized(
        makeRequest({
          roles: ['Athlete'],
          action: 'View',
          principalTeamId: 'team-1',
          resourceTeamId: 'team-1',
        }),
      ),
    ).toBe(true);
    expect(
      await adapter.isAuthorized(
        makeRequest({
          roles: ['Athlete'],
          action: 'Update',
          principalTeamId: 'team-1',
          resourceTeamId: 'team-1',
        }),
      ),
    ).toBe(false);
  });

  it('fails closed when principalTeamId or resourceTeamId is empty for all team-scoped roles', async () => {
    trace("FR-021-AC-2", "FR-021-AC-3", "FR-026-AC-1");
    for (const role of [
      'TeamAdmin',
      'TeamManager',
      'TeamUser',
      'Parent',
      'Athlete',
      'RideLeader',
    ]) {
      // Empty principalTeamId with concrete resourceTeamId -> denied
      expect(
        await adapter.isAuthorized(
          makeRequest({
            roles: [role],
            action: 'View',
            principalTeamId: '',
            resourceTeamId: 'team-1',
          }),
        ),
      ).toBe(false);

      // Concrete principalTeamId with empty resourceTeamId -> denied
      expect(
        await adapter.isAuthorized(
          makeRequest({
            roles: [role],
            action: 'View',
            principalTeamId: 'team-1',
            resourceTeamId: '',
          }),
        ),
      ).toBe(false);

      // Both empty -> denied (no wildcard bypass)
      expect(
        await adapter.isAuthorized(
          makeRequest({
            roles: [role],
            action: 'View',
            principalTeamId: '',
            resourceTeamId: '',
          }),
        ),
      ).toBe(false);
    }
  });

  it('enforces RideLeader View and FieldOps (Create/Update on Resource only; Delete denied)', async () => {
    expect(
      await adapter.isAuthorized(
        makeRequest({
          roles: ['RideLeader'],
          action: 'View',
          resourceType: 'SquadLogic::Athlete',
          principalTeamId: 'team-1',
          resourceTeamId: 'team-1',
        }),
      ),
    ).toBe(true);

    expect(
      await adapter.isAuthorized(
        makeRequest({
          roles: ['RideLeader'],
          action: 'Create',
          resourceType: 'SquadLogic::Resource',
          principalTeamId: 'team-1',
          resourceTeamId: 'team-1',
        }),
      ),
    ).toBe(true);

    expect(
      await adapter.isAuthorized(
        makeRequest({
          roles: ['RideLeader'],
          action: 'Update',
          resourceType: 'SquadLogic::Resource',
          principalTeamId: 'team-1',
          resourceTeamId: 'team-1',
        }),
      ),
    ).toBe(true);

    // Non-Resource entity denied for RideLeader write
    expect(
      await adapter.isAuthorized(
        makeRequest({
          roles: ['RideLeader'],
          action: 'Create',
          resourceType: 'SquadLogic::Organization',
          principalTeamId: 'team-1',
          resourceTeamId: 'team-1',
        }),
      ),
    ).toBe(false);

    // Delete always denied for RideLeader
    expect(
      await adapter.isAuthorized(
        makeRequest({
          roles: ['RideLeader'],
          action: 'Delete',
          resourceType: 'SquadLogic::Resource',
          principalTeamId: 'team-1',
          resourceTeamId: 'team-1',
        }),
      ),
    ).toBe(false);
  });

  it('enforces Parent View-only within own team and denies writes, cross-team, and cross-org access', async () => {
    trace("FR-026-AC-1");
    // Matching org & team: View allowed
    expect(
      await adapter.isAuthorized(
        makeRequest({
          roles: ['Parent'],
          action: 'View',
          principalOrgId: 'org-1',
          resourceOrgId: 'org-1',
          principalTeamId: 'team-1',
          resourceTeamId: 'team-1',
        }),
      ),
    ).toBe(true);

    // Matching org & team: Create/Update/Delete/Manage denied
    for (const action of ['Create', 'Update', 'Delete', 'Manage']) {
      expect(
        await adapter.isAuthorized(
          makeRequest({
            roles: ['Parent'],
            action,
            principalOrgId: 'org-1',
            resourceOrgId: 'org-1',
            principalTeamId: 'team-1',
            resourceTeamId: 'team-1',
          }),
        ),
      ).toBe(false);
    }

    // Cross-team: View denied
    expect(
      await adapter.isAuthorized(
        makeRequest({
          roles: ['Parent'],
          action: 'View',
          principalOrgId: 'org-1',
          resourceOrgId: 'org-1',
          principalTeamId: 'team-1',
          resourceTeamId: 'team-2',
        }),
      ),
    ).toBe(false);

    // Cross-org: View denied even with matching teamId
    expect(
      await adapter.isAuthorized(
        makeRequest({
          roles: ['Parent'],
          action: 'View',
          principalOrgId: 'org-1',
          resourceOrgId: 'org-2',
          principalTeamId: 'team-1',
          resourceTeamId: 'team-1',
        }),
      ),
    ).toBe(false);
  });
});

import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import { TeamAuthorizationService } from '../../application/team-authorization-service.js';
import type { TeamMember } from '../../domain/team-member.js';
import type { UserTeamAccess } from '../../domain/user-team-access.js';
import { trace } from '../../test-utils/trace.js';
import authPlugin from '../auth.js';
import errorHandlerPlugin from '../errors.js';
import {
  ALL_TEAM_READ_ROLES,
  assertHasAnyEligibleRole,
  authorizePersonAccess,
  authorizeTeamAction,
  COACH_ROLES,
  listScopedDirectoryPeople,
  loadAllPages,
  loadDirectoryTeamMemberships,
  loadTeamActiveMemberIds,
  MANAGER_ROLES,
  ORG_ADMIN_ROLES,
  ORG_EDITOR_ROLES,
  paginateFilteredItems,
  TEAM_ADMIN_ROLES,
} from '../team-scoping.js';

function createTeamAuthService(rows: UserTeamAccess[]): TeamAuthorizationService {
  return new TeamAuthorizationService({
    listByUser: vi.fn(async (orgId: string, userId: string) =>
      rows.filter((r) => r.organizationId === orgId && r.userId === userId),
    ),
    listByTeam: vi.fn(),
    getByUserAndTeam: vi.fn(),
    upsert: vi.fn(),
    softRevoke: vi.fn(),
  });
}

function makeAccessRow(
  userId: string,
  teamId: string,
  role: UserTeamAccess['role'],
  status: 'active' | 'revoked' = 'active',
): UserTeamAccess {
  return {
    organizationId: 'org-1',
    userId,
    teamId,
    role,
    status,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function makeTeamMember(overrides: Partial<TeamMember>): TeamMember {
  return {
    teamMemberId: 'tm-1',
    teamId: 'team-a',
    organizationId: 'org-1',
    memberId: 'ath-1',
    memberType: 'athlete',
    role: 'player',
    jerseyNumber: null,
    status: 'active',
    joinedAt: '2026-01-01T00:00:00.000Z',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('team-scoping helpers', () => {
  it('loadAllPages iterates across cursors and handles undefined pages safely', async () => {
    const fetchPage = vi
      .fn()
      .mockResolvedValueOnce({ items: ['a', 'b'], cursor: 'p2' })
      .mockResolvedValueOnce({ items: ['c'], cursor: undefined });

    await expect(loadAllPages(fetchPage)).resolves.toEqual(['a', 'b', 'c']);
    expect(fetchPage).toHaveBeenCalledTimes(2);

    const emptyFetch = vi.fn().mockResolvedValueOnce(undefined);
    await expect(loadAllPages(emptyFetch)).resolves.toEqual([]);
  });

  it('paginateFilteredItems slices items with offset cursors and handles empty lists', () => {
    expect(paginateFilteredItems(['a', 'b', 'c'], { limit: 2 })).toEqual({
      items: ['a', 'b'],
      cursor: '2',
    });
    expect(paginateFilteredItems(['a', 'b', 'c'], { cursor: '2', limit: 2 })).toEqual({
      items: ['c'],
      cursor: undefined,
    });
    expect(paginateFilteredItems([], {})).toEqual({
      items: [],
      cursor: undefined,
    });
  });

  it('loadTeamActiveMemberIds separates active athletes and coaches and ignores inactive rows', async () => {
    const repo = {
      listByTeam: vi.fn().mockResolvedValue({
        items: [
          makeTeamMember({ memberId: 'ath-1', memberType: 'athlete', status: 'active' }),
          makeTeamMember({ memberId: 'ath-2', memberType: 'athlete', status: 'inactive' }),
          makeTeamMember({ memberId: 'coach-1', memberType: 'coach', role: 'head_coach', status: 'active' }),
          makeTeamMember({ memberId: 'coach-2', memberType: 'coach', role: 'assistant_coach', status: 'inactive' }),
        ],
      }),
    };

    const result = await loadTeamActiveMemberIds(repo, 'org-1', 'team-a');
    expect([...result.athleteIds]).toEqual(['ath-1']);
    expect([...result.coachIds]).toEqual(['coach-1']);
  });

  it('loadDirectoryTeamMemberships performs bounded per-team lookups, dedupes, and supports ensureTeamId', async () => {
    trace("FR-018-AC-1", "NFR-006-AC-1");
    const teamRepo = {
      listByOrganization: vi.fn().mockResolvedValue({
        items: [{ teamId: 'team-a', name: 'Varsity A' }],
      }),
    };
    const teamMemberRepo = {
      listByTeam: vi.fn(async (_orgId: string, teamId: string) => {
        if (teamId === 'team-a') {
          return {
            items: [
              makeTeamMember({ teamId: 'team-a', memberId: 'coach-maya', memberType: 'coach', role: 'head_coach' }),
              makeTeamMember({ teamId: 'team-a', memberId: 'coach-maya', memberType: 'coach', role: 'head_coach' }),
              makeTeamMember({ teamId: 'team-a', memberId: 'ath-1', memberType: 'athlete', role: 'player' }),
            ],
          };
        }
        return {
          items: [
            makeTeamMember({ teamId: 'team-b', memberId: 'coach-maya', memberType: 'coach', role: 'assistant_coach' }),
          ],
        };
      }),
    };

    const result = await loadDirectoryTeamMemberships({
      organizationId: 'org-1',
      ensureTeamId: 'team-b',
      teamRepo,
      teamMemberRepo,
      memberType: 'coach',
    });

    expect(teamMemberRepo.listByTeam).toHaveBeenCalledTimes(2);
    expect(result.membershipsByMemberId.get('coach-maya')).toEqual([
      { teamId: 'team-a', teamName: 'Varsity A', role: 'head_coach', status: 'active' },
      { teamId: 'team-b', teamName: 'team-b', role: 'assistant_coach', status: 'active' },
    ]);
  });

  it('assertHasAnyEligibleRole, authorizeTeamAction, and authorizePersonAccess enforce per-team and hybrid roles', async () => {
    trace("FR-021-AC-2", "FR-021-AC-3", "FR-018-AC-3");
    const teamAuthService = createTeamAuthService([
      makeAccessRow('multi-user', 'team-b', 'RideLeader'),
      makeAccessRow('multi-user', 'team-a', 'TeamAdmin'),
      makeAccessRow('hybrid-user', 'team-a', 'TeamAdmin'),
      makeAccessRow('revoked-user', 'team-a', 'TeamAdmin', 'revoked'),
    ]);

    const teamMemberRepo = {
      listByMember: vi.fn(async (_orgId: string, memberId: string) => {
        if (memberId === 'ath-shared') {
          return {
            items: [
              makeTeamMember({ teamId: 'team-b', memberId: 'ath-shared', status: 'active' }),
              makeTeamMember({ teamId: 'team-a', memberId: 'ath-shared', status: 'active' }),
              makeTeamMember({ teamId: 'team-c', memberId: 'ath-shared', status: 'inactive' }),
            ],
          };
        }
        if (memberId === 'ath-b-only') {
          return {
            items: [makeTeamMember({ teamId: 'team-b', memberId: 'ath-b-only', status: 'active' })],
          };
        }
        return { items: [] };
      }),
    };

    const app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin, { teamAuthorizationService: teamAuthService });

    app.get('/eligible', async (req) => assertHasAnyEligibleRole(req, MANAGER_ROLES));
    app.get('/team-action/:teamId', async (req) => {
      const role = await authorizeTeamAction(req, {
        teamId: (req.params as { teamId: string }).teamId,
        allowedRoles: MANAGER_ROLES,
        cedarAction: 'Update',
      });
      return { role };
    });
    app.put('/person/:memberId', async (req) =>
      authorizePersonAccess(req, {
        memberId: (req.params as { memberId: string }).memberId,
        allowedRoles: MANAGER_ROLES,
        teamMemberRepo,
        cedarAction: 'Update',
      }),
    );

    // Best rank team selected for multi-team user (team-a TeamAdmin > team-b RideLeader)
    const eligibleRes = await app.inject({
      method: 'GET',
      url: '/eligible',
      headers: { 'x-organization-id': 'org-1', 'x-user-id': 'multi-user', 'x-user-role': 'TeamAdmin' },
    });
    expect(eligibleRes.statusCode).toBe(200);
    expect(eligibleRes.json().representativeTeamId).toBe('team-a');

    // Revoked user fails pre-check with 403
    const revokedRes = await app.inject({
      method: 'GET',
      url: '/eligible',
      headers: { 'x-organization-id': 'org-1', 'x-user-id': 'revoked-user', 'x-user-role': 'TeamAdmin', 'x-team-id': 'team-a' },
    });
    expect(revokedRes.statusCode).toBe(403);

    // Hybrid OrgUser + TeamAdmin on team-a can update ath-shared (via team-a) but NOT ath-b-only
    const hybridOk = await app.inject({
      method: 'PUT',
      url: '/person/ath-shared',
      headers: { 'x-organization-id': 'org-1', 'x-user-id': 'hybrid-user', 'x-user-groups': 'OrgUser,TeamAdmin' },
    });
    expect(hybridOk.statusCode).toBe(200);
    expect(hybridOk.json()).toEqual({ effectiveRole: 'TeamAdmin', matchedTeamId: 'team-a' });

    const hybridDenied = await app.inject({
      method: 'PUT',
      url: '/person/ath-b-only',
      headers: { 'x-organization-id': 'org-1', 'x-user-id': 'hybrid-user', 'x-user-groups': 'OrgUser,TeamAdmin' },
    });
    expect(hybridDenied.statusCode).toBe(403);

    // Revoked user calling person endpoint gets 403
    const revokedPerson = await app.inject({
      method: 'PUT',
      url: '/person/ath-shared',
      headers: { 'x-organization-id': 'org-1', 'x-user-id': 'revoked-user', 'x-user-role': 'TeamAdmin' },
    });
    expect(revokedPerson.statusCode).toBe(403);

    // Team action succeeds on team-a, fails on team-b
    expect(
      (await app.inject({
        method: 'GET',
        url: '/team-action/team-a',
        headers: { 'x-organization-id': 'org-1', 'x-user-id': 'multi-user', 'x-user-role': 'TeamAdmin' },
      })).statusCode,
    ).toBe(200);
    expect(
      (await app.inject({
        method: 'GET',
        url: '/team-action/team-b',
        headers: { 'x-organization-id': 'org-1', 'x-user-id': 'multi-user', 'x-user-role': 'TeamAdmin' },
      })).statusCode,
    ).toBe(403);

    await app.close();
  });

  it('listScopedDirectoryPeople handles org-wide, unassigned, team-filtered, empty, and unauthorized queries', async () => {
    trace("FR-018-AC-1", "FR-018-AC-2", "FR-018-AC-3", "FR-018-AC-4", "NFR-006-AC-1");
    const teamAuthService = createTeamAuthService([
      makeAccessRow('team-a-admin', 'team-a', 'TeamAdmin'),
      makeAccessRow('empty-team-user', 'team-empty', 'TeamAdmin'),
    ]);

    const people = [
      { id: 'p-a', name: 'Alice' },
      { id: 'p-b', name: 'Bob' },
      { id: 'p-unassigned', name: 'Una' },
    ];
    const teamRepo = {
      listByOrganization: vi.fn().mockResolvedValue({
        items: [
          { teamId: 'team-a', name: 'Team Alpha' },
          { teamId: 'team-b', name: 'Team Bravo' },
          { teamId: 'team-empty', name: 'Team Empty' },
        ],
      }),
    };
    const teamMemberRepo = {
      listByTeam: vi.fn(async (_orgId: string, teamId: string) => {
        if (teamId === 'team-a') {
          return { items: [makeTeamMember({ teamId: 'team-a', memberId: 'p-a', memberType: 'athlete' })] };
        }
        if (teamId === 'team-b') {
          return { items: [makeTeamMember({ teamId: 'team-b', memberId: 'p-b', memberType: 'athlete' })] };
        }
        return { items: [] };
      }),
    };

    const app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin, { teamAuthorizationService: teamAuthService });

    app.get<{ Querystring: { teamId?: string; cursor?: string; limit?: string } }>(
      '/dir',
      async (req) =>
        listScopedDirectoryPeople({
          request: req,
          memberType: 'athlete',
          resourceId: 'athletes',
          teamIdQuery: req.query.teamId,
          cursor: req.query.cursor,
          limit: req.query.limit ? parseInt(req.query.limit, 10) : undefined,
          getPersonId: (p) => p.id,
          listPage: async () => ({ items: people, cursor: undefined }),
          teamRepo,
          teamMemberRepo,
        }),
    );

    // OrgAdmin gets all with badges
    const orgRes = await app.inject({
      method: 'GET',
      url: '/dir?teamId=all',
      headers: { 'x-organization-id': 'org-1', 'x-user-id': 'org-admin', 'x-user-role': 'OrgAdmin' },
    });
    expect(orgRes.statusCode).toBe(200);
    expect(orgRes.json().items).toHaveLength(3);
    expect(orgRes.json().items[0].teamMemberships).toEqual([
      { teamId: 'team-a', teamName: 'Team Alpha', role: 'player', status: 'active' },
    ]);

    // OrgAdmin ?teamId=unassigned returns only p-unassigned
    const unassignedRes = await app.inject({
      method: 'GET',
      url: '/dir?teamId=unassigned',
      headers: { 'x-organization-id': 'org-1', 'x-user-id': 'org-admin', 'x-user-role': 'OrgAdmin' },
    });
    expect(unassignedRes.statusCode).toBe(200);
    expect(unassignedRes.json().items.map((i: { id: string }) => i.id)).toEqual(['p-unassigned']);

    // OrgAdmin ?teamId=team-a returns only p-a
    const orgTeamA = await app.inject({
      method: 'GET',
      url: '/dir?teamId=team-a',
      headers: { 'x-organization-id': 'org-1', 'x-user-id': 'org-admin', 'x-user-role': 'OrgAdmin' },
    });
    expect(orgTeamA.statusCode).toBe(200);
    expect(orgTeamA.json().items.map((i: { id: string }) => i.id)).toEqual(['p-a']);

    // TeamAdmin on team-a gets only p-a
    const teamARes = await app.inject({
      method: 'GET',
      url: '/dir',
      headers: { 'x-organization-id': 'org-1', 'x-user-id': 'team-a-admin', 'x-user-role': 'TeamAdmin' },
    });
    expect(teamARes.statusCode).toBe(200);
    expect(teamARes.json().items.map((i: { id: string }) => i.id)).toEqual(['p-a']);

    // TeamAdmin on team-empty gets [] without calling listPage
    const emptyRes = await app.inject({
      method: 'GET',
      url: '/dir',
      headers: { 'x-organization-id': 'org-1', 'x-user-id': 'empty-team-user', 'x-user-role': 'TeamAdmin' },
    });
    expect(emptyRes.statusCode).toBe(200);
    expect(emptyRes.json().items).toEqual([]);

    // TeamAdmin on team-a querying team-b or unassigned -> 403
    expect(
      (await app.inject({
        method: 'GET',
        url: '/dir?teamId=team-b',
        headers: { 'x-organization-id': 'org-1', 'x-user-id': 'team-a-admin', 'x-user-role': 'TeamAdmin' },
      })).statusCode,
    ).toBe(403);
    expect(
      (await app.inject({
        method: 'GET',
        url: '/dir?teamId=unassigned',
        headers: { 'x-organization-id': 'org-1', 'x-user-id': 'team-a-admin', 'x-user-role': 'TeamAdmin' },
      })).statusCode,
    ).toBe(403);

    // Zero-team user gets empty list
    const noTeamRes = await app.inject({
      method: 'GET',
      url: '/dir',
      headers: { 'x-organization-id': 'org-1', 'x-user-id': 'nobody', 'x-user-role': 'TeamAdmin' },
    });
    expect(noTeamRes.statusCode).toBe(200);
    expect(noTeamRes.json().items).toEqual([]);

    // Confirm ALL_TEAM_READ_ROLES contains expected read roles
    expect(ALL_TEAM_READ_ROLES).toContain('Parent');
    expect(ALL_TEAM_READ_ROLES).toContain('Athlete');

    await app.close();
  });

  it('includes Parent and Athlete in ALL_TEAM_READ_ROLES while rejecting staff write actions with 403', async () => {
    trace("FR-026-AC-1");
    expect(ALL_TEAM_READ_ROLES).toContain('Parent');
    expect(ALL_TEAM_READ_ROLES).toContain('Athlete');

    for (const staffRoleList of [
      COACH_ROLES,
      MANAGER_ROLES,
      TEAM_ADMIN_ROLES,
      ORG_EDITOR_ROLES,
      ORG_ADMIN_ROLES,
    ]) {
      expect(staffRoleList).not.toContain('Parent');
      expect(staffRoleList).not.toContain('Athlete');
    }

    const app = Fastify();
    await app.register(errorHandlerPlugin);
    await app.register(authPlugin, {
      teamAuthorizationService: createTeamAuthService([
        makeAccessRow('parent-1', 'team-a', 'Parent'),
        makeAccessRow('athlete-1', 'team-a', 'Athlete'),
      ]),
    });

    app.get('/team-read/:teamId', async (request) => {
      const { teamId } = request.params as { teamId: string };
      const role = await authorizeTeamAction(request, {
        teamId,
        allowedRoles: ALL_TEAM_READ_ROLES,
        cedarAction: 'View',
      });
      return { role };
    });

    app.post('/team-write/:teamId', async (request) => {
      const { teamId } = request.params as { teamId: string };
      const role = await authorizeTeamAction(request, {
        teamId,
        allowedRoles: COACH_ROLES,
        cedarAction: 'Update',
      });
      return { role };
    });

    // Parent and Athlete can read their assigned team
    const parentRead = await app.inject({
      method: 'GET',
      url: '/team-read/team-a',
      headers: { 'x-organization-id': 'org-1', 'x-user-id': 'parent-1', 'x-user-role': 'Parent' },
    });
    expect(parentRead.statusCode).toBe(200);
    expect(parentRead.json().role).toBe('Parent');

    const athleteRead = await app.inject({
      method: 'GET',
      url: '/team-read/team-a',
      headers: { 'x-organization-id': 'org-1', 'x-user-id': 'athlete-1', 'x-user-role': 'Athlete' },
    });
    expect(athleteRead.statusCode).toBe(200);
    expect(athleteRead.json().role).toBe('Athlete');

    // Parent and Athlete are rejected with 403 on staff write routes
    const parentWrite = await app.inject({
      method: 'POST',
      url: '/team-write/team-a',
      headers: { 'x-organization-id': 'org-1', 'x-user-id': 'parent-1', 'x-user-role': 'Parent' },
    });
    expect(parentWrite.statusCode).toBe(403);

    const athleteWrite = await app.inject({
      method: 'POST',
      url: '/team-write/team-a',
      headers: { 'x-organization-id': 'org-1', 'x-user-id': 'athlete-1', 'x-user-role': 'Athlete' },
    });
    expect(athleteWrite.statusCode).toBe(403);

    await app.close();
  });
});

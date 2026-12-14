import type { FastifyRequest } from 'fastify';
import { getTeamCapabilityRank, type UserRole } from '../domain/auth.js';
import type { ListResult } from '../domain/pagination.js';
import type { TeamMember } from '../domain/team-member.js';
import type { TeamAccessContext } from '../domain/user-team-access.js';
import type { TeamMemberRepository } from '../ports/team-member-repository.js';
import type { TeamRepository } from '../ports/team-repository.js';
import { requirePermission } from './authorize.js';
import { ForbiddenError } from './errors.js';
import { requireTeamRole } from './middleware.js';

export const ALL_TEAM_READ_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'OrgUser',
  'TeamAdmin',
  'TeamManager',
  'RideLeader',
  'TeamUser',
  'Parent',
  'Athlete',
] as const;

export const COACH_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
  'RideLeader',
] as const;

export const MANAGER_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
] as const;

export const TEAM_ADMIN_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'TeamAdmin',
] as const;

export const ORG_EDITOR_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
] as const;

export const ORG_ADMIN_ROLES = ['SuperAdmin', 'OrgAdmin'] as const;

export type CedarAction = 'View' | 'Create' | 'Update' | 'Delete';

export interface DirectoryTeamMembership {
  teamId: string;
  teamName: string;
  role: TeamMember['role'];
  status: TeamMember['status'];
}

export async function loadAllPages<T>(
  fetchPage: (cursor?: string) => Promise<{ items: T[]; cursor?: string } | undefined>,
): Promise<T[]> {
  const items: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await fetchPage(cursor);
    if (!page || !Array.isArray(page.items)) {
      break;
    }
    items.push(...page.items);
    cursor = page.cursor;
  } while (cursor);
  return items;
}

export async function resolveRequestTeamAccess(
  request: FastifyRequest,
): Promise<TeamAccessContext> {
  return request.teamAccess ?? (await request.resolveTeamAccess());
}

/**
 * Verifies the caller has at least one role in `allowedRoles` (org-wide or on
 * at least one authorized team) BEFORE querying a direct-ID resource. Prevents
 * lower-privileged users from probing resource existence.
 */
export async function assertHasAnyEligibleRole(
  request: FastifyRequest,
  allowedRoles: readonly string[],
): Promise<{ access: TeamAccessContext; representativeTeamId?: string }> {
  const access = await resolveRequestTeamAccess(request);
  if (access.orgRole && allowedRoles.includes(access.orgRole)) {
    return { access, representativeTeamId: undefined };
  }

  let bestTeamId: string | undefined;
  let bestRank = Number.POSITIVE_INFINITY;
  for (const teamId of access.authorizedTeamIds) {
    const role = access.resolveRole(teamId);
    if (role && allowedRoles.includes(role)) {
      const rank = getTeamCapabilityRank(role);
      if (rank < bestRank) {
        bestRank = rank;
        bestTeamId = teamId;
      }
    }
  }

  if (bestTeamId) {
    return { access, representativeTeamId: bestTeamId };
  }

  throw new ForbiddenError(`One of [${allowedRoles.join(', ')}] role required`);
}

/**
 * Enforces both `requireTeamRole` and Cedar `requirePermission` against a
 * resolved target `teamId` and returns the caller's effective role on that team.
 */
export async function authorizeTeamAction(
  request: FastifyRequest,
  params: {
    teamId: string | undefined;
    allowedRoles: readonly string[];
    cedarAction?: CedarAction;
    resourceId?: string;
  },
): Promise<UserRole> {
  const { teamId, allowedRoles, cedarAction, resourceId } = params;
  await requireTeamRole(allowedRoles, () => teamId)(request);

  if (cedarAction && teamId) {
    await requirePermission(
      cedarAction,
      'Resource',
      () => resourceId ?? teamId,
      undefined,
      () => teamId,
    )(request);
  }

  const access = await resolveRequestTeamAccess(request);
  return access.resolveRole(teamId)!;
}

/**
 * Authorizes access to a single person (athlete or coach) across authorized teams.
 * Org-wide callers holding a qualifying `orgRole` pass immediately; team-scoped or
 * hybrid callers must share at least one active `TeamMember` team where their
 * effective role is in `allowedRoles`.
 */
export async function authorizePersonAccess(
  request: FastifyRequest,
  params: {
    memberId: string;
    allowedRoles: readonly string[];
    teamMemberRepo: Pick<TeamMemberRepository, 'listByMember'>;
    cedarAction?: CedarAction;
    resourceId?: string;
  },
): Promise<{ effectiveRole: UserRole; matchedTeamId?: string }> {
  const { memberId, allowedRoles, teamMemberRepo, cedarAction, resourceId } = params;
  const access = await resolveRequestTeamAccess(request);

  if (access.orgRole && allowedRoles.includes(access.orgRole)) {
    if (cedarAction) {
      await requirePermission(
        cedarAction,
        'Resource',
        () => resourceId ?? memberId,
      )(request);
    }
    return { effectiveRole: access.orgRole, matchedTeamId: undefined };
  }

  if (access.authorizedTeamIds.length === 0) {
    throw new ForbiddenError('You do not have access to this person');
  }

  const memberships = await loadAllPages((cursor) =>
    teamMemberRepo.listByMember(request.organizationId, memberId, { limit: 200, cursor }),
  );

  let bestTeamId: string | undefined;
  let bestRole: UserRole | undefined;
  let bestRank = Number.POSITIVE_INFINITY;

  for (const membership of memberships) {
    if (membership.status !== 'active') continue;
    const role = access.resolveRole(membership.teamId);
    if (!role || !allowedRoles.includes(role)) continue;
    const rank = getTeamCapabilityRank(role);
    if (rank < bestRank) {
      bestRank = rank;
      bestTeamId = membership.teamId;
      bestRole = role;
    }
  }

  if (!bestTeamId || !bestRole) {
    throw new ForbiddenError('You do not have access to this person');
  }

  if (cedarAction) {
    await requirePermission(
      cedarAction,
      'Resource',
      () => resourceId ?? memberId,
      undefined,
      () => bestTeamId,
    )(request);
  }

  return { effectiveRole: bestRole, matchedTeamId: bestTeamId };
}

/**
 * Loads all active athlete and coach IDs assigned to a single team via
 * `TeamMemberRepository.listByTeam`.
 */
export async function loadTeamActiveMemberIds(
  teamMemberRepo: Pick<TeamMemberRepository, 'listByTeam'>,
  organizationId: string,
  teamId: string,
): Promise<{ athleteIds: Set<string>; coachIds: Set<string> }> {
  const members = await loadAllPages((cursor) =>
    teamMemberRepo.listByTeam(organizationId, teamId, { limit: 200, cursor }),
  );

  const athleteIds = new Set<string>();
  const coachIds = new Set<string>();
  for (const member of members) {
    if (member.status !== 'active') continue;
    if (member.memberType === 'athlete') {
      athleteIds.add(member.memberId);
    } else if (member.memberType === 'coach') {
      coachIds.add(member.memberId);
    }
  }

  return { athleteIds, coachIds };
}

/**
 * Performs bounded per-team batch lookups (O(T) queries where T = team count,
 * 0 N+1 per-person queries) to build active `teamMemberships` badges for a
 * people directory (`athletes` or `coaches`).
 */
export async function loadDirectoryTeamMemberships(params: {
  organizationId: string;
  teamIds?: string[];
  ensureTeamId?: string;
  teamRepo: Pick<TeamRepository, 'listByOrganization'>;
  teamMemberRepo: Pick<TeamMemberRepository, 'listByTeam'>;
  memberType: 'athlete' | 'coach';
}): Promise<{
  membershipsByMemberId: Map<string, DirectoryTeamMembership[]>;
  allTeamIds: string[];
}> {
  const { organizationId, teamIds, ensureTeamId, teamRepo, teamMemberRepo, memberType } = params;

  const orgTeams = await loadAllPages((cursor) =>
    teamRepo.listByOrganization(organizationId, { limit: 200, cursor }),
  );
  const teamNameById = new Map<string, string>();
  for (const team of orgTeams) {
    teamNameById.set(team.teamId, team.name);
  }

  const targetTeamIds = teamIds
    ? [...new Set(teamIds)]
    : orgTeams.map((t) => t.teamId);

  if (ensureTeamId && !targetTeamIds.includes(ensureTeamId)) {
    targetTeamIds.push(ensureTeamId);
  }

  const perTeamMembers = await Promise.all(
    targetTeamIds.map((teamId) =>
      loadAllPages((cursor) =>
        teamMemberRepo.listByTeam(organizationId, teamId, { limit: 200, cursor }),
      ),
    ),
  );

  const membershipsByMemberId = new Map<string, DirectoryTeamMembership[]>();
  const seenKeys = new Set<string>();

  for (const members of perTeamMembers) {
    for (const member of members) {
      if (member.status !== 'active' || member.memberType !== memberType) continue;
      const dedupeKey = `${member.memberId}:${member.teamId}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      const list = membershipsByMemberId.get(member.memberId) ?? [];
      list.push({
        teamId: member.teamId,
        teamName: teamNameById.get(member.teamId) ?? member.teamId,
        role: member.role,
        status: member.status,
      });
      membershipsByMemberId.set(member.memberId, list);
    }
  }

  return {
    membershipsByMemberId,
    allTeamIds: orgTeams.map((t) => t.teamId),
  };
}

/**
 * Resolves a team-scoped and badge-enriched directory list (`GET /athletes` or
 * `GET /coaches`) using bounded batch lookups (0 N+1 per-person queries).
 */
export async function listScopedDirectoryPeople<T>(params: {
  request: FastifyRequest;
  memberType: 'athlete' | 'coach';
  resourceId: 'athletes' | 'coaches';
  teamIdQuery?: string;
  cursor?: string;
  limit?: number;
  getPersonId: (person: T) => string;
  listPage: (options: { cursor?: string; limit?: number }) => Promise<ListResult<T>>;
  teamRepo: Pick<TeamRepository, 'listByOrganization'>;
  teamMemberRepo: Pick<TeamMemberRepository, 'listByTeam'>;
}): Promise<ListResult<T & { teamMemberships: DirectoryTeamMembership[] }>> {
  const {
    request,
    memberType,
    resourceId,
    teamIdQuery,
    cursor,
    limit,
    getPersonId,
    listPage,
    teamRepo,
    teamMemberRepo,
  } = params;

  const access = await resolveRequestTeamAccess(request);
  const rawTeamId = teamIdQuery?.trim() || undefined;
  const filter = !rawTeamId || rawTeamId === 'all' ? 'all' : rawTeamId;

  if (filter === 'unassigned') {
    if (!access.isOrgWide) {
      throw new ForbiddenError('Only organization-wide users may view unassigned members');
    }
    await requirePermission('View', 'Resource', () => resourceId)(request);
  } else if (filter !== 'all') {
    await authorizeTeamAction(request, {
      teamId: filter,
      allowedRoles: ALL_TEAM_READ_ROLES,
      cedarAction: 'View',
      resourceId,
    });
  } else if (access.isOrgWide) {
    await requirePermission('View', 'Resource', () => resourceId)(request);
  } else if (access.authorizedTeamIds.length > 0) {
    await requirePermission(
      'View',
      'Resource',
      () => resourceId,
      undefined,
      () => access.authorizedTeamIds[0],
    )(request);
  } else {
    return { items: [], cursor: undefined };
  }

  // Org-wide unfiltered listing preserves native pagination and enriches the page in batch.
  if (access.isOrgWide && filter === 'all') {
    const page = await listPage({ cursor, limit });
    if (page.items.length === 0) {
      return { items: [], cursor: page.cursor };
    }
    const { membershipsByMemberId } = await loadDirectoryTeamMemberships({
      organizationId: request.organizationId,
      teamRepo,
      teamMemberRepo,
      memberType,
    });
    return {
      items: page.items.map((person) => ({
        ...person,
        teamMemberships: membershipsByMemberId.get(getPersonId(person)) ?? [],
      })),
      cursor: page.cursor,
    };
  }

  // Org-wide unassigned listing: zero active TeamMember rows.
  if (filter === 'unassigned') {
    const [{ membershipsByMemberId }, allPeople] = await Promise.all([
      loadDirectoryTeamMemberships({
        organizationId: request.organizationId,
        teamRepo,
        teamMemberRepo,
        memberType,
      }),
      loadAllPages((c) => listPage({ limit: 200, cursor: c })),
    ]);

    const unassigned = allPeople
      .filter((person) => (membershipsByMemberId.get(getPersonId(person))?.length ?? 0) === 0)
      .map((person) => ({
        ...person,
        teamMemberships: [] as DirectoryTeamMembership[],
      }));
    return paginateFilteredItems(unassigned, { cursor, limit });
  }

  // Team-filtered or team-scoped caller: intersect against active TeamMember rows.
  const filterTeamSet = new Set(filter !== 'all' ? [filter] : access.authorizedTeamIds);
  const { membershipsByMemberId } = await loadDirectoryTeamMemberships({
    organizationId: request.organizationId,
    teamIds: access.isOrgWide ? undefined : access.authorizedTeamIds,
    ensureTeamId: filter !== 'all' ? filter : undefined,
    teamRepo,
    teamMemberRepo,
    memberType,
  });

  const allowedMemberIds = new Set<string>();
  for (const [memberId, memberships] of membershipsByMemberId.entries()) {
    if (memberships.some((m) => filterTeamSet.has(m.teamId))) {
      allowedMemberIds.add(memberId);
    }
  }

  if (allowedMemberIds.size === 0) {
    return { items: [], cursor: undefined };
  }

  const allPeople = await loadAllPages((c) => listPage({ limit: 200, cursor: c }));
  const matched = allPeople
    .filter((person) => allowedMemberIds.has(getPersonId(person)))
    .map((person) => ({
      ...person,
      teamMemberships: membershipsByMemberId.get(getPersonId(person)) ?? [],
    }));

  return paginateFilteredItems(matched, { cursor, limit });
}

/**
 * Slices a filtered in-memory list using simple integer offset cursors so
 * filtered collection endpoints return non-empty authorized pages.
 */
export function paginateFilteredItems<T>(
  items: T[],
  options?: { cursor?: string; limit?: number },
): ListResult<T> {
  const rawOffset = options?.cursor ? parseInt(options.cursor, 10) : 0;
  const offset = Number.isFinite(rawOffset) && rawOffset > 0 ? rawOffset : 0;
  const limit =
    options?.limit && Number.isFinite(options.limit) && options.limit > 0
      ? options.limit
      : items.length || 25;

  const pageItems = items.slice(offset, offset + limit);
  const nextOffset = offset + pageItems.length;
  const cursor = nextOffset < items.length ? String(nextOffset) : undefined;

  return { items: pageItems, cursor };
}

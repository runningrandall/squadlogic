import {
  createTeamAccessContext,
  TeamAuthorizationService,
} from '../team-authorization-service.js';
import type { UserTeamAccess } from '../../domain/user-team-access.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../lib/errors.js';
import type { IdentityProviderPort } from '../../ports/identity-provider.js';
import type { TeamRepository } from '../../ports/team-repository.js';
import type { UserTeamAccessRepository } from '../../ports/user-team-access-repository.js';
import { trace } from '../../test-utils/trace.js';

const makeRow = (
  overrides: Partial<UserTeamAccess> = {},
): UserTeamAccess => ({
  organizationId: 'org-1',
  userId: 'user-1',
  teamId: 'team-a',
  role: 'TeamAdmin',
  status: 'active',
  createdAt: '2026-12-12T00:00:00.000Z',
  updatedAt: '2026-12-12T00:00:00.000Z',
  ...overrides,
});

describe('TeamAuthorizationService', () => {
  let accessRepo: {
    [K in keyof UserTeamAccessRepository]: ReturnType<typeof vi.fn>;
  };
  let teamRepo: { [K in keyof TeamRepository]: ReturnType<typeof vi.fn> };
  let idp: {
    assignUserOrganization: ReturnType<typeof vi.fn>;
    reconcileUserGroups: ReturnType<typeof vi.fn>;
  };
  let service: TeamAuthorizationService;

  beforeEach(() => {
    accessRepo = {
      listByUser: vi.fn(),
      listByTeam: vi.fn(),
      getByUserAndTeam: vi.fn(),
      upsert: vi.fn(),
      softRevoke: vi.fn(),
    };
    teamRepo = {
      create: vi.fn(),
      getById: vi.fn(),
      listByOrganization: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    };
    idp = {
      assignUserOrganization: vi.fn().mockResolvedValue(undefined),
      reconcileUserGroups: vi.fn().mockResolvedValue(undefined),
    };
    service = new TeamAuthorizationService(accessRepo, teamRepo, idp);
  });

  describe('resolveTeamAccess', () => {
    it('resolves multi-team roles in a single listByUser query and denies unassigned teams', async () => {
      trace("FR-021-AC-1", "NFR-006-AC-1");
      accessRepo.listByUser.mockResolvedValueOnce([
        makeRow({ teamId: 'team-a', role: 'TeamAdmin', status: 'active' }),
        makeRow({ teamId: 'team-b', role: 'RideLeader', status: 'active' }),
      ]);

      const ctx = await service.resolveTeamAccess({
        organizationId: 'org-1',
        userId: 'user-1',
        userGroups: ['TeamAdmin'],
      });

      expect(accessRepo.listByUser).toHaveBeenCalledTimes(1);
      expect(ctx.isOrgWide).toBe(false);
      expect(ctx.orgRole).toBeUndefined();
      expect(ctx.authorizedTeamIds).toEqual(['team-a', 'team-b']);
      expect(ctx.usedLegacyFallback).toBe(false);
      expect(ctx.resolveRole('team-a')).toBe('TeamAdmin');
      expect(ctx.resolveRole('team-b')).toBe('RideLeader');
      expect(ctx.resolveRole('team-c')).toBeUndefined();
      expect(ctx.resolveRole()).toBeUndefined();
    });

    it('computes maxRank(orgRole, activeTeamRoles[teamId]) for hybrid OrgUser/OrgManager + TeamAdmin callers', async () => {
      trace("FR-021-AC-4");
      accessRepo.listByUser.mockResolvedValueOnce([
        makeRow({ teamId: 'team-a', role: 'TeamAdmin', status: 'active' }),
      ]);

      const ctx = await service.resolveTeamAccess({
        organizationId: 'org-1',
        userId: 'hybrid-1',
        userGroups: ['OrgUser', 'TeamAdmin'],
      });

      expect(ctx.isOrgWide).toBe(true);
      expect(ctx.orgRole).toBe('OrgUser');
      expect(ctx.resolveRole('team-a')).toBe('TeamAdmin');
      expect(ctx.resolveRole('team-b')).toBe('OrgUser');
      expect(ctx.resolveRole()).toBe('OrgUser');
    });

    it('applies legacy custom:teamId fallback ONLY when zero UserTeamAccess rows of any status exist', async () => {
      trace("FR-021-AC-5", "NFR-006-AC-3");
      accessRepo.listByUser.mockResolvedValueOnce([]);

      const legacyCtx = await service.resolveTeamAccess({
        organizationId: 'org-1',
        userId: 'legacy-1',
        userGroups: ['TeamAdmin'],
        legacyTeamId: 'team-a',
      });

      expect(legacyCtx.usedLegacyFallback).toBe(true);
      expect(legacyCtx.resolveRole('team-a')).toBe('TeamAdmin');
      expect(legacyCtx.resolveRole('team-b')).toBeUndefined();

      // Once a soft-revoked row exists, legacy custom:teamId MUST NOT resurrect access
      accessRepo.listByUser.mockResolvedValueOnce([
        makeRow({
          userId: 'legacy-1',
          teamId: 'team-a',
          role: 'TeamAdmin',
          status: 'revoked',
          revokedAt: '2026-12-13T00:00:00.000Z',
          revokedByUserId: 'org-admin-1',
        }),
      ]);

      const revokedCtx = await service.resolveTeamAccess({
        organizationId: 'org-1',
        userId: 'legacy-1',
        userGroups: ['TeamAdmin'],
        legacyTeamId: 'team-a',
      });

      expect(revokedCtx.usedLegacyFallback).toBe(false);
      expect(revokedCtx.authorizedTeamIds).toEqual([]);
      expect(revokedCtx.resolveRole('team-a')).toBeUndefined();
    });

    it('returns empty context without querying when organizationId or userId is empty', async () => {
      const ctx = await service.resolveTeamAccess({
        organizationId: '',
        userId: 'user-1',
        userGroups: [],
        userRole: 'OrgAdmin',
      });
      expect(accessRepo.listByUser).not.toHaveBeenCalled();
      expect(ctx.orgRole).toBe('OrgAdmin');
      expect(ctx.authorizedTeamIds).toEqual([]);

      const blankCtx = await service.resolveTeamAccess({
        organizationId: 'org-1',
        userId: '',
        userGroups: [],
      });
      expect(accessRepo.listByUser).not.toHaveBeenCalled();
      expect(blankCtx.orgRole).toBeUndefined();
    });
  });

  describe('listTeamAccess', () => {
    it('returns active rows by default and all rows when includeRevoked is true', async () => {
      const active = makeRow({ userId: 'u-1', status: 'active' });
      const revoked = makeRow({ userId: 'u-2', status: 'revoked' });
      accessRepo.listByTeam.mockResolvedValue([active, revoked]);

      expect(await service.listTeamAccess('org-1', 'team-a')).toEqual([active]);
      expect(
        await service.listTeamAccess('org-1', 'team-a', { includeRevoked: true }),
      ).toEqual([active, revoked]);
    });
  });

  describe('upsertTeamAccess', () => {
    it('upserts team access, preserves linkedCoachId, and reconciles Cognito groups', async () => {
      const callerAccess = createTeamAccessContext({
        orgRole: 'OrgAdmin',
        teamRoles: {},
        usedLegacyFallback: false,
      });
      teamRepo.getById.mockResolvedValueOnce({ teamId: 'team-a', name: 'Team A' });
      accessRepo.getByUserAndTeam.mockResolvedValueOnce(
        makeRow({ userId: 'u-2', role: 'RideLeader', linkedCoachId: 'coach-2' }),
      );
      const updated = makeRow({
        userId: 'u-2',
        role: 'TeamManager',
        linkedCoachId: 'coach-2',
      });
      accessRepo.upsert.mockResolvedValueOnce(updated);
      accessRepo.listByUser.mockResolvedValueOnce([updated]);

      const result = await service.upsertTeamAccess(
        'org-1',
        'team-a',
        'u-2',
        'admin-1',
        callerAccess,
        { role: 'TeamManager', cognitoUsername: 'Google_u2' },
      );

      expect(result).toEqual(updated);
      expect(accessRepo.upsert).toHaveBeenCalledWith({
        organizationId: 'org-1',
        userId: 'u-2',
        teamId: 'team-a',
        role: 'TeamManager',
        linkedCoachId: 'coach-2',
      });
      expect(idp.reconcileUserGroups).toHaveBeenCalledWith({
        username: 'Google_u2',
        organizationId: 'org-1',
        role: 'TeamManager',
        removeTeamIdAttribute: false,
        teamId: 'team-a',
      });
    });

    it('rejects non-admin callers, privilege escalation, and modifying higher-ranked users', async () => {
      trace("FR-021-AC-2");
      const rideLeaderAccess = createTeamAccessContext({
        teamRoles: { 'team-a': 'RideLeader' },
        usedLegacyFallback: false,
      });
      await expect(
        service.upsertTeamAccess('org-1', 'team-a', 'u-2', 'rl-1', rideLeaderAccess, {
          role: 'TeamUser',
        }),
      ).rejects.toThrow(ForbiddenError);

      // TeamManager cannot grant TeamAdmin
      const teamManagerAccess = createTeamAccessContext({
        teamRoles: { 'team-a': 'TeamManager' },
        usedLegacyFallback: false,
      });
      await expect(
        service.upsertTeamAccess('org-1', 'team-a', 'u-2', 'tm-1', teamManagerAccess, {
          role: 'TeamAdmin',
        }),
      ).rejects.toThrow(ForbiddenError);

      // TeamManager cannot downgrade an existing TeamAdmin
      accessRepo.getByUserAndTeam.mockResolvedValueOnce(
        makeRow({ userId: 'ta-1', role: 'TeamAdmin', status: 'active' }),
      );
      await expect(
        service.upsertTeamAccess('org-1', 'team-a', 'ta-1', 'tm-1', teamManagerAccess, {
          role: 'TeamUser',
        }),
      ).rejects.toThrow(ForbiddenError);
    });

    it('blocks sole TeamAdmin self-demotion and throws NotFoundError for missing team', async () => {
      const teamAdminAccess = createTeamAccessContext({
        teamRoles: { 'team-a': 'TeamAdmin' },
        usedLegacyFallback: false,
      });
      accessRepo.getByUserAndTeam.mockResolvedValueOnce(
        makeRow({ userId: 'ta-1', role: 'TeamAdmin', status: 'active' }),
      );
      accessRepo.listByTeam.mockResolvedValueOnce([
        makeRow({ userId: 'ta-1', role: 'TeamAdmin', status: 'active' }),
      ]);

      await expect(
        service.upsertTeamAccess('org-1', 'team-a', 'ta-1', 'ta-1', teamAdminAccess, {
          role: 'TeamManager',
        }),
      ).rejects.toThrow(ConflictError);

      // Team not found
      accessRepo.getByUserAndTeam.mockResolvedValueOnce(null);
      teamRepo.getById.mockResolvedValueOnce(null);
      await expect(
        service.upsertTeamAccess('org-1', 'team-missing', 'u-2', 'ta-1', createTeamAccessContext({
          orgRole: 'OrgAdmin',
          teamRoles: {},
          usedLegacyFallback: false,
        }), { role: 'RideLeader' }),
      ).rejects.toThrow(NotFoundError);
    });
  });

  describe('revokeTeamAccess', () => {
    it('soft-revokes team access and cleans up Cognito groups + custom:teamId', async () => {
      trace("FR-021-AC-5");
      const orgAdminAccess = createTeamAccessContext({
        orgRole: 'OrgAdmin',
        teamRoles: {},
        usedLegacyFallback: false,
      });
      const existing = makeRow({ userId: 'u-2', role: 'TeamAdmin', status: 'active' });
      const revoked = { ...existing, status: 'revoked' as const, revokedByUserId: 'admin-1' };
      accessRepo.getByUserAndTeam.mockResolvedValueOnce(existing);
      accessRepo.softRevoke.mockResolvedValueOnce(revoked);
      accessRepo.listByUser.mockResolvedValueOnce([revoked]);

      const result = await service.revokeTeamAccess(
        'org-1',
        'team-a',
        'u-2',
        'admin-1',
        orgAdminAccess,
      );

      expect(result.status).toBe('revoked');
      expect(idp.reconcileUserGroups).toHaveBeenCalledWith({
        username: 'u-2',
        organizationId: 'org-1',
        role: undefined,
        removeTeamIdAttribute: true,
        teamId: undefined,
      });
    });

    it('enforces anti-escalation, self-lockout protection, and 404 on missing rows', async () => {
      const noAccess = createTeamAccessContext({
        teamRoles: {},
        usedLegacyFallback: false,
      });
      await expect(
        service.revokeTeamAccess('org-1', 'team-a', 'u-2', 'u-1', noAccess),
      ).rejects.toThrow(ForbiddenError);

      const teamManagerAccess = createTeamAccessContext({
        teamRoles: { 'team-a': 'TeamManager' },
        usedLegacyFallback: false,
      });
      accessRepo.getByUserAndTeam.mockResolvedValueOnce(null);
      await expect(
        service.revokeTeamAccess('org-1', 'team-a', 'missing', 'tm-1', teamManagerAccess),
      ).rejects.toThrow(NotFoundError);

      accessRepo.getByUserAndTeam.mockResolvedValueOnce(
        makeRow({ userId: 'ta-1', role: 'TeamAdmin', status: 'active' }),
      );
      await expect(
        service.revokeTeamAccess('org-1', 'team-a', 'ta-1', 'tm-1', teamManagerAccess),
      ).rejects.toThrow(ForbiddenError);

      // Self-lockout check for sole TeamAdmin
      const soleAdminAccess = createTeamAccessContext({
        teamRoles: { 'team-a': 'TeamAdmin' },
        usedLegacyFallback: false,
      });
      accessRepo.getByUserAndTeam.mockResolvedValueOnce(
        makeRow({ userId: 'ta-1', role: 'TeamAdmin', status: 'active' }),
      );
      accessRepo.listByTeam.mockResolvedValueOnce([
        makeRow({ userId: 'ta-1', role: 'TeamAdmin', status: 'active' }),
      ]);
      await expect(
        service.revokeTeamAccess('org-1', 'team-a', 'ta-1', 'ta-1', soleAdminAccess),
      ).rejects.toThrow(ConflictError);

      // Allowed when another active TeamAdmin exists, and throws NotFound if softRevoke returns null
      accessRepo.getByUserAndTeam.mockResolvedValueOnce(
        makeRow({ userId: 'ta-1', role: 'TeamAdmin', status: 'active' }),
      );
      accessRepo.listByTeam.mockResolvedValueOnce([
        makeRow({ userId: 'ta-1', role: 'TeamAdmin', status: 'active' }),
        makeRow({ userId: 'ta-2', role: 'TeamAdmin', status: 'active' }),
      ]);
      accessRepo.softRevoke.mockResolvedValueOnce(null);
      await expect(
        service.revokeTeamAccess('org-1', 'team-a', 'ta-1', 'ta-1', soleAdminAccess),
      ).rejects.toThrow(NotFoundError);
    });

    it('succeeds without optional teamRepository or identityProvider', async () => {
      const minimalService = new TeamAuthorizationService(accessRepo);
      const adminAccess = createTeamAccessContext({
        orgRole: 'OrgAdmin',
        teamRoles: {},
        usedLegacyFallback: false,
      });
      const saved = makeRow({ userId: 'u-9', role: 'RideLeader' });
      accessRepo.getByUserAndTeam.mockResolvedValueOnce(null);
      accessRepo.upsert.mockResolvedValueOnce(saved);

      const res = await minimalService.upsertTeamAccess(
        'org-1',
        'team-a',
        'u-9',
        'admin-1',
        adminAccess,
        { role: 'RideLeader' },
      );
      expect(res).toEqual(saved);
    });
  });
});

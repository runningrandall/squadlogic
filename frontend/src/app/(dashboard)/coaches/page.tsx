'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { isOrgWideRole, useAuth } from '@/lib/auth-context';
import { useOptionalNav, type Team } from '@/lib/nav-context';
import { RoleGuard } from '@/components/role-guard';
import { TeamInvitationsPanel } from '@/components/team-invitations-panel';
import {
  ManagePersonTeamsModal,
  TeamMembershipBadges,
  type DirectoryTeamMembership,
} from '@/components/person-team-memberships';

interface Coach {
  coachId: string;
  firstName: string;
  lastName: string;
  email: string;
  roleType?: 'head_coach' | 'assistant_coach' | 'ride_leader' | 'role_lead';
  nicaLicenseLevel?: 'none' | '1' | '2' | '3';
  licenseExpiresAt?: string | null;
  shadowRidesCompleted?: number;
  shadowCleared?: boolean;
  certifications: string[];
  status: string;
  teamMemberships?: DirectoryTeamMembership[];
}

const ROLE_LABELS: Record<NonNullable<Coach['roleType']>, string> = {
  head_coach: 'Head Coach',
  assistant_coach: 'Assistant Coach',
  ride_leader: 'Ride Leader',
  role_lead: 'Role Lead',
};

const ORG_ASSIGNMENT_ROLES: ('SuperAdmin' | 'OrgAdmin' | 'OrgManager')[] = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
];

function isExpiringSoon(dateStr?: string | null): boolean {
  if (!dateStr) return false;
  const expires = new Date(dateStr).getTime();
  const sixtyDaysMs = 60 * 24 * 60 * 60 * 1000;
  return expires - Date.now() <= sixtyDaysMs;
}

export default function CoachesPage() {
  const { user, orgRole } = useAuth();
  const nav = useOptionalNav();
  const router = useRouter();
  const [teamFilter, setTeamFilter] = useState('all');
  const [fallbackTeams, setFallbackTeams] = useState<Team[]>([]);
  const [coaches, setCoaches] = useState<Coach[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [managingCoach, setManagingCoach] = useState<Coach | null>(null);

  const navTeams = nav?.teams;
  const authorizedTeams = navTeams ?? fallbackTeams;
  const canFilterUnassigned = isOrgWideRole(orgRole);

  useEffect(() => {
    if (nav || !user) return;
    let cancelled = false;
    api
      .get<{ items: Team[] }>('/teams')
      .then((res) => {
        if (!cancelled) {
          setFallbackTeams(Array.isArray(res.items) ? res.items : []);
        }
      })
      .catch(() => {
        if (!cancelled) setFallbackTeams([]);
      });
    return () => {
      cancelled = true;
    };
  }, [nav, user]);

  const fetchCoaches = useCallback(async (options?: { silent?: boolean }) => {
    try {
      if (!options?.silent) {
        setIsLoading(true);
      }
      setError(null);
      const query = new URLSearchParams({ limit: '100' });
      if (teamFilter !== 'all') {
        query.set('teamId', teamFilter);
      }
      const { items: data } = await api.get<{ items: Coach[] }>(
        `/coaches?${query.toString()}`,
      );
      setCoaches(data ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load coaches');
    } finally {
      if (!options?.silent) {
        setIsLoading(false);
      }
    }
  }, [teamFilter]);

  useEffect(() => {
    if (user?.userId) {
      void fetchCoaches();
    }
  }, [user?.userId, fetchCoaches]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="text-gray-500">Loading coaches...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg bg-red-50 border border-red-200 p-4">
        <p className="text-red-800">{error}</p>
      </div>
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4 mb-8">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-3xl font-bold text-gray-900">
              All Coaches &amp; Invites
            </h1>
            <span className="inline-flex items-center rounded-full bg-indigo-50 border border-indigo-200 text-indigo-800 px-3 py-0.5 text-xs font-semibold">
              Organization Directory
            </span>
          </div>
          <p className="text-sm text-gray-500 mt-1">
            Organization-wide coach directory, team assignments, NICA license
            levels, and staff invitations.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by team"
            value={teamFilter}
            onChange={(e) => setTeamFilter(e.target.value)}
            className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700"
          >
            <option value="all">All Authorized Teams</option>
            {authorizedTeams.map((team) => (
              <option key={team.teamId} value={team.teamId}>
                {team.name}
              </option>
            ))}
            {canFilterUnassigned && (
              <option value="unassigned">Unassigned</option>
            )}
          </select>
          <RoleGuard
            allowedRoles={[
              'SuperAdmin',
              'OrgAdmin',
              'OrgManager',
              'TeamAdmin',
              'TeamManager',
            ]}
          >
            <button
              type="button"
              onClick={() => router.push('/coaches/new')}
              className="rounded-lg bg-blue-600 px-4 py-2 text-white font-semibold hover:bg-blue-700 transition-colors"
            >
              Add Coach
            </button>
          </RoleGuard>
        </div>
      </div>

      <div className="rounded-xl bg-white shadow-sm border border-gray-200 overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-gray-200">
              <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                Name
              </th>
              <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                Teams
              </th>
              <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                Role
              </th>
              <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                NICA License
              </th>
              <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                License Expiry
              </th>
              <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                Shadow Clearance
              </th>
              <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-500">
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {coaches.length === 0 ? (
              <tr>
                <td
                  colSpan={7}
                  className="px-6 py-12 text-center text-sm text-gray-500"
                >
                  {teamFilter === 'all'
                    ? 'No coaches yet. Click "Add Coach" to get started.'
                    : 'No coaches match the selected team filter.'}
                </td>
              </tr>
            ) : (
              coaches.map((coach) => {
                const expiring = isExpiringSoon(coach.licenseExpiresAt);
                return (
                  <tr
                    key={coach.coachId}
                    className="border-b border-gray-100 hover:bg-gray-50"
                  >
                    <td className="px-6 py-4">
                      <Link
                        href={`/coaches/${coach.coachId}`}
                        className="text-blue-600 hover:underline font-medium"
                      >
                        {coach.firstName} {coach.lastName}
                      </Link>
                      <div className="text-xs text-gray-500">{coach.email}</div>
                    </td>
                    <td className="px-6 py-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <TeamMembershipBadges
                          memberships={coach.teamMemberships}
                        />
                        <RoleGuard allowedRoles={ORG_ASSIGNMENT_ROLES}>
                          <button
                            type="button"
                            onClick={() => setManagingCoach(coach)}
                            className="text-xs font-medium text-blue-600 hover:underline"
                          >
                            Manage Teams
                          </button>
                        </RoleGuard>
                      </div>
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-700">
                      {coach.roleType ? ROLE_LABELS[coach.roleType] : 'Coach'}
                    </td>
                    <td className="px-6 py-4 text-sm">
                      {coach.nicaLicenseLevel &&
                      coach.nicaLicenseLevel !== 'none' ? (
                        <span className="inline-flex items-center rounded-full bg-blue-100 text-blue-800 px-2.5 py-0.5 text-xs font-medium">
                          Level {coach.nicaLicenseLevel}
                        </span>
                      ) : (
                        <span className="text-xs text-gray-400">
                          Unlicensed
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-xs">
                      {coach.licenseExpiresAt ? (
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 font-medium ${
                            expiring
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {coach.licenseExpiresAt}
                        </span>
                      ) : (
                        <span className="text-gray-400">—</span>
                      )}
                    </td>
                    <td className="px-6 py-4 text-xs">
                      {coach.shadowCleared ? (
                        <span className="inline-flex items-center rounded-full bg-emerald-100 text-emerald-800 px-2.5 py-0.5 font-medium">
                          Cleared
                        </span>
                      ) : (
                        <span className="text-gray-600">
                          {coach.shadowRidesCompleted ?? 0} shadow ride(s)
                        </span>
                      )}
                    </td>
                    <td className="px-6 py-4">
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                          coach.status === 'active'
                            ? 'bg-green-100 text-green-800'
                            : 'bg-gray-100 text-gray-800'
                        }`}
                      >
                        {coach.status}
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <RoleGuard
        allowedRoles={[
          'SuperAdmin',
          'OrgAdmin',
          'OrgManager',
          'TeamAdmin',
          'TeamManager',
        ]}
      >
        <TeamInvitationsPanel />
      </RoleGuard>

      {managingCoach && (
        <ManagePersonTeamsModal
          memberId={managingCoach.coachId}
          memberType="coach"
          personName={`${managingCoach.firstName} ${managingCoach.lastName}`}
          onClose={() => setManagingCoach(null)}
          onUpdated={() => fetchCoaches({ silent: true })}
        />
      )}
    </div>
  );
}

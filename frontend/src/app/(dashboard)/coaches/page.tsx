'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { RoleGuard } from '@/components/role-guard';
import { TeamInvitationsPanel } from '@/components/team-invitations-panel';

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
}

const ROLE_LABELS: Record<NonNullable<Coach['roleType']>, string> = {
  head_coach: 'Head Coach',
  assistant_coach: 'Assistant Coach',
  ride_leader: 'Ride Leader',
  role_lead: 'Role Lead',
};

function isExpiringSoon(dateStr?: string | null): boolean {
  if (!dateStr) return false;
  const expires = new Date(dateStr).getTime();
  const sixtyDaysMs = 60 * 24 * 60 * 60 * 1000;
  return expires - Date.now() <= sixtyDaysMs;
}

export default function CoachesPage() {
  const { user } = useAuth();
  const router = useRouter();
  const [coaches, setCoaches] = useState<Coach[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function fetchCoaches() {
      try {
        setIsLoading(true);
        const { items: data } = await api.get<{ items: Coach[] }>('/coaches?limit=100');
        setCoaches(data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load coaches');
      } finally {
        setIsLoading(false);
      }
    }

    if (user) {
      fetchCoaches();
    }
  }, [user]);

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
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Coaches &amp; Ride Leaders</h1>
          <p className="text-sm text-gray-500 mt-1">
            NICA license levels, expiration alerts, and ride-leader shadow clearance.
          </p>
        </div>
        <RoleGuard allowedRoles={['SuperAdmin', 'OrgAdmin', 'OrgManager', 'TeamAdmin', 'TeamManager']}>
          <button
            onClick={() => router.push('/coaches/new')}
            className="rounded-lg bg-blue-600 px-4 py-2 text-white font-semibold hover:bg-blue-700 transition-colors"
          >
            Add Coach
          </button>
        </RoleGuard>
      </div>

      <div className="rounded-xl bg-white shadow-sm border border-gray-200 overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-gray-200">
              <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-500">Name</th>
              <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-500">Role</th>
              <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-500">NICA License</th>
              <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-500">License Expiry</th>
              <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-500">Shadow Clearance</th>
              <th className="px-6 py-3 text-left text-xs font-semibold uppercase text-gray-500">Status</th>
            </tr>
          </thead>
          <tbody>
            {coaches.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-6 py-12 text-center text-sm text-gray-500">
                  No coaches yet. Click &quot;Add Coach&quot; to get started.
                </td>
              </tr>
            ) : (
              coaches.map((coach) => {
                const expiring = isExpiringSoon(coach.licenseExpiresAt);
                return (
                  <tr key={coach.coachId} className="border-b border-gray-100 hover:bg-gray-50">
                    <td className="px-6 py-4">
                      <Link href={`/coaches/${coach.coachId}`} className="text-blue-600 hover:underline font-medium">
                        {coach.firstName} {coach.lastName}
                      </Link>
                      <div className="text-xs text-gray-500">{coach.email}</div>
                    </td>
                    <td className="px-6 py-4 text-sm text-gray-700">
                      {coach.roleType ? ROLE_LABELS[coach.roleType] : 'Coach'}
                    </td>
                    <td className="px-6 py-4 text-sm">
                      {coach.nicaLicenseLevel && coach.nicaLicenseLevel !== 'none' ? (
                        <span className="inline-flex items-center rounded-full bg-blue-100 text-blue-800 px-2.5 py-0.5 text-xs font-medium">
                          Level {coach.nicaLicenseLevel}
                        </span>
                      ) : (
                        <span className="text-xs text-gray-400">Unlicensed</span>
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

      <RoleGuard allowedRoles={['SuperAdmin', 'OrgAdmin', 'OrgManager', 'TeamAdmin']}>
        <TeamInvitationsPanel />
      </RoleGuard>
    </div>
  );
}

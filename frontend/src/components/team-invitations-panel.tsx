'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { useNav } from '@/lib/nav-context';

interface InvitationItem {
  invitationId: string;
  email?: string;
  teamId?: string;
  teamName?: string;
  code: string;
  role: string;
  status: string;
  maxUses: number;
  useCount: number;
  expiresAt: string;
}

const INVITE_ROLES = [
  { value: 'RideLeader', label: 'Ride Leader' },
  { value: 'TeamManager', label: 'Team Manager' },
  { value: 'TeamAdmin', label: 'Team Admin' },
  { value: 'OrgManager', label: 'Org Manager' },
  { value: 'OrgAdmin', label: 'Org Admin' },
  { value: 'TeamUser', label: 'Team Viewer' },
];

export function TeamInvitationsPanel() {
  const { teams, selectedTeam } = useNav();
  const [invitations, setInvitations] = useState<InvitationItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [teamId, setTeamId] = useState(selectedTeam?.teamId ?? '');
  const [role, setRole] = useState('RideLeader');
  const [maxUses, setMaxUses] = useState(10);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const loadInvitations = useCallback(async () => {
    try {
      const res = await api.get<{ items: InvitationItem[] }>('/invitations');
      setInvitations(res.items ?? []);
    } catch {
      // Silently ignore if user lacks permission
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInvitations();
  }, [loadInvitations]);

  useEffect(() => {
    if (selectedTeam?.teamId && !teamId) {
      setTeamId(selectedTeam.teamId);
    }
  }, [selectedTeam, teamId]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setError('');
    setIsSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        role,
        maxUses: email.trim() ? 1 : maxUses,
      };
      if (email.trim()) payload.email = email.trim();
      if (teamId) payload.teamId = teamId;

      const created = await api.post<InvitationItem>('/invitations', payload);
      setInvitations((prev) => [created, ...prev]);
      setEmail('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create invitation');
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleRevoke(invitationId: string) {
    setError('');
    try {
      await api.delete(`/invitations/${invitationId}`);
      setInvitations((prev) =>
        prev.map((inv) =>
          inv.invitationId === invitationId ? { ...inv, status: 'revoked' } : inv,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke invitation');
    }
  }

  function handleCopyLink(inv: InvitationItem) {
    if (typeof window === 'undefined') return;
    const url = `${window.location.origin}/login?invite=${encodeURIComponent(inv.code)}`;
    navigator.clipboard?.writeText(url).catch(() => undefined);
    setCopiedId(inv.invitationId);
    window.setTimeout(() => setCopiedId(null), 2000);
  }

  const activeInvites = invitations.filter((i) => i.status === 'pending');

  return (
    <section className="mt-8 rounded-xl bg-white shadow-sm border border-gray-200 p-6">
      <div className="mb-4">
        <h2 className="text-lg font-bold text-gray-900">
          Invite Coaches &amp; Ride Leaders
        </h2>
        <p className="text-sm text-gray-500">
          Send a Google Sign-In invite link. Invited coaches click the link, sign in with Google, and join automatically.
        </p>
      </div>

      {error && (
        <div role="alert" className="mb-4 p-3 bg-red-50 border border-red-200 text-red-700 rounded-lg text-sm">
          {error}
        </div>
      )}

      <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end mb-6">
        <div className="md:col-span-4">
          <label htmlFor="invite-email" className="block text-xs font-medium text-gray-700 mb-1">
            Coach Email (optional — leave blank for shareable code)
          </label>
          <input
            id="invite-email"
            type="email"
            spellCheck={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="coach@example.com"
            className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <div className="md:col-span-3">
          <label htmlFor="invite-role" className="block text-xs font-medium text-gray-700 mb-1">
            Role
          </label>
          <select
            id="invite-role"
            value={role}
            onChange={(e) => setRole(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white"
          >
            {INVITE_ROLES.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-3">
          <label htmlFor="invite-team" className="block text-xs font-medium text-gray-700 mb-1">
            Team (optional)
          </label>
          <select
            id="invite-team"
            value={teamId}
            onChange={(e) => setTeamId(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg bg-white"
          >
            <option value="">All teams in org</option>
            {teams.map((t) => (
              <option key={t.teamId} value={t.teamId}>
                {t.name}
              </option>
            ))}
          </select>
        </div>

        {!email.trim() && (
          <div className="md:col-span-1">
            <label htmlFor="invite-max-uses" className="block text-xs font-medium text-gray-700 mb-1">
              Uses
            </label>
            <input
              id="invite-max-uses"
              type="number"
              min={1}
              max={100}
              value={maxUses}
              onChange={(e) => setMaxUses(Number(e.target.value) || 1)}
              className="w-full px-2 py-2 text-sm border border-gray-300 rounded-lg"
            />
          </div>
        )}

        <div className={email.trim() ? 'md:col-span-2' : 'md:col-span-1'}>
          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {isSubmitting ? '...' : 'Create'}
          </button>
        </div>
      </form>

      {isLoading ? (
        <div className="text-sm text-gray-400">Loading invitations...</div>
      ) : activeInvites.length === 0 ? (
        <div className="text-sm text-gray-500">No active invite links yet.</div>
      ) : (
        <div className="divide-y divide-gray-100 border border-gray-100 rounded-lg">
          {activeInvites.map((inv) => (
            <div
              key={inv.invitationId}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm"
            >
              <div>
                <span className="font-mono font-semibold text-gray-900 mr-2">
                  {inv.code}
                </span>
                <span className="inline-flex items-center rounded-full bg-blue-50 text-blue-700 px-2 py-0.5 text-xs font-medium mr-2">
                  {inv.role}
                </span>
                {inv.teamName && (
                  <span className="text-xs text-gray-500 mr-2">{inv.teamName}</span>
                )}
                <span className="text-xs text-gray-500">
                  {inv.email ? `For ${inv.email}` : `${inv.useCount}/${inv.maxUses} used`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyLink(inv)}
                  className="rounded-md border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50"
                >
                  {copiedId === inv.invitationId ? 'Copied!' : 'Copy Invite Link'}
                </button>
                <button
                  type="button"
                  onClick={() => handleRevoke(inv.invitationId)}
                  className="rounded-md border border-red-200 px-2.5 py-1 text-xs font-medium text-red-600 hover:bg-red-50"
                >
                  Revoke
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

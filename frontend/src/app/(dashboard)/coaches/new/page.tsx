'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { RoleGuard } from '@/components/role-guard';

export default function NewCoachPage() {
  useAuth();
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [teams, setTeams] = useState<Array<{ teamId: string; name: string; sport: string }>>([]);
  const [selectedTeams, setSelectedTeams] = useState<string[]>([]);
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    certifications: '',
    specialties: '',
  });

  useEffect(() => {
    api.get<{ items: Array<{ teamId: string; name: string; sport: string }> }>('/teams')
      .then((res) => setTeams(res.items))
      .catch(() => {});
  }, []);

  const toggleTeam = (teamId: string) => {
    setSelectedTeams((prev) =>
      prev.includes(teamId) ? prev.filter((id) => id !== teamId) : [...prev, teamId],
    );
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      const coach = await api.post<{ coachId: string }>('/coaches', {
        firstName: form.firstName,
        lastName: form.lastName,
        email: form.email,
        phone: form.phone || undefined,
        certifications: form.certifications
          ? form.certifications.split(',').map((c) => c.trim()).filter(Boolean)
          : [],
        specialties: form.specialties
          ? form.specialties.split(',').map((s) => s.trim()).filter(Boolean)
          : [],
      });

      for (const teamId of selectedTeams) {
        await api.post(`/teams/${teamId}/members`, {
          memberId: coach.coachId,
          memberType: 'coach',
          role: 'assistant_coach',
        }).catch(() => {});
      }

      router.push('/coaches');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create coach');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <RoleGuard
      allowedRoles={['SuperAdmin', 'OrgAdmin', 'OrgManager', 'TeamAdmin', 'TeamManager']}
      fallback={
        <div className="text-center py-12 text-sl-ink-muted">
          You do not have permission to add coaches.
        </div>
      }
    >
      <div className="max-w-2xl">
        <div className="mb-8">
          <Link href="/coaches" className="text-sm text-sl-pine hover:underline">
            &larr; Back to Coaches
          </Link>
          <h1 className="text-3xl font-bold text-sl-ink mt-2">Add Coach</h1>
        </div>

        {error && (
          <div className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 p-4 mb-6">
            <p className="text-red-800 dark:text-red-200">{error}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6 bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="firstName" className="block text-sm font-medium text-sl-ink mb-1">
                First Name *
              </label>
              <input
                type="text"
                id="firstName"
                name="firstName"
                required
                value={form.firstName}
                onChange={handleChange}
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sl-pine focus:border-transparent bg-sl-surface text-sl-ink"
              />
            </div>
            <div>
              <label htmlFor="lastName" className="block text-sm font-medium text-sl-ink mb-1">
                Last Name *
              </label>
              <input
                type="text"
                id="lastName"
                name="lastName"
                required
                value={form.lastName}
                onChange={handleChange}
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sl-pine focus:border-transparent bg-sl-surface text-sl-ink"
              />
            </div>
          </div>

          <div>
            <label htmlFor="email" className="block text-sm font-medium text-sl-ink mb-1">
              Email *
            </label>
            <input
              type="email"
              id="email"
              name="email"
              required
              value={form.email}
              onChange={handleChange}
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sl-pine focus:border-transparent bg-sl-surface text-sl-ink"
            />
          </div>

          <div>
            <label htmlFor="phone" className="block text-sm font-medium text-sl-ink mb-1">
              Phone
            </label>
            <input
              type="tel"
              id="phone"
              name="phone"
              value={form.phone}
              onChange={handleChange}
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sl-pine focus:border-transparent bg-sl-surface text-sl-ink"
            />
          </div>

          <div>
            <label htmlFor="certifications" className="block text-sm font-medium text-sl-ink mb-1">
              Certifications
            </label>
            <input
              type="text"
              id="certifications"
              name="certifications"
              value={form.certifications}
              onChange={handleChange}
              placeholder="e.g. USSF A License, CPR (comma-separated)"
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sl-pine focus:border-transparent bg-sl-surface text-sl-ink"
            />
          </div>

          <div>
            <label htmlFor="specialties" className="block text-sm font-medium text-sl-ink mb-1">
              Specialties
            </label>
            <input
              type="text"
              id="specialties"
              name="specialties"
              value={form.specialties}
              onChange={handleChange}
              placeholder="e.g. Goalkeeping, Strength & Conditioning (comma-separated)"
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sl-pine focus:border-transparent bg-sl-surface text-sl-ink"
            />
          </div>

          {teams.length > 0 && (
            <div>
              <label className="block text-sm font-medium text-sl-ink mb-2">
                Assign to Teams
              </label>
              <div className="space-y-2 max-h-48 overflow-y-auto border border-sl-border rounded-lg p-3">
                {teams.map((team) => (
                  <label key={team.teamId} className="flex items-center gap-3 cursor-pointer hover:bg-sl-surface-subtle p-1 rounded">
                    <input
                      type="checkbox"
                      checked={selectedTeams.includes(team.teamId)}
                      onChange={() => toggleTeam(team.teamId)}
                      className="rounded border-sl-border-strong text-sl-pine focus:ring-sl-pine"
                    />
                    <span className="text-sm text-sl-ink">{team.name}</span>
                    <span className="text-xs text-sl-ink-muted">{team.sport}</span>
                  </label>
                ))}
              </div>
              <p className="text-xs text-sl-ink-muted mt-1">
                {selectedTeams.length} team{selectedTeams.length !== 1 ? 's' : ''} selected
              </p>
            </div>
          )}

          <div className="flex gap-3">
            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-lg bg-sl-pine px-4 py-2 text-sl-on-pine font-semibold hover:bg-sl-pine-hover transition-colors disabled:opacity-50"
            >
              {isSubmitting ? 'Adding...' : 'Add Coach'}
            </button>
            <Link
              href="/coaches"
              className="rounded-lg border border-sl-border-strong px-4 py-2 text-sm font-medium text-sl-ink hover:bg-sl-surface-subtle transition-colors"
            >
              Cancel
            </Link>
          </div>
        </form>
      </div>
    </RoleGuard>
  );
}

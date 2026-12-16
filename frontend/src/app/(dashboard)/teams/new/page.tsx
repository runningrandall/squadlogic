'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { RoleGuard } from '@/components/role-guard';

export default function NewTeamPage() {
  useAuth();
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    sport: '',
    season: '',
    description: '',
    maxRosterSize: '',
  });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      await api.post('/teams', {
        name: form.name,
        sport: form.sport,
        season: form.season,
        description: form.description,
        maxRosterSize: form.maxRosterSize ? Number(form.maxRosterSize) : undefined,
      });
      router.push('/teams');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create team');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <RoleGuard
      allowedRoles={['SuperAdmin', 'OrgAdmin', 'OrgManager']}
      fallback={
        <div className="text-center py-12 text-sl-ink-muted">
          You do not have permission to create teams.
        </div>
      }
    >
      <div className="max-w-2xl">
        <div className="mb-8">
          <Link href="/teams" className="text-sm text-sl-pine hover:underline">
            &larr; Back to Teams
          </Link>
          <h1 className="text-3xl font-bold text-sl-ink mt-2">Create Team</h1>
        </div>

        {error && (
          <div className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 p-4 mb-6">
            <p className="text-red-800 dark:text-red-200">{error}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6 bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6">
          <div>
            <label htmlFor="name" className="block text-sm font-medium text-sl-ink mb-1">
              Team Name *
            </label>
            <input
              type="text"
              id="name"
              name="name"
              required
              value={form.name}
              onChange={handleChange}
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sl-pine focus:border-transparent bg-sl-surface text-sl-ink"
            />
          </div>

          <div>
            <label htmlFor="sport" className="block text-sm font-medium text-sl-ink mb-1">
              Sport *
            </label>
            <input
              type="text"
              id="sport"
              name="sport"
              required
              value={form.sport}
              onChange={handleChange}
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sl-pine focus:border-transparent bg-sl-surface text-sl-ink"
            />
          </div>

          <div>
            <label htmlFor="season" className="block text-sm font-medium text-sl-ink mb-1">
              Season *
            </label>
            <input
              type="text"
              id="season"
              name="season"
              required
              value={form.season}
              onChange={handleChange}
              placeholder="e.g. Spring 2026"
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sl-pine focus:border-transparent bg-sl-surface text-sl-ink"
            />
          </div>

          <div>
            <label htmlFor="description" className="block text-sm font-medium text-sl-ink mb-1">
              Description
            </label>
            <textarea
              id="description"
              name="description"
              rows={3}
              value={form.description}
              onChange={handleChange}
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sl-pine focus:border-transparent bg-sl-surface text-sl-ink"
            />
          </div>

          <div>
            <label htmlFor="maxRosterSize" className="block text-sm font-medium text-sl-ink mb-1">
              Max Roster Size
            </label>
            <input
              type="number"
              id="maxRosterSize"
              name="maxRosterSize"
              min={1}
              value={form.maxRosterSize}
              onChange={handleChange}
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sl-pine focus:border-transparent bg-sl-surface text-sl-ink"
            />
          </div>

          <div className="flex gap-3">
            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-lg bg-sl-pine px-4 py-2 text-sl-on-pine font-semibold hover:bg-sl-pine-hover transition-colors disabled:opacity-50"
            >
              {isSubmitting ? 'Creating...' : 'Create Team'}
            </button>
            <Link
              href="/teams"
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

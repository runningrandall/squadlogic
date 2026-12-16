'use client';
import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { RoleGuard } from '@/components/role-guard';

export default function NewGroupPage() {
  const { teamId } = useParams() as { teamId: string };
  useAuth();
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '',
    description: '',
    aliases: '',
  });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsSubmitting(true);

    try {
      await api.post(`/teams/${teamId}/groups`, {
        name: form.name,
        description: form.description,
        aliases: form.aliases
          ? form.aliases.split(',').map((a) => a.trim()).filter(Boolean)
          : [],
      });
      router.push(`/teams/${teamId}/groups`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create squad');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <RoleGuard
      allowedRoles={['SuperAdmin', 'OrgAdmin', 'OrgManager', 'TeamAdmin', 'TeamManager']}
      fallback={
        <div className="text-center py-12 text-sl-ink-muted">
          You do not have permission to create squads.
        </div>
      }
    >
      <div className="max-w-2xl">
        <div className="mb-8">
          <Link href={`/teams/${teamId}/groups`} className="text-sm text-sl-pine hover:underline">
            &larr; Back to Squads
          </Link>
          <h1 className="text-3xl font-bold text-sl-ink mt-2">Create Squad</h1>
        </div>

        {error && (
          <div className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 p-4 mb-6">
            <p className="text-red-800 dark:text-red-200">{error}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6 bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6">
          <div>
            <label htmlFor="name" className="block text-sm font-medium text-sl-ink mb-1">
              Squad Name *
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
            <label htmlFor="aliases" className="block text-sm font-medium text-sl-ink mb-1">
              Aliases
            </label>
            <input
              type="text"
              id="aliases"
              name="aliases"
              value={form.aliases}
              onChange={handleChange}
              placeholder="e.g. First Team, A-Squad, Starters"
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sl-pine focus:border-transparent bg-sl-surface text-sl-ink"
            />
            <p className="text-xs text-sl-ink-muted mt-1">Comma-separated list of alternative names</p>
          </div>

          <div className="flex gap-3">
            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-lg bg-sl-pine px-4 py-2 text-sl-on-pine font-semibold hover:bg-sl-pine-hover transition-colors disabled:opacity-50"
            >
              {isSubmitting ? 'Creating...' : 'Create Squad'}
            </button>
            <Link
              href={`/teams/${teamId}/groups`}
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

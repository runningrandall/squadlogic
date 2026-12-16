'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import {
  SetupChecklistCard,
  type SetupChecklistTeamOption,
  type TeamSetupChecklist,
} from '@/components/onboarding/SetupChecklistCard';

interface DashboardStats {
  teams: number;
  athletes: number;
  coaches: number;
}

interface TeamSummary {
  teamId: string;
  name: string;
}

function DashboardContent() {
  const { user } = useAuth();
  const searchParams = useSearchParams();
  const isWelcome = searchParams.get('welcome') === '1';

  const [stats, setStats] = useState<DashboardStats>({
    teams: 0,
    athletes: 0,
    coaches: 0,
  });
  const [teams, setTeams] = useState<SetupChecklistTeamOption[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [checklist, setChecklist] = useState<TeamSetupChecklist | null>(null);
  const [checklistLoading, setChecklistLoading] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    if (!user) return;

    let cancelled = false;
    async function fetchStats() {
      try {
        const [teamsRes, athletesRes, coachesRes] = await Promise.all([
          api.get<{ items: TeamSummary[] }>('/teams').catch(() => ({ items: [] })),
          api.get<{ items: unknown[] }>('/athletes').catch(() => ({ items: [] })),
          api.get<{ items: unknown[] }>('/coaches').catch(() => ({ items: [] })),
        ]);
        if (cancelled) return;

        const fetchedTeams = teamsRes.items ?? [];
        setTeams(
          fetchedTeams.map((t) => ({ teamId: t.teamId, name: t.name })),
        );
        setStats({
          teams: fetchedTeams.length,
          athletes: athletesRes.items.length,
          coaches: coachesRes.items.length,
        });

        if (fetchedTeams.length > 0) {
          const preferredTeam =
            fetchedTeams.find((t) => t.teamId === user?.teamId) ??
            fetchedTeams[0];
          setSelectedTeamId((current) => current ?? preferredTeam.teamId);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }

    fetchStats();
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (!user || !selectedTeamId) return;

    let cancelled = false;
    async function fetchChecklist() {
      setChecklistLoading(true);
      try {
        const data = await api.get<TeamSetupChecklist>(
          `/teams/${selectedTeamId}/setup-checklist`,
        );
        if (!cancelled) {
          setChecklist(data);
        }
      } catch {
        if (!cancelled) {
          setChecklist(null);
        }
      } finally {
        if (!cancelled) {
          setChecklistLoading(false);
        }
      }
    }

    fetchChecklist();
    return () => {
      cancelled = true;
    };
  }, [user, selectedTeamId]);

  const statCards = [
    { label: 'Total Teams', value: stats.teams, href: '/teams', color: 'blue' },
    { label: 'Athletes', value: stats.athletes, href: '/athletes', color: 'green' },
    { label: 'Coaches', value: stats.coaches, href: '/coaches', color: 'purple' },
  ];

  return (
    <div>
      <h1 className="text-3xl font-bold text-sl-ink mb-6">
        Welcome to SquadLogic
      </h1>

      {checklist && (
        <SetupChecklistCard
          checklist={checklist}
          defaultExpanded={isWelcome}
          teams={teams}
          onSelectTeam={setSelectedTeamId}
          isLoading={checklistLoading}
        />
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
        {statCards.map((card) => (
          <Link
            key={card.label}
            href={card.href}
            className="bg-sl-surface rounded-xl shadow-sm border border-sl-border p-6 hover:shadow-md transition-shadow"
          >
            <p className="text-sm font-medium text-sl-ink-muted">{card.label}</p>
            <p className="mt-2 text-3xl font-bold text-sl-ink">
              {isLoading ? '...' : card.value}
            </p>
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <Link
          href="/teams/new"
          className="bg-sl-pine-soft border border-sl-pine/30 rounded-xl p-6 hover:bg-sl-pine-soft transition-colors"
        >
          <h3 className="text-lg font-semibold text-sl-pine">Create a Team</h3>
          <p className="text-sm text-sl-pine mt-1">
            Set up a new team for your organization
          </p>
        </Link>
        <Link
          href="/athletes/new"
          className="bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl p-6 hover:bg-emerald-100 dark:hover:bg-emerald-950/70 transition-colors"
        >
          <h3 className="text-lg font-semibold text-emerald-900 dark:text-emerald-200">Add an Athlete</h3>
          <p className="text-sm text-emerald-900 dark:text-emerald-200 mt-1">
            Register a new athlete in your organization
          </p>
        </Link>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="text-sl-ink-muted">Loading dashboard...</div>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}

'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth, type UserRole } from '@/lib/auth-context';
import { RoleGuard } from '@/components/role-guard';

export type PetitionType =
  | 'ride_group_move'
  | 'category_upgrade'
  | 'category_downgrade';

export type PetitionStatus = 'draft' | 'submitted' | 'approved' | 'denied';

export interface EvidenceTimeTrialEntry {
  timeTrialId: string;
  timeTrialName: string | null;
  recordedDate: string;
  durationSeconds: number;
  lapsCompleted: number;
  rank: number | null;
  totalParticipants: number | null;
}

export interface EvidenceSkillAssessment {
  assessmentId: string;
  assessedAt: string;
  label: string;
  averageScore: number;
  scores: Record<string, number>;
}

export interface PetitionEvidenceSnapshot {
  capturedAt: string;
  timeTrials: EvidenceTimeTrialEntry[];
  latestTimeTrial: EvidenceTimeTrialEntry | null;
  skillAssessments: EvidenceSkillAssessment[];
  latestSkillAverage: number | null;
  strava: {
    connected: boolean;
    miles7d: number;
    elevationFeet7d: number;
    rides7d: number;
    miles30d: number;
    elevationFeet30d: number;
    rides30d: number;
    pmc: { ctl: number; atl: number; tsb: number } | null;
  };
}

export interface Petition {
  organizationId: string;
  petitionId: string;
  teamId: string;
  athleteId: string;
  athleteName: string;
  petitionType: PetitionType;
  status: PetitionStatus;
  currentGroupId?: string | null;
  currentGroupName?: string | null;
  requestedGroupId?: string | null;
  requestedGroupName?: string | null;
  currentCategory?: string | null;
  requestedCategory?: string | null;
  rationale: string;
  evidenceSnapshot: PetitionEvidenceSnapshot;
  createdBy: string;
  submittedAt?: string | null;
  submittedBy?: string | null;
  decidedAt?: string | null;
  decidedBy?: string | null;
  decisionNotes?: string | null;
  appliedToGroup?: boolean;
  createdAt: string;
  updatedAt: string;
}

interface BoardRiderOption {
  athleteId: string;
  firstName: string;
  lastName: string;
  grade: number | null;
  currentGroupId: string | null;
  currentGroupName: string | null;
}

interface BoardGroupOption {
  groupId: string;
  name: string;
}

interface RideGroupBoardResponse {
  teamId: string;
  groups: {
    group: { groupId: string; name: string };
    riders: {
      athleteId: string;
      firstName: string;
      lastName: string;
      grade: number | null;
    }[];
  }[];
  unassignedAthletes: {
    athleteId: string;
    firstName: string;
    lastName: string;
    grade: number | null;
  }[];
}

const MANAGER_ROLES: UserRole[] = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
];

const COACH_ROLES: UserRole[] = [...MANAGER_ROLES, 'RideLeader'];

const STATUS_TABS: { value: 'all' | PetitionStatus; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'draft', label: 'Draft' },
  { value: 'submitted', label: 'Submitted' },
  { value: 'approved', label: 'Approved' },
  { value: 'denied', label: 'Denied' },
];

const PETITION_TYPE_LABELS: Record<PetitionType, string> = {
  ride_group_move: 'Ride Group Move',
  category_upgrade: 'Category Upgrade',
  category_downgrade: 'Category Downgrade',
};

const PETITION_STATUS_STYLES: Record<PetitionStatus, string> = {
  draft: 'bg-sl-surface-subtle text-sl-ink border-sl-border',
  submitted: 'bg-sky-100 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200 border-sl-pine/30',
  approved: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800',
  denied: 'bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-200 border-red-200 dark:border-red-800',
};

const PETITION_TYPE_STYLES: Record<PetitionType, string> = {
  ride_group_move: 'bg-indigo-100 dark:bg-indigo-950/60 text-sl-pine border-indigo-200 dark:border-indigo-800',
  category_upgrade: 'bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 border-amber-200 dark:border-amber-800',
  category_downgrade: 'bg-purple-100 dark:bg-purple-950/60 text-purple-900 dark:text-purple-200 border-purple-200 dark:border-purple-800',
};

const DEFAULT_NICA_CATEGORIES = [
  '6th Grade Boys',
  '6th Grade Girls',
  '7th Grade Boys',
  '7th Grade Girls',
  '8th Grade Boys',
  '8th Grade Girls',
  'Freshman Boys',
  'Freshman Girls',
  'JV2 Boys',
  'JV2 Girls',
  'JV1 Boys',
  'JV1 Girls',
  'Varsity Boys',
  'Varsity Girls',
];

interface EffectiveRulesetCategoriesResponse {
  ruleset?: {
    leagueName?: string;
    sportDiscipline?: string;
    categoryLadder?: { id: string; name: string; rank: number }[];
  };
}

function formatSeconds(sec: number | null | undefined): string {
  if (sec === null || sec === undefined) return '—';
  const mins = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function buildNicaPetitionSummary(petition: Petition): string {
  const lines: string[] = [];
  lines.push('NICA LEAGUE / RIDE GROUP PETITION SUMMARY');
  lines.push('=========================================');
  lines.push(`Athlete: ${petition.athleteName}`);
  lines.push(`Petition Type: ${PETITION_TYPE_LABELS[petition.petitionType]}`);
  lines.push(`Status: ${petition.status.toUpperCase()}`);

  if (petition.petitionType === 'ride_group_move') {
    lines.push(
      `Ride Group Change: ${petition.currentGroupName ?? 'Unassigned'} -> ${petition.requestedGroupName ?? petition.requestedGroupId ?? '—'}`,
    );
  } else {
    lines.push(
      `Category Change: ${petition.currentCategory ?? 'Unspecified'} -> ${petition.requestedCategory ?? '—'}`,
    );
  }

  lines.push('');
  lines.push('Coach Rationale:');
  lines.push(petition.rationale);

  const ev = petition.evidenceSnapshot;
  lines.push('');
  lines.push(`Supporting Evidence Packet (captured ${ev.capturedAt.slice(0, 10)}):`);

  if (ev.latestTimeTrial) {
    const tt = ev.latestTimeTrial;
    const rankStr =
      tt.rank !== null && tt.totalParticipants !== null
        ? ` (Rank #${tt.rank} of ${tt.totalParticipants})`
        : '';
    lines.push(
      `- Latest Time Trial: ${tt.timeTrialName ?? tt.timeTrialId} on ${tt.recordedDate} — ${formatSeconds(tt.durationSeconds)}${rankStr}`,
    );
  } else {
    lines.push('- Latest Time Trial: No recorded TT results');
  }

  if (ev.latestSkillAverage !== null) {
    const latestSkill = ev.skillAssessments[0];
    lines.push(
      `- Skill Rubric Average: ${ev.latestSkillAverage.toFixed(2)} / 4.0${latestSkill ? ` (${latestSkill.label}, ${latestSkill.assessedAt})` : ''}`,
    );
  } else {
    lines.push('- Skill Rubric Average: No skill assessments recorded');
  }

  if (ev.strava.connected) {
    lines.push(
      `- Strava 7-Day Volume: ${ev.strava.miles7d} mi, ${ev.strava.elevationFeet7d.toLocaleString()} ft climbing (${ev.strava.rides7d} rides)`,
    );
    lines.push(
      `- Strava 30-Day Volume: ${ev.strava.miles30d} mi, ${ev.strava.elevationFeet30d.toLocaleString()} ft climbing (${ev.strava.rides30d} rides)`,
    );
    if (ev.strava.pmc) {
      lines.push(
        `- Training Load (PMC): CTL ${ev.strava.pmc.ctl} | ATL ${ev.strava.pmc.atl} | TSB ${ev.strava.pmc.tsb}`,
      );
    }
  } else {
    lines.push('- Strava Training Data: Not connected');
  }

  if (petition.decisionNotes) {
    lines.push('');
    lines.push(`Decision Notes: ${petition.decisionNotes}`);
  }

  return lines.join('\n');
}

export default function TeamPetitionsPage() {
  const { teamId } = useParams<{ teamId: string }>();
  const { user } = useAuth();

  const [petitions, setPetitions] = useState<Petition[]>([]);
  const [athletes, setAthletes] = useState<BoardRiderOption[]>([]);
  const [groups, setGroups] = useState<BoardGroupOption[]>([]);
  const [categoryOptions, setCategoryOptions] = useState<string[]>(DEFAULT_NICA_CATEGORIES);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<'all' | PetitionStatus>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | PetitionType>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Create form state
  const [showCreatePanel, setShowCreatePanel] = useState(false);
  const [selectedAthleteId, setSelectedAthleteId] = useState('');
  const [petitionType, setPetitionType] = useState<PetitionType>('ride_group_move');
  const [requestedGroupId, setRequestedGroupId] = useState('');
  const [currentCategory, setCurrentCategory] = useState('');
  const [requestedCategory, setRequestedCategory] = useState('');
  const [rationale, setRationale] = useState('');
  const [submitImmediately, setSubmitImmediately] = useState(false);
  const [isCreating, setIsCreating] = useState(false);

  // Per-petition action state
  const [busyPetitionId, setBusyPetitionId] = useState<string | null>(null);
  const [decisionNotesById, setDecisionNotesById] = useState<Record<string, string>>({});
  const [applyMoveById, setApplyMoveById] = useState<Record<string, boolean>>({});
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [editRationale, setEditRationale] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const isAuthenticated = Boolean(user);
  const isManager = Boolean(user && MANAGER_ROLES.includes(user.role));

  const loadData = useCallback(async (showSpinner = false) => {
    try {
      if (showSpinner) {
        setIsLoading(true);
      }
      setError(null);
      const [petitionsRes, boardRes] = await Promise.all([
        api.get<{ items: Petition[] }>(`/teams/${teamId}/petitions`),
        api.get<RideGroupBoardResponse>(`/teams/${teamId}/ride-group-board`),
      ]);

      setPetitions(petitionsRes.items ?? []);

      const groupOptions: BoardGroupOption[] = (boardRes.groups ?? []).map((col) => ({
        groupId: col.group.groupId,
        name: col.group.name,
      }));
      setGroups(groupOptions);

      const riderOptions: BoardRiderOption[] = [];
      for (const col of boardRes.groups ?? []) {
        for (const rider of col.riders) {
          riderOptions.push({
            athleteId: rider.athleteId,
            firstName: rider.firstName,
            lastName: rider.lastName,
            grade: rider.grade,
            currentGroupId: col.group.groupId,
            currentGroupName: col.group.name,
          });
        }
      }
      for (const rider of boardRes.unassignedAthletes ?? []) {
        riderOptions.push({
          athleteId: rider.athleteId,
          firstName: rider.firstName,
          lastName: rider.lastName,
          grade: rider.grade,
          currentGroupId: null,
          currentGroupName: null,
        });
      }
      riderOptions.sort((a, b) => a.lastName.localeCompare(b.lastName));
      setAthletes(riderOptions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load petitions');
    } finally {
      setIsLoading(false);
    }
  }, [teamId]);

  useEffect(() => {
    if (isAuthenticated && teamId) {
      loadData(true);
    }
  }, [isAuthenticated, teamId, loadData]);

  useEffect(() => {
    let active = true;
    async function loadRulesetCategories() {
      try {
        const res = await api.get<EffectiveRulesetCategoriesResponse>(
          `/league-rulesets/effective?teamId=${encodeURIComponent(teamId)}`,
        );
        const ladder = res?.ruleset?.categoryLadder;
        if (active && Array.isArray(ladder) && ladder.length > 0) {
          const sorted = [...ladder].sort((a, b) => a.rank - b.rank);
          const names = sorted.map((c) => c.name.trim()).filter(Boolean);
          if (names.length > 0) {
            setCategoryOptions(names);
          }
        }
      } catch {
        // Gracefully fall back to default Utah NICA categories
      }
    }

    if (isAuthenticated && teamId) {
      loadRulesetCategories();
    }
    return () => {
      active = false;
    };
  }, [isAuthenticated, teamId]);

  const selectedAthlete = useMemo(
    () => athletes.find((a) => a.athleteId === selectedAthleteId) ?? null,
    [athletes, selectedAthleteId],
  );

  const countsByStatus = useMemo(() => {
    const counts = { all: petitions.length, draft: 0, submitted: 0, approved: 0, denied: 0 };
    for (const p of petitions) {
      counts[p.status] += 1;
    }
    return counts;
  }, [petitions]);

  const filteredPetitions = useMemo(() => {
    return petitions.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (typeFilter !== 'all' && p.petitionType !== typeFilter) return false;
      return true;
    });
  }, [petitions, statusFilter, typeFilter]);

  function resetCreateForm() {
    setSelectedAthleteId('');
    setPetitionType('ride_group_move');
    setRequestedGroupId('');
    setCurrentCategory('');
    setRequestedCategory('');
    setRationale('');
    setSubmitImmediately(false);
  }

  async function handleCreatePetition(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedAthleteId || !rationale.trim()) return;

    try {
      setIsCreating(true);
      setError(null);
      setBannerMessage(null);

      const payload: Record<string, unknown> = {
        athleteId: selectedAthleteId,
        petitionType,
        rationale: rationale.trim(),
        submitImmediately: isManager ? submitImmediately : false,
      };

      if (petitionType === 'ride_group_move') {
        if (selectedAthlete?.currentGroupId) {
          payload.currentGroupId = selectedAthlete.currentGroupId;
        }
        payload.requestedGroupId = requestedGroupId;
      } else {
        if (currentCategory.trim()) {
          payload.currentCategory = currentCategory.trim();
        }
        payload.requestedCategory = requestedCategory.trim();
      }

      const created = await api.post<Petition>(`/teams/${teamId}/petitions`, payload);
      setShowCreatePanel(false);
      resetCreateForm();
      setExpandedId(created.petitionId);
      setBannerMessage(
        `Petition created for ${created.athleteName} with supporting evidence attached.`,
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create petition');
    } finally {
      setIsCreating(false);
    }
  }

  async function handleRefreshEvidence(petitionId: string) {
    try {
      setBusyPetitionId(petitionId);
      setError(null);
      await api.post<Petition>(
        `/teams/${teamId}/petitions/${petitionId}/refresh-evidence`,
        {},
      );
      setBannerMessage('Supporting evidence packet refreshed with latest TT, skills & Strava data.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to refresh evidence');
    } finally {
      setBusyPetitionId(null);
    }
  }

  async function handleSaveDraftEdit(petitionId: string) {
    if (!editRationale.trim()) return;
    try {
      setBusyPetitionId(petitionId);
      setError(null);
      await api.patch<Petition>(`/teams/${teamId}/petitions/${petitionId}`, {
        rationale: editRationale.trim(),
      });
      setEditingDraftId(null);
      setBannerMessage('Draft petition updated.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update draft');
    } finally {
      setBusyPetitionId(null);
    }
  }

  async function handleSubmitPetition(petitionId: string) {
    try {
      setBusyPetitionId(petitionId);
      setError(null);
      await api.post<Petition>(`/teams/${teamId}/petitions/${petitionId}/submit`, {
        refreshEvidence: false,
      });
      setBannerMessage('Petition submitted for review.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit petition');
    } finally {
      setBusyPetitionId(null);
    }
  }

  async function handleDecidePetition(
    petition: Petition,
    decision: 'approved' | 'denied',
  ) {
    try {
      setBusyPetitionId(petition.petitionId);
      setError(null);
      const applyRideGroupMove =
        petition.petitionType === 'ride_group_move'
          ? (applyMoveById[petition.petitionId] ?? true)
          : false;
      const notes = decisionNotesById[petition.petitionId]?.trim();

      const updated = await api.post<Petition>(
        `/teams/${teamId}/petitions/${petition.petitionId}/decide`,
        {
          decision,
          ...(notes ? { decisionNotes: notes } : {}),
          applyRideGroupMove,
        },
      );
      setBannerMessage(
        decision === 'approved'
          ? updated.appliedToGroup
            ? `Petition approved and ${petition.athleteName} moved to ${petition.requestedGroupName ?? 'requested group'}.`
            : `Petition approved for ${petition.athleteName}.`
          : `Petition denied for ${petition.athleteName}.`,
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record decision');
    } finally {
      setBusyPetitionId(null);
    }
  }

  async function handleReopenPetition(petitionId: string) {
    try {
      setBusyPetitionId(petitionId);
      setError(null);
      await api.post<Petition>(`/teams/${teamId}/petitions/${petitionId}/reopen`, {});
      setBannerMessage('Petition reopened as draft.');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reopen petition');
    } finally {
      setBusyPetitionId(null);
    }
  }

  async function handleCopySummary(petition: Petition) {
    const summaryText = buildNicaPetitionSummary(petition);
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(summaryText);
      }
      setCopiedId(petition.petitionId);
      setTimeout(() => {
        setCopiedId((prev) => (prev === petition.petitionId ? null : prev));
      }, 2000);
    } catch {
      setError('Unable to copy summary to clipboard.');
    }
  }

  if (isLoading) {
    return <div className="py-12 text-center text-sl-ink-muted">Loading petitions...</div>;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-sm text-sl-ink-muted mb-1">
            <Link
              href={`/teams/${teamId}/ride-groups`}
              className="text-sl-pine hover:underline font-medium"
            >
              ← Ride Group Board
            </Link>
          </div>
          <h1 className="text-3xl font-bold text-sl-ink">
            Group &amp; Category Petitions
          </h1>
          <p className="text-sm text-sl-ink-muted mt-1">
            Manage ride-group moves and NICA category petitions with auto-attached Time Trial,
            Skill Rubric, and Strava training evidence packets.
          </p>
        </div>

        <RoleGuard allowedRoles={COACH_ROLES}>
          <button
            type="button"
            onClick={() => setShowCreatePanel((prev) => !prev)}
            className="rounded-lg bg-sl-pine px-4 py-2 text-sm font-semibold text-sl-on-pine hover:bg-sl-pine-hover"
          >
            {showCreatePanel ? 'Close Form' : '+ New Petition'}
          </button>
        </RoleGuard>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 p-4 text-sm text-red-800 dark:text-red-200"
        >
          {error}
        </div>
      )}

      {bannerMessage && (
        <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 p-4 text-sm text-emerald-900 dark:text-emerald-200">
          {bannerMessage}
        </div>
      )}

      {/* New Petition Panel */}
      {showCreatePanel && (
        <section
          aria-labelledby="new-petition-heading"
          className="rounded-xl bg-sl-surface border border-sl-pine/30 shadow-sm p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 id="new-petition-heading" className="text-lg font-bold text-sl-ink">
                New Petition
              </h2>
              <p className="text-xs text-sl-ink-muted mt-0.5">
                Latest Time Trial splits, Skill Rubric averages, and 7d/30d Strava volume + PMC
                metrics are automatically snapshotted when created.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowCreatePanel(false);
                resetCreateForm();
              }}
              className="text-sm text-sl-ink-muted hover:text-sl-ink"
            >
              Cancel
            </button>
          </div>

          <form onSubmit={handleCreatePetition} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="petition-athlete"
                  className="block text-xs font-semibold uppercase text-sl-ink-muted mb-1"
                >
                  Athlete
                </label>
                <select
                  id="petition-athlete"
                  value={selectedAthleteId}
                  onChange={(e) => setSelectedAthleteId(e.target.value)}
                  required
                  className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
                >
                  <option value="">Select athlete...</option>
                  {athletes.map((a) => (
                    <option key={a.athleteId} value={a.athleteId}>
                      {a.firstName} {a.lastName}
                      {a.currentGroupName ? ` (${a.currentGroupName})` : ' (Unassigned)'}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="petition-type"
                  className="block text-xs font-semibold uppercase text-sl-ink-muted mb-1"
                >
                  Petition Type
                </label>
                <select
                  id="petition-type"
                  value={petitionType}
                  onChange={(e) => setPetitionType(e.target.value as PetitionType)}
                  className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
                >
                  <option value="ride_group_move">Ride Group Move</option>
                  <option value="category_upgrade">NICA Category Upgrade</option>
                  <option value="category_downgrade">NICA Category Downgrade</option>
                </select>
              </div>
            </div>

            {petitionType === 'ride_group_move' ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <span className="block text-xs font-semibold uppercase text-sl-ink-muted mb-1">
                    Current Ride Group
                  </span>
                  <div className="rounded-lg border border-sl-border bg-sl-surface-subtle px-3 py-2 text-sm text-sl-ink">
                    {selectedAthlete
                      ? (selectedAthlete.currentGroupName ?? 'Unassigned')
                      : 'Select an athlete first'}
                  </div>
                </div>
                <div>
                  <label
                    htmlFor="requested-group"
                    className="block text-xs font-semibold uppercase text-sl-ink-muted mb-1"
                  >
                    Requested Ride Group
                  </label>
                  <select
                    id="requested-group"
                    value={requestedGroupId}
                    onChange={(e) => setRequestedGroupId(e.target.value)}
                    required
                    className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
                  >
                    <option value="">Select target ride group...</option>
                    {groups
                      .filter((g) => g.groupId !== selectedAthlete?.currentGroupId)
                      .map((g) => (
                        <option key={g.groupId} value={g.groupId}>
                          {g.name}
                        </option>
                      ))}
                  </select>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="current-category"
                    className="block text-xs font-semibold uppercase text-sl-ink-muted mb-1"
                  >
                    Current NICA Category
                  </label>
                  <input
                    id="current-category"
                    type="text"
                    list="nica-categories"
                    value={currentCategory}
                    onChange={(e) => setCurrentCategory(e.target.value)}
                    placeholder="e.g. JV2 Boys"
                    className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
                  />
                </div>
                <div>
                  <label
                    htmlFor="requested-category"
                    className="block text-xs font-semibold uppercase text-sl-ink-muted mb-1"
                  >
                    Requested NICA Category
                  </label>
                  <input
                    id="requested-category"
                    type="text"
                    list="nica-categories"
                    value={requestedCategory}
                    onChange={(e) => setRequestedCategory(e.target.value)}
                    placeholder="e.g. JV1 Boys"
                    required
                    className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
                  />
                </div>
                <datalist id="nica-categories">
                  {categoryOptions.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>
              </div>
            )}

            <div>
              <label
                htmlFor="petition-rationale"
                className="block text-xs font-semibold uppercase text-sl-ink-muted mb-1"
              >
                Coach Rationale
              </label>
              <textarea
                id="petition-rationale"
                rows={3}
                value={rationale}
                onChange={(e) => setRationale(e.target.value)}
                required
                placeholder="Explain pace, technical readiness, safety considerations, or NICA race results..."
                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              {isManager ? (
                <label className="inline-flex items-center gap-2 text-sm text-sl-ink">
                  <input
                    type="checkbox"
                    checked={submitImmediately}
                    onChange={(e) => setSubmitImmediately(e.target.checked)}
                  />
                  <span>Submit immediately for decision</span>
                </label>
              ) : (
                <span className="text-xs text-sl-ink-muted">
                  Saved as a draft for Team Admin / Head Coach review.
                </span>
              )}

              <button
                type="submit"
                disabled={isCreating}
                className="rounded-lg bg-sl-pine px-4 py-2 text-sm font-semibold text-sl-on-pine hover:bg-sl-pine-hover disabled:opacity-50"
              >
                {isCreating
                  ? 'Attaching Evidence...'
                  : submitImmediately && isManager
                    ? 'Create & Submit Petition'
                    : 'Create Draft Petition'}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-sl-surface border border-sl-border rounded-xl p-3">
        <div role="tablist" aria-label="Filter petitions by status" className="flex flex-wrap gap-1.5">
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStatusFilter(tab.value)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-sl-pine text-sl-on-pine'
                    : 'bg-sl-surface-subtle text-sl-ink hover:bg-sl-surface-subtle'
                }`}
              >
                {tab.label} ({countsByStatus[tab.value]})
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="petition-type-filter" className="text-xs font-medium text-sl-ink-muted">
            Type:
          </label>
          <select
            id="petition-type-filter"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | PetitionType)}
            className="rounded-lg border border-sl-border-strong px-2.5 py-1.5 text-xs bg-sl-surface text-sl-ink"
          >
            <option value="all">All Types</option>
            <option value="ride_group_move">Ride Group Move</option>
            <option value="category_upgrade">Category Upgrade</option>
            <option value="category_downgrade">Category Downgrade</option>
          </select>
        </div>
      </div>

      {/* Petitions List */}
      {filteredPetitions.length === 0 ? (
        <div className="rounded-xl border border-dashed border-sl-border-strong bg-sl-surface py-12 text-center">
          <p className="text-sm font-medium text-sl-ink-muted">No petitions match these filters.</p>
          <p className="text-xs text-sl-ink-muted mt-1">
            Create a petition to automatically bundle TT splits, skill scores, and Strava volume.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredPetitions.map((petition) => {
            const isExpanded = expandedId === petition.petitionId;
            const isBusy = busyPetitionId === petition.petitionId;
            const ev = petition.evidenceSnapshot;
            const applyMoveChecked = applyMoveById[petition.petitionId] ?? true;

            const transitionSummary =
              petition.petitionType === 'ride_group_move'
                ? `${petition.currentGroupName ?? 'Unassigned'} → ${petition.requestedGroupName ?? petition.requestedGroupId ?? '—'}`
                : `${petition.currentCategory ?? 'Current'} → ${petition.requestedCategory ?? '—'}`;

            return (
              <article
                key={petition.petitionId}
                className="rounded-xl bg-sl-surface border border-sl-border shadow-sm overflow-hidden"
              >
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() =>
                    setExpandedId(isExpanded ? null : petition.petitionId)
                  }
                  className="w-full text-left p-4 hover:bg-sl-surface-subtle flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-bold text-sl-ink">
                        {petition.athleteName}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${PETITION_TYPE_STYLES[petition.petitionType]}`}
                      >
                        {PETITION_TYPE_LABELS[petition.petitionType]}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${PETITION_STATUS_STYLES[petition.status]}`}
                      >
                        {petition.status}
                      </span>
                      {petition.appliedToGroup && (
                        <span className="inline-flex items-center rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 text-xs font-medium text-emerald-900 dark:text-emerald-200">
                          Moved to Group
                        </span>
                      )}
                    </div>
                    <div className="text-sm text-sl-ink font-medium">
                      {transitionSummary}
                    </div>
                  </div>

                  <div className="flex items-center gap-4 text-xs text-sl-ink-muted">
                    <span>
                      TT:{' '}
                      <strong>
                        {formatSeconds(ev.latestTimeTrial?.durationSeconds)}
                      </strong>
                    </span>
                    <span>
                      Skill:{' '}
                      <strong>
                        {ev.latestSkillAverage !== null
                          ? `${ev.latestSkillAverage}/4`
                          : '—'}
                      </strong>
                    </span>
                    <span>
                      30d:{' '}
                      <strong>
                        {ev.strava.connected ? `${ev.strava.miles30d} mi` : '—'}
                      </strong>
                    </span>
                    <span className="text-sl-pine font-semibold">
                      {isExpanded ? 'Hide Details ▲' : 'View Evidence ▼'}
                    </span>
                  </div>
                </button>

                {isExpanded && (
                  <div className="border-t border-sl-border p-5 space-y-5 bg-sl-surface-subtle">
                    {/* Rationale */}
                    <div className="rounded-lg bg-sl-surface border border-sl-border p-4">
                      <div className="flex items-center justify-between mb-1.5">
                        <h3 className="text-xs font-semibold uppercase text-sl-ink-muted">
                          Coach Rationale
                        </h3>
                        {petition.status === 'draft' && (
                          <RoleGuard allowedRoles={COACH_ROLES}>
                            {editingDraftId === petition.petitionId ? (
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleSaveDraftEdit(petition.petitionId)}
                                  className="text-xs font-semibold text-sl-pine hover:underline"
                                >
                                  Save
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingDraftId(null)}
                                  className="text-xs text-sl-ink-muted hover:underline"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingDraftId(petition.petitionId);
                                  setEditRationale(petition.rationale);
                                }}
                                className="text-xs font-semibold text-sl-pine hover:underline"
                              >
                                Edit Rationale
                              </button>
                            )}
                          </RoleGuard>
                        )}
                      </div>

                      {editingDraftId === petition.petitionId ? (
                        <textarea
                          aria-label="Edit petition rationale"
                          rows={3}
                          value={editRationale}
                          onChange={(e) => setEditRationale(e.target.value)}
                          className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
                        />
                      ) : (
                        <p className="text-sm text-sl-ink whitespace-pre-wrap">
                          {petition.rationale}
                        </p>
                      )}

                      <div className="mt-3 flex flex-wrap gap-4 text-xs text-sl-ink-muted">
                        <span>Created: {formatDateTime(petition.createdAt)}</span>
                        {petition.submittedAt && (
                          <span>Submitted: {formatDateTime(petition.submittedAt)}</span>
                        )}
                        {petition.decidedAt && (
                          <span>Decided: {formatDateTime(petition.decidedAt)}</span>
                        )}
                      </div>
                      {petition.decisionNotes && (
                        <div className="mt-2 rounded bg-sl-surface-subtle border border-sl-border p-2.5 text-xs text-sl-ink">
                          <strong>Decision Notes:</strong> {petition.decisionNotes}
                        </div>
                      )}
                    </div>

                    {/* Supporting Evidence Packet */}
                    <div className="rounded-lg bg-sl-surface border border-sl-border p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-bold text-sl-ink">
                            Supporting Evidence Packet
                          </h3>
                          <p className="text-xs text-sl-ink-muted">
                            Snapshot captured: {formatDateTime(ev.capturedAt)}
                          </p>
                        </div>

                        {(petition.status === 'draft' ||
                          petition.status === 'submitted') && (
                          <RoleGuard allowedRoles={COACH_ROLES}>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleRefreshEvidence(petition.petitionId)}
                              className="rounded-lg border border-sl-border-strong bg-sl-surface px-3 py-1.5 text-xs font-semibold text-sl-ink hover:bg-sl-surface-subtle disabled:opacity-50"
                            >
                              {isBusy ? 'Refreshing...' : 'Refresh Evidence'}
                            </button>
                          </RoleGuard>
                        )}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        {/* TT Results */}
                        <div className="rounded-lg bg-sl-surface-subtle border border-sl-border p-3">
                          <div className="text-xs font-semibold uppercase text-sl-ink-muted">
                            Time Trial Results
                          </div>
                          {ev.latestTimeTrial ? (
                            <div className="mt-1.5 space-y-1">
                              <div className="text-xl font-bold text-sl-ink">
                                {formatSeconds(ev.latestTimeTrial.durationSeconds)}
                              </div>
                              <div className="text-xs text-sl-ink-muted">
                                {ev.latestTimeTrial.timeTrialName ?? 'Time Trial'} ·{' '}
                                {ev.latestTimeTrial.recordedDate}
                              </div>
                              {ev.latestTimeTrial.rank !== null && (
                                <div className="text-xs font-semibold text-sl-pine">
                                  Rank #{ev.latestTimeTrial.rank} of{' '}
                                  {ev.latestTimeTrial.totalParticipants}
                                </div>
                              )}
                              {ev.timeTrials.length > 1 && (
                                <div className="pt-1 border-t border-sl-border mt-2 space-y-0.5 text-[11px] text-sl-ink-muted">
                                  {ev.timeTrials.slice(1, 4).map((tt) => (
                                    <div key={`${tt.timeTrialId}-${tt.recordedDate}`}>
                                      {tt.recordedDate}: {formatSeconds(tt.durationSeconds)}
                                      {tt.rank ? ` (#${tt.rank})` : ''}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="mt-1.5 text-xs text-sl-ink-muted">
                              No time trial results recorded
                            </div>
                          )}
                        </div>

                        {/* Skill Rubric */}
                        <div className="rounded-lg bg-sl-surface-subtle border border-sl-border p-3">
                          <div className="text-xs font-semibold uppercase text-sl-ink-muted">
                            Skill Rubric Average
                          </div>
                          {ev.latestSkillAverage !== null ? (
                            <div className="mt-1.5 space-y-1">
                              <div className="text-xl font-bold text-sl-ink">
                                {ev.latestSkillAverage.toFixed(2)} / 4.0
                              </div>
                              {ev.skillAssessments[0] && (
                                <>
                                  <div className="text-xs text-sl-ink-muted">
                                    {ev.skillAssessments[0].label} ·{' '}
                                    {ev.skillAssessments[0].assessedAt}
                                  </div>
                                  <div className="flex flex-wrap gap-1 pt-1">
                                    {Object.entries(ev.skillAssessments[0].scores).map(
                                      ([skill, score]) => (
                                        <span
                                          key={skill}
                                          className="rounded bg-sl-surface border border-sl-border px-1.5 py-0.5 text-[11px] text-sl-ink"
                                        >
                                          {skill}: {score}
                                        </span>
                                      ),
                                    )}
                                  </div>
                                </>
                              )}
                            </div>
                          ) : (
                            <div className="mt-1.5 text-xs text-sl-ink-muted">
                              No skill assessments recorded
                            </div>
                          )}
                        </div>

                        {/* Strava Volume & PMC */}
                        <div className="rounded-lg bg-sl-surface-subtle border border-sl-border p-3">
                          <div className="text-xs font-semibold uppercase text-sl-ink-muted">
                            Strava Volume &amp; PMC
                          </div>
                          {ev.strava.connected ? (
                            <div className="mt-1.5 space-y-1.5 text-xs text-sl-ink">
                              <div>
                                <span className="font-semibold">7-Day:</span>{' '}
                                {ev.strava.miles7d} mi ·{' '}
                                {ev.strava.elevationFeet7d.toLocaleString()} ft (
                                {ev.strava.rides7d} rides)
                              </div>
                              <div>
                                <span className="font-semibold">30-Day:</span>{' '}
                                {ev.strava.miles30d} mi ·{' '}
                                {ev.strava.elevationFeet30d.toLocaleString()} ft (
                                {ev.strava.rides30d} rides)
                              </div>
                              {ev.strava.pmc && (
                                <div className="flex flex-wrap gap-1.5 pt-1">
                                  <span className="rounded bg-sl-pine-soft border border-sl-pine/30 px-2 py-0.5 text-[11px] font-semibold text-sl-ink">
                                    CTL {ev.strava.pmc.ctl}
                                  </span>
                                  <span className="rounded bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:text-amber-200">
                                    ATL {ev.strava.pmc.atl}
                                  </span>
                                  <span className="rounded bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 text-[11px] font-semibold text-emerald-900 dark:text-emerald-200">
                                    TSB {ev.strava.pmc.tsb}
                                  </span>
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="mt-1.5 text-xs text-sl-ink-muted">
                              Strava not connected
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Workflow Controls (Managers) */}
                    <RoleGuard allowedRoles={MANAGER_ROLES}>
                      <div className="rounded-lg bg-sl-surface border border-sl-border p-4 space-y-3">
                        <h3 className="text-xs font-semibold uppercase text-sl-ink-muted">
                          Review &amp; Decision
                        </h3>

                        {petition.status === 'draft' && (
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleSubmitPetition(petition.petitionId)}
                              className="rounded-lg bg-sl-pine px-4 py-2 text-xs font-semibold text-sl-on-pine hover:bg-sl-pine-hover disabled:opacity-50"
                            >
                              Submit Petition
                            </button>
                          </div>
                        )}

                        {petition.status === 'submitted' && (
                          <div className="space-y-3">
                            <div>
                              <label
                                htmlFor={`notes-${petition.petitionId}`}
                                className="block text-xs font-medium text-sl-ink-muted mb-1"
                              >
                                Decision Notes (optional)
                              </label>
                              <input
                                id={`notes-${petition.petitionId}`}
                                type="text"
                                value={decisionNotesById[petition.petitionId] ?? ''}
                                onChange={(e) =>
                                  setDecisionNotesById((prev) => ({
                                    ...prev,
                                    [petition.petitionId]: e.target.value,
                                  }))
                                }
                                placeholder="Add coaching decision rationale or NICA league ticket reference..."
                                className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
                              />
                            </div>

                            {petition.petitionType === 'ride_group_move' && (
                              <label className="inline-flex items-center gap-2 text-sm text-sl-ink">
                                <input
                                  type="checkbox"
                                  checked={applyMoveChecked}
                                  onChange={(e) =>
                                    setApplyMoveById((prev) => ({
                                      ...prev,
                                      [petition.petitionId]: e.target.checked,
                                    }))
                                  }
                                />
                                <span>
                                  Auto-move athlete to requested ride group (
                                  {petition.requestedGroupName ?? petition.requestedGroupId})
                                </span>
                              </label>
                            )}

                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDecidePetition(petition, 'approved')}
                                className="rounded-lg bg-sl-pine px-4 py-2 text-xs font-semibold text-sl-on-pine hover:bg-sl-pine-hover disabled:opacity-50"
                              >
                                Approve Petition
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleDecidePetition(petition, 'denied')}
                                className="rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                              >
                                Deny Petition
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleReopenPetition(petition.petitionId)}
                                className="rounded-lg border border-sl-border-strong bg-sl-surface px-3 py-2 text-xs font-semibold text-sl-ink hover:bg-sl-surface-subtle disabled:opacity-50"
                              >
                                Return to Draft
                              </button>
                            </div>
                          </div>
                        )}

                        {petition.status === 'denied' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleReopenPetition(petition.petitionId)}
                            className="rounded-lg border border-sl-border-strong bg-sl-surface px-4 py-2 text-xs font-semibold text-sl-ink hover:bg-sl-surface-subtle disabled:opacity-50"
                          >
                            Reopen as Draft
                          </button>
                        )}

                        {petition.status === 'approved' && (
                          <div className="text-xs text-emerald-900 dark:text-emerald-200 font-medium">
                            This petition has been approved
                            {petition.appliedToGroup
                              ? ' and the athlete ride group assignment has been updated.'
                              : '.'}
                          </div>
                        )}
                      </div>
                    </RoleGuard>

                    {/* NICA League Petition Summary Copy/Print */}
                    <div className="rounded-lg bg-sl-surface border border-sl-border p-4 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold uppercase text-sl-ink-muted">
                          NICA League Petition Summary
                        </h3>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleCopySummary(petition)}
                            className="rounded-lg border border-sl-border-strong bg-sl-surface px-3 py-1 text-xs font-semibold text-sl-ink hover:bg-sl-surface-subtle"
                          >
                            {copiedId === petition.petitionId
                              ? 'Copied!'
                              : 'Copy Summary'}
                          </button>
                          <button
                            type="button"
                            onClick={() => window.print()}
                            className="rounded-lg border border-sl-border-strong bg-sl-surface px-3 py-1 text-xs font-semibold text-sl-ink hover:bg-sl-surface-subtle"
                          >
                            Print
                          </button>
                        </div>
                      </div>
                      <pre className="rounded-lg bg-gray-900 text-gray-100 p-3 text-xs overflow-x-auto whitespace-pre-wrap font-mono">
                        {buildNicaPetitionSummary(petition)}
                      </pre>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

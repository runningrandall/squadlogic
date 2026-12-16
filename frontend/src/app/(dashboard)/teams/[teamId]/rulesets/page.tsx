'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth, type UserRole } from '@/lib/auth-context';
import { RoleGuard } from '@/components/role-guard';

export type SportDiscipline =
  | 'mtb_nica'
  | 'cyclocross'
  | 'gravel'
  | 'road'
  | 'other';

export type CategoryDivision =
  | 'middle_school'
  | 'high_school'
  | 'junior'
  | 'open';

export interface LeagueCategory {
  id: string;
  name: string;
  division: CategoryDivision;
  rank: number;
  defaultLaps: number | null;
}

export interface LeagueSeriesStage {
  key: string;
  label: string;
  order: number;
  isChampionship: boolean;
}

export interface LeagueWaveTemplateEntry {
  categoryName: string;
  stageTime: string;
  startTime: string;
  laps: number | null;
}

export interface LeagueWaveTemplate {
  waveName: string;
  entries: LeagueWaveTemplateEntry[];
}

export interface LeagueScoringRules {
  topScorersCount: number;
  requireMixedGender: boolean;
  notes?: string;
}

export interface LeagueRuleset {
  organizationId: string;
  teamId: string;
  presetId: string | null;
  leagueName: string;
  sportDiscipline: SportDiscipline;
  registrationSystemLabel: string;
  requireRegistrationVerified: boolean;
  requiredTrailWorkHours: number;
  requiredTeamShifts: number;
  requiredLeagueShifts: number;
  maxRiderToLeaderRatio: number;
  minLeadersPerGroup: number;
  categoryLadder: LeagueCategory[];
  seriesStages: LeagueSeriesStage[];
  defaultWaveTemplates: LeagueWaveTemplate[];
  scoringRules: LeagueScoringRules;
  createdAt: string;
  updatedAt: string;
}

export interface LeagueRulesetPreset {
  presetId: string;
  description: string;
  leagueName: string;
  sportDiscipline: SportDiscipline;
  registrationSystemLabel: string;
  requireRegistrationVerified: boolean;
  requiredTrailWorkHours: number;
  requiredTeamShifts: number;
  requiredLeagueShifts: number;
  maxRiderToLeaderRatio: number;
  minLeadersPerGroup: number;
  categoryLadder: LeagueCategory[];
  seriesStages: LeagueSeriesStage[];
  defaultWaveTemplates: LeagueWaveTemplate[];
  scoringRules: LeagueScoringRules;
}

export type EffectiveRulesetSource = 'team' | 'organization' | 'default';

interface EffectiveRulesetResponse {
  ruleset: LeagueRuleset;
  source: EffectiveRulesetSource;
}

interface PresetsResponse {
  presets: LeagueRulesetPreset[];
}

interface ApplyPresetResponse {
  ruleset: LeagueRuleset;
  source: 'team' | 'organization';
  seededWaveConfigsCount: number;
}

const ORG_EDITOR_ROLES: UserRole[] = ['SuperAdmin', 'OrgAdmin', 'OrgManager'];
const TEAM_EDITOR_ROLES: UserRole[] = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
];

const DISCIPLINE_LABELS: Record<SportDiscipline, string> = {
  mtb_nica: 'NICA Mountain Bike',
  cyclocross: 'Cyclocross',
  gravel: 'Gravel & Endurance',
  road: 'Road Cycling',
  other: 'Other Cycling / Club',
};

const DISCIPLINE_BADGE_STYLES: Record<SportDiscipline, string> = {
  mtb_nica: 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800',
  cyclocross: 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border-amber-200 dark:border-amber-800',
  gravel: 'bg-sl-sandstone-soft text-sl-sandstone border-sl-sandstone/40',
  road: 'bg-sky-100 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200 border-sl-pine/30',
  other: 'bg-sl-surface-subtle text-sl-ink border-sl-border',
};

const DIVISION_LABELS: Record<CategoryDivision, string> = {
  middle_school: 'Middle School',
  high_school: 'High School',
  junior: 'Junior',
  open: 'Open',
};

const SOURCE_BADGES: Record<
  EffectiveRulesetSource,
  { label: string; style: string }
> = {
  team: {
    label: 'Team Override',
    style: 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-200 border-indigo-200 dark:border-indigo-800',
  },
  organization: {
    label: 'Org Default',
    style: 'bg-sky-100 dark:bg-sky-950/60 text-sky-900 dark:text-sky-200 border-sl-pine/30',
  },
  default: {
    label: 'Utah NICA Default',
    style: 'bg-sl-surface-subtle text-sl-ink border-sl-border',
  },
};

function slugifyId(prefix: string, label: string, fallbackIndex: number): string {
  const slug = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || `${prefix}_${fallbackIndex}`;
}

export default function TeamLeagueRulesetsPage() {
  const { teamId } = useParams<{ teamId: string }>();
  const { user } = useAuth();

  const [presets, setPresets] = useState<LeagueRulesetPreset[]>([]);
  const [source, setSource] = useState<EffectiveRulesetSource>('default');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);

  // Preset application options
  const [seedWaveConfigs, setSeedWaveConfigs] = useState(false);
  const [applyingPresetId, setApplyingPresetId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  // Editable ruleset fields
  const [presetId, setPresetId] = useState<string | null>('utah-nica');
  const [leagueName, setLeagueName] = useState('');
  const [sportDiscipline, setSportDiscipline] =
    useState<SportDiscipline>('mtb_nica');
  const [registrationSystemLabel, setRegistrationSystemLabel] =
    useState('PitZone');
  const [requireRegistrationVerified, setRequireRegistrationVerified] =
    useState(true);
  const [requiredTrailWorkHours, setRequiredTrailWorkHours] = useState(3);
  const [requiredTeamShifts, setRequiredTeamShifts] = useState(1);
  const [requiredLeagueShifts, setRequiredLeagueShifts] = useState(1);
  const [maxRiderToLeaderRatio, setMaxRiderToLeaderRatio] = useState(6);
  const [minLeadersPerGroup, setMinLeadersPerGroup] = useState(2);
  const [categoryLadder, setCategoryLadder] = useState<LeagueCategory[]>([]);
  const [seriesStages, setSeriesStages] = useState<LeagueSeriesStage[]>([]);
  const [defaultWaveTemplates, setDefaultWaveTemplates] = useState<
    LeagueWaveTemplate[]
  >([]);
  const [topScorersCount, setTopScorersCount] = useState(4);
  const [requireMixedGender, setRequireMixedGender] = useState(true);
  const [scoringNotes, setScoringNotes] = useState('');

  const isAuthenticated = Boolean(user);
  const canEditTeam = Boolean(user && TEAM_EDITOR_ROLES.includes(user.role));
  const canEditOrg = Boolean(user && ORG_EDITOR_ROLES.includes(user.role));

  const hydrateForm = useCallback((ruleset: LeagueRuleset) => {
    setPresetId(ruleset.presetId ?? null);
    setLeagueName(ruleset.leagueName);
    setSportDiscipline(ruleset.sportDiscipline);
    setRegistrationSystemLabel(ruleset.registrationSystemLabel);
    setRequireRegistrationVerified(ruleset.requireRegistrationVerified);
    setRequiredTrailWorkHours(ruleset.requiredTrailWorkHours);
    setRequiredTeamShifts(ruleset.requiredTeamShifts);
    setRequiredLeagueShifts(ruleset.requiredLeagueShifts);
    setMaxRiderToLeaderRatio(ruleset.maxRiderToLeaderRatio);
    setMinLeadersPerGroup(Math.max(2, ruleset.minLeadersPerGroup));
    setCategoryLadder(
      [...ruleset.categoryLadder].sort((a, b) => a.rank - b.rank),
    );
    setSeriesStages(
      [...ruleset.seriesStages].sort((a, b) => a.order - b.order),
    );
    setDefaultWaveTemplates(ruleset.defaultWaveTemplates ?? []);
    setTopScorersCount(ruleset.scoringRules?.topScorersCount ?? 4);
    setRequireMixedGender(ruleset.scoringRules?.requireMixedGender ?? true);
    setScoringNotes(ruleset.scoringRules?.notes ?? '');
  }, []);

  const loadData = useCallback(
    async (showSpinner = false) => {
      try {
        if (showSpinner) {
          setIsLoading(true);
        }
        setError(null);
        const [effectiveRes, presetsRes] = await Promise.all([
          api.get<EffectiveRulesetResponse>(
            `/league-rulesets/effective?teamId=${encodeURIComponent(teamId)}`,
          ),
          api.get<PresetsResponse>('/league-rulesets/presets'),
        ]);

        setSource(effectiveRes.source);
        hydrateForm(effectiveRes.ruleset);
        setPresets(presetsRes.presets ?? []);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Failed to load league rulesets',
        );
      } finally {
        setIsLoading(false);
      }
    },
    [teamId, hydrateForm],
  );

  useEffect(() => {
    if (isAuthenticated && teamId) {
      loadData(true);
    }
  }, [isAuthenticated, teamId, loadData]);

  function buildPayload() {
    const normalizedCategories = categoryLadder.map((cat, index) => ({
      id: cat.id.trim() || slugifyId('cat', cat.name, index + 1),
      name: cat.name.trim(),
      division: cat.division,
      rank: index + 1,
      defaultLaps:
        cat.defaultLaps !== null && Number.isFinite(cat.defaultLaps)
          ? Math.max(1, Math.round(cat.defaultLaps))
          : null,
    }));

    const normalizedStages = seriesStages.map((stage, index) => ({
      key: stage.key.trim() || slugifyId('stage', stage.label, index + 1),
      label: stage.label.trim(),
      order: index + 1,
      isChampionship: stage.isChampionship,
    }));

    return {
      presetId,
      leagueName: leagueName.trim(),
      sportDiscipline,
      registrationSystemLabel: registrationSystemLabel.trim() || 'PitZone',
      requireRegistrationVerified,
      requiredTrailWorkHours: Math.max(0, Number(requiredTrailWorkHours) || 0),
      requiredTeamShifts: Math.max(0, Math.round(Number(requiredTeamShifts) || 0)),
      requiredLeagueShifts: Math.max(
        0,
        Math.round(Number(requiredLeagueShifts) || 0),
      ),
      maxRiderToLeaderRatio: Math.min(
        20,
        Math.max(2, Math.round(Number(maxRiderToLeaderRatio) || 6)),
      ),
      minLeadersPerGroup: Math.min(
        6,
        Math.max(2, Math.round(Number(minLeadersPerGroup) || 2)),
      ),
      categoryLadder: normalizedCategories,
      seriesStages: normalizedStages,
      defaultWaveTemplates,
      scoringRules: {
        topScorersCount: Math.max(1, Math.round(Number(topScorersCount) || 4)),
        requireMixedGender,
        ...(scoringNotes.trim() ? { notes: scoringNotes.trim() } : {}),
      },
    };
  }

  async function handleSave(scope: 'team' | 'organization') {
    if (!leagueName.trim()) {
      setError('League name is required.');
      return;
    }
    if (minLeadersPerGroup < 2) {
      setError('Two-Adult Rule requires at least 2 leaders per group.');
      return;
    }
    if (
      categoryLadder.length === 0 ||
      categoryLadder.some((c) => !c.name.trim())
    ) {
      setError('Add at least one category with a non-empty name.');
      return;
    }
    if (
      seriesStages.length === 0 ||
      seriesStages.some((s) => !s.label.trim() || !s.key.trim())
    ) {
      setError('Add at least one race series stage with a key and label.');
      return;
    }

    try {
      setIsSaving(true);
      setError(null);
      setBannerMessage(null);
      const endpoint =
        scope === 'team'
          ? `/teams/${teamId}/league-ruleset`
          : '/league-rulesets';
      const res = await api.put<EffectiveRulesetResponse>(
        endpoint,
        buildPayload(),
      );
      setSource(res.source);
      hydrateForm(res.ruleset);
      setBannerMessage(
        scope === 'team'
          ? 'Saved team league ruleset override.'
          : 'Saved organization default league ruleset.',
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to save league ruleset',
      );
    } finally {
      setIsSaving(false);
    }
  }

  async function handleApplyPreset(
    selectedPresetId: string,
    scope: 'team' | 'organization' = 'team',
  ) {
    try {
      setApplyingPresetId(selectedPresetId);
      setError(null);
      setBannerMessage(null);
      const endpoint =
        scope === 'team'
          ? `/teams/${teamId}/league-ruleset/apply-preset`
          : '/league-rulesets/apply-preset';

      const res = await api.post<ApplyPresetResponse>(endpoint, {
        presetId: selectedPresetId,
        seedWaveConfigs,
      });

      setSource(res.source);
      hydrateForm(res.ruleset);
      const waveNote =
        res.seededWaveConfigsCount > 0
          ? ` Seeded ${res.seededWaveConfigsCount} Race Day wave template${res.seededWaveConfigsCount === 1 ? '' : 's'}.`
          : '';
      setBannerMessage(
        `Applied "${res.ruleset.leagueName}" preset (${scope === 'team' ? 'Team Override' : 'Org Default'}).${waveNote}`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to apply league preset',
      );
    } finally {
      setApplyingPresetId(null);
    }
  }

  async function handleResetToOrgDefault() {
    try {
      setIsResetting(true);
      setError(null);
      setBannerMessage(null);
      await api.delete(`/teams/${teamId}/league-ruleset`);
      setBannerMessage('Team override removed. Now using organization default.');
      await loadData(false);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to reset team ruleset override',
      );
    } finally {
      setIsResetting(false);
    }
  }

  function handleAddCategory() {
    const nextRank = categoryLadder.length + 1;
    setCategoryLadder((prev) => [
      ...prev,
      {
        id: `cat-${Date.now()}-${nextRank}`,
        name: '',
        division: 'high_school',
        rank: nextRank,
        defaultLaps: 2,
      },
    ]);
  }

  function handleUpdateCategory(
    index: number,
    patch: Partial<LeagueCategory>,
  ) {
    setCategoryLadder((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
    );
  }

  function handleRemoveCategory(index: number) {
    setCategoryLadder((prev) =>
      prev
        .filter((_, idx) => idx !== index)
        .map((item, idx) => ({ ...item, rank: idx + 1 })),
    );
  }

  function handleMoveCategory(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= categoryLadder.length) return;
    setCategoryLadder((prev) => {
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next.map((item, idx) => ({ ...item, rank: idx + 1 }));
    });
  }

  function handleAddStage() {
    const nextOrder = seriesStages.length + 1;
    setSeriesStages((prev) => [
      ...prev,
      {
        key: `race_${nextOrder}`,
        label: `Race ${nextOrder}`,
        order: nextOrder,
        isChampionship: false,
      },
    ]);
  }

  function handleUpdateStage(
    index: number,
    patch: Partial<LeagueSeriesStage>,
  ) {
    setSeriesStages((prev) =>
      prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
    );
  }

  function handleRemoveStage(index: number) {
    setSeriesStages((prev) =>
      prev
        .filter((_, idx) => idx !== index)
        .map((item, idx) => ({ ...item, order: idx + 1 })),
    );
  }

  if (isLoading) {
    return (
      <div className="py-12 text-center text-sl-ink-muted">
        Loading league rulesets...
      </div>
    );
  }

  const activeBadge = SOURCE_BADGES[source];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-sm text-sl-ink-muted mb-1">
            <Link
              href={`/teams/${teamId}`}
              className="text-sl-pine hover:underline font-medium"
            >
              &larr; Back to Team
            </Link>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-bold text-sl-ink">
              League Rulesets
            </h1>
            <span
              data-testid="active-ruleset-source"
              className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${activeBadge.style}`}
            >
              {activeBadge.label}
            </span>
          </div>
          <p className="text-sm text-sl-ink-muted mt-1">
            Configure eligibility thresholds, registration system labels,
            youth-safety coaching guardrails, category ladders, and race series
            stages for your league.
          </p>
        </div>

        {source === 'team' && canEditTeam && (
          <button
            type="button"
            onClick={handleResetToOrgDefault}
            disabled={isResetting}
            className="rounded-lg border border-sl-border-strong bg-sl-surface px-4 py-2 text-sm font-semibold text-sl-ink hover:bg-sl-surface-subtle disabled:opacity-50"
          >
            {isResetting ? 'Resetting...' : 'Reset to Org Default'}
          </button>
        )}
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

      {/* League Preset Picker */}
      <section
        aria-labelledby="preset-picker-heading"
        className="rounded-xl bg-sl-surface border border-sl-border shadow-sm p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2
              id="preset-picker-heading"
              className="text-lg font-bold text-sl-ink"
            >
              Curated League Presets
            </h2>
            <p className="text-xs text-sl-ink-muted mt-0.5">
              Start from a built-in league template and customize any threshold
              or category below.
            </p>
          </div>

          <RoleGuard allowedRoles={TEAM_EDITOR_ROLES}>
            <label className="inline-flex items-center gap-2 text-sm text-sl-ink">
              <input
                type="checkbox"
                checked={seedWaveConfigs}
                onChange={(e) => setSeedWaveConfigs(e.target.checked)}
              />
              <span>Also seed Race Day wave templates</span>
            </label>
          </RoleGuard>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {presets.map((preset) => {
            const isActivePreset = presetId === preset.presetId;
            return (
              <div
                key={preset.presetId}
                className={`rounded-xl border p-4 flex flex-col justify-between gap-3 ${
                  isActivePreset
                    ? 'border-sl-pine bg-sl-pine-soft'
                    : 'border-sl-border bg-sl-surface'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-semibold text-sl-ink text-sm">
                      {preset.leagueName}
                    </h3>
                    <span
                      className={`shrink-0 inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium ${DISCIPLINE_BADGE_STYLES[preset.sportDiscipline]}`}
                    >
                      {DISCIPLINE_LABELS[preset.sportDiscipline]}
                    </span>
                  </div>
                  <p className="text-xs text-sl-ink-muted">{preset.description}</p>
                  <div className="flex flex-wrap gap-1.5 text-[11px] text-sl-ink pt-1">
                    <span className="rounded bg-sl-surface-subtle px-2 py-0.5">
                      {preset.registrationSystemLabel}
                    </span>
                    <span className="rounded bg-sl-surface-subtle px-2 py-0.5">
                      {preset.requiredTrailWorkHours}h trail
                    </span>
                    <span className="rounded bg-sl-surface-subtle px-2 py-0.5">
                      {preset.requiredTeamShifts} team /{' '}
                      {preset.requiredLeagueShifts} league shifts
                    </span>
                    <span className="rounded bg-sl-surface-subtle px-2 py-0.5">
                      {preset.maxRiderToLeaderRatio}:1 ratio
                    </span>
                    <span className="rounded bg-sl-surface-subtle px-2 py-0.5">
                      {preset.categoryLadder.length} categories
                    </span>
                  </div>
                </div>

                <RoleGuard allowedRoles={TEAM_EDITOR_ROLES}>
                  <div className="flex items-center gap-2 pt-2 border-t border-sl-border">
                    <button
                      type="button"
                      onClick={() => handleApplyPreset(preset.presetId, 'team')}
                      disabled={applyingPresetId !== null}
                      className="flex-1 rounded-lg bg-sl-pine px-3 py-1.5 text-xs font-semibold text-sl-on-pine hover:bg-sl-pine-hover disabled:opacity-50"
                    >
                      {applyingPresetId === preset.presetId
                        ? 'Applying...'
                        : 'Apply Preset'}
                    </button>
                    {canEditOrg && (
                      <button
                        type="button"
                        onClick={() =>
                          handleApplyPreset(preset.presetId, 'organization')
                        }
                        disabled={applyingPresetId !== null}
                        className="rounded-lg border border-sl-border-strong bg-sl-surface px-2.5 py-1.5 text-xs font-medium text-sl-ink hover:bg-sl-surface-subtle disabled:opacity-50"
                      >
                        Org Default
                      </button>
                    )}
                  </div>
                </RoleGuard>
              </div>
            );
          })}
        </div>
      </section>

      {/* Eligibility & Volunteer Thresholds */}
      <section
        aria-labelledby="eligibility-heading"
        className="rounded-xl bg-sl-surface border border-sl-border shadow-sm p-6 space-y-4"
      >
        <div>
          <h2
            id="eligibility-heading"
            className="text-lg font-bold text-sl-ink"
          >
            Eligibility &amp; Volunteer Thresholds
          </h2>
          <p className="text-xs text-sl-ink-muted mt-0.5">
            Controls how athlete race eligibility is computed across Obligations
            and Race Day call-up checks.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="league-name"
              className="block text-xs font-semibold uppercase text-sl-ink-muted mb-1"
            >
              League Name
            </label>
            <input
              id="league-name"
              type="text"
              value={leagueName}
              onChange={(e) => setLeagueName(e.target.value)}
              disabled={!canEditTeam}
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface disabled:bg-sl-surface-subtle text-sl-ink"
            />
          </div>

          <div>
            <label
              htmlFor="sport-discipline"
              className="block text-xs font-semibold uppercase text-sl-ink-muted mb-1"
            >
              Sport Discipline
            </label>
            <select
              id="sport-discipline"
              value={sportDiscipline}
              onChange={(e) =>
                setSportDiscipline(e.target.value as SportDiscipline)
              }
              disabled={!canEditTeam}
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface disabled:bg-sl-surface-subtle text-sl-ink"
            >
              {Object.entries(DISCIPLINE_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="registration-label"
              className="block text-xs font-semibold uppercase text-sl-ink-muted mb-1"
            >
              Registration System Label
            </label>
            <input
              id="registration-label"
              type="text"
              value={registrationSystemLabel}
              onChange={(e) => setRegistrationSystemLabel(e.target.value)}
              placeholder="PitZone, USA Cycling, BikeReg, Club Waiver"
              disabled={!canEditTeam}
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface disabled:bg-sl-surface-subtle text-sl-ink"
            />
          </div>

          <div className="flex items-end pb-2">
            <label className="inline-flex items-center gap-2 text-sm text-sl-ink">
              <input
                id="require-registration"
                type="checkbox"
                checked={requireRegistrationVerified}
                onChange={(e) =>
                  setRequireRegistrationVerified(e.target.checked)
                }
                disabled={!canEditTeam}
              />
              <span>Require registration verified for race eligibility</span>
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
          <div>
            <label
              htmlFor="trail-hours"
              className="block text-xs font-semibold uppercase text-sl-ink-muted mb-1"
            >
              Required Trail Work Hours
            </label>
            <input
              id="trail-hours"
              type="number"
              min={0}
              max={100}
              step={0.5}
              value={requiredTrailWorkHours}
              onChange={(e) =>
                setRequiredTrailWorkHours(Number(e.target.value))
              }
              disabled={!canEditTeam}
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface disabled:bg-sl-surface-subtle text-sl-ink"
            />
          </div>

          <div>
            <label
              htmlFor="team-shifts"
              className="block text-xs font-semibold uppercase text-sl-ink-muted mb-1"
            >
              Required Team Shifts
            </label>
            <input
              id="team-shifts"
              type="number"
              min={0}
              max={20}
              step={1}
              value={requiredTeamShifts}
              onChange={(e) => setRequiredTeamShifts(Number(e.target.value))}
              disabled={!canEditTeam}
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface disabled:bg-sl-surface-subtle text-sl-ink"
            />
          </div>

          <div>
            <label
              htmlFor="league-shifts"
              className="block text-xs font-semibold uppercase text-sl-ink-muted mb-1"
            >
              Required League Shifts
            </label>
            <input
              id="league-shifts"
              type="number"
              min={0}
              max={20}
              step={1}
              value={requiredLeagueShifts}
              onChange={(e) => setRequiredLeagueShifts(Number(e.target.value))}
              disabled={!canEditTeam}
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface disabled:bg-sl-surface-subtle text-sl-ink"
            />
          </div>
        </div>
      </section>

      {/* Youth Safety & Coaching Guardrails */}
      <section
        aria-labelledby="safety-heading"
        className="rounded-xl bg-sl-surface border border-sl-border shadow-sm p-6 space-y-4"
      >
        <div>
          <h2 id="safety-heading" className="text-lg font-bold text-sl-ink">
            Youth Safety &amp; Coaching Guardrails
          </h2>
          <p className="text-xs text-sl-ink-muted mt-0.5">
            SquadLogic enforces a hard floor of 2 adults per ride group to
            uphold youth safety and Two-Adult Rule policies across all leagues.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="max-ratio"
              className="block text-xs font-semibold uppercase text-sl-ink-muted mb-1"
            >
              Max Rider-to-Leader Ratio (e.g. 6 = 6:1)
            </label>
            <input
              id="max-ratio"
              type="number"
              min={2}
              max={20}
              step={1}
              value={maxRiderToLeaderRatio}
              onChange={(e) => setMaxRiderToLeaderRatio(Number(e.target.value))}
              disabled={!canEditTeam}
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface disabled:bg-sl-surface-subtle text-sl-ink"
            />
          </div>

          <div>
            <label
              htmlFor="min-leaders"
              className="block text-xs font-semibold uppercase text-sl-ink-muted mb-1"
            >
              Min Leaders per Group (Two-Adult Rule Floor &ge; 2)
            </label>
            <input
              id="min-leaders"
              type="number"
              min={2}
              max={6}
              step={1}
              value={minLeadersPerGroup}
              onChange={(e) => setMinLeadersPerGroup(Number(e.target.value))}
              disabled={!canEditTeam}
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface disabled:bg-sl-surface-subtle text-sl-ink"
            />
            <p className="text-xs text-amber-900 dark:text-amber-200 mt-1">
              Cannot be set below 2 leaders per group (Two-Adult Rule youth
              safety guardrail).
            </p>
          </div>
        </div>
      </section>

      {/* Category Ladder Editor */}
      <section
        aria-labelledby="category-ladder-heading"
        className="rounded-xl bg-sl-surface border border-sl-border shadow-sm p-6 space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2
              id="category-ladder-heading"
              className="text-lg font-bold text-sl-ink"
            >
              Category Ladder
            </h2>
            <p className="text-xs text-sl-ink-muted mt-0.5">
              Ordered racing categories used in petitions, placements, and race
              planning.
            </p>
          </div>
          <RoleGuard allowedRoles={TEAM_EDITOR_ROLES}>
            <button
              type="button"
              onClick={handleAddCategory}
              className="rounded-lg border border-sl-pine/30 bg-sl-pine-soft px-3 py-1.5 text-xs font-semibold text-sl-ink hover:bg-sl-pine-soft"
            >
              + Add Category
            </button>
          </RoleGuard>
        </div>

        <div className="space-y-2">
          {categoryLadder.map((cat, index) => (
            <div
              key={cat.id}
              className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center rounded-lg border border-sl-border p-3 bg-sl-surface-subtle"
            >
              <div className="md:col-span-1 text-xs font-semibold text-sl-ink-muted">
                #{index + 1}
              </div>
              <div className="md:col-span-4">
                <input
                  type="text"
                  aria-label={`Category ${index + 1} name`}
                  value={cat.name}
                  onChange={(e) =>
                    handleUpdateCategory(index, { name: e.target.value })
                  }
                  placeholder="Category name"
                  disabled={!canEditTeam}
                  className="w-full rounded-md border border-sl-border-strong px-2.5 py-1.5 text-sm bg-sl-surface disabled:bg-sl-surface-subtle text-sl-ink"
                />
              </div>
              <div className="md:col-span-3">
                <select
                  aria-label={`Category ${index + 1} division`}
                  value={cat.division}
                  onChange={(e) =>
                    handleUpdateCategory(index, {
                      division: e.target.value as CategoryDivision,
                    })
                  }
                  disabled={!canEditTeam}
                  className="w-full rounded-md border border-sl-border-strong px-2.5 py-1.5 text-sm bg-sl-surface disabled:bg-sl-surface-subtle text-sl-ink"
                >
                  {Object.entries(DIVISION_LABELS).map(([val, lbl]) => (
                    <option key={val} value={val}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </div>
              <div className="md:col-span-2">
                <input
                  type="number"
                  aria-label={`Category ${index + 1} laps`}
                  min={1}
                  max={50}
                  value={cat.defaultLaps ?? ''}
                  onChange={(e) =>
                    handleUpdateCategory(index, {
                      defaultLaps:
                        e.target.value === '' ? null : Number(e.target.value),
                    })
                  }
                  placeholder="Laps"
                  disabled={!canEditTeam}
                  className="w-full rounded-md border border-sl-border-strong px-2.5 py-1.5 text-sm bg-sl-surface disabled:bg-sl-surface-subtle text-sl-ink"
                />
              </div>
              <div className="md:col-span-2 flex items-center justify-end gap-1">
                {canEditTeam && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleMoveCategory(index, -1)}
                      disabled={index === 0}
                      aria-label={`Move ${cat.name || `category ${index + 1}`} up`}
                      className="rounded border border-sl-border-strong bg-sl-surface px-2 py-1 text-xs text-sl-ink hover:bg-sl-surface-subtle disabled:opacity-40"
                    >
                      &uarr;
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveCategory(index, 1)}
                      disabled={index === categoryLadder.length - 1}
                      aria-label={`Move ${cat.name || `category ${index + 1}`} down`}
                      className="rounded border border-sl-border-strong bg-sl-surface px-2 py-1 text-xs text-sl-ink hover:bg-sl-surface-subtle disabled:opacity-40"
                    >
                      &darr;
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRemoveCategory(index)}
                      disabled={categoryLadder.length <= 1}
                      aria-label={`Remove ${cat.name || `category ${index + 1}`}`}
                      className="rounded border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 px-2 py-1 text-xs text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-950/70 disabled:opacity-40"
                    >
                      Remove
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Race Series Stages & Scoring Rules */}
      <section
        aria-labelledby="stages-scoring-heading"
        className="rounded-xl bg-sl-surface border border-sl-border shadow-sm p-6 space-y-5"
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2
              id="stages-scoring-heading"
              className="text-lg font-bold text-sl-ink"
            >
              Race Series Stages &amp; Scoring Rules
            </h2>
            <p className="text-xs text-sl-ink-muted mt-0.5">
              Define the season race calendar stages and team scoring
              parameters.
            </p>
          </div>
          <RoleGuard allowedRoles={TEAM_EDITOR_ROLES}>
            <button
              type="button"
              onClick={handleAddStage}
              className="rounded-lg border border-sl-pine/30 bg-sl-pine-soft px-3 py-1.5 text-xs font-semibold text-sl-ink hover:bg-sl-pine-soft"
            >
              + Add Stage
            </button>
          </RoleGuard>
        </div>

        <div className="space-y-2">
          {seriesStages.map((stage, index) => (
            <div
              key={`${stage.key}-${index}`}
              className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center rounded-lg border border-sl-border p-3 bg-sl-surface-subtle"
            >
              <div className="md:col-span-3">
                <input
                  type="text"
                  aria-label={`Stage ${index + 1} key`}
                  value={stage.key}
                  onChange={(e) =>
                    handleUpdateStage(index, { key: e.target.value })
                  }
                  placeholder="stage_key"
                  disabled={!canEditTeam}
                  className="w-full rounded-md border border-sl-border-strong px-2.5 py-1.5 text-sm bg-sl-surface font-mono disabled:bg-sl-surface-subtle text-sl-ink"
                />
              </div>
              <div className="md:col-span-4">
                <input
                  type="text"
                  aria-label={`Stage ${index + 1} label`}
                  value={stage.label}
                  onChange={(e) =>
                    handleUpdateStage(index, { label: e.target.value })
                  }
                  placeholder="Stage label"
                  disabled={!canEditTeam}
                  className="w-full rounded-md border border-sl-border-strong px-2.5 py-1.5 text-sm bg-sl-surface disabled:bg-sl-surface-subtle text-sl-ink"
                />
              </div>
              <div className="md:col-span-3">
                <label className="inline-flex items-center gap-2 text-xs text-sl-ink">
                  <input
                    type="checkbox"
                    checked={stage.isChampionship}
                    onChange={(e) =>
                      handleUpdateStage(index, {
                        isChampionship: e.target.checked,
                      })
                    }
                    disabled={!canEditTeam}
                  />
                  <span>Championship Event</span>
                </label>
              </div>
              <div className="md:col-span-2 flex justify-end">
                {canEditTeam && (
                  <button
                    type="button"
                    onClick={() => handleRemoveStage(index)}
                    disabled={seriesStages.length <= 1}
                    aria-label={`Remove ${stage.label || `stage ${index + 1}`}`}
                    className="rounded border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 px-2 py-1 text-xs text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-950/70 disabled:opacity-40"
                  >
                    Remove
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-sl-border">
          <div>
            <label
              htmlFor="top-scorers-count"
              className="block text-xs font-semibold uppercase text-sl-ink-muted mb-1"
            >
              Top Scorers Count
            </label>
            <input
              id="top-scorers-count"
              type="number"
              min={1}
              max={50}
              value={topScorersCount}
              onChange={(e) => setTopScorersCount(Number(e.target.value))}
              disabled={!canEditTeam}
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface disabled:bg-sl-surface-subtle text-sl-ink"
            />
          </div>

          <div className="flex items-end pb-2">
            <label className="inline-flex items-center gap-2 text-sm text-sl-ink">
              <input
                id="require-mixed-gender"
                type="checkbox"
                checked={requireMixedGender}
                onChange={(e) => setRequireMixedGender(e.target.checked)}
                disabled={!canEditTeam}
              />
              <span>Require mixed-gender team scoring</span>
            </label>
          </div>

          <div className="md:col-span-2">
            <label
              htmlFor="scoring-notes"
              className="block text-xs font-semibold uppercase text-sl-ink-muted mb-1"
            >
              Scoring Notes
            </label>
            <textarea
              id="scoring-notes"
              rows={2}
              value={scoringNotes}
              onChange={(e) => setScoringNotes(e.target.value)}
              placeholder="Optional division scoring or tiebreaker details..."
              disabled={!canEditTeam}
              className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface disabled:bg-sl-surface-subtle text-sl-ink"
            />
          </div>
        </div>
      </section>

      {/* Save Actions */}
      <RoleGuard allowedRoles={TEAM_EDITOR_ROLES}>
        <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
          {canEditOrg && (
            <button
              type="button"
              onClick={() => handleSave('organization')}
              disabled={isSaving}
              className="rounded-lg border border-sl-border-strong bg-sl-surface px-4 py-2 text-sm font-semibold text-sl-ink hover:bg-sl-surface-subtle disabled:opacity-50"
            >
              {isSaving ? 'Saving...' : 'Save as Org Default'}
            </button>
          )}
          <button
            type="button"
            onClick={() => handleSave('team')}
            disabled={isSaving}
            className="rounded-lg bg-sl-pine px-5 py-2 text-sm font-semibold text-sl-on-pine hover:bg-sl-pine-hover disabled:opacity-50"
          >
            {isSaving ? 'Saving...' : 'Save as Team Override'}
          </button>
        </div>
      </RoleGuard>
    </div>
  );
}

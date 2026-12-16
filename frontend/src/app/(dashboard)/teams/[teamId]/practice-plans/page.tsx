'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { RoleGuard } from '@/components/role-guard';

export type PracticeTemplateCategory =
  | 'skills_fundamentals'
  | 'climbing_shifting'
  | 'descending_braking'
  | 'cornering_switchbacks'
  | 'race_prep'
  | 'endurance_trail'
  | 'trail_work';

export type PracticeTemplateSkillLevel = 'all' | 'beginner' | 'intermediate' | 'advanced';

export interface PracticeDrill {
  name: string;
  durationMinutes: number;
  focus: string;
  coachingCues: string[];
}

export interface PracticeTemplate {
  organizationId: string;
  templateId: string;
  title: string;
  category: PracticeTemplateCategory;
  skillLevel: PracticeTemplateSkillLevel;
  durationMinutes: number;
  summary: string;
  equipmentNeeded: string[];
  drills: PracticeDrill[];
  safetyNotes?: string | null;
  createdBy: string;
  isBuiltIn: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TurnoutAlert {
  code:
    | 'TWO_ADULT_RULE'
    | 'RATIO_EXCEEDED'
    | 'TEAM_RATIO_EXCEEDED'
    | 'MISSING_SESSION_PLAN'
    | 'TRAILSYNC_NOT_BOOKED';
  severity: 'critical' | 'warning' | 'info';
  scope: 'group' | 'team' | 'event';
  groupId?: string;
  groupName?: string;
  additionalLeadersNeeded: number;
  message: string;
}

export interface GroupTurnoutForecast {
  groupId: string;
  groupName: string;
  rosterCount: number;
  expectedRiders: number;
  assignedLeaders: number;
  minLeaders: number;
  targetRatio: number;
  maxRiderCapacity: number;
  additionalLeadersNeeded: number;
  meetsTwoAdultRule: boolean;
  meetsRatio: boolean;
}

export interface ForecastedPracticeEvent {
  eventId: string;
  title: string;
  type: string;
  startsAt: string;
  endsAt: string;
  locationName: string;
  weatherStatus: string;
  trailSyncBooked: boolean;
  hasSessionPlan: boolean;
  sessionPlanTitle: string | null;
  expectedTotalRiders: number;
  totalAssignedLeaders: number;
  teamMaxRiderCapacity: number;
  totalAdditionalLeadersNeeded: number;
  status: 'ready' | 'warning' | 'critical';
  groups: GroupTurnoutForecast[];
  alerts: TurnoutAlert[];
}

export interface TeamTurnoutForecast {
  teamId: string;
  lookaheadDays: number;
  generatedAt: string;
  effectiveMaxRiderToLeaderRatio?: number;
  effectiveMinLeadersPerGroup?: number;
  activeRosterSize: number;
  historicalAttendanceRatePct: number;
  rateSource: 'historical_rolling' | 'default_75_pct';
  historicalSessionsSampled: number;
  totalAssignedLeaders: number;
  upcomingEvents: ForecastedPracticeEvent[];
  summary: {
    upcomingEventCount: number;
    criticalAlertCount: number;
    warningAlertCount: number;
    eventsNeedingStaffing: number;
    eventsMissingSessionPlan: number;
    eventsMissingTrailSync: number;
  };
}

export interface RiderAttendanceStreak {
  athleteId: string;
  firstName: string;
  lastName: string;
  grade: number | null;
  groupName: string;
  currentStreak: number;
  longestStreak: number;
  attendedCount: number;
  totalSessions: number;
  attendanceRatePct: number;
  lastAttendedDate: string | null;
}

export interface TeamAttendanceStreaksReport {
  teamId: string;
  generatedAt: string;
  totalCompletedSessions: number;
  activeRiderCount: number;
  averageTurnoutRatePct: number;
  averageRidersPerSession: number;
  topStreakLeaders: RiderAttendanceStreak[];
  riders: RiderAttendanceStreak[];
}

type ActiveTab = 'library' | 'forecast' | 'streaks';

const MANAGER_ROLES: ('SuperAdmin' | 'OrgAdmin' | 'OrgManager' | 'TeamAdmin' | 'TeamManager')[] = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
];

const CATEGORY_LABELS: Record<PracticeTemplateCategory, string> = {
  skills_fundamentals: 'Skills Fundamentals',
  climbing_shifting: 'Climbing & Shifting',
  descending_braking: 'Descending & Braking',
  cornering_switchbacks: 'Cornering & Switchbacks',
  race_prep: 'Race Prep',
  endurance_trail: 'Endurance & Trail',
  trail_work: 'Trail Work',
};

const SKILL_LEVEL_LABELS: Record<PracticeTemplateSkillLevel, string> = {
  all: 'All Levels',
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
};

interface DrillDraft {
  name: string;
  durationMinutes: number;
  focus: string;
  cuesText: string;
}

const EMPTY_DRILL: DrillDraft = {
  name: '',
  durationMinutes: 20,
  focus: '',
  cuesText: '',
};

function openDialog(el: HTMLDialogElement | null) {
  if (!el) return;
  if (typeof el.showModal === 'function') {
    if (!el.open) el.showModal();
  } else {
    el.setAttribute('open', '');
  }
}

function closeDialog(el: HTMLDialogElement | null) {
  if (!el) return;
  if (typeof el.close === 'function' && el.open) {
    el.close();
  } else {
    el.removeAttribute('open');
  }
}

export default function PracticePlansPage() {
  const { teamId } = useParams<{ teamId: string }>();
  const { user } = useAuth();
  const applyDialogId = useId();
  const applyDialogRef = useRef<HTMLDialogElement | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>('library');
  const [templates, setTemplates] = useState<PracticeTemplate[]>([]);
  const [forecast, setForecast] = useState<TeamTurnoutForecast | null>(null);
  const [streaks, setStreaks] = useState<TeamAttendanceStreaksReport | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [skillFilter, setSkillFilter] = useState<string>('');
  const [lookaheadDays, setLookaheadDays] = useState<number>(21);
  const [expandedTemplateId, setExpandedTemplateId] = useState<string | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Create / Edit custom template form state
  const [showEditor, setShowEditor] = useState(false);
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formCategory, setFormCategory] = useState<PracticeTemplateCategory>('skills_fundamentals');
  const [formSkillLevel, setFormSkillLevel] = useState<PracticeTemplateSkillLevel>('all');
  const [formDuration, setFormDuration] = useState(75);
  const [formSummary, setFormSummary] = useState('');
  const [formEquipmentText, setFormEquipmentText] = useState('');
  const [formSafetyNotes, setFormSafetyNotes] = useState('');
  const [formDrills, setFormDrills] = useState<DrillDraft[]>([{ ...EMPTY_DRILL }]);

  // Apply-to-practice modal state
  const [applyTemplate, setApplyTemplate] = useState<PracticeTemplate | null>(null);
  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [isApplying, setIsApplying] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab');
    if (tabParam === 'forecast' || tabParam === 'streaks' || tabParam === 'library') {
      setActiveTab(tabParam);
    }
  }, []);

  const loadTemplates = useCallback(async () => {
    const params = new URLSearchParams();
    if (categoryFilter) params.set('category', categoryFilter);
    if (skillFilter) params.set('skillLevel', skillFilter);
    const qs = params.toString();
    const res = await api.get<{ items: PracticeTemplate[] }>(
      `/practice-templates${qs ? `?${qs}` : ''}`,
    );
    setTemplates(res.items);
  }, [categoryFilter, skillFilter]);

  const loadForecast = useCallback(async () => {
    if (!teamId) return;
    const res = await api.get<TeamTurnoutForecast>(
      `/teams/${teamId}/turnout-forecast?days=${lookaheadDays}`,
    );
    setForecast(res);
  }, [teamId, lookaheadDays]);

  const loadStreaks = useCallback(async () => {
    if (!teamId) return;
    const res = await api.get<TeamAttendanceStreaksReport>(
      `/teams/${teamId}/attendance-streaks`,
    );
    setStreaks(res);
  }, [teamId]);

  const loadAll = useCallback(async () => {
    if (!teamId) return;
    try {
      setIsLoading(true);
      setError(null);
      await Promise.all([loadTemplates(), loadForecast(), loadStreaks()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load practice planning data');
    } finally {
      setIsLoading(false);
    }
  }, [teamId, loadTemplates, loadForecast, loadStreaks]);

  useEffect(() => {
    if (user && teamId) {
      loadAll();
    }
  }, [user, teamId, loadAll]);

  function openCreateEditor() {
    setEditingTemplateId(null);
    setFormTitle('');
    setFormCategory('skills_fundamentals');
    setFormSkillLevel('all');
    setFormDuration(75);
    setFormSummary('');
    setFormEquipmentText('');
    setFormSafetyNotes('');
    setFormDrills([{ ...EMPTY_DRILL }]);
    setShowEditor(true);
  }

  function openEditEditor(tpl: PracticeTemplate) {
    setEditingTemplateId(tpl.templateId);
    setFormTitle(tpl.title);
    setFormCategory(tpl.category);
    setFormSkillLevel(tpl.skillLevel);
    setFormDuration(tpl.durationMinutes);
    setFormSummary(tpl.summary);
    setFormEquipmentText(tpl.equipmentNeeded.join(', '));
    setFormSafetyNotes(tpl.safetyNotes ?? '');
    setFormDrills(
      tpl.drills.map((d) => ({
        name: d.name,
        durationMinutes: d.durationMinutes,
        focus: d.focus,
        cuesText: d.coachingCues.join('\n'),
      })),
    );
    setShowEditor(true);
  }

  async function handleSaveTemplate(e: React.FormEvent) {
    e.preventDefault();
    const cleanedDrills: PracticeDrill[] = formDrills
      .filter((d) => d.name.trim() && d.focus.trim())
      .map((d) => ({
        name: d.name.trim(),
        durationMinutes: Math.max(1, Number(d.durationMinutes) || 15),
        focus: d.focus.trim(),
        coachingCues: d.cuesText
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean),
      }));

    if (!formTitle.trim() || !formSummary.trim() || cleanedDrills.length === 0) {
      setError('Please enter a title, summary, and at least one drill with focus and coaching cue.');
      return;
    }

    const drillsWithDefaultCue = cleanedDrills.map((d) => ({
      ...d,
      coachingCues: d.coachingCues.length > 0 ? d.coachingCues : ['Eyes ahead, smooth cadence'],
    }));

    const payload = {
      title: formTitle.trim(),
      category: formCategory,
      skillLevel: formSkillLevel,
      durationMinutes: Math.max(10, Number(formDuration) || 75),
      summary: formSummary.trim(),
      equipmentNeeded: formEquipmentText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      drills: drillsWithDefaultCue,
      safetyNotes: formSafetyNotes.trim() || undefined,
    };

    try {
      setError(null);
      if (editingTemplateId) {
        await api.patch(`/practice-templates/${editingTemplateId}`, payload);
        setFeedback(`Updated custom template "${payload.title}".`);
      } else {
        await api.post('/practice-templates', payload);
        setFeedback(`Created custom template "${payload.title}".`);
      }
      setShowEditor(false);
      await loadTemplates();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save practice template');
    }
  }

  async function handleCloneTemplate(tpl: PracticeTemplate) {
    try {
      setError(null);
      const cloned = await api.post<PracticeTemplate>('/practice-templates', {
        cloneFromTemplateId: tpl.templateId,
      });
      setFeedback(`Cloned "${tpl.title}" as "${cloned.title}".`);
      await loadTemplates();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clone template');
    }
  }

  async function handleDeleteTemplate(tpl: PracticeTemplate) {
    try {
      setError(null);
      await api.delete(`/practice-templates/${tpl.templateId}`);
      setFeedback(`Deleted template "${tpl.title}".`);
      await loadTemplates();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete template');
    }
  }

  function handleOpenApplyModal(tpl: PracticeTemplate) {
    setApplyTemplate(tpl);
    const firstUpcoming = forecast?.upcomingEvents[0]?.eventId ?? '';
    setSelectedEventId(firstUpcoming);
    openDialog(applyDialogRef.current);
  }

  function handleCloseApplyModal() {
    closeDialog(applyDialogRef.current);
    setApplyTemplate(null);
  }

  async function handleConfirmApply(e: React.FormEvent) {
    e.preventDefault();
    if (!applyTemplate || !selectedEventId) return;
    try {
      setIsApplying(true);
      setError(null);
      await api.post(`/events/${selectedEventId}/apply-template`, {
        templateId: applyTemplate.templateId,
      });
      setFeedback(`Applied "${applyTemplate.title}" to upcoming practice.`);
      handleCloseApplyModal();
      await loadForecast();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply template');
    } finally {
      setIsApplying(false);
    }
  }

  const upcomingEvents = forecast?.upcomingEvents ?? [];
  const activeRatio =
    forecast?.effectiveMaxRiderToLeaderRatio ??
    upcomingEvents[0]?.groups[0]?.targetRatio;
  const ratioHeaderLabel =
    activeRatio !== undefined ? `${activeRatio}:1 Ratio` : 'Staffing Ratio';
  const ratioWarningLabel =
    activeRatio !== undefined ? `${activeRatio}:1 Ratio Warning` : 'Ratio Warning';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-sl-ink-muted mb-1">
            <Link href={`/teams/${teamId}/schedule`} className="hover:underline text-sl-pine font-medium">
              Practice Schedule
            </Link>
            <span>/</span>
            <span>Practice Plans &amp; Turnout Forecast</span>
          </div>
          <h1 className="text-3xl font-bold text-sl-ink">
            Practice Plans, Turnout Forecast &amp; Attendance Streaks
          </h1>
          <p className="text-sm text-sl-ink-muted mt-1">
            {activeRatio !== undefined
              ? `Skills templates, pre-practice ${activeRatio}:1 & Two-Adult Rule staffing alerts, and rider attendance streaks.`
              : 'Skills templates, pre-practice rider-to-leader ratio & Two-Adult Rule staffing alerts, and rider attendance streaks.'}
          </p>
        </div>

        <RoleGuard allowedRoles={MANAGER_ROLES}>
          <button
            type="button"
            onClick={() => {
              setActiveTab('library');
              openCreateEditor();
            }}
            className="rounded-lg bg-sl-pine px-4 py-2 text-sm font-semibold text-sl-on-pine hover:bg-sl-pine-hover"
          >
            New Custom Template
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

      {feedback && (
        <div
          role="status"
          className="rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 p-4 text-sm text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-3"
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-semibold text-emerald-900 dark:text-emerald-200 hover:underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Single-row scrollable accessible tablist with underline indicator */}
      <div
        role="tablist"
        aria-label="Practice planning sections"
        className="flex overflow-x-auto border-b border-sl-border gap-6"
      >
        {(
          [
            {
              id: 'library',
              label: `Template Library (${templates.length})`,
            },
            {
              id: 'forecast',
              label: `Turnout Forecast & Ratio Alerts${
                forecast &&
                (forecast.summary.criticalAlertCount > 0 || forecast.summary.warningAlertCount > 0)
                  ? ` (${forecast.summary.criticalAlertCount + forecast.summary.warningAlertCount})`
                  : ''
              }`,
            },
            {
              id: 'streaks',
              label: 'Attendance Streaks',
            },
          ] as const
        ).map((tab) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveTab(tab.id)}
              className={`relative shrink-0 pb-3 text-sm font-semibold transition-colors whitespace-nowrap ${
                isSelected ? 'text-sl-pine' : 'text-sl-ink-muted hover:text-sl-ink'
              }`}
            >
              {tab.label}
              {isSelected && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 border-b-[3px] border-sl-pine"
                />
              )}
            </button>
          );
        })}
      </div>

      {isLoading && templates.length === 0 && !forecast ? (
        <div className="py-12 text-center text-sm text-sl-ink-muted">
          Loading practice planning data...
        </div>
      ) : null}

      {/* TAB 1: TEMPLATE LIBRARY */}
      {activeTab === 'library' && (
        <div role="tabpanel" aria-labelledby="tab-library" className="space-y-5">
          {/* Filters */}
          <div className="flex flex-wrap items-end gap-3 rounded-xl bg-sl-surface border border-sl-border p-4">
            <div>
              <label
                htmlFor="filter-category"
                className="block text-xs font-semibold text-sl-ink-muted mb-1"
              >
                Category
              </label>
              <select
                id="filter-category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="rounded-lg border border-sl-border-strong bg-sl-surface px-3 py-2 text-sm text-sl-ink"
              >
                <option value="">All Categories</option>
                {(Object.keys(CATEGORY_LABELS) as PracticeTemplateCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                htmlFor="filter-skill"
                className="block text-xs font-semibold text-sl-ink-muted mb-1"
              >
                Skill Level
              </label>
              <select
                id="filter-skill"
                value={skillFilter}
                onChange={(e) => setSkillFilter(e.target.value)}
                className="rounded-lg border border-sl-border-strong bg-sl-surface px-3 py-2 text-sm text-sl-ink"
              >
                <option value="">All Skill Levels</option>
                {(Object.keys(SKILL_LEVEL_LABELS) as PracticeTemplateSkillLevel[]).map((lvl) => (
                  <option key={lvl} value={lvl}>
                    {SKILL_LEVEL_LABELS[lvl]}
                  </option>
                ))}
              </select>
            </div>
            {(categoryFilter || skillFilter) && (
              <button
                type="button"
                onClick={() => {
                  setCategoryFilter('');
                  setSkillFilter('');
                }}
                className="rounded-lg border border-sl-border-strong px-3 py-2 text-xs font-medium text-sl-ink hover:bg-sl-surface-subtle"
              >
                Clear Filters
              </button>
            )}
          </div>

          {/* Custom Template Create/Edit Form */}
          {showEditor && (
            <form
              onSubmit={handleSaveTemplate}
              className="rounded-xl bg-sl-surface border border-sl-pine/30 p-5 space-y-4 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-sl-ink">
                  {editingTemplateId ? 'Edit Custom Template' : 'Create Custom Practice Template'}
                </h2>
                <button
                  type="button"
                  onClick={() => setShowEditor(false)}
                  className="text-xs font-semibold text-sl-ink-muted hover:text-sl-ink"
                >
                  Cancel
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div className="md:col-span-2">
                  <label
                    htmlFor="tpl-title"
                    className="block text-xs font-semibold text-sl-ink-muted mb-1"
                  >
                    Template Title
                  </label>
                  <input
                    id="tpl-title"
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="Switchback Mastery & Braking Control"
                    className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
                  />
                </div>
                <div>
                  <label
                    htmlFor="tpl-category"
                    className="block text-xs font-semibold text-sl-ink-muted mb-1"
                  >
                    Category
                  </label>
                  <select
                    id="tpl-category"
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value as PracticeTemplateCategory)}
                    className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
                  >
                    {(Object.keys(CATEGORY_LABELS) as PracticeTemplateCategory[]).map((cat) => (
                      <option key={cat} value={cat}>
                        {CATEGORY_LABELS[cat]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label
                      htmlFor="tpl-skill"
                      className="block text-xs font-semibold text-sl-ink-muted mb-1"
                    >
                      Skill Level
                    </label>
                    <select
                      id="tpl-skill"
                      value={formSkillLevel}
                      onChange={(e) =>
                        setFormSkillLevel(e.target.value as PracticeTemplateSkillLevel)
                      }
                      className="w-full rounded-lg border border-sl-border-strong px-2 py-2 text-sm bg-sl-surface text-sl-ink"
                    >
                      {(Object.keys(SKILL_LEVEL_LABELS) as PracticeTemplateSkillLevel[]).map(
                        (lvl) => (
                          <option key={lvl} value={lvl}>
                            {SKILL_LEVEL_LABELS[lvl]}
                          </option>
                        ),
                      )}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="tpl-duration"
                      className="block text-xs font-semibold text-sl-ink-muted mb-1"
                    >
                      Minutes
                    </label>
                    <input
                      id="tpl-duration"
                      type="number"
                      min={10}
                      max={360}
                      value={formDuration}
                      onChange={(e) => setFormDuration(Number(e.target.value))}
                      className="w-full rounded-lg border border-sl-border-strong px-2 py-2 text-sm bg-sl-surface text-sl-ink"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label
                  htmlFor="tpl-summary"
                  className="block text-xs font-semibold text-sl-ink-muted mb-1"
                >
                  Summary
                </label>
                <textarea
                  id="tpl-summary"
                  rows={2}
                  value={formSummary}
                  onChange={(e) => setFormSummary(e.target.value)}
                  placeholder="Describe the session goals and terrain suitability..."
                  className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="tpl-equipment"
                    className="block text-xs font-semibold text-sl-ink-muted mb-1"
                  >
                    Equipment Needed (comma-separated)
                  </label>
                  <input
                    id="tpl-equipment"
                    value={formEquipmentText}
                    onChange={(e) => setFormEquipmentText(e.target.value)}
                    placeholder="12 flat cones, Whistle, First-aid kit"
                    className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
                  />
                </div>
                <div>
                  <label
                    htmlFor="tpl-safety"
                    className="block text-xs font-semibold text-sl-ink-muted mb-1"
                  >
                    Safety Notes (optional)
                  </label>
                  <input
                    id="tpl-safety"
                    value={formSafetyNotes}
                    onChange={(e) => setFormSafetyNotes(e.target.value)}
                    placeholder="Check brake pads during ABCDE check"
                    className="w-full rounded-lg border border-sl-border-strong px-3 py-2 text-sm bg-sl-surface text-sl-ink"
                  />
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-sl-ink-muted">
                    Drill Progression
                  </span>
                  <button
                    type="button"
                    onClick={() => setFormDrills((prev) => [...prev, { ...EMPTY_DRILL }])}
                    className="text-xs font-semibold text-sl-pine hover:underline"
                  >
                    + Add Drill
                  </button>
                </div>

                {formDrills.map((drill, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-sl-border bg-sl-surface-subtle p-3 space-y-2"
                  >
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
                      <div className="md:col-span-2">
                        <label
                          htmlFor={`drill-name-${idx}`}
                          className="block text-xs font-medium text-sl-ink-muted mb-1"
                        >
                          Drill Name
                        </label>
                        <input
                          id={`drill-name-${idx}`}
                          value={drill.name}
                          onChange={(e) =>
                            setFormDrills((prev) =>
                              prev.map((d, i) => (i === idx ? { ...d, name: e.target.value } : d)),
                            )
                          }
                          placeholder="Neutral-to-Ready Progression"
                          className="w-full rounded-lg border border-sl-border-strong bg-sl-surface px-2.5 py-1.5 text-sm text-sl-ink"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`drill-mins-${idx}`}
                          className="block text-xs font-medium text-sl-ink-muted mb-1"
                        >
                          Duration (min)
                        </label>
                        <input
                          id={`drill-mins-${idx}`}
                          type="number"
                          min={1}
                          max={240}
                          value={drill.durationMinutes}
                          onChange={(e) =>
                            setFormDrills((prev) =>
                              prev.map((d, i) =>
                                i === idx ? { ...d, durationMinutes: Number(e.target.value) } : d,
                              ),
                            )
                          }
                          className="w-full rounded-lg border border-sl-border-strong bg-sl-surface px-2.5 py-1.5 text-sm text-sl-ink"
                        />
                      </div>
                      <div className="flex items-end justify-end">
                        {formDrills.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setFormDrills((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="text-xs font-semibold text-red-800 dark:text-red-200 hover:underline py-1.5"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                      <div>
                        <label
                          htmlFor={`drill-focus-${idx}`}
                          className="block text-xs font-medium text-sl-ink-muted mb-1"
                        >
                          Focus
                        </label>
                        <input
                          id={`drill-focus-${idx}`}
                          value={drill.focus}
                          onChange={(e) =>
                            setFormDrills((prev) =>
                              prev.map((d, i) =>
                                i === idx ? { ...d, focus: e.target.value } : d,
                              ),
                            )
                          }
                          placeholder="Balanced standing posture"
                          className="w-full rounded-lg border border-sl-border-strong bg-sl-surface px-2.5 py-1.5 text-sm text-sl-ink"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`drill-cues-${idx}`}
                          className="block text-xs font-medium text-sl-ink-muted mb-1"
                        >
                          Coaching Cues (one per line)
                        </label>
                        <textarea
                          id={`drill-cues-${idx}`}
                          rows={2}
                          value={drill.cuesText}
                          onChange={(e) =>
                            setFormDrills((prev) =>
                              prev.map((d, i) =>
                                i === idx ? { ...d, cuesText: e.target.value } : d,
                              ),
                            )
                          }
                          placeholder="Level pedals&#10;Heavy feet, light hands"
                          className="w-full rounded-lg border border-sl-border-strong bg-sl-surface px-2.5 py-1.5 text-sm text-sl-ink"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowEditor(false)}
                  className="rounded-lg border border-sl-border-strong px-4 py-2 text-sm font-medium text-sl-ink hover:bg-sl-surface-subtle"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-sl-pine px-5 py-2 text-sm font-semibold text-sl-on-pine hover:bg-sl-pine-hover"
                >
                  {editingTemplateId ? 'Save Changes' : 'Save Template'}
                </button>
              </div>
            </form>
          )}

          {/* Template Cards */}
          {templates.length === 0 ? (
            <div className="rounded-xl bg-sl-surface border border-sl-border p-10 text-center text-sm text-sl-ink-muted">
              No practice templates match your current filters.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {templates.map((tpl) => {
                const isExpanded = expandedTemplateId === tpl.templateId;
                return (
                  <article
                    key={tpl.templateId}
                    className="rounded-xl bg-sl-surface border border-sl-border shadow-sm p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                tpl.isBuiltIn
                                  ? 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-900 dark:text-indigo-200'
                                  : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
                              }`}
                            >
                              {tpl.isBuiltIn ? 'NICA Starter' : 'Custom'}
                            </span>
                            <span className="rounded-full bg-sl-surface-subtle text-sl-ink px-2.5 py-0.5 text-xs font-medium">
                              {CATEGORY_LABELS[tpl.category]}
                            </span>
                            <span className="rounded-full bg-sl-pine-soft text-sl-ink px-2.5 py-0.5 text-xs font-medium">
                              {SKILL_LEVEL_LABELS[tpl.skillLevel]} · {tpl.durationMinutes} min
                            </span>
                          </div>
                          <h2 className="text-lg font-bold text-sl-ink">{tpl.title}</h2>
                        </div>
                      </div>

                      <p className="text-sm text-sl-ink-muted">{tpl.summary}</p>

                      {/* Mini Drill Timeline Bar */}
                      <div className="flex flex-wrap gap-1.5">
                        {tpl.drills.map((drill, idx) => (
                          <span
                            key={idx}
                            className="rounded bg-sl-surface-subtle px-2 py-0.5 text-xs text-sl-ink"
                          >
                            {drill.durationMinutes}m {drill.name}
                          </span>
                        ))}
                      </div>

                      {isExpanded && (
                        <div className="mt-3 pt-3 border-t border-sl-border space-y-3">
                          <div className="space-y-2">
                            <h3 className="text-xs font-bold uppercase tracking-wide text-sl-ink-muted">
                              Drill Timeline &amp; NICA Coaching Cues
                            </h3>
                            <ol className="space-y-2">
                              {tpl.drills.map((drill, idx) => (
                                <li
                                  key={idx}
                                  className="rounded-lg bg-sl-surface-subtle border border-sl-border p-3"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-sm font-semibold text-sl-ink">
                                      {idx + 1}. {drill.name}
                                    </span>
                                    <span className="text-xs font-semibold text-sl-pine">
                                      {drill.durationMinutes} min
                                    </span>
                                  </div>
                                  <p className="text-xs text-sl-ink-muted mt-1">{drill.focus}</p>
                                  <ul className="mt-2 list-disc list-inside text-xs text-sl-ink space-y-0.5">
                                    {drill.coachingCues.map((cue, cIdx) => (
                                      <li key={cIdx}>{cue}</li>
                                    ))}
                                  </ul>
                                </li>
                              ))}
                            </ol>
                          </div>

                          {tpl.equipmentNeeded.length > 0 && (
                            <div className="text-xs text-sl-ink">
                              <span className="font-semibold text-sl-ink">Equipment: </span>
                              {tpl.equipmentNeeded.join(' · ')}
                            </div>
                          )}

                          {tpl.safetyNotes && (
                            <div className="rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 p-2.5 text-xs text-amber-900 dark:text-amber-200">
                              <strong>Safety Note:</strong> {tpl.safetyNotes}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-sl-border">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedTemplateId(isExpanded ? null : tpl.templateId)
                        }
                        className="text-xs font-semibold text-sl-pine hover:underline"
                      >
                        {isExpanded ? 'Hide Drills & Cues' : `Inspect ${tpl.drills.length} Drills & Cues`}
                      </button>

                      <RoleGuard allowedRoles={MANAGER_ROLES}>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleCloneTemplate(tpl)}
                            className="rounded-lg border border-sl-border-strong bg-sl-surface px-2.5 py-1.5 text-xs font-semibold text-sl-ink hover:bg-sl-surface-subtle"
                          >
                            Clone
                          </button>
                          {!tpl.isBuiltIn && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditEditor(tpl)}
                                className="rounded-lg border border-sl-border-strong bg-sl-surface px-2.5 py-1.5 text-xs font-semibold text-sl-ink hover:bg-sl-surface-subtle"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteTemplate(tpl)}
                                className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/50 px-2.5 py-1.5 text-xs font-semibold text-red-800 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-950/70"
                              >
                                Delete
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => handleOpenApplyModal(tpl)}
                            className="rounded-lg bg-sl-pine px-3 py-1.5 text-xs font-semibold text-sl-on-pine hover:bg-sl-pine-hover"
                          >
                            Apply to Upcoming Practice
                          </button>
                        </div>
                      </RoleGuard>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: TURNOUT FORECAST & RATIO ALERTS */}
      {activeTab === 'forecast' && (
        <div role="tabpanel" aria-labelledby="tab-forecast" className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-sl-surface border border-sl-border p-4">
            <div className="flex flex-wrap gap-6">
              <div>
                <div className="text-xs font-semibold uppercase text-sl-ink-muted">Active Roster</div>
                <div className="text-2xl font-bold text-sl-ink">
                  {forecast?.activeRosterSize ?? 0}
                </div>
              </div>
              <div>
                <div className="text-xs font-semibold uppercase text-sl-ink-muted">
                  Expected Turnout Rate
                </div>
                <div className="text-2xl font-bold text-sl-pine">
                  {forecast?.historicalAttendanceRatePct ?? 75}%
                </div>
                <div className="text-xs text-sl-ink-muted">
                  {forecast?.rateSource === 'historical_rolling'
                    ? `Rolling avg (${forecast.historicalSessionsSampled} sessions)`
                    : 'Default 75% baseline'}
                </div>
              </div>
              <div>
                <div className="text-xs font-semibold uppercase text-sl-ink-muted">
                  Assigned Ride Leaders
                </div>
                <div className="text-2xl font-bold text-sl-ink">
                  {forecast?.totalAssignedLeaders ?? 0}
                </div>
              </div>
              <div>
                <div className="text-xs font-semibold uppercase text-sl-ink-muted">
                  Staffing Alerts
                </div>
                <div className="text-2xl font-bold text-red-800 dark:text-red-200">
                  {(forecast?.summary.criticalAlertCount ?? 0) +
                    (forecast?.summary.warningAlertCount ?? 0)}
                </div>
              </div>
            </div>

            <div>
              <label
                htmlFor="forecast-lookahead"
                className="block text-xs font-semibold text-sl-ink-muted mb-1"
              >
                Lookahead Window
              </label>
              <select
                id="forecast-lookahead"
                value={lookaheadDays}
                onChange={(e) => setLookaheadDays(Number(e.target.value))}
                className="rounded-lg border border-sl-border-strong bg-sl-surface px-3 py-2 text-sm text-sl-ink"
              >
                <option value={7}>Next 7 days</option>
                <option value={14}>Next 14 days</option>
                <option value={21}>Next 21 days</option>
                <option value={30}>Next 30 days</option>
              </select>
            </div>
          </div>

          {upcomingEvents.length === 0 ? (
            <div className="rounded-xl bg-sl-surface border border-sl-border p-10 text-center text-sm text-sl-ink-muted">
              No upcoming practices scheduled in the next {lookaheadDays} days.{' '}
              <Link href={`/teams/${teamId}/schedule`} className="text-sl-pine font-semibold hover:underline">
                Schedule a practice
              </Link>
            </div>
          ) : (
            <div className="space-y-4">
              {upcomingEvents.map((ev) => (
                <section
                  key={ev.eventId}
                  className={`rounded-xl bg-sl-surface border p-5 shadow-sm space-y-4 ${
                    ev.status === 'critical'
                      ? 'border-red-200 dark:border-red-800'
                      : ev.status === 'warning'
                        ? 'border-amber-200 dark:border-amber-800'
                        : 'border-emerald-200 dark:border-emerald-800'
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-bold text-sl-ink">{ev.title}</h2>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-bold uppercase ${
                            ev.status === 'critical'
                              ? 'bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-200'
                              : ev.status === 'warning'
                                ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200'
                                : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
                          }`}
                        >
                          {ev.status === 'critical'
                            ? 'Two-Adult Rule Alert'
                            : ev.status === 'warning'
                              ? ratioWarningLabel
                              : 'Staffing Ready'}
                        </span>
                        {ev.totalAdditionalLeadersNeeded > 0 && (
                          <span className="rounded-full bg-red-700 text-white px-2.5 py-0.5 text-xs font-bold">
                            +{ev.totalAdditionalLeadersNeeded} leader
                            {ev.totalAdditionalLeadersNeeded === 1 ? '' : 's'} needed
                          </span>
                        )}
                      </div>
                      <p className="text-sm text-sl-ink-muted mt-1">
                        {new Date(ev.startsAt).toLocaleString()} · <strong>{ev.locationName}</strong>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="rounded-lg bg-sl-surface-subtle px-3 py-1.5 font-semibold text-sl-ink">
                        Forecast: {ev.expectedTotalRiders} riders
                      </span>
                      <span className="rounded-lg bg-sl-surface-subtle px-3 py-1.5 font-semibold text-sl-ink">
                        Capacity: {ev.teamMaxRiderCapacity} ({ev.totalAssignedLeaders} leaders)
                      </span>
                      <span
                        className={`rounded-lg px-3 py-1.5 font-semibold ${
                          ev.hasSessionPlan
                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
                            : 'bg-sl-surface-subtle text-sl-ink'
                        }`}
                      >
                        {ev.hasSessionPlan
                          ? `Plan: ${ev.sessionPlanTitle ?? 'Attached'}`
                          : 'No Session Plan'}
                      </span>
                    </div>
                  </div>

                  {/* Alert Banners */}
                  {ev.alerts.length > 0 && (
                    <div className="space-y-2">
                      {ev.alerts.map((alert, idx) => (
                        <div
                          key={idx}
                          className={`rounded-lg border px-3 py-2 text-xs font-medium flex flex-wrap items-center justify-between gap-2 ${
                            alert.severity === 'critical'
                              ? 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
                              : alert.severity === 'warning'
                                ? 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                                : 'bg-sl-pine-soft border-sl-pine/30 text-sl-ink'
                          }`}
                        >
                          <span>{alert.message}</span>
                          {alert.additionalLeadersNeeded > 0 && (
                            <span className="font-bold">
                              +{alert.additionalLeadersNeeded} leader
                              {alert.additionalLeadersNeeded === 1 ? '' : 's'} needed
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Per-Group Coverage Table */}
                  {ev.groups.length > 0 && (
                    <div
                      tabIndex={0}
                      role="region"
                      aria-label={`Ride group forecast for ${ev.title}`}
                      className="overflow-x-auto rounded-lg border border-sl-border"
                    >
                      <table className="w-full text-sm">
                        <caption className="sr-only">
                          Predicted rider turnout and leader coverage by ride group for {ev.title}
                        </caption>
                        <thead className="bg-sl-surface-subtle sticky top-0">
                          <tr className="border-b border-sl-border text-left text-xs font-semibold uppercase text-sl-ink-muted">
                            <th className="px-4 py-2.5">Ride Group</th>
                            <th className="px-4 py-2.5">Roster</th>
                            <th className="px-4 py-2.5">Expected Riders</th>
                            <th className="px-4 py-2.5">Leaders / Capacity</th>
                            <th className="px-4 py-2.5">Two-Adult Rule</th>
                            <th className="px-4 py-2.5">{ratioHeaderLabel}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {ev.groups.map((grp) => (
                            <tr key={grp.groupId} className="border-b border-sl-border last:border-0">
                              <th scope="row" className="px-4 py-2.5 text-left font-semibold text-sl-ink">
                                {grp.groupName}
                              </th>
                              <td className="px-4 py-2.5 text-sl-ink-muted">{grp.rosterCount}</td>
                              <td className="px-4 py-2.5 font-semibold text-sl-ink">
                                {grp.expectedRiders}
                              </td>
                              <td className="px-4 py-2.5 text-sl-ink">
                                {grp.assignedLeaders} leader{grp.assignedLeaders === 1 ? '' : 's'} (cap{' '}
                                {grp.maxRiderCapacity} · {grp.targetRatio}:1)
                              </td>
                              <td className="px-4 py-2.5">
                                <span
                                  className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                                    grp.meetsTwoAdultRule
                                      ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
                                      : 'bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-200'
                                  }`}
                                >
                                  {grp.meetsTwoAdultRule ? 'Compliant' : `Need ${grp.minLeaders}+`}
                                </span>
                              </td>
                              <td className="px-4 py-2.5">
                                <span
                                  className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                                    grp.meetsRatio
                                      ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
                                      : 'bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200'
                                  }`}
                                >
                                  {grp.meetsRatio
                                    ? 'OK'
                                    : `+${grp.additionalLeadersNeeded} needed`}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: ATTENDANCE STREAKS */}
      {activeTab === 'streaks' && (
        <div role="tabpanel" aria-labelledby="tab-streaks" className="space-y-5">
          {/* Summary KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl bg-sl-surface border border-sl-border p-4">
              <div className="text-xs font-semibold uppercase text-sl-ink-muted">
                Completed Practices
              </div>
              <div className="text-2xl font-bold text-sl-ink mt-1">
                {streaks?.totalCompletedSessions ?? 0}
              </div>
            </div>
            <div className="rounded-xl bg-sl-surface border border-sl-border p-4">
              <div className="text-xs font-semibold uppercase text-sl-ink-muted">
                Team Avg Turnout Rate
              </div>
              <div className="text-2xl font-bold text-emerald-900 dark:text-emerald-200 mt-1">
                {streaks?.averageTurnoutRatePct ?? 0}%
              </div>
            </div>
            <div className="rounded-xl bg-sl-surface border border-sl-border p-4">
              <div className="text-xs font-semibold uppercase text-sl-ink-muted">
                Avg Riders / Practice
              </div>
              <div className="text-2xl font-bold text-sl-pine mt-1">
                {streaks?.averageRidersPerSession ?? 0}
              </div>
            </div>
            <div className="rounded-xl bg-sl-surface border border-sl-border p-4">
              <div className="text-xs font-semibold uppercase text-sl-ink-muted">
                Active Riders Tracked
              </div>
              <div className="text-2xl font-bold text-sl-ink mt-1">
                {streaks?.activeRiderCount ?? 0}
              </div>
            </div>
          </div>

          {/* Top Streak Leaders */}
          {streaks && streaks.topStreakLeaders.length > 0 && (
            <section className="rounded-xl bg-gradient-to-r from-amber-50 dark:from-amber-950/40 to-orange-50 dark:to-orange-950/40 border border-amber-200 dark:border-amber-800 p-5 space-y-3">
              <h2 className="text-base font-bold text-amber-900 dark:text-amber-200">Top Active Streak Leaders</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                {streaks.topStreakLeaders.map((leader, idx) => (
                  <div
                    key={leader.athleteId}
                    className="rounded-lg bg-sl-surface border border-amber-200 dark:border-amber-800 p-3 shadow-xs"
                  >
                    <div className="text-xs font-bold text-amber-900 dark:text-amber-200">#{idx + 1} Streak</div>
                    <div className="text-sm font-bold text-sl-ink mt-0.5">
                      {leader.firstName} {leader.lastName}
                    </div>
                    <div className="text-xs text-sl-ink-muted">{leader.groupName}</div>
                    <div className="mt-2 flex items-baseline gap-2">
                      <span className="text-lg font-extrabold text-sl-sandstone">
                        {leader.currentStreak}
                      </span>
                      <span className="text-xs text-sl-ink-muted">
                        in a row ({leader.attendanceRatePct}%)
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Full Leaderboard Table */}
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="streaks-table-caption"
            className="rounded-xl bg-sl-surface border border-sl-border shadow-sm overflow-x-auto"
          >
            <table className="w-full text-sm">
              <caption id="streaks-table-caption" className="sr-only">
                Rider attendance streak leaderboard
              </caption>
              <thead className="bg-sl-surface-subtle sticky top-0">
                <tr className="border-b border-sl-border text-left text-xs font-semibold uppercase text-sl-ink-muted">
                  <th className="px-5 py-3">Rider</th>
                  <th className="px-5 py-3">Ride Group</th>
                  <th className="px-5 py-3">Current Streak</th>
                  <th className="px-5 py-3">Longest Streak</th>
                  <th className="px-5 py-3">Attendance %</th>
                  <th className="px-5 py-3">Sessions</th>
                  <th className="px-5 py-3">Last Attended</th>
                </tr>
              </thead>
              <tbody>
                {!streaks || streaks.riders.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-6 py-10 text-center text-sm text-sl-ink-muted">
                      No active riders or attendance records yet.
                    </td>
                  </tr>
                ) : (
                  streaks.riders.map((rider) => (
                    <tr key={rider.athleteId} className="border-b border-sl-border last:border-0">
                      <th scope="row" className="px-5 py-3 text-left font-semibold text-sl-ink">
                        {rider.firstName} {rider.lastName}
                        {rider.grade ? (
                          <span className="ml-1.5 text-xs font-normal text-sl-ink-muted">
                            Gr {rider.grade}
                          </span>
                        ) : null}
                      </th>
                      <td className="px-5 py-3 text-xs text-sl-ink-muted">{rider.groupName}</td>
                      <td className="px-5 py-3">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${
                            rider.currentStreak >= 3
                              ? 'bg-sl-sandstone-soft text-sl-sandstone'
                              : rider.currentStreak > 0
                                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-200'
                                : 'bg-sl-surface-subtle text-sl-ink-muted'
                          }`}
                        >
                          {rider.currentStreak}
                        </span>
                      </td>
                      <td className="px-5 py-3 font-medium text-sl-ink">
                        {rider.longestStreak}
                      </td>
                      <td className="px-5 py-3">
                        <span className="font-semibold text-sl-ink">
                          {rider.attendanceRatePct}%
                        </span>
                      </td>
                      <td className="px-5 py-3 text-xs text-sl-ink-muted">
                        {rider.attendedCount} / {rider.totalSessions}
                      </td>
                      <td className="px-5 py-3 text-xs text-sl-ink-muted">
                        {rider.lastAttendedDate ?? '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Native <dialog> modal for 1-click Apply Template to Upcoming Practice */}
      <dialog
        ref={applyDialogRef}
        aria-labelledby={applyDialogId}
        {...({ closedby: 'any' } as Record<string, string>)}
        onCancel={(e) => {
          e.preventDefault();
          handleCloseApplyModal();
        }}
        className="m-auto w-full max-w-md rounded-xl border border-sl-border bg-sl-surface p-6 shadow-xl backdrop:bg-black/40 overscroll-contain"
      >
        <h2 id={applyDialogId} className="text-lg font-bold text-sl-ink">
          Apply Practice Template
        </h2>
        {applyTemplate && (
          <form onSubmit={handleConfirmApply} className="mt-3 space-y-4">
            <p className="text-sm text-sl-ink-muted">
              Attach <strong>{applyTemplate.title}</strong> ({applyTemplate.durationMinutes} min) as
              the structured session plan on an upcoming practice:
            </p>

            {upcomingEvents.length === 0 ? (
              <div className="rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 p-3 text-xs text-amber-900 dark:text-amber-200">
                No upcoming practices found in the next {lookaheadDays} days. Schedule a practice
                first.
              </div>
            ) : (
              <div>
                <label
                  htmlFor="apply-event-select"
                  className="block text-xs font-semibold text-sl-ink mb-1"
                >
                  Upcoming Practice
                </label>
                <select
                  id="apply-event-select"
                  value={selectedEventId}
                  onChange={(e) => setSelectedEventId(e.target.value)}
                  className="w-full rounded-lg border border-sl-border-strong bg-sl-surface px-3 py-2 text-sm text-sl-ink"
                >
                  {upcomingEvents.map((ev) => (
                    <option key={ev.eventId} value={ev.eventId}>
                      {ev.title} — {new Date(ev.startsAt).toLocaleDateString()} ({ev.locationName})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={handleCloseApplyModal}
                className="rounded-lg border border-sl-border-strong px-4 py-2 text-sm font-medium text-sl-ink hover:bg-sl-surface-subtle"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isApplying || !selectedEventId}
                className="rounded-lg bg-sl-pine px-4 py-2 text-sm font-semibold text-sl-on-pine hover:bg-sl-pine-hover disabled:opacity-50"
              >
                {isApplying ? 'Applying...' : 'Confirm Apply'}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}

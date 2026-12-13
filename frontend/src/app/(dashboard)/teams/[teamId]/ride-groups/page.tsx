'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { RoleGuard } from '@/components/role-guard';

interface BoardRiderCard {
  athleteId: string;
  firstName: string;
  lastName: string;
  grade: number | null;
  latestTimeTrialSeconds: number | null;
  latestSkillAverage: number | null;
  latestSkillLabel: string | null;
  stravaMiles7d?: number | null;
  stravaMiles30d?: number | null;
  stravaElevationFeet30d?: number | null;
}

interface BoardLeader {
  coachId: string;
  firstName: string;
  lastName: string;
  roleType: string;
  nicaLicenseLevel: string;
}

interface GroupCoverage {
  riderCount: number;
  leaderCount: number;
  targetRatio: number;
  minLeaders: number;
  requiredLeaders: number;
  ratio: number | null;
  meetsRatio: boolean;
  meetsTwoAdultRule: boolean;
  headcountForTrailSync: number;
}

interface RideGroupColumn {
  group: {
    groupId: string;
    name: string;
    description: string;
    sortOrder?: number;
    targetRatio?: number;
    minLeaders?: number;
    leaderCoachIds?: string[];
  };
  riders: BoardRiderCard[];
  leaders: BoardLeader[];
  coverage: GroupCoverage;
}

interface RideGroupBoard {
  teamId: string;
  latestTimeTrialName: string | null;
  effectiveMaxRiderToLeaderRatio?: number;
  effectiveMinLeadersPerGroup?: number;
  groups: RideGroupColumn[];
  unassignedAthletes: BoardRiderCard[];
  availableCoaches: BoardLeader[];
  trailSyncSummary: {
    totalRiders: number;
    totalLeaders: number;
    totalHeadcount: number;
    groupsCompliant: number;
    totalGroups: number;
  };
}

const MANAGER_ROLES: ('SuperAdmin' | 'OrgAdmin' | 'OrgManager' | 'TeamAdmin' | 'TeamManager')[] = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'TeamAdmin',
  'TeamManager',
];

function formatSeconds(sec: number | null): string {
  if (sec === null) return '—';
  const mins = Math.floor(sec / 60);
  const rem = Math.round(sec % 60);
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}

export default function RideGroupsBoardPage() {
  const { teamId } = useParams<{ teamId: string }>();
  const { user } = useAuth();
  const [board, setBoard] = useState<RideGroupBoard | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState<{ athleteId: string; fromGroupId: string | null } | null>(null);
  const [editingLeadersFor, setEditingLeadersFor] = useState<string | null>(null);
  const [selectedLeaderIds, setSelectedLeaderIds] = useState<string[]>([]);
  const [newGroupName, setNewGroupName] = useState('');
  const [creatingGroup, setCreatingGroup] = useState(false);

  const loadBoard = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);
      const data = await api.get<RideGroupBoard>(`/teams/${teamId}/ride-group-board`);
      setBoard(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load ride group board');
    } finally {
      setIsLoading(false);
    }
  }, [teamId]);

  useEffect(() => {
    if (user && teamId) {
      loadBoard();
    }
  }, [user, teamId, loadBoard]);

  async function handleMoveAthlete(
    athleteId: string,
    fromGroupId: string | null,
    toGroupId: string | null,
  ) {
    if (fromGroupId === toGroupId) return;
    try {
      await api.post(`/teams/${teamId}/ride-group-board/move-athlete`, {
        athleteId,
        fromGroupId,
        toGroupId,
      });
      await loadBoard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to move rider');
    }
  }

  async function handleSaveLeaders(groupId: string) {
    try {
      await api.put(`/teams/${teamId}/ride-group-board/groups/${groupId}/leaders`, {
        leaderCoachIds: selectedLeaderIds,
      });
      setEditingLeadersFor(null);
      await loadBoard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update leaders');
    }
  }

  async function handleCreateGroup(e: React.FormEvent) {
    e.preventDefault();
    if (!newGroupName.trim()) return;
    try {
      setCreatingGroup(true);
      await api.post(`/teams/${teamId}/groups`, {
        name: newGroupName.trim(),
        sortOrder: (board?.groups.length ?? 0) + 1,
      });
      setNewGroupName('');
      await loadBoard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create group');
    } finally {
      setCreatingGroup(false);
    }
  }

  if (isLoading) {
    return <div className="py-12 text-center text-gray-500">Loading ride groups...</div>;
  }

  if (error) {
    return (
      <div className="rounded-lg bg-red-50 border border-red-200 p-4 text-red-800">{error}</div>
    );
  }

  if (!board) return null;

  const activeRatio =
    board.effectiveMaxRiderToLeaderRatio ?? board.groups[0]?.coverage.targetRatio;
  const ratioLabel = activeRatio !== undefined ? `${activeRatio}:1` : 'Configured';

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Ride Group Board</h1>
          <p className="text-sm text-gray-500 mt-1">
            Drag riders between groups, enforce {ratioLabel} leader coverage + Two-Adult Rule, and review TrailSync headcounts.
            {board.latestTimeTrialName ? ` Latest TT: ${board.latestTimeTrialName}.` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href={`/teams/${teamId}/petitions`}
            className="rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-100 transition-colors"
          >
            Petitions
          </Link>
          <RoleGuard allowedRoles={MANAGER_ROLES}>
            <form onSubmit={handleCreateGroup} className="flex items-center gap-2">
              <input
                type="text"
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder="New group name (e.g. Group 1)"
                className="rounded-lg border border-gray-300 px-3 py-2 text-sm bg-white"
              />
              <button
                type="submit"
                disabled={creatingGroup || !newGroupName.trim()}
                className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white font-semibold hover:bg-blue-700 disabled:opacity-50"
              >
                Add Group
              </button>
            </form>
          </RoleGuard>
        </div>
      </div>

      {/* TrailSync Summary Banner */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
        <div className="rounded-xl bg-white border border-gray-200 p-4">
          <div className="text-xs font-medium text-gray-500 uppercase">Assigned Riders</div>
          <div className="text-2xl font-bold text-gray-900 mt-1">{board.trailSyncSummary.totalRiders}</div>
        </div>
        <div className="rounded-xl bg-white border border-gray-200 p-4">
          <div className="text-xs font-medium text-gray-500 uppercase">Assigned Leaders</div>
          <div className="text-2xl font-bold text-blue-700 mt-1">{board.trailSyncSummary.totalLeaders}</div>
        </div>
        <div className="rounded-xl bg-white border border-gray-200 p-4">
          <div className="text-xs font-medium text-gray-500 uppercase">TrailSync Headcount</div>
          <div className="text-2xl font-bold text-purple-700 mt-1">{board.trailSyncSummary.totalHeadcount}</div>
        </div>
        <div className="rounded-xl bg-white border border-gray-200 p-4">
          <div className="text-xs font-medium text-gray-500 uppercase">{ratioLabel} Ratio Compliant</div>
          <div
            className={`text-2xl font-bold mt-1 ${
              board.trailSyncSummary.groupsCompliant === board.trailSyncSummary.totalGroups
                ? 'text-emerald-700'
                : 'text-amber-600'
            }`}
          >
            {board.trailSyncSummary.groupsCompliant} / {board.trailSyncSummary.totalGroups}
          </div>
        </div>
      </div>

      {/* Board Columns */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        {board.groups.map((col) => (
          <div
            key={col.group.groupId}
            onDragOver={(e) => e.preventDefault()}
            onDrop={() => {
              if (dragging) {
                handleMoveAthlete(dragging.athleteId, dragging.fromGroupId, col.group.groupId);
                setDragging(null);
              }
            }}
            className={`rounded-xl bg-white border shadow-sm p-4 flex flex-col gap-3 ${
              col.coverage.meetsRatio ? 'border-gray-200' : 'border-amber-300'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-gray-900">{col.group.name}</h2>
                <div className="text-xs text-gray-500">
                  {col.coverage.riderCount} riders · {col.coverage.leaderCount} leaders · Max{' '}
                  {col.coverage.targetRatio}:1 · TrailSync:{' '}
                  <strong>{col.coverage.headcountForTrailSync}</strong>
                </div>
              </div>
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  col.coverage.meetsRatio && col.coverage.meetsTwoAdultRule
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                {col.coverage.meetsRatio
                  ? `${col.coverage.ratio ?? 0}:1 OK`
                  : `Need ${col.coverage.requiredLeaders} leaders`}
              </span>
            </div>

            {/* Leaders Section */}
            <div className="rounded-lg bg-gray-50 border border-gray-100 p-2.5">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-semibold uppercase text-gray-500">
                  Leaders (min {col.coverage.minLeaders})
                </span>
                <RoleGuard allowedRoles={MANAGER_ROLES}>
                  <button
                    onClick={() => {
                      setEditingLeadersFor(col.group.groupId);
                      setSelectedLeaderIds(col.group.leaderCoachIds ?? []);
                    }}
                    className="text-xs text-blue-600 hover:underline font-medium"
                  >
                    Assign
                  </button>
                </RoleGuard>
              </div>
              {editingLeadersFor === col.group.groupId ? (
                <div className="space-y-1.5">
                  {board.availableCoaches.map((coach) => {
                    const checked = selectedLeaderIds.includes(coach.coachId);
                    return (
                      <label key={coach.coachId} className="flex items-center gap-2 text-xs text-gray-700">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedLeaderIds([...selectedLeaderIds, coach.coachId]);
                            } else {
                              setSelectedLeaderIds(selectedLeaderIds.filter((id) => id !== coach.coachId));
                            }
                          }}
                        />
                        <span>
                          {coach.firstName} {coach.lastName} (L{coach.nicaLicenseLevel})
                        </span>
                      </label>
                    );
                  })}
                  <div className="flex gap-2 pt-1">
                    <button
                      onClick={() => handleSaveLeaders(col.group.groupId)}
                      className="rounded bg-blue-600 px-2.5 py-1 text-xs text-white font-semibold"
                    >
                      Save
                    </button>
                    <button
                      onClick={() => setEditingLeadersFor(null)}
                      className="rounded bg-gray-200 px-2.5 py-1 text-xs text-gray-700"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : col.leaders.length === 0 ? (
                <div className="text-xs text-amber-700">No leaders assigned yet</div>
              ) : (
                <div className="flex flex-wrap gap-1.5">
                  {col.leaders.map((l) => (
                    <span
                      key={l.coachId}
                      className="inline-flex items-center rounded bg-blue-50 border border-blue-200 px-2 py-0.5 text-xs text-blue-900"
                    >
                      {l.firstName} {l.lastName}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Rider Cards */}
            <div className="space-y-2 flex-1">
              {col.riders.length === 0 ? (
                <div className="rounded-lg border border-dashed border-gray-200 py-6 text-center text-xs text-gray-400">
                  Drag riders here
                </div>
              ) : (
                col.riders.map((rider) => (
                  <div
                    key={rider.athleteId}
                    draggable
                    onDragStart={() =>
                      setDragging({ athleteId: rider.athleteId, fromGroupId: col.group.groupId })
                    }
                    className="rounded-lg border border-gray-200 bg-white p-2.5 hover:border-blue-300 cursor-grab flex items-center justify-between gap-2"
                  >
                    <div>
                      <div className="text-sm font-medium text-gray-900">
                        {rider.firstName} {rider.lastName}
                      </div>
                      <div className="text-xs text-gray-500">
                        {rider.grade ? `Gr ${rider.grade}` : 'Gr —'} · TT:{' '}
                        {formatSeconds(rider.latestTimeTrialSeconds)} · Skill:{' '}
                        {rider.latestSkillAverage !== null ? `${rider.latestSkillAverage}/4` : '—'}
                        {rider.stravaMiles30d !== null && rider.stravaMiles30d !== undefined && (
                          <span className="ml-1.5 inline-flex items-center rounded bg-orange-50 px-1.5 py-0.5 text-[11px] font-medium text-orange-700">
                            {rider.stravaMiles30d} mi (30d)
                          </span>
                        )}
                      </div>
                    </div>
                    <RoleGuard allowedRoles={MANAGER_ROLES}>
                      <select
                        aria-label={`Move ${rider.firstName}`}
                        value={col.group.groupId}
                        onChange={(e) =>
                          handleMoveAthlete(
                            rider.athleteId,
                            col.group.groupId,
                            e.target.value || null,
                          )
                        }
                        className="rounded border border-gray-200 text-xs px-1.5 py-1 text-gray-600"
                      >
                        <option value="">Unassign</option>
                        {board.groups.map((g) => (
                          <option key={g.group.groupId} value={g.group.groupId}>
                            {g.group.name}
                          </option>
                        ))}
                      </select>
                    </RoleGuard>
                  </div>
                ))
              )}
            </div>
          </div>
        ))}

        {/* Unassigned Column */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={() => {
            if (dragging && dragging.fromGroupId) {
              handleMoveAthlete(dragging.athleteId, dragging.fromGroupId, null);
              setDragging(null);
            }
          }}
          className="rounded-xl bg-gray-100 border border-dashed border-gray-300 p-4 flex flex-col gap-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-gray-700">Unassigned Riders</h2>
            <span className="text-xs font-semibold text-gray-500">
              {board.unassignedAthletes.length}
            </span>
          </div>
          <div className="space-y-2">
            {board.unassignedAthletes.length === 0 ? (
              <div className="py-6 text-center text-xs text-gray-500">All active riders assigned!</div>
            ) : (
              board.unassignedAthletes.map((rider) => (
                <div
                  key={rider.athleteId}
                  draggable
                  onDragStart={() =>
                    setDragging({ athleteId: rider.athleteId, fromGroupId: null })
                  }
                  className="rounded-lg border border-gray-200 bg-white p-2.5 hover:border-blue-300 cursor-grab flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="text-sm font-medium text-gray-900">
                      {rider.firstName} {rider.lastName}
                    </div>
                    <div className="text-xs text-gray-500">
                      {rider.grade ? `Gr ${rider.grade}` : 'Gr —'} · TT:{' '}
                      {formatSeconds(rider.latestTimeTrialSeconds)} · Skill:{' '}
                      {rider.latestSkillAverage !== null ? `${rider.latestSkillAverage}/4` : '—'}
                    </div>
                  </div>
                  <RoleGuard allowedRoles={MANAGER_ROLES}>
                    <select
                      aria-label={`Assign ${rider.firstName}`}
                      value=""
                      onChange={(e) =>
                        e.target.value && handleMoveAthlete(rider.athleteId, null, e.target.value)
                      }
                      className="rounded border border-gray-200 text-xs px-1.5 py-1 text-gray-600"
                    >
                      <option value="">Assign...</option>
                      {board.groups.map((g) => (
                        <option key={g.group.groupId} value={g.group.groupId}>
                          {g.group.name}
                        </option>
                      ))}
                    </select>
                  </RoleGuard>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

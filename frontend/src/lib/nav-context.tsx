'use client';

import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  type ReactNode,
} from 'react';
import { usePathname } from 'next/navigation';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import {
  LAST_SELECTED_TEAM_STORAGE_PREFIX,
  clearAllLastSelectedTeamIds,
  getLastSelectedTeamStorageKey,
  readLastSelectedTeamId,
  removeLastSelectedTeamId,
  writeLastSelectedTeamId,
} from '@/lib/team-selection-storage';

export {
  LAST_SELECTED_TEAM_STORAGE_PREFIX,
  clearAllLastSelectedTeamIds,
  getLastSelectedTeamStorageKey,
  readLastSelectedTeamId,
};

export interface Team {
  teamId: string;
  name: string;
  sport: string;
}

export interface NavContextType {
  teams: Team[];
  selectedTeam: Team | null;
  lastSelectedTeamId: string | null;
  selectTeam: (team: Team | null) => void;
  setSelectedTeam: (team: Team | null) => void;
  isLoadingTeams: boolean;
  teamsLoaded: boolean;
  teamsLoadError: boolean;
  refreshTeams: () => Promise<void>;
}

const NavContext = createContext<NavContextType | null>(null);

function extractTeamIdFromPathname(pathname: string | null): string | null {
  if (!pathname) return null;
  const match = pathname.match(/^\/teams\/([^/]+)/);
  if (!match || !match[1] || match[1] === 'new') {
    return null;
  }
  return match[1];
}

export function NavProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const { user } = auth;
  const effectiveOrgId = auth.organizationId ?? user?.organizationId ?? null;
  const onboardingStatusLoaded = auth.onboardingStatusLoaded ?? false;
  const hasOrganization = auth.hasOrganization ?? Boolean(effectiveOrgId);

  const pathname = usePathname();
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  const hadUserRef = useRef(false);
  const fetchVersionRef = useRef(0);

  const [teams, setTeams] = useState<Team[]>([]);
  const [selectedTeam, setSelectedTeamState] = useState<Team | null>(null);
  const [lastSelectedTeamId, setLastSelectedTeamId] = useState<string | null>(
    () => readLastSelectedTeamId(user?.userId, effectiveOrgId),
  );
  const [isLoadingTeams, setIsLoadingTeams] = useState(false);
  const [teamsLoaded, setTeamsLoaded] = useState(false);
  const [teamsLoadError, setTeamsLoadError] = useState(false);

  const applySelection = useCallback(
    (team: Team | null) => {
      setSelectedTeamState(team);
      if (team) {
        setLastSelectedTeamId(team.teamId);
        if (user?.userId && effectiveOrgId) {
          writeLastSelectedTeamId(user.userId, effectiveOrgId, team.teamId);
        }
      } else {
        setLastSelectedTeamId(null);
        if (user?.userId && effectiveOrgId) {
          removeLastSelectedTeamId(user.userId, effectiveOrgId);
        }
      }
    },
    [effectiveOrgId, user?.userId],
  );

  // Sync cached lastSelectedTeamId when identity changes, and clear on sign-out
  useEffect(() => {
    if (!user) {
      fetchVersionRef.current += 1;
      if (hadUserRef.current) {
        clearAllLastSelectedTeamIds();
      }
      hadUserRef.current = false;
      setTeams([]);
      setSelectedTeamState(null);
      setLastSelectedTeamId(null);
      setIsLoadingTeams(false);
      setTeamsLoaded(false);
      setTeamsLoadError(false);
      return;
    }

    hadUserRef.current = true;
    const stored = readLastSelectedTeamId(user.userId, effectiveOrgId);
    setLastSelectedTeamId(stored);
  }, [effectiveOrgId, user]);

  const loadTeams = useCallback(async () => {
    if (!user) return;

    const version = ++fetchVersionRef.current;

    if (onboardingStatusLoaded && !hasOrganization) {
      setTeams([]);
      setSelectedTeamState(null);
      setIsLoadingTeams(false);
      setTeamsLoaded(true);
      setTeamsLoadError(false);
      return;
    }

    // Preserve cached lastSelectedTeamId while offline (FR-017-AC-8)
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setIsLoadingTeams(false);
      setTeamsLoaded(true);
      setTeamsLoadError(true);
      return;
    }

    setIsLoadingTeams(true);
    setTeamsLoadError(false);

    try {
      const res = await api.get<{ items: Team[] }>('/teams');
      if (version !== fetchVersionRef.current) return;

      const authorizedTeams = Array.isArray(res.items) ? res.items : [];
      setTeams(authorizedTeams);
      setTeamsLoaded(true);
      setTeamsLoadError(false);

      const urlTeamId = extractTeamIdFromPathname(pathnameRef.current);
      const urlTeam = urlTeamId
        ? authorizedTeams.find((t) => t.teamId === urlTeamId) ?? null
        : null;

      if (urlTeam) {
        setSelectedTeamState(urlTeam);
        setLastSelectedTeamId(urlTeam.teamId);
        if (effectiveOrgId) {
          writeLastSelectedTeamId(user.userId, effectiveOrgId, urlTeam.teamId);
        }
        return;
      }

      const storedTeamId = readLastSelectedTeamId(user.userId, effectiveOrgId);
      if (storedTeamId) {
        const storedTeam =
          authorizedTeams.find((t) => t.teamId === storedTeamId) ?? null;
        if (storedTeam) {
          setSelectedTeamState(storedTeam);
          setLastSelectedTeamId(storedTeam.teamId);
          return;
        }

        // Stored team is no longer in authorized GET /teams — discard stale ID
        // and never auto-select teams[0] (FR-016-AC-6).
        if (effectiveOrgId) {
          removeLastSelectedTeamId(user.userId, effectiveOrgId);
        }
        setLastSelectedTeamId(null);
        setSelectedTeamState(null);
        return;
      }

      // No stored selection: clear any stale selectedTeam without defaulting to teams[0]
      setSelectedTeamState((prev) =>
        prev && authorizedTeams.some((t) => t.teamId === prev.teamId)
          ? prev
          : null,
      );
    } catch {
      if (version !== fetchVersionRef.current) return;
      // Preserve lastSelectedTeamId when GET /teams fails (e.g. offline)
      setTeamsLoaded(true);
      setTeamsLoadError(true);
    } finally {
      if (version === fetchVersionRef.current) {
        setIsLoadingTeams(false);
      }
    }
  }, [effectiveOrgId, hasOrganization, onboardingStatusLoaded, user]);

  useEffect(() => {
    void loadTeams();
  }, [loadTeams]);

  // Keep selectedTeam synced when navigating to /teams/[teamId]/*
  useEffect(() => {
    const urlTeamId = extractTeamIdFromPathname(pathname);
    if (!urlTeamId || teams.length === 0) return;

    const matchingTeam = teams.find((t) => t.teamId === urlTeamId);
    if (matchingTeam) {
      setSelectedTeamState((prev) =>
        prev?.teamId === matchingTeam.teamId ? prev : matchingTeam,
      );
      setLastSelectedTeamId(matchingTeam.teamId);
      if (user?.userId && effectiveOrgId) {
        writeLastSelectedTeamId(user.userId, effectiveOrgId, matchingTeam.teamId);
      }
    }
  }, [effectiveOrgId, pathname, teams, user?.userId]);

  return (
    <NavContext.Provider
      value={{
        teams,
        selectedTeam,
        lastSelectedTeamId,
        selectTeam: applySelection,
        setSelectedTeam: applySelection,
        isLoadingTeams,
        teamsLoaded,
        teamsLoadError,
        refreshTeams: loadTeams,
      }}
    >
      {children}
    </NavContext.Provider>
  );
}

export function useNav(): NavContextType {
  const context = useContext(NavContext);
  if (!context) throw new Error('useNav must be used within NavProvider');
  return context;
}

export function useOptionalNav(): NavContextType | null {
  return useContext(NavContext);
}

'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { api } from '@/lib/api';
import {
  buildBrandCssVariables,
  DEFAULT_BRAND_COLORS,
  type TeamBrandProfile,
} from '@/lib/brand-theme';
import { useNav } from '@/lib/nav-context';

interface TeamBrandContextValue {
  brandProfile: TeamBrandProfile | null;
  isLoadingBrand: boolean;
  cssVariables: CSSProperties;
  refreshBrand: () => void;
  setBrandProfile: (profile: TeamBrandProfile | null) => void;
}

const TeamBrandContext = createContext<TeamBrandContextValue | null>(null);

export function TeamBrandProvider({ children }: { children: ReactNode }) {
  const { selectedTeam } = useNav();
  const [brandProfile, setBrandProfile] = useState<TeamBrandProfile | null>(null);
  const [isLoadingBrand, setIsLoadingBrand] = useState(false);

  const loadBrand = useCallback((teamId: string) => {
    let active = true;
    setIsLoadingBrand(true);
    api
      .get<TeamBrandProfile>(`/teams/${teamId}/brand-profile`)
      .then((profile) => {
        if (active) setBrandProfile(profile);
      })
      .catch(() => {
        if (active) setBrandProfile(null);
      })
      .finally(() => {
        if (active) setIsLoadingBrand(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedTeam?.teamId) {
      setBrandProfile(null);
      setIsLoadingBrand(false);
      return;
    }
    return loadBrand(selectedTeam.teamId);
  }, [selectedTeam?.teamId, loadBrand]);

  const refreshBrand = useCallback(() => {
    if (!selectedTeam?.teamId) return;
    loadBrand(selectedTeam.teamId);
  }, [selectedTeam?.teamId, loadBrand]);

  const cssVariables = useMemo(() => {
    if (brandProfile?.configured) {
      return buildBrandCssVariables({
        primaryColor: brandProfile.primaryColor,
        accentColor: brandProfile.accentColor,
        tertiaryColor: brandProfile.tertiaryColor,
      });
    }
    return buildBrandCssVariables(DEFAULT_BRAND_COLORS);
  }, [brandProfile]);

  const value = useMemo<TeamBrandContextValue>(
    () => ({
      brandProfile,
      isLoadingBrand,
      cssVariables,
      refreshBrand,
      setBrandProfile,
    }),
    [brandProfile, isLoadingBrand, cssVariables, refreshBrand],
  );

  return (
    <TeamBrandContext.Provider value={value}>
      {children}
    </TeamBrandContext.Provider>
  );
}

export function useTeamBrand(): TeamBrandContextValue {
  const context = useContext(TeamBrandContext);
  if (!context) {
    throw new Error('useTeamBrand must be used within TeamBrandProvider');
  }
  return context;
}

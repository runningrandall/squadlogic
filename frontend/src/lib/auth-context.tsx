'use client';

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useCallback,
  type ReactNode,
} from 'react';
import {
  signIn as amplifySignIn,
  signUp as amplifySignUp,
  signOut as amplifySignOut,
  signInWithRedirect as amplifySignInWithRedirect,
  confirmSignUp as amplifyConfirmSignUp,
  resendSignUpCode as amplifyResendSignUpCode,
  confirmSignIn as amplifyConfirmSignIn,
  resetPassword as amplifyResetPassword,
  confirmResetPassword as amplifyConfirmResetPassword,
  getCurrentUser,
  fetchAuthSession,
} from 'aws-amplify/auth';
import { Hub } from 'aws-amplify/utils';
import { api } from '@/lib/api';
import {
  clearAllOfflineData,
  purgeUnauthorizedTeamCaches as purgeUnauthorizedTrailheadCaches,
} from '@/lib/trailhead-offline-db';
import {
  clearLapTapperOfflineData,
  purgeUnauthorizedTeamCaches as purgeUnauthorizedLapTapperCaches,
} from '@/lib/lap-tapper-offline-db';
import { clearAllLastSelectedTeamIds } from '@/lib/team-selection-storage';

export const ROLE_PRIORITY = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'OrgUser',
  'TeamAdmin',
  'TeamManager',
  'RideLeader',
  'TeamUser',
  'Parent',
  'Athlete',
] as const;

export type UserRole = (typeof ROLE_PRIORITY)[number];

export const ORG_WIDE_ROLES = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'OrgUser',
] as const;

export type OrgRole = (typeof ORG_WIDE_ROLES)[number];

/**
 * Per-team capability precedence (highest privilege to lowest on a specific team).
 * Matches backend/src/domain/auth.ts TEAM_CAPABILITY_PRIORITY so frontend RoleGuard
 * agrees with TeamAuthorizationService and Cedar policies for hybrid roles
 * (e.g. OrgUser + TeamAdmin, or OrgManager + TeamAdmin).
 */
export const TEAM_CAPABILITY_PRIORITY = [
  'SuperAdmin',
  'OrgAdmin',
  'TeamAdmin',
  'OrgManager',
  'TeamManager',
  'RideLeader',
  'OrgUser',
  'TeamUser',
  'Parent',
  'Athlete',
] as const;

const USER_ROLE_SET: ReadonlySet<string> = new Set(ROLE_PRIORITY);
const ORG_ROLE_SET: ReadonlySet<string> = new Set(ORG_WIDE_ROLES);

export interface TeamMembership {
  teamId: string;
  teamName?: string;
  role: UserRole;
}

interface OnboardingStatusResponse {
  hasOrganization?: boolean;
  organizationId?: string;
  organizationName?: string;
  teamId?: string;
  role?: string;
  orgRole?: string;
  teamMemberships?: Array<{
    teamId: string;
    teamName?: string;
    role: string;
  }>;
  email?: string;
}

export interface AuthUser {
  userId: string;
  email: string;
  name?: string;
  organizationId?: string;
  teamId?: string;
  role: UserRole;
  groups: string[];
}

export interface AuthContextType {
  user: AuthUser | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  organizationId: string | null;
  hasOrganization: boolean;
  orgRole: OrgRole | null;
  teamMemberships: TeamMembership[];
  onboardingStatusLoaded: boolean;
  membershipLoading: boolean;
  getEffectiveRole: (teamId?: string | null) => UserRole | null;
  refreshMemberships: () => Promise<void>;
  signIn: (email: string, password: string) => Promise<{ nextStep: string }>;
  signInWithGoogle: () => Promise<void>;
  signInWithApple: () => Promise<void>;
  confirmNewPassword: (newPassword: string) => Promise<{ nextStep: string }>;
  signUp: (email: string, password: string, fullName?: string) => Promise<void>;
  confirmSignUp: (email: string, code: string) => Promise<void>;
  resendSignUpCode: (email: string) => Promise<void>;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<AuthUser | null>;
  resetPassword: (email: string) => Promise<void>;
  confirmResetPassword: (
    email: string,
    code: string,
    newPassword: string,
  ) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function isUserRole(role: string | null | undefined): role is UserRole {
  return typeof role === 'string' && USER_ROLE_SET.has(role);
}

export function isOrgWideRole(role: string | null | undefined): role is OrgRole {
  return typeof role === 'string' && ORG_ROLE_SET.has(role);
}

export function getHighestRole(groups: string[]): UserRole {
  for (const role of ROLE_PRIORITY) {
    if (groups.includes(role)) return role;
  }
  return 'Athlete';
}

export function getHighestOrgRole(groups: string[]): OrgRole | null {
  for (const role of ORG_WIDE_ROLES) {
    if (groups.includes(role)) return role;
  }
  return null;
}

export function getTeamCapabilityRank(role: string | null | undefined): number {
  if (!role) return TEAM_CAPABILITY_PRIORITY.length;
  const idx = TEAM_CAPABILITY_PRIORITY.indexOf(role as UserRole);
  return idx === -1 ? TEAM_CAPABILITY_PRIORITY.length : idx;
}

/**
 * Resolves the effective role for a specific team as maxRank(orgRole, teamRole)
 * using per-team capability precedence (FR-021-AC-4, FR-021-AC-6).
 */
export function resolveEffectiveTeamRole(
  orgRole?: OrgRole | null,
  teamRole?: UserRole | null,
): UserRole | null {
  if (!orgRole && !teamRole) return null;
  if (!orgRole) return teamRole ?? null;
  if (!teamRole) return orgRole;
  return getTeamCapabilityRank(orgRole) <= getTeamCapabilityRank(teamRole)
    ? orgRole
    : teamRole;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [organizationId, setOrganizationId] = useState<string | null>(null);
  const [hasOrganization, setHasOrganization] = useState(false);
  const [orgRole, setOrgRole] = useState<OrgRole | null>(null);
  const [teamMemberships, setTeamMemberships] = useState<TeamMembership[]>([]);
  const [onboardingStatusLoaded, setOnboardingStatusLoaded] = useState(false);
  const [membershipLoading, setMembershipLoading] = useState(false);

  const userRef = useRef<AuthUser | null>(null);
  const requestVersionRef = useRef(0);

  const resetAuthState = useCallback(() => {
    userRef.current = null;
    setUser(null);
    setOrganizationId(null);
    setHasOrganization(false);
    setOrgRole(null);
    setTeamMemberships([]);
    setOnboardingStatusLoaded(false);
    setMembershipLoading(false);
  }, []);

  const hydrateMemberships = useCallback(
    async (targetUser: AuthUser, version: number): Promise<void> => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        if (version === requestVersionRef.current) {
          setMembershipLoading(false);
          setOnboardingStatusLoaded(false);
        }
        return;
      }

      if (version === requestVersionRef.current) {
        setMembershipLoading(true);
      }

      try {
        const status = await api.get<OnboardingStatusResponse>('/onboarding/status');
        if (version !== requestVersionRef.current) return;

        const resolvedOrgId =
          status.organizationId ?? targetUser.organizationId ?? null;
        const resolvedHasOrg = Boolean(
          status.hasOrganization !== undefined
            ? status.hasOrganization
            : resolvedOrgId,
        );
        const hasAuthoritativeRolePayload =
          'orgRole' in status || Array.isArray(status.teamMemberships);
        const resolvedOrgRole: OrgRole | null = isOrgWideRole(status.orgRole)
          ? status.orgRole
          : hasAuthoritativeRolePayload
            ? null
            : getHighestOrgRole(targetUser.groups);

        const resolvedMemberships: TeamMembership[] = Array.isArray(
          status.teamMemberships,
        )
          ? status.teamMemberships
              .filter(
                (
                  item,
                ): item is { teamId: string; teamName?: string; role: UserRole } =>
                  Boolean(
                    item &&
                      typeof item.teamId === 'string' &&
                      item.teamId.length > 0 &&
                      isUserRole(item.role),
                  ),
              )
              .map((item) => ({
                teamId: item.teamId,
                ...(item.teamName ? { teamName: item.teamName } : {}),
                role: item.role,
              }))
          : [];

        setOrganizationId(resolvedOrgId);
        setHasOrganization(resolvedHasOrg);
        setOrgRole(resolvedOrgRole);
        setTeamMemberships(resolvedMemberships);
        setOnboardingStatusLoaded(true);

        if (resolvedOrgId && resolvedOrgId !== targetUser.organizationId) {
          const syncedUser: AuthUser = {
            ...targetUser,
            organizationId: resolvedOrgId,
          };
          userRef.current = syncedUser;
          setUser(syncedUser);
        }

        // Active-membership IndexedDB purge (FR-017-AC-6):
        // Org-wide roles retain access to all teams in their organization;
        // non-org-wide roles retain only caches for active teamMemberships.
        if (resolvedHasOrg && resolvedOrgId) {
          const activeTeamIds = resolvedMemberships.map((m) => m.teamId);
          const allowAllOrgTeams = resolvedOrgRole !== null;
          await Promise.all([
            purgeUnauthorizedTrailheadCaches(
              targetUser.userId,
              resolvedOrgId,
              activeTeamIds,
              { allowAllOrgTeams },
            ),
            purgeUnauthorizedLapTapperCaches(
              targetUser.userId,
              resolvedOrgId,
              activeTeamIds,
              { allowAllOrgTeams },
            ),
          ]);
        } else {
          await Promise.all([clearAllOfflineData(), clearLapTapperOfflineData()]);
        }
      } catch {
        // Offline or transient status error — keep JWT fallback claims without wiping offline cache
        if (version === requestVersionRef.current) {
          setOnboardingStatusLoaded(false);
        }
      } finally {
        if (version === requestVersionRef.current) {
          setMembershipLoading(false);
        }
      }
    },
    [],
  );

  const loadUser = useCallback(
    async (forceRefresh = false): Promise<AuthUser | null> => {
      // Skip auth check during SSR — Amplify needs browser storage
      if (typeof window === 'undefined') return null;

      const version = ++requestVersionRef.current;

      try {
        const currentUser = await getCurrentUser();
        const session = await fetchAuthSession({ forceRefresh });
        if (version !== requestVersionRef.current) return null;

        const accessPayload = session.tokens?.accessToken?.payload;
        const idPayload = session.tokens?.idToken?.payload;

        const groups = (accessPayload?.['cognito:groups'] as string[]) ?? [];
        const jwtOrganizationId =
          (accessPayload?.['custom:organizationId'] as string) ||
          (idPayload?.['custom:organizationId'] as string) ||
          undefined;
        const teamId =
          (accessPayload?.['custom:teamId'] as string) ||
          (idPayload?.['custom:teamId'] as string) ||
          undefined;
        const email =
          (idPayload?.email as string) ||
          (accessPayload?.email as string) ||
          currentUser.signInDetails?.loginId ||
          '';
        const givenName = (idPayload?.given_name as string) ?? '';
        const familyName = (idPayload?.family_name as string) ?? '';
        const combinedName = [givenName, familyName].filter(Boolean).join(' ');
        const name = (idPayload?.name as string) || combinedName || undefined;

        const authUser: AuthUser = {
          userId: currentUser.userId,
          email,
          name,
          organizationId: jwtOrganizationId,
          teamId,
          role: getHighestRole(groups),
          groups,
        };

        userRef.current = authUser;
        setUser(authUser);
        setOrganizationId(jwtOrganizationId ?? null);
        setHasOrganization(Boolean(jwtOrganizationId));
        setOrgRole(getHighestOrgRole(groups));

        await hydrateMemberships(authUser, version);
        return userRef.current;
      } catch {
        if (version === requestVersionRef.current) {
          resetAuthState();
        }
        return null;
      } finally {
        if (version === requestVersionRef.current) {
          setIsLoading(false);
        }
      }
    },
    [hydrateMemberships, resetAuthState],
  );

  const refreshMemberships = useCallback(async () => {
    const current = userRef.current;
    if (!current) return;
    const version = ++requestVersionRef.current;
    await hydrateMemberships(current, version);
  }, [hydrateMemberships]);

  const getEffectiveRole = useCallback(
    (teamId?: string | null): UserRole | null => {
      if (!user) return null;

      if (teamId) {
        if (onboardingStatusLoaded) {
          const membershipRole =
            teamMemberships.find((m) => m.teamId === teamId)?.role ?? null;
          return resolveEffectiveTeamRole(orgRole, membershipRole);
        }

        const fallbackOrgRole = orgRole ?? getHighestOrgRole(user.groups);
        const fallbackTeamRole =
          !fallbackOrgRole && user.teamId === teamId ? user.role : null;
        return resolveEffectiveTeamRole(fallbackOrgRole, fallbackTeamRole);
      }

      if (orgRole) {
        return orgRole;
      }

      if (onboardingStatusLoaded) {
        if (teamMemberships.length > 0) {
          return getHighestRole(teamMemberships.map((m) => m.role));
        }
        if (!hasOrganization) {
          return user.role;
        }
        return null;
      }

      return user.role;
    },
    [hasOrganization, onboardingStatusLoaded, orgRole, teamMemberships, user],
  );

  useEffect(() => {
    loadUser();
  }, [loadUser]);

  useEffect(() => {
    const unsubscribe = Hub.listen('auth', ({ payload }) => {
      if (
        payload.event === 'signInWithRedirect' ||
        payload.event === 'signedIn'
      ) {
        loadUser();
      } else if (payload.event === 'signedOut') {
        requestVersionRef.current += 1;
        clearAllLastSelectedTeamIds();
        void Promise.all([clearAllOfflineData(), clearLapTapperOfflineData()]);
        resetAuthState();
      }
    });
    return unsubscribe;
  }, [loadUser, resetAuthState]);

  const handleSignIn = useCallback(
    async (email: string, password: string) => {
      const result = await amplifySignIn({ username: email, password });
      if (result.isSignedIn) {
        await loadUser();
      }
      return { nextStep: result.nextStep.signInStep };
    },
    [loadUser],
  );

  const handleSignInWithGoogle = useCallback(async () => {
    await amplifySignInWithRedirect({ provider: 'Google' });
  }, []);

  const handleSignInWithApple = useCallback(async () => {
    await amplifySignInWithRedirect({ provider: 'Apple' });
  }, []);

  const handleConfirmNewPassword = useCallback(
    async (newPassword: string) => {
      const result = await amplifyConfirmSignIn({
        challengeResponse: newPassword,
      });
      if (result.isSignedIn) {
        await loadUser();
      }
      return { nextStep: result.nextStep.signInStep };
    },
    [loadUser],
  );

  const handleSignUp = useCallback(
    async (email: string, password: string, fullName?: string) => {
      const userAttributes: Record<string, string> = { email };
      const trimmedName = fullName?.trim();
      if (trimmedName) {
        userAttributes.name = trimmedName;
      }
      await amplifySignUp({
        username: email,
        password,
        options: { userAttributes },
      });
    },
    [],
  );

  const handleConfirmSignUp = useCallback(
    async (email: string, code: string) => {
      await amplifyConfirmSignUp({ username: email, confirmationCode: code });
    },
    [],
  );

  const handleResendSignUpCode = useCallback(async (email: string) => {
    await amplifyResendSignUpCode({ username: email });
  }, []);

  const handleSignOut = useCallback(async () => {
    requestVersionRef.current += 1;
    clearAllLastSelectedTeamIds();
    await Promise.all([clearAllOfflineData(), clearLapTapperOfflineData()]);
    try {
      await amplifySignOut();
    } finally {
      resetAuthState();
    }
  }, [resetAuthState]);

  const handleRefreshSession = useCallback(async () => {
    return loadUser(true);
  }, [loadUser]);

  const handleResetPassword = useCallback(async (email: string) => {
    await amplifyResetPassword({ username: email });
  }, []);

  const handleConfirmResetPassword = useCallback(
    async (email: string, code: string, newPassword: string) => {
      await amplifyConfirmResetPassword({
        username: email,
        confirmationCode: code,
        newPassword,
      });
    },
    [],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated: !!user,
        organizationId,
        hasOrganization,
        orgRole,
        teamMemberships,
        onboardingStatusLoaded,
        membershipLoading,
        getEffectiveRole,
        refreshMemberships,
        signIn: handleSignIn,
        signInWithGoogle: handleSignInWithGoogle,
        signInWithApple: handleSignInWithApple,
        confirmNewPassword: handleConfirmNewPassword,
        signUp: handleSignUp,
        confirmSignUp: handleConfirmSignUp,
        resendSignUpCode: handleResendSignUpCode,
        signOut: handleSignOut,
        refreshSession: handleRefreshSession,
        resetPassword: handleResetPassword,
        confirmResetPassword: handleConfirmResetPassword,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

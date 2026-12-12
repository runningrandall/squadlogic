'use client';

import {
  createContext,
  useContext,
  useEffect,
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
import { clearAllOfflineData } from '@/lib/trailhead-offline-db';
import { clearLapTapperOfflineData } from '@/lib/lap-tapper-offline-db';

const ROLE_PRIORITY = [
  'SuperAdmin',
  'OrgAdmin',
  'OrgManager',
  'OrgUser',
  'TeamAdmin',
  'TeamManager',
  'RideLeader',
  'TeamUser',
  'Athlete',
] as const;

export type UserRole = (typeof ROLE_PRIORITY)[number];

export interface AuthUser {
  userId: string;
  email: string;
  name?: string;
  organizationId?: string;
  teamId?: string;
  role: UserRole;
  groups: string[];
}

interface AuthContextType {
  user: AuthUser | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  signIn: (email: string, password: string) => Promise<{ nextStep: string }>;
  signInWithGoogle: () => Promise<void>;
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

function getHighestRole(groups: string[]): UserRole {
  for (const role of ROLE_PRIORITY) {
    if (groups.includes(role)) return role;
  }
  return 'Athlete';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadUser = useCallback(
    async (forceRefresh = false): Promise<AuthUser | null> => {
      // Skip auth check during SSR — Amplify needs browser storage
      if (typeof window === 'undefined') return null;

      try {
        const currentUser = await getCurrentUser();
        const session = await fetchAuthSession({ forceRefresh });
        const accessPayload = session.tokens?.accessToken?.payload;
        const idPayload = session.tokens?.idToken?.payload;

        const groups = (accessPayload?.['cognito:groups'] as string[]) ?? [];
        const organizationId =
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
          organizationId,
          teamId,
          role: getHighestRole(groups),
          groups,
        };
        setUser(authUser);
        return authUser;
      } catch {
        setUser(null);
        return null;
      } finally {
        setIsLoading(false);
      }
    },
    [],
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
        void Promise.all([clearAllOfflineData(), clearLapTapperOfflineData()]);
        setUser(null);
      }
    });
    return unsubscribe;
  }, [loadUser]);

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
    await Promise.all([clearAllOfflineData(), clearLapTapperOfflineData()]);
    try {
      await amplifySignOut();
    } finally {
      setUser(null);
    }
  }, []);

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
        signIn: handleSignIn,
        signInWithGoogle: handleSignInWithGoogle,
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

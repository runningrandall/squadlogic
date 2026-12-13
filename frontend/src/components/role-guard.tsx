'use client';

import { type ReactNode } from 'react';
import { useParams } from 'next/navigation';
import { useAuth, type UserRole } from '@/lib/auth-context';

export interface RoleGuardProps {
  allowedRoles: UserRole[];
  teamId?: string;
  children: ReactNode;
  fallback?: ReactNode;
}

export function RoleGuard({
  allowedRoles,
  teamId,
  children,
  fallback = null,
}: RoleGuardProps) {
  const { user, getEffectiveRole } = useAuth();
  const params = useParams<{ teamId?: string | string[] }>();

  const rawParamTeamId = params?.teamId;
  const routeTeamId = Array.isArray(rawParamTeamId)
    ? rawParamTeamId[0]
    : rawParamTeamId;
  const resolvedTeamId =
    teamId && teamId.length > 0
      ? teamId
      : typeof routeTeamId === 'string' && routeTeamId.length > 0
        ? routeTeamId
        : undefined;

  const effectiveRole =
    typeof getEffectiveRole === 'function'
      ? getEffectiveRole(resolvedTeamId)
      : (user?.role ?? null);

  if (!user || !effectiveRole || !allowedRoles.includes(effectiveRole)) {
    return <>{fallback}</>;
  }

  return <>{children}</>;
}

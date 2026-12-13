/**
 * Browser storage helpers for persisting `lastSelectedTeamId` scoped by
 * `(userId, organizationId)` (FR-016-AC-6, FR-017-AC-8).
 */

export const LAST_SELECTED_TEAM_STORAGE_PREFIX = 'squadlogic:lastSelectedTeamId:';

export function getLastSelectedTeamStorageKey(
  userId: string,
  organizationId: string,
): string {
  return `${LAST_SELECTED_TEAM_STORAGE_PREFIX}${userId}:${organizationId}`;
}

export function readLastSelectedTeamId(
  userId?: string | null,
  organizationId?: string | null,
): string | null {
  if (typeof window === 'undefined' || !userId || !organizationId) {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(
      getLastSelectedTeamStorageKey(userId, organizationId),
    );
    const trimmed = raw?.trim();
    return trimmed ? trimmed : null;
  } catch {
    return null;
  }
}

export function writeLastSelectedTeamId(
  userId: string,
  organizationId: string,
  teamId: string,
): void {
  if (typeof window === 'undefined' || !userId || !organizationId || !teamId) {
    return;
  }
  try {
    window.localStorage.setItem(
      getLastSelectedTeamStorageKey(userId, organizationId),
      teamId,
    );
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

export function removeLastSelectedTeamId(
  userId: string,
  organizationId: string,
): void {
  if (typeof window === 'undefined' || !userId || !organizationId) {
    return;
  }
  try {
    window.localStorage.removeItem(
      getLastSelectedTeamStorageKey(userId, organizationId),
    );
  } catch {
    // Ignore storage errors
  }
}

export function clearAllLastSelectedTeamIds(): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(LAST_SELECTED_TEAM_STORAGE_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
}

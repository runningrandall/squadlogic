export const THEME_STORAGE_KEY = 'color-scheme';
const SAME_TAB_THEME_EVENT = 'squadlogic:color-scheme-change';

export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedColorScheme = 'light' | 'dark';

/**
 * Canonical SquadLogic "Uinta Pine & Sandstone" light and dark palette tokens
 * documented in docs/brand-and-design-guidelines.md and enforced by NFR-007.
 */
export const SQUADLOGIC_PALETTE = {
  light: {
    bg: '#F6F5F1',
    surface: '#FFFFFF',
    surfaceSubtle: '#ECEAE2',
    ink: '#181A1B',
    inkMuted: '#525855',
    border: '#D5D2C8',
    borderStrong: '#767A75',
    pine: '#1B5E3F',
    pineHover: '#144730',
    onPine: '#FFFFFF',
    pineSoft: '#E6F2EC',
    sandstone: '#B5401F',
    sandstoneHover: '#993518',
    onSandstone: '#FFFFFF',
    sandstoneSoft: '#FDF1EC',
    success: '#1F6E4A',
    onSuccess: '#FFFFFF',
    warning: '#A14A07',
    onWarning: '#FFFFFF',
    danger: '#B91C1C',
    onDanger: '#FFFFFF',
  },
  dark: {
    bg: '#131615',
    surface: '#1C201E',
    surfaceSubtle: '#262B28',
    ink: '#F4F3EE',
    inkMuted: '#B1B7B3',
    border: '#353C38',
    borderStrong: '#6E7772',
    pine: '#34A874',
    pineHover: '#47BC88',
    onPine: '#0A1F15',
    pineSoft: '#153325',
    sandstone: '#EF7B56',
    sandstoneHover: '#F49373',
    onSandstone: '#1B0B06',
    sandstoneSoft: '#3B1E14',
    success: '#34D399',
    onSuccess: '#0A1F15',
    warning: '#FBBF24',
    onWarning: '#1B1404',
    danger: '#F87171',
    onDanger: '#1F0909',
  },
} as const;

export function getStoredThemePreference(): ThemePreference {
  if (typeof window === 'undefined') return 'system';
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (raw === 'light' || raw === 'dark') {
      return raw;
    }
  } catch {
    // Storage access blocked (private browsing / sandbox)
  }
  return 'system';
}

export function getSystemColorScheme(): ResolvedColorScheme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'light';
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function getMetaContentForPreference(pref: ThemePreference): string {
  return pref === 'system' ? 'light dark' : pref;
}

export function syncMetaColorScheme(pref: ThemePreference): void {
  if (typeof document === 'undefined') return;
  const content = getMetaContentForPreference(pref);
  let meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (!meta && document.head) {
    meta = document.createElement('meta');
    meta.name = 'color-scheme';
    document.head.appendChild(meta);
  }
  if (meta) {
    meta.setAttribute('content', content);
  }
}

export function applyThemePreference(pref: ThemePreference): void {
  if (typeof window !== 'undefined') {
    try {
      if (pref === 'system') {
        window.localStorage.removeItem(THEME_STORAGE_KEY);
      } else {
        window.localStorage.setItem(THEME_STORAGE_KEY, pref);
      }
    } catch {
      // Still apply to the document even when persistence is unavailable
    }
  }

  syncMetaColorScheme(pref);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(SAME_TAB_THEME_EVENT, { detail: { preference: pref } }),
    );
  }
}

export interface ThemeChangePayload {
  preference: ThemePreference;
  systemScheme: ResolvedColorScheme;
}

export function subscribeThemeChanges(
  callback: (payload: ThemeChangePayload) => void,
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  const notify = () => {
    const preference = getStoredThemePreference();
    syncMetaColorScheme(preference);
    callback({
      preference,
      systemScheme: getSystemColorScheme(),
    });
  };

  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === THEME_STORAGE_KEY) {
      notify();
    }
  };

  const onSameTabChange = () => {
    callback({
      preference: getStoredThemePreference(),
      systemScheme: getSystemColorScheme(),
    });
  };

  window.addEventListener('storage', onStorage);
  window.addEventListener(SAME_TAB_THEME_EVENT, onSameTabChange);

  const mql =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

  const onMediaChange = () => {
    // Never remove a stored override when the OS preference changes to match it.
    callback({
      preference: getStoredThemePreference(),
      systemScheme: getSystemColorScheme(),
    });
  };

  if (mql) {
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onMediaChange);
    } else if (typeof mql.addListener === 'function') {
      mql.addListener(onMediaChange);
    }
  }

  return () => {
    window.removeEventListener('storage', onStorage);
    window.removeEventListener(SAME_TAB_THEME_EVENT, onSameTabChange);
    if (mql) {
      if (typeof mql.removeEventListener === 'function') {
        mql.removeEventListener('change', onMediaChange);
      } else if (typeof mql.removeListener === 'function') {
        mql.removeListener(onMediaChange);
      }
    }
  };
}

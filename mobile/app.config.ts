/**
 * Expo application configuration for SquadLogic (`io.squadlogic.app`).
 *
 * Satisfies FR-030 and FR-031-AC-1:
 * - iOS bundleIdentifier & Android package: `io.squadlogic.app`
 * - Custom URL scheme: `squadlogic`
 * - Sign in with Apple (`usesAppleSignIn: true`)
 * - Universal Links (`associatedDomains`) & Android App Links (`intentFilters` with `autoVerify: true`)
 * - Face ID permission (`NSFaceIDUsageDescription`) for offline youth athlete medical cards
 * - Uinta Pine (`#1B5E3F`) & Charcoal Trail (`#181A1B`) splash and icon assets
 */

export const FACE_ID_USAGE_DESCRIPTION =
  'SquadLogic uses Face ID to unlock cached youth athlete medical and emergency cards offline at the trailhead.';

export type ExpoPluginConfig = string | [string, Record<string, unknown>];

export interface AndroidIntentFilterData {
  scheme: string;
  host: string;
  pathPrefix: string;
}

export interface AndroidIntentFilter {
  action: 'VIEW';
  autoVerify: boolean;
  data: AndroidIntentFilterData[];
  category: ('BROWSABLE' | 'DEFAULT')[];
}

export interface SquadLogicExpoExtra {
  apiUrl: string;
  cognitoUserPoolId: string;
  cognitoClientId: string;
  cognitoDomain: string;
  eas: {
    projectId: string;
  };
}

export interface SquadLogicExpoConfig {
  name: string;
  slug: string;
  version: string;
  orientation: 'portrait' | 'landscape' | 'default';
  scheme: string;
  icon: string;
  userInterfaceStyle: 'automatic' | 'light' | 'dark';
  splash: {
    image: string;
    resizeMode: 'contain' | 'cover';
    backgroundColor: string;
    dark: {
      backgroundColor: string;
    };
  };
  ios: {
    bundleIdentifier: string;
    supportsTablet: boolean;
    usesAppleSignIn: boolean;
    associatedDomains: string[];
    infoPlist: {
      NSFaceIDUsageDescription: string;
    };
  };
  android: {
    package: string;
    adaptiveIcon: {
      foregroundImage: string;
      backgroundColor: string;
    };
    intentFilters: AndroidIntentFilter[];
  };
  web: {
    favicon: string;
    bundler: 'metro';
  };
  plugins: ExpoPluginConfig[];
  extra: SquadLogicExpoExtra;
}

const APP_LINK_HOSTS = ['squadlogic.io', 'dev.squadlogic.io'] as const;
const APP_LINK_PATH_PREFIXES = ['/login', '/onboarding', '/teams', '/t'] as const;

function readRuntimeEnv(): Record<string, string | undefined> {
  if (typeof globalThis === 'object' && globalThis !== null && 'process' in globalThis) {
    const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
    if (proc?.env) {
      return proc.env;
    }
  }
  return {};
}

function readEnvString(
  env: Record<string, string | undefined>,
  keys: readonly string[],
  fallback: string,
): string {
  for (const key of keys) {
    const raw = env[key];
    if (typeof raw === 'string' && raw.trim().length > 0) {
      return raw.trim();
    }
  }
  return fallback;
}

function buildAndroidIntentFilters(): AndroidIntentFilter[] {
  const data: AndroidIntentFilterData[] = [];
  for (const host of APP_LINK_HOSTS) {
    for (const pathPrefix of APP_LINK_PATH_PREFIXES) {
      data.push({
        scheme: 'https',
        host,
        pathPrefix,
      });
    }
  }

  return [
    {
      action: 'VIEW',
      autoVerify: true,
      data,
      category: ['BROWSABLE', 'DEFAULT'],
    },
  ];
}

export function buildExpoConfig(
  env?: Record<string, string | undefined>,
): SquadLogicExpoConfig {
  const sourceEnv = env ?? readRuntimeEnv();

  const apiUrl = readEnvString(
    sourceEnv,
    ['EXPO_PUBLIC_API_URL', 'SQUADLOGIC_API_URL'],
    'https://api.dev.squadlogic.io',
  );
  const cognitoUserPoolId = readEnvString(
    sourceEnv,
    ['EXPO_PUBLIC_COGNITO_USER_POOL_ID', 'COGNITO_USER_POOL_ID'],
    'us-west-2_squadlogicdev',
  );
  const cognitoClientId = readEnvString(
    sourceEnv,
    ['EXPO_PUBLIC_COGNITO_CLIENT_ID', 'COGNITO_CLIENT_ID'],
    'squadlogic-mobile-dev',
  );
  const cognitoDomain = readEnvString(
    sourceEnv,
    ['EXPO_PUBLIC_COGNITO_DOMAIN', 'COGNITO_DOMAIN'],
    'auth.dev.squadlogic.io',
  );
  const easProjectId = readEnvString(
    sourceEnv,
    ['EAS_PROJECT_ID', 'EXPO_PUBLIC_EAS_PROJECT_ID'],
    '',
  );

  return {
    name: 'SquadLogic',
    slug: 'squadlogic',
    version: '1.0.0',
    orientation: 'portrait',
    scheme: 'squadlogic',
    icon: './assets/icon.png',
    userInterfaceStyle: 'automatic',
    splash: {
      image: './assets/splash-icon.png',
      resizeMode: 'contain',
      backgroundColor: '#1B5E3F',
      dark: {
        backgroundColor: '#181A1B',
      },
    },
    ios: {
      bundleIdentifier: 'io.squadlogic.app',
      supportsTablet: true,
      usesAppleSignIn: true,
      associatedDomains: [
        'applinks:squadlogic.io',
        'applinks:dev.squadlogic.io',
      ],
      infoPlist: {
        NSFaceIDUsageDescription: FACE_ID_USAGE_DESCRIPTION,
      },
    },
    android: {
      package: 'io.squadlogic.app',
      adaptiveIcon: {
        foregroundImage: './assets/adaptive-icon.png',
        backgroundColor: '#1B5E3F',
      },
      intentFilters: buildAndroidIntentFilters(),
    },
    web: {
      favicon: './assets/favicon.png',
      bundler: 'metro',
    },
    plugins: [
      'expo-router',
      'expo-secure-store',
      'expo-sqlite',
      'expo-apple-authentication',
      [
        'expo-local-authentication',
        {
          faceIDPermission: FACE_ID_USAGE_DESCRIPTION,
        },
      ],
      [
        'expo-notifications',
        {
          color: '#1B5E3F',
        },
      ],
    ],
    extra: {
      apiUrl,
      cognitoUserPoolId,
      cognitoClientId,
      cognitoDomain,
      eas: {
        projectId: easProjectId,
      },
    },
  };
}

export default function defineExpoConfig(): SquadLogicExpoConfig {
  return buildExpoConfig();
}

/**
 * Dynamic runtime loader for Expo native modules.
 *
 * Uses static string literals per known Expo module so Metro can bundle them
 * cleanly for iOS, Android, and Web while Node/Vitest tests stay lazily decoupled.
 */

export async function loadExpoModule<T>(moduleName: string): Promise<T> {
  switch (moduleName) {
    case 'expo-local-authentication':
      return (await import('expo-local-authentication')) as unknown as T;
    case 'expo-haptics':
      return (await import('expo-haptics')) as unknown as T;
    case 'expo-notifications':
      return (await import('expo-notifications')) as unknown as T;
    case 'expo-secure-store':
      return (await import('expo-secure-store')) as unknown as T;
    case 'expo-web-browser':
      return (await import('expo-web-browser')) as unknown as T;
    case 'expo-sqlite':
      return (await import('expo-sqlite')) as unknown as T;
    default:
      throw new Error(`Unsupported Expo native module: ${moduleName}`);
  }
}

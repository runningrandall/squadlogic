/**
 * Dynamic runtime loader for Expo native modules.
 *
 * Isolates dynamic `import()` calls so Node/Vitest unit tests run cleanly
 * without installing React Native native binaries while Expo / Metro resolves
 * the real SDK modules on iOS and Android devices.
 */

export async function loadExpoModule<T>(moduleName: string): Promise<T> {
  return (await import(/* @vite-ignore */ moduleName)) as T;
}

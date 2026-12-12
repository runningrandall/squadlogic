/**
 * Vitest setup for jsdom tests.
 *
 * Node.js 25+ exposes a native `globalThis.localStorage` / `sessionStorage`
 * getter that returns `undefined` when `--localstorage-file` is not set,
 * shadowing jsdom's Storage implementation under Vitest 3.x. Provide a
 * standards-compliant in-memory Storage fallback whenever the runtime's
 * storage object is missing or incomplete.
 */
function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

for (const name of ['localStorage', 'sessionStorage'] as const) {
  const current = (globalThis as Record<string, unknown>)[name] as
    | Partial<Storage>
    | undefined;
  if (!current || typeof current.clear !== 'function') {
    const storage = createMemoryStorage();
    Object.defineProperty(globalThis, name, {
      value: storage,
      configurable: true,
      writable: true,
    });
    if (typeof window !== 'undefined' && window !== globalThis) {
      Object.defineProperty(window, name, {
        value: storage,
        configurable: true,
        writable: true,
      });
    }
  }
}

/**
 * Quoin static criterion traceability helper for Vitest (<4.1).
 *
 * `quoin matrix` binds `trace("FR-XXX-AC-N")` calls (double-quoted IDs) to the
 * enclosing test symbol. Once this workspace upgrades to Vitest >= 4.1.2,
 * imports can switch directly to `@agent-ix/ix-trace-ts/vitest` for runtime
 * `QUIRE_TRACE_EMIT=1` JUnit evidence emission.
 */
export function trace(...ids: string[]): void {
  void ids;
}

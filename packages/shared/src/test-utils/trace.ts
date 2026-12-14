/**
 * Quoin static criterion traceability helper for Vitest (<4.1).
 *
 * `quoin matrix` binds `trace("FR-XXX-AC-N")` calls (double-quoted IDs) to the
 * enclosing test symbol.
 */
export function trace(...ids: string[]): void {
  void ids;
}

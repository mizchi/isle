/**
 * @typedef {{ code: string, message: string, start: number, end: number, line: number, column: number }} Diagnostic
 * `start` / `end` are offsets into the source; `line` is 1-based and `column` 0-based, as in the parser.
 */

/** @returns {Diagnostic} */
export function diagnostic(source, node, code, message) {
  const start = node?.start ?? 0;
  const end = node?.end ?? start;
  const before = source.slice(0, start);
  const line = before.split('\n').length;
  return { code, message, start, end, line, column: start - (before.lastIndexOf('\n') + 1) };
}

/** A parser error from @tsrx/core, as a diagnostic. */
export function parseDiagnostic(source, error) {
  const start = error.pos ?? error.start ?? 0;
  const d = diagnostic(source, { start, end: error.end ?? start }, error.code ? `E_TSRX_${error.code}` : 'E_TSRX_PARSE', String(error.message).replace(/ \(\d+:\d+\)$/, ''));
  return d;
}

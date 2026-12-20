// Where the layout check plugs in (ADR 0010 §3). veriss-tsrx will expand the component's states and check them with
// veriss; until it is connected the result is Unknown, and Unknown is not a pass.

/**
 * @param {{ file: string, source: string, css: string, mounts: { component: string, props?: object }[] }} input
 * @returns {Promise<{ ok: boolean, status: 'verified' | 'violated' | 'unknown', report: string }>}
 */
export async function checkWithVeriss(input) {
  return { ok: false, status: 'unknown', report: `${input.file}: veriss-tsrx is not connected yet; the layout is not checked.` };
}

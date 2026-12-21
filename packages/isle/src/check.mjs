// The layout check (ADR 0010 §3): veriss-tsrx expands each mounted component's states in its isle dialect (an @for
// item is its value) and veriss checks every state over the viewport range. Unknown is never a pass.
import { analyzeTsrx } from 'veriss-tsrx';
import { lint, formatText, createSourceStore } from 'veriss-adapter-core';

// The options are veriss-tsrx's CLI defaults (veriss-adapter-core's runLint), so `isle check` and `veriss-tsrx --target
// isle` judge a component alike: a block-flow page with border-box and no UA margins, the UA's default font size and
// colors, and placeholder text sized by the box contracts.
const defaults = {
  defaultFontSize: 16,
  defaultColors: true,
  scrollIntent: 'css',
  sourceLines: true,
  eachCounts: [0, 2],
  accessibility: true,
  integrity: true,
  selectors: true,
  scrollbars: [{ name: 'overlay', inlineSize: 0, blockSize: 0 }],
  assumeText: true,
};
const pageCSS = '*{box-sizing:border-box;margin:0}';
const rank = { verified: 0, unknown: 1, violated: 2 };

/**
 * `css` is a stylesheet from outside the component (the page's); the component's own `<style>` is read from `source`.
 * `resolve` (a path, as `file` and the imports name it, to its source or undefined) lets veriss read the .tsrx modules
 * `file` imports: their components are summarized and the mounted ones checked against those summaries (veriss ADR
 * 0031). Without it an imported component stays Unknown. `dependencies` lists the summaries the verdict rests on.
 * @param {{ file: string, source: string, css?: string, mounts: { component: string, props?: object }[],
 *   viewport?: { min: number, max: number, height?: { min: number, max: number } },
 *   resolve?: (file: string) => string | undefined, store?: object }} input
 * @returns {Promise<{ ok: boolean, status: 'verified' | 'violated' | 'unknown', report: string,
 *   dependencies: { component: string, file: string, fingerprint: string }[] }>}
 */
export async function checkWithVeriss({ file, source, css = '', mounts, viewport = { min: 320, max: 1280, height: { min: 480, max: 900 } }, resolve, store }) {
  if (!mounts?.length) return { ok: false, status: 'unknown', report: `${file}: no component is mounted, so nothing was checked.`, dependencies: [] };
  const dependencies = new Map();
  let status = 'verified';
  const messages = [];
  // A component is checked once, whatever props its mounts give: the states cover every value its prop types allow.
  for (const component of new Set(mounts.map(m => m.component))) {
    let result;
    try {
      result = analyzeTsrx(source, { ...defaults, file, target: 'isle', component, pageCSS, ...(css ? { css } : {}), viewport, ...(store ? { store } : resolve ? { resolve } : {}) });
    } catch (error) {
      status = worse(status, 'unknown');
      messages.push({ file, severity: 'warning', code: 'W_LINT_ANALYSIS_FAILED', message: `veriss failed on ${component}, so it was not checked: ${error?.message ?? error}` });
      continue;
    }
    for (const d of result.dependencies ?? []) dependencies.set(`${d.file}#${d.component}`, d);
    const found = lint(result, { file, source });
    messages.push(...found);
    // An error is a violation even when other states are Unknown; otherwise anything Unknown keeps the verdict open.
    const verdict = found.some(m => m.severity === 'error') ? 'violated'
      : result.status === 'verified' && !(result.unknowns?.length) ? 'verified' : 'unknown';
    status = worse(status, verdict);
  }
  return { ok: status === 'verified', status, report: formatText(messages) || `${file}: no findings`, dependencies: [...dependencies.values()] };
}

/**
 * checkWithVeriss with a store of the component summaries it made (veriss ADR 0032), kept from one call to the next: each
 * call reads every module the store holds again through its resolve, and makes again only the summaries of the modules
 * that changed and of the components that render them. For the Vite plugin's check, which runs on every render.
 * @returns {((input: Parameters<typeof checkWithVeriss>[0]) => ReturnType<typeof checkWithVeriss>) & { store: object }}
 */
export function createVerissCheck() {
  let resolve = () => undefined;
  const store = createSourceStore({ load: f => resolve(f) ?? null });
  const check = input => {
    if (!input.resolve) return checkWithVeriss(input);
    resolve = input.resolve;
    store.refresh();
    return checkWithVeriss({ ...input, store });
  };
  return Object.assign(check, { store });
}

const worse = (a, b) => (rank[b] > rank[a] ? b : a);

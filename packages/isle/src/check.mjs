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
// The findings of an imported component's own check that hold wherever it is placed: its CSS's mistakes and its
// contracts' syntax.
const ownMistake = /^(?:[WE]_CSS_|E_CONTRACT_SYNTAX$)/;

/**
 * `css` is a stylesheet from outside the component (the page's); the component's own `<style>` is read from `source`.
 * `resolve` (a path, as `file` and the imports name it, to its source or undefined) lets veriss read the .tsrx modules
 * `file` imports: their components are summarized and the mounted ones checked against those summaries (veriss ADR
 * 0031). Without it an imported component stays Unknown. `dependencies` lists the summaries the verdict rests on.
 * @param {{ file: string, source: string, css?: string, mounts: { component: string, props?: object }[],
 *   viewport?: { min: number, max: number, height?: { min: number, max: number } },
 *   resolve?: (file: string) => string | undefined, store?: object }} input
 * `warnings` is the report's warnings alone ('' where there are none), which a verdict that passes still has.
 * @returns {Promise<{ ok: boolean, status: 'verified' | 'violated' | 'unknown', report: string, warnings: string,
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
  // The components the verdict rests on, each checked on its own for its CSS mistakes (a rule the tsrx compiler removes
  // does not change a summary, so the check above does not see it). Only those: the rest of a component's own check is
  // about it as a page of its own (no main, no h1) or at widths its parent may not give it, which the check above judges
  // where it is placed.
  for (const d of dependencies.values()) {
    const text = resolve?.(d.file);
    if (typeof text !== 'string') continue;
    let result;
    try { result = analyzeTsrx(text, { ...defaults, file: d.file, target: 'isle', component: d.component, pageCSS, viewport, ...(store ? { store } : resolve ? { resolve } : {}) }); } catch { continue; }
    const own = lint(result, { file: d.file, source: text }).filter(m => ownMistake.test(m.code) && ['warning', 'error'].includes(m.severity));
    for (const m of own) if (!messages.some(x => x.file === m.file && x.line === m.line && x.code === m.code && x.message === m.message)) messages.push(m);
    if (own.some(m => m.severity === 'error')) status = worse(status, 'violated');
  }
  const warnings = formatText(messages.filter(m => m.severity === 'warning'));
  return { ok: status === 'verified', status, report: formatText(messages) || `${file}: no findings`, warnings, dependencies: [...dependencies.values()] };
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

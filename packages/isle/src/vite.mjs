// The Vite plugin: compiles `.tsrx` modules (the server module, `?isle=client&c=…` and `?isle=h&c=…&h=…`), renders the
// mounts into `<!--isle:ssr-->` of index.html, inlines the scoped CSS, and adds the loader entry when a mount resumes.

import { readFile } from 'node:fs/promises';
import { runnerImport } from 'vite';
import { compile, resumableFrom } from './compiler/index.mjs';
import { CAPTURE } from './runtime/loader.mjs';

const ENTRY = '/@isle/entry';
const RESOLVED_ENTRY = '\0isle-entry';
const LOADER = new URL('./runtime/loader.mjs', import.meta.url).pathname;

/**
 * @typedef {{ component: string, props?: Record<string, unknown> }} Mount
 * @typedef {{
 *   entry: string,
 *   mounts?: Mount[],
 *   contracts?: 'strip' | 'keep',
 *   check?: (input: { file: string, source: string, mounts: Mount[] }) => Promise<{ ok: boolean, report?: string }>,
 * }} IsleOptions
 */

/** @param {IsleOptions} options */
export function isle(options) {
  const { entry, mounts = [], contracts = 'strip', check } = options;
  /** @type {import('vite').ViteDevServer | undefined} */
  let server;
  let building = false;
  const cache = new Map();
  const compiled = (file, source) => {
    const hit = cache.get(file);
    if (hit?.source === source) return hit.result;
    const result = compile(source, file, { contracts });
    if (result.diagnostics.length) {
      const text = result.diagnostics.map(d => `${file}:${d.line}:${d.column + 1} ${d.code} ${d.message}`).join('\n');
      throw new Error(`isle: ${text}`);
    }
    cache.set(file, { source, result });
    return result;
  };

  const transform = {
    name: 'isle:tsrx',
    enforce: /** @type {const} */ ('pre'),
    transform(code, id) {
      const [file, query = ''] = id.split('?');
      if (!file.endsWith('.tsrx')) return;
      const params = new URLSearchParams(query);
      const result = compiled(file, code);
      const kind = params.get('isle');
      if (kind === 'client') return { code: result.client[params.get('c')] ?? 'export const b=[],w=[];', map: null };
      if (kind === 'h') return { code: result.handlers[params.get('c')][Number(params.get('h'))].code, map: null };
      return { code: result.server, map: null };
    },
  };

  const resumedOf = result => resumableFrom(result, mounts.map(m => m.component));
  const eventsOf = result => [...new Set(resumedOf(result).flatMap(name => result.handlers[name].map(h => h.event).filter(Boolean)))];

  const render = async () => {
    const source = await readFile(entry, 'utf8');
    const result = compiled(entry, source);
    if (check) {
      // The component's own <style> is read from the source by the check: result.css is that CSS scoped by isle, with
      // isle's class names, which the check's markup does not carry.
      const verdict = await check({ file: entry, source, mounts });
      if (!verdict.ok) throw new Error(`isle: the layout check did not pass\n${verdict.report ?? ''}`);
    }
    const module = server
      ? await server.ssrLoadModule(entry)
      : (await runnerImport(entry, { configFile: false, logLevel: 'silent', plugins: [transform] })).module;
    const html = mounts.map((mount, i) => {
      if (typeof module[mount.component] !== 'function') throw new Error(`isle: ${entry} has no component ${mount.component}`);
      return module[mount.component](mount.props ?? {}, { id: `m${i}` });
    }).join('\n');
    return { html, result };
  };

  return [transform, {
    name: 'isle',
    // Every isle chunk is a leaf, so the preload helper and its polyfill would only add bytes to the entry.
    config: (_, env) => { building = env.command === 'build'; return { build: { modulePreload: false } }; },
    configureServer(s) { server = s; },
    resolveId(id) { return id === ENTRY ? RESOLVED_ENTRY : undefined; },
    async load(id) {
      if (id !== RESOLVED_ENTRY) return;
      const result = compiled(entry, await readFile(entry, 'utf8'));
      const resumed = resumedOf(result);
      const events = eventsOf(result);
      // In a build each chunk is emitted and imported by its URL: Vite wraps a plain dynamic import in a preload
      // helper of about 2.5 kB, which would outweigh the loader.
      const load = id => (building
        ? `()=>import(/* @vite-ignore */ import.meta.ROLLUP_FILE_URL_${this.emitFile({ type: 'chunk', id, preserveSignature: 'strict' })})`
        : `()=>import(${JSON.stringify(id)})`);
      const chunks = resumed.map(name => `${JSON.stringify(name)}:[${load(`${entry}?isle=client&c=${name}`)},[${
        result.handlers[name].map(h => load(`${entry}?isle=h&c=${name}&h=${h.id}`)).join(',')}]]`);
      return `import{start}from${JSON.stringify(LOADER)};start({${chunks.join(',')}},${JSON.stringify(events)});`;
    },
    transformIndexHtml: {
      order: /** @type {const} */ ('pre'),
      async handler(html) {
        const { html: rendered, result } = await render();
        const resumes = resumedOf(result).length > 0;
        return {
          html: html.replace('<!--isle:ssr-->', () => rendered),
          tags: [
            ...(result.css ? [{ tag: 'style', attrs: { 'data-isle': '' }, children: result.css, injectTo: /** @type {const} */ ('head') }] : []),
            ...(resumes ? [
              { tag: 'script', children: CAPTURE(eventsOf(result)), injectTo: /** @type {const} */ ('head-prepend') },
              { tag: 'script', attrs: { type: 'module', src: ENTRY }, injectTo: /** @type {const} */ ('body') },
            ] : []),
          ],
        };
      },
    },
  }];
}

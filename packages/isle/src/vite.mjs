// The Vite plugin: compiles `.tsrx` modules (the server module, `?isle=client&c=…`, `?isle=h&c=…&h=…` and
// `?isle=pure&c=…`) with the .tsrx modules they import, renders the
// mounts into `<!--isle:ssr-->` of index.html, inlines the scoped CSS, and adds the loader entry when a mount resumes.

import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { runnerImport } from 'vite';
import { compileModules, formatDiagnostics, resumableIn } from './compiler/graph.mjs';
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
 *   check?: (input: { file: string, source: string, mounts: Mount[], resolve: (file: string) => string | undefined }) => Promise<{ ok: boolean, report?: string, warnings?: string }>,
 * }} IsleOptions
 */

/** @param {IsleOptions} options */
export function isle(options) {
  const { entry, mounts = [], contracts = 'strip', check } = options;
  /** @type {import('vite').ViteDevServer | undefined} */
  let server;
  let building = false;
  /** @type {import('vite').Logger | undefined} */
  let logger;
  const cache = new Map();
  // A module compiles with the modules it imports; `code` is the module's text as Vite has it.
  const graph = async (file, code) => {
    const read = f => (f === file && code !== undefined ? Promise.resolve(code) : readFile(f, 'utf8'));
    const out = await compileModules(file, { read, contracts, cache });
    if (out.diagnostics.length) throw new Error(`isle: ${formatDiagnostics(out.diagnostics)}`);
    return out.modules;
  };

  const transform = {
    name: 'isle:tsrx',
    enforce: /** @type {const} */ ('pre'),
    async transform(code, id) {
      const [file, query = ''] = id.split('?');
      if (!file.endsWith('.tsrx')) return;
      const params = new URLSearchParams(query);
      const modules = await graph(file, code);
      for (const dep of modules.keys()) if (dep !== file) this.addWatchFile(dep);
      const { result } = modules.get(file);
      const kind = params.get('isle');
      if (kind === 'pure') return { code: result.pure[params.get('c')], map: null };
      if (kind === 'client') return { code: result.client[params.get('c')] ?? 'export const b=[],w=[];', map: null };
      if (kind === 'h') return { code: result.handlers[params.get('c')][Number(params.get('h'))].code, map: null };
      return { code: result.server, map: null };
    },
  };

  // What the mounts resume, across modules. The loader finds a root's component by its name, so two components that
  // resume under one name would be confused: that is an error here.
  const resumedOf = modules => {
    const resumed = resumableIn(modules, entry, mounts.map(m => m.component));
    const files = new Map();
    for (const { file, name } of resumed) {
      if (files.has(name) && files.get(name) !== file) throw new Error(`isle: two components named ${name} resume on this page (${files.get(name)} and ${file}); rename one.`);
      files.set(name, file);
    }
    return resumed.map(r => ({ ...r, handlers: modules.get(r.file).result.handlers[r.name] }));
  };
  const eventsOf = modules => [...new Set(resumedOf(modules).flatMap(r => r.handlers.map(h => h.event).filter(Boolean)))];
  const cssOf = modules => [...modules.values()].map(m => m.result.css).filter(Boolean).join('\n');

  const render = async () => {
    const modules = await graph(entry);
    const { source } = modules.get(entry);
    if (check) {
      // The component's own <style> is read from the source by the check: result.css is that CSS scoped by isle, with
      // isle's class names, which the check's markup does not carry.
      // The modules the entry imports, as Vite has them, so the check reads the components they define.
      const resolve = f => modules.get(f)?.source ?? (() => { try { return readFileSync(f, 'utf8'); } catch { return undefined; } })();
      const verdict = await check({ file: entry, source, mounts, resolve });
      if (!verdict.ok) throw new Error(`isle: the layout check did not pass\n${verdict.report ?? ''}`);
      // A check that passes may still have warnings (a rule the tsrx compiler removes): shown, not a failure.
      if (verdict.warnings) (logger ?? console).warn(`isle: the layout check passed with warnings\n${verdict.warnings}`);
    }
    const module = server
      ? await server.ssrLoadModule(entry)
      : (await runnerImport(entry, { configFile: false, logLevel: 'silent', plugins: [transform] })).module;
    const html = mounts.map((mount, i) => {
      if (typeof module[mount.component] !== 'function') throw new Error(`isle: ${entry} has no component ${mount.component}`);
      return module[mount.component](mount.props ?? {}, { id: `m${i}` });
    }).join('\n');
    return { html, modules };
  };

  return [transform, {
    name: 'isle',
    configResolved(config) { logger = config.logger; },
    // Every isle chunk is a leaf, so the preload helper and its polyfill would only add bytes to the entry.
    config: (_, env) => { building = env.command === 'build'; return { build: { modulePreload: false } }; },
    configureServer(s) { server = s; },
    resolveId(id) { return id === ENTRY ? RESOLVED_ENTRY : undefined; },
    async load(id) {
      if (id !== RESOLVED_ENTRY) return;
      const modules = await graph(entry);
      const resumed = resumedOf(modules);
      const events = eventsOf(modules);
      // In a build each chunk is emitted and imported by its URL: Vite wraps a plain dynamic import in a preload
      // helper of about 2.5 kB, which would outweigh the loader.
      const load = id => (building
        ? `()=>import(/* @vite-ignore */ import.meta.ROLLUP_FILE_URL_${this.emitFile({ type: 'chunk', id, preserveSignature: 'strict' })})`
        : `()=>import(${JSON.stringify(id)})`);
      const chunks = resumed.map(({ file, name, handlers }) => `${JSON.stringify(name)}:[${load(`${file}?isle=client&c=${name}`)},[${
        handlers.map(h => load(`${file}?isle=h&c=${name}&h=${h.id}`)).join(',')}]]`);
      return `import{start}from${JSON.stringify(LOADER)};start({${chunks.join(',')}},${JSON.stringify(events)});`;
    },
    transformIndexHtml: {
      order: /** @type {const} */ ('pre'),
      async handler(html) {
        const { html: rendered, modules } = await render();
        const resumes = resumedOf(modules).length > 0;
        const css = cssOf(modules);
        return {
          html: html.replace('<!--isle:ssr-->', () => rendered),
          tags: [
            ...(css ? [{ tag: 'style', attrs: { 'data-isle': '' }, children: css, injectTo: /** @type {const} */ ('head') }] : []),
            ...(resumes ? [
              { tag: 'script', children: CAPTURE(eventsOf(modules)), injectTo: /** @type {const} */ ('head-prepend') },
              { tag: 'script', attrs: { type: 'module', src: ENTRY }, injectTo: /** @type {const} */ ('body') },
            ] : []),
          ],
        };
      },
    },
  }];
}

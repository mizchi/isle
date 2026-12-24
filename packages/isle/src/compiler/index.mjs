// The isle target of TSRX: parse and analyze with @tsrx/core, then generate a server module that renders HTML and a
// snapshot, and for each component a client module (the bindings) and one module per event handler.

import { dirname, resolve as resolvePath } from 'node:path';
import { transformSync } from 'oxc-transform';
import { analyzeTsrx, parseModule } from '@tsrx/core';
import { readModule } from './component.mjs';
import { commonLabels, generateComponent, HELPERS, SERVER_HELPERS } from './codegen.mjs';
import { diagnostic, parseDiagnostic } from './diagnostics.mjs';

/**
 * @typedef {{
 *   contracts?: 'strip' | 'keep',
 *   clientModuleId?: (component: string) => string,
 *   handlerModuleId?: (component: string, id: number) => string,
 *   actionId?: (file: string, name: string) => string,
 *   modules?: Record<string, Record<string, ComponentSummary>>,
 *   actions?: Record<string, Record<string, Record<string, Record<string, string | number | boolean>> | null>>,
 * }} CompileOptions
 * modules: for each .tsrx import of the module, as written, what its exported components are (compileModules fills it)
 * actions: for each server import, as written, the schema of each export (null where it is not literal); without it,
 *   a form's inputs are not checked against the action
 * @typedef {{ resumable: boolean, pure: boolean }} ComponentSummary
 * @typedef {{ from: string, name: string, resumable: boolean, pure: boolean }} ImportedComponent
 * @typedef {{ id: number, name: string | null, event: string | null, code: string }} HandlerModule
 * @typedef {{
 *   diagnostics: import('./diagnostics.mjs').Diagnostic[],
 *   server: string | null,
 *   client: Record<string, string | null>,
 *   handlers: Record<string, HandlerModule[]>,
 *   css: string,
 *   pure: Record<string, string>,
 *   components: Record<string, ComponentSummary>,
 *   imports: Record<string, { from: string, name: string }>,
 *   actions: { from: string, name: string, id: string, labels?: Record<string, string> }[], (labels: where a form posts to
 *     the action, the labels every such form gives its fields alike)
 *   explain: any[],
 *   ast: any,
 * }} CompileResult
 */

// Generated modules carry TypeScript that came from the source (annotations, `as`); oxc removes it. Imports are kept
// as written: a module may import one only for what it does.
const strip = code => {
  const out = transformSync('isle.ts', code, { lang: 'ts', sourceType: 'module', typescript: { onlyRemoveTypeImports: true } });
  if (out.errors.length) throw new Error(`isle: generated code does not parse: ${out.errors[0].message}`);
  return out.code;
};

/**
 * @param {string} source
 * @param {string} filename
 * @param {CompileOptions} [options]
 * @returns {CompileResult}
 */
export function compile(source, filename, options = {}) {
  const contracts = options.contracts ?? 'strip';
  const clientModuleId = options.clientModuleId ?? (name => `${filename}?isle=client&c=${name}`);
  const handlerModuleId = options.handlerModuleId ?? ((name, id) => `${filename}?isle=h&c=${name}&h=${id}`);
  const diagnostics = [];
  const empty = { diagnostics, server: null, client: {}, handlers: {}, css: '', explain: [], ast: null, pure: {}, components: {}, imports: {}, actions: [] };
  let ast;
  try {
    ast = parseModule(source, filename);
    analyzeTsrx(ast, filename);
  } catch (error) {
    diagnostics.push(parseDiagnostic(source, error));
    return empty;
  }
  const { imports, components } = readModule(ast, source, diagnostics);
  const imported = readImported(imports, options.modules ?? {}, source, diagnostics);
  const world = readWorld(components, imported, source, diagnostics);
  if (diagnostics.length) return { ...empty, ast };
  // An action's id is the server's name for it (POST /__isle/action/<id>): by default its module's path and export.
  const actionId = options.actionId ?? ((file, name) => `${file}#${name}`);
  const actionOf = (from, name) => ({ from, name, id: actionId(resolvePath(dirname(filename), from), name) });
  const actionUrl = binding => `/__isle/action/${encodeURIComponent(actionOf(binding.from, binding.imported).id)}`;
  const actionSchema = options.actions ? binding => options.actions[binding.from]?.[binding.imported] ?? null : () => undefined;
  const generated = components.map(component => ({ component, out: generateComponent(component, source, { contracts, actionUrl, actionSchema }, diagnostics, world) }));
  if (diagnostics.length) return { ...empty, ast };
  const byName = new Map(generated.map(g => [g.component.name, g.out]));

  const importCode = imports.map(i => source.slice(i.node.start, i.node.end)).join('\n');
  const server = strip([importCode, HELPERS, SERVER_HELPERS, ...generated.map(g => g.out.server)].join('\n'));
  /** @type {Record<string, string | null>} */
  const client = {};
  /** @type {Record<string, HandlerModule[]>} */
  const handlers = {};
  // A .tsrx import gives components; the server module imports their server module, and code for the browser imports
  // the pure module of each component it re-renders.
  const userImports = imports.filter(i => !isTsrx(i.from));
  // A static child the browser re-renders comes along as a plain function, with the children it calls in turn.
  const assemble = (code, roots, used) => {
    const embedded = new Set(), foreign = new Map();
    const embed = name => {
      if (imported.has(name)) return void foreign.set(name, imported.get(name));
      if (embedded.has(name)) return;
      embedded.add(name);
      for (const u of byName.get(name).explain.uses) embed(u);
    };
    for (const name of roots) embed(name);
    const names = new Set(used);
    for (const name of embedded) for (const i of byName.get(name).imports) names.add(i);
    return strip([
      ...userImports.filter(i => i.specifiers.some(s => names.has(s))).map(i => (i.server ? actionImport(i, names) : source.slice(i.node.start, i.node.end))),
      ...[...foreign].map(([local, f]) => `import { ${f.name} as ${local} } from ${JSON.stringify(`${f.from}?isle=pure&c=${f.name}`)};`),
      code,
      ...[...embedded].map(name => byName.get(name).server.replace(/^export function /m, 'function ')),
    ].join('\n'));
  };
  /** @type {Record<string, string>} */
  const pure = {};
  /** @type {Record<string, ComponentSummary>} */
  const summaries = {};
  for (const { component } of generated) {
    if (!component.exported) continue;
    summaries[component.name] = { resumable: world.resumable(component.name), pure: world.pure(component.name) };
    if (world.pure(component.name)) pure[component.name] = assemble(`${HELPERS}\nexport { ${component.name} };`, [component.name], []);
  }
  for (const { component, out } of generated) {
    client[component.name] = out.client && assemble(out.client, out.clientComponents, out.clientImports);
    handlers[component.name] = out.handlers.map(h => {
      const lines = [];
      if (h.derived.size) lines.push(`import {${[...h.derived].map(d => `$d_${d}`).join(',')}} from ${JSON.stringify(clientModuleId(component.name))};`);
      for (const call of h.calls) lines.push(`import $h${call} from ${JSON.stringify(handlerModuleId(component.name, call))};`);
      for (const i of userImports) {
        if (!i.specifiers.some(s => h.imports.has(s))) continue;
        if (!i.server) { lines.push(source.slice(i.node.start, i.node.end)); continue; }
        lines.push(actionImport(i, h.imports));
      }
      lines.push(`export default function($S,$P,$K,$C,...a){return ${h.code}(...a);}`);
      return { id: h.id, name: h.name, event: h.event, code: strip(lines.join('\n')) };
    });
  }
  return {
    diagnostics, server, client, handlers, ast, pure, components: summaries,
    actions: [...new Map(userImports.filter(i => i.server).flatMap(i => i.names.map(n => actionOf(i.from, n.imported ?? 'default'))).map(a => [a.id, a])).values()].map(a => {
      const forms = generated.flatMap(g => g.out.labelled).filter(l => actionOf(l.from, l.name).id === a.id);
      return forms.length ? { ...a, labels: commonLabels(forms.map(l => l.labels)) } : a;
    }),
    imports: Object.fromEntries([...imported].map(([local, f]) => [local, { from: f.from, name: f.name }])),
    css: generated.flatMap(g => g.out.styles).join('\n'),
    explain: generated.map(g => g.out.explain),
  };
}

/**
 * Which components a module's mounts resume: those with handlers among the mounted ones and the ones they render,
 * through static components, in the order they are reached.
 * @param {CompileResult} result @param {string[]} mounted
 */
export function resumableFrom(result, mounted) {
  const uses = new Map(result.explain.map(e => [e.name, e.uses]));
  const seen = new Set(), out = [];
  const visit = name => {
    if (seen.has(name) || !uses.has(name)) return;
    seen.add(name);
    if (result.client[name]) out.push(name);
    for (const u of uses.get(name)) visit(u);
  };
  for (const name of mounted) visit(name);
  return out;
}

const isTsrx = from => from.endsWith('.tsrx');

// An action comes to the browser as the stub that posts to it: its module stays on the server.
function actionImport(i, names) {
  const used = i.names.filter(n => names.has(n.local));
  return `import { ${used.map(n => (n.imported === n.local ? n.local : `${n.imported ?? 'default'} as ${n.local}`)).join(', ')} } from ${JSON.stringify(`${i.from}?isle=action&n=${used.map(n => n.imported ?? 'default').join(',')}`)};`;
}

/** The components a module imports from .tsrx modules, by local name, with what those modules say of them. */
function readImported(imports, modules, source, diagnostics) {
  /** @type {Map<string, ImportedComponent>} */
  const out = new Map();
  const fail = (node, code, message) => diagnostics.push(diagnostic(source, node, code, message));
  for (const i of imports) {
    if (!isTsrx(i.from)) continue;
    if (!i.from.startsWith('./') && !i.from.startsWith('../')) {
      fail(i.node.source, 'E_ISLE_IMPORT_PATH', `A .tsrx module is imported by a relative path; \`${i.from}\` is not one.`);
      continue;
    }
    const summary = modules[i.from];
    if (!summary) {
      fail(i.node.source, 'E_ISLE_IMPORT_MODULE', `\`${i.from}\` is compiled with the module graph (compileModules, or the Vite plugin), which this compile was not given.`);
      continue;
    }
    for (const n of i.names) {
      if (n.imported === null) fail(n.node, 'E_ISLE_IMPORT_NAME', `Import components from \`${i.from}\` by name.`);
      else if (!Object.hasOwn(summary, n.imported)) fail(n.node, 'E_ISLE_IMPORT_NAME', `\`${i.from}\` exports no component \`${n.imported}\`.`);
      else out.set(n.local, { from: i.from, name: n.imported, ...summary[n.imported] });
    }
  }
  return out;
}

/** Which components resume (have a handler), which are pure (no setup, only pure children), and call cycles. */
function readWorld(components, imported, source, diagnostics) {
  const byName = new Map(components.map(c => [c.name, c]));
  const calls = new Map(components.map(c => [c.name, tagsIn(c.root)]));
  // (An async component resumes too: the browser renders its @try with @pending.)
  const handlers = new Map(components.map(c => [c.name, c.async || c.named.length > 0 || hasEvent(c.root)]));
  const state = new Map();
  const visit = (name, path) => {
    if (state.get(name) === 'done' || !byName.has(name)) return;
    for (const call of calls.get(name)) {
      if (call.name === name || path.includes(call.name)) {
        diagnostics.push(diagnostic(source, call.node, 'E_ISLE_COMPONENT_CYCLE', `Components render each other in a cycle: ${[...path, name, call.name].join(' -> ')}.`));
        continue;
      }
      visit(call.name, [...path, name]);
    }
    state.set(name, 'done');
  };
  for (const c of components) visit(c.name, []);
  const pure = new Map();
  const isPure = name => {
    if (!pure.has(name)) {
      const c = byName.get(name);
      pure.set(name, imported.has(name) ? imported.get(name).pure
        : !!c && !handlers.get(name) && c.setup.length === 0 && calls.get(name).every(call => isPure(call.name)));
    }
    return pure.get(name);
  };
  return {
    components: new Map([...byName, ...imported]),
    resumable: name => (imported.has(name) ? imported.get(name).resumable : !!handlers.get(name)),
    pure: isPure,
  };
}

function tagsIn(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) { node.forEach(n => tagsIn(n, out)); return out; }
  if (node.type === 'JSXElement' && node.openingElement.name.type === 'JSXIdentifier' && /^[A-Z]/.test(node.openingElement.name.name)) {
    out.push({ name: node.openingElement.name.name, node });
  }
  for (const [key, value] of Object.entries(node)) if (key !== 'metadata' && key !== 'loc') tagsIn(value, out);
  return out;
}

function hasEvent(node) {
  if (!node || typeof node !== 'object') return false;
  if (Array.isArray(node)) return node.some(hasEvent);
  if (node.type === 'JSXAttribute' && node.name.type === 'JSXIdentifier' && /^on[A-Z]/.test(node.name.name)) return true;
  return Object.entries(node).some(([key, value]) => key !== 'metadata' && key !== 'loc' && hasEvent(value));
}

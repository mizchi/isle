// The isle target of TSRX: parse and analyze with @tsrx/core, then generate a server module that renders HTML and a
// snapshot, and for each component a client module (the bindings) and one module per event handler.

import { transformSync } from 'oxc-transform';
import { analyzeTsrx, parseModule } from '@tsrx/core';
import { readModule } from './component.mjs';
import { generateComponent, HELPERS, SERVER_HELPERS } from './codegen.mjs';
import { diagnostic, parseDiagnostic } from './diagnostics.mjs';

/**
 * @typedef {{
 *   contracts?: 'strip' | 'keep',
 *   clientModuleId?: (component: string) => string,
 *   handlerModuleId?: (component: string, id: number) => string,
 * }} CompileOptions
 * @typedef {{ id: number, name: string | null, event: string | null, code: string }} HandlerModule
 * @typedef {{
 *   diagnostics: import('./diagnostics.mjs').Diagnostic[],
 *   server: string | null,
 *   client: Record<string, string | null>,
 *   handlers: Record<string, HandlerModule[]>,
 *   css: string,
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
  const empty = { diagnostics, server: null, client: {}, handlers: {}, css: '', explain: [], ast: null };
  let ast;
  try {
    ast = parseModule(source, filename);
    analyzeTsrx(ast, filename);
  } catch (error) {
    diagnostics.push(parseDiagnostic(source, error));
    return empty;
  }
  const { imports, components } = readModule(ast, source, diagnostics);
  const world = readWorld(components, source, diagnostics);
  if (diagnostics.length) return { ...empty, ast };
  const generated = components.map(component => ({ component, out: generateComponent(component, source, { contracts }, diagnostics, world) }));
  if (diagnostics.length) return { ...empty, ast };
  const byName = new Map(generated.map(g => [g.component.name, g.out]));

  const importCode = imports.map(i => source.slice(i.node.start, i.node.end)).join('\n');
  const server = strip([importCode, HELPERS, SERVER_HELPERS, ...generated.map(g => g.out.server)].join('\n'));
  /** @type {Record<string, string | null>} */
  const client = {};
  /** @type {Record<string, HandlerModule[]>} */
  const handlers = {};
  for (const { component, out } of generated) {
    // A static child the client re-renders comes along as a plain function, with the children it calls in turn.
    const embedded = new Set();
    const embed = name => { if (embedded.has(name)) return; embedded.add(name); for (const u of byName.get(name).explain.uses) embed(u); };
    for (const name of out.clientComponents) embed(name);
    const used = new Set(out.clientImports);
    for (const name of embedded) for (const i of byName.get(name).imports) used.add(i);
    client[component.name] = out.client && strip([
      ...imports.filter(i => i.specifiers.some(s => used.has(s))).map(i => source.slice(i.node.start, i.node.end)),
      out.client,
      ...[...embedded].map(name => byName.get(name).server.replace(/^export function /m, 'function ')),
    ].join('\n'));
    handlers[component.name] = out.handlers.map(h => {
      const lines = [];
      if (h.derived.size) lines.push(`import {${[...h.derived].map(d => `$d_${d}`).join(',')}} from ${JSON.stringify(clientModuleId(component.name))};`);
      for (const call of h.calls) lines.push(`import $h${call} from ${JSON.stringify(handlerModuleId(component.name, call))};`);
      for (const i of imports) if (i.specifiers.some(s => h.imports.has(s))) lines.push(source.slice(i.node.start, i.node.end));
      lines.push(`export default function($S,$P,$K,$C,...a){return ${h.code}(...a);}`);
      return { id: h.id, name: h.name, event: h.event, code: strip(lines.join('\n')) };
    });
  }
  return {
    diagnostics, server, client, handlers, ast,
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

/** Which components resume (have a handler), which are pure (no setup, only pure children), and call cycles. */
function readWorld(components, source, diagnostics) {
  const byName = new Map(components.map(c => [c.name, c]));
  const calls = new Map(components.map(c => [c.name, tagsIn(c.root)]));
  const handlers = new Map(components.map(c => [c.name, c.named.length > 0 || hasEvent(c.root)]));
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
      pure.set(name, !!c && !handlers.get(name) && c.setup.length === 0 && calls.get(name).every(call => isPure(call.name)));
    }
    return pure.get(name);
  };
  return { components: byName, resumable: name => !!handlers.get(name), pure: isPure };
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

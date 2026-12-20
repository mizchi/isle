// The isle target of TSRX: parse and analyze with @tsrx/core, then generate a server module that renders HTML and a
// snapshot, and for each component a client module (the bindings) and one module per event handler.

import { stripTypeScriptTypes } from 'node:module';
import { analyzeTsrx, parseModule } from '@tsrx/core';
import { readModule } from './component.mjs';
import { generateComponent, HELPERS, SERVER_HELPERS } from './codegen.mjs';
import { parseDiagnostic } from './diagnostics.mjs';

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

const strip = code => stripTypeScriptTypes(code, { mode: 'strip' });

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
  const generated = components.map(component => ({ component, out: generateComponent(component, source, { contracts }, diagnostics) }));
  if (diagnostics.length) return { ...empty, ast };

  const importCode = imports.map(i => source.slice(i.node.start, i.node.end)).join('\n');
  const server = strip([importCode, HELPERS, SERVER_HELPERS, ...generated.map(g => g.out.server)].join('\n'));
  /** @type {Record<string, string | null>} */
  const client = {};
  /** @type {Record<string, HandlerModule[]>} */
  const handlers = {};
  for (const { component, out } of generated) {
    client[component.name] = out.client && strip(out.client);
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

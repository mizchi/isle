// Compiles a .tsrx module with the .tsrx modules it imports, dependencies first: a module needs to know, of each
// component it imports, whether it resumes and whether the browser can re-render it.

import { readFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { parseModule } from '@tsrx/core';
import { compile } from './index.mjs';
import { diagnostic } from './diagnostics.mjs';
import { readActionSchemas } from './action-schema.mjs';
import { isServerModule } from './component.mjs';

/**
 * @typedef {{ result: import('./index.mjs').CompileResult, source: string, deps: Map<string, string> }} CompiledModule
 *   deps: the file each .tsrx import, as written, resolves to
 * @typedef {import('./diagnostics.mjs').Diagnostic & { file: string }} FileDiagnostic
 * @typedef {{ read?: (file: string) => Promise<string>, contracts?: 'strip' | 'keep',
 *   cache?: Map<string, { key: string, module: CompiledModule }>, actionId?: (file: string, name: string) => string }} GraphOptions
 */

/**
 * @param {string} entry an absolute path
 * @param {GraphOptions} [options]
 * @returns {Promise<{ modules: Map<string, CompiledModule>, diagnostics: FileDiagnostic[] }>}
 *   modules in the order they compiled, dependencies first; a module that failed or imports one that failed is absent
 */
export async function compileModules(entry, options = {}) {
  const read = options.read ?? (file => readFile(file, 'utf8'));
  /** @type {Map<string, CompiledModule>} */
  const modules = new Map();
  /** @type {FileDiagnostic[]} */
  const diagnostics = [];
  const failed = new Set();
  const stack = [];

  // importer: the import that reached file ({ file, source, node, from }), none for the entry. A module that cannot be
  // read is a diagnostic at each import of it (it is not marked failed, so each importer is told), the entry's at its
  // first line.
  const visit = async (file, importer) => {
    if (modules.has(file)) return true;
    if (failed.has(file)) return false;
    let source;
    try { source = await read(file); }
    catch (error) {
      const reason = String(error?.message ?? error);
      diagnostics.push(importer
        ? { file: importer.file, ...diagnostic(importer.source, importer.node, 'E_ISLE_IMPORT_UNREADABLE', `The module ${importer.from} cannot be read: ${reason}.`) }
        : { file, ...diagnostic('', null, 'E_ISLE_MODULE_UNREADABLE', `The module cannot be read: ${reason}.`) });
      return false;
    }
    stack.push(file);
    let ok = true;
    /** @type {Record<string, Record<string, import('./index.mjs').ComponentSummary>>} */
    const summaries = {};
    const deps = new Map();
    const imports = localImports(source, file);
    /** @type {Record<string, ReturnType<typeof readActionSchemas>>} */
    const actions = {};
    for (const i of imports.server) {
      try { actions[i.from] = readActionSchemas(await read(resolve(dirname(file), i.from)), i.from); }
      catch (error) {
        diagnostics.push({ file, ...diagnostic(source, i.node.source, 'E_ISLE_IMPORT_UNREADABLE', `The module ${i.from} cannot be read: ${String(error?.message ?? error)}.`) });
        ok = false;
      }
    }
    for (const i of imports.tsrx) {
      if (!i.from.startsWith('./') && !i.from.startsWith('../')) continue;
      const target = resolve(dirname(file), i.from);
      if (stack.includes(target)) {
        const cycle = [...stack.slice(stack.indexOf(target)), target].map(f => basename(f)).join(' -> ');
        diagnostics.push({ file, ...diagnostic(source, i.node.source, 'E_ISLE_IMPORT_CYCLE', `Modules import each other in a cycle: ${cycle}.`) });
        ok = false;
        continue;
      }
      if (!(await visit(target, { file, source, node: i.node.source, from: i.from }))) { ok = false; continue; }
      deps.set(i.from, target);
      summaries[i.from] = modules.get(target).result.components;
    }
    stack.pop();
    if (!ok) return void failed.add(file), false;
    const key = `${source}\0${JSON.stringify(summaries)}\0${JSON.stringify(actions)}\0${options.contracts ?? 'strip'}`;
    const hit = options.cache?.get(file);
    const result = hit?.key === key ? hit.module.result : compile(source, file, { contracts: options.contracts, modules: summaries, actions, actionId: options.actionId });
    if (result.diagnostics.length) {
      for (const d of result.diagnostics) diagnostics.push({ file, ...d });
      failed.add(file);
      return false;
    }
    const module = { result, source, deps };
    options.cache?.set(file, { key, module });
    modules.set(file, module);
    return true;
  };
  await visit(entry);
  return { modules, diagnostics };
}

/** The .tsrx and relative server imports of a module; a module that does not parse has none here, and compile reports why. */
function localImports(source, file) {
  let ast;
  try { ast = parseModule(source, file); } catch { return { tsrx: [], server: [] }; }
  const all = ast.body.filter(s => s.type === 'ImportDeclaration' && s.importKind !== 'type').map(s => ({ from: s.source.value, node: s }));
  return {
    tsrx: all.filter(i => i.from.endsWith('.tsrx')),
    server: all.filter(i => isServerModule(i.from) && (i.from.startsWith('./') || i.from.startsWith('../'))),
  };
}

/**
 * The components the mounts of `entry` resume: the mounted ones with a handler and those they render, through static
 * components and across modules, in the order they are reached.
 * @param {Map<string, CompiledModule>} modules @param {string} entry @param {string[]} mounted
 * @returns {{ file: string, name: string }[]}
 */
export function resumableIn(modules, entry, mounted) {
  const seen = new Set(), out = [];
  const visit = (file, name) => {
    const { result, deps } = modules.get(file);
    const via = result.imports[name];
    if (via) return visit(deps.get(via.from), via.name);
    const key = `${file}#${name}`;
    const explain = result.explain.find(e => e.name === name);
    if (seen.has(key) || !explain) return;
    seen.add(key);
    if (result.client[name]) out.push({ file, name });
    for (const u of explain.uses) visit(file, u);
  };
  for (const name of mounted) visit(entry, name);
  return out;
}

/** @param {FileDiagnostic[]} diagnostics */
export const formatDiagnostics = diagnostics => diagnostics.map(d => `${d.file}:${d.line}:${d.column + 1} ${d.code} ${d.message}`).join('\n');

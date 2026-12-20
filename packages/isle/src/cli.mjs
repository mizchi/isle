#!/usr/bin/env node
// isle check <file.tsrx…>: the compiler's diagnostics, exit 1 when there is one.
// isle explain <file.tsrx>: what the compiler made of each component, as JSON.
// isle layout <file.tsrx> [Component…]: the layout check with veriss (every component when none is named), exit 0 when
// verified, 1 on a violation, 3 when something is Unknown. Unknown has its own status: it is not a pass, nor a mistake
// found.
// Type checking is TypeScript's, through tsrx-tsc (README, "型検査").
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compileModules, formatDiagnostics } from './compiler/graph.mjs';

// A file compiles with the .tsrx modules it imports; its diagnostics and theirs are reported.
const compiled = async file => {
  const { modules, diagnostics } = await compileModules(resolve(file));
  if (diagnostics.length) console.error(formatDiagnostics(diagnostics));
  return diagnostics.length ? null : modules.get(resolve(file));
};

const [command, ...args] = process.argv.slice(2);
const usage = () => { console.error('usage: isle check <file.tsrx…> | isle explain <file.tsrx> | isle layout <file.tsrx> [Component…]'); process.exit(2); };
if (!args.length || !['check', 'explain', 'layout'].includes(command) || (command === 'explain' && args.length > 1)) usage();

if (command === 'layout') {
  const [file, ...named] = args;
  const module = await compiled(file);
  if (!module) process.exit(1);
  const { source, result } = module;
  const components = named.length ? named : result.explain.map(e => e.name);
  const { checkWithVeriss } = await import('./check.mjs');
  // The .tsrx modules the file imports are read from disk, so veriss checks its components against theirs.
  const read = f => { try { return readFileSync(f, 'utf8'); } catch { return undefined; } };
  const verdict = await checkWithVeriss({ file, source, mounts: components.map(component => ({ component })), resolve: read });
  console.log(verdict.report);
  console.log(`\n${file}: ${verdict.status}`);
  process.exit({ verified: 0, violated: 1, unknown: 3 }[verdict.status]);
}

let failed = false;
for (const file of args) {
  const module = await compiled(file);
  if (!module) failed = true;
  else if (command === 'explain') console.log(JSON.stringify(module.result.explain, null, 2));
}
process.exit(failed ? 1 : 0);

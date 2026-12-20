#!/usr/bin/env node
// isle check <file.tsrx…>: the compiler's diagnostics, exit 1 when there is one.
// isle explain <file.tsrx>: what the compiler made of each component, as JSON.
// Type checking is TypeScript's, through tsrx-tsc (README, "型検査").
import { readFileSync } from 'node:fs';
import { compile } from './compiler/index.mjs';

const [command, ...files] = process.argv.slice(2);
const usage = () => { console.error('usage: isle check <file.tsrx…> | isle explain <file.tsrx>'); process.exit(2); };
if (!files.length || !['check', 'explain'].includes(command) || (command === 'explain' && files.length > 1)) usage();

let failed = false;
for (const file of files) {
  const result = compile(readFileSync(file, 'utf8'), file);
  for (const d of result.diagnostics) console.error(`${file}:${d.line}:${d.column + 1} ${d.code} ${d.message}`);
  if (result.diagnostics.length) failed = true;
  else if (command === 'explain') console.log(JSON.stringify(result.explain, null, 2));
}
process.exit(failed ? 1 : 0);

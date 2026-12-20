#!/usr/bin/env node
// isle explain <file.tsrx>: what the compiler made of each component, as JSON; diagnostics exit 1.
import { readFileSync } from 'node:fs';
import { compile } from './compiler/index.mjs';

const [command, file] = process.argv.slice(2);
if (command !== 'explain' || !file) {
  console.error('usage: isle explain <file.tsrx>');
  process.exit(2);
}
const result = compile(readFileSync(file, 'utf8'), file);
if (result.diagnostics.length) {
  for (const d of result.diagnostics) console.error(`${file}:${d.line}:${d.column + 1} ${d.code} ${d.message}`);
  process.exit(1);
}
console.log(JSON.stringify(result.explain, null, 2));

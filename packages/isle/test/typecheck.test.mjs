// The markup is type-checked through isle's own projection (isle/tsrx): TypeScript's errors land on the .tsrx lines,
// with no React or React types installed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compile_to_volar_mappings } from '../src/tsrx.mjs';

const dir = fileURLToPath(new URL('..', import.meta.url));
const tsc = project => {
  const r = spawnSync(process.execPath, ['node_modules/@tsrx/typescript-plugin/dist/tsc.js', '-p', project, '--listFiles'], { cwd: dir, encoding: 'utf8' });
  const lines = r.stdout.split('\n');
  return { status: r.status, errors: lines.filter(l => / error TS/.test(l)).sort(), files: lines.filter(l => l.startsWith('/')) };
};

test('the examples type-check through isle/tsrx, which reads no React types', () => {
  const { status, errors, files } = tsc('tsconfig.examples.json');
  assert.deepEqual(errors, []);
  assert.equal(status, 0);
  assert.equal(files.filter(f => /\/examples\/.*\.tsrx$/.test(f)).length, 15);
  assert.deepEqual(files.filter(f => /react/i.test(f)), []);
});

test('a type error in a .tsrx file is reported at its own line: in a track, a handler, @for, a @try block, an attribute name', () => {
  // (Attributes.tsrx also holds what must pass: either casing of a handler, data-* and aria-*, SVG, a custom element.)
  const { status, errors } = tsc('test/fixtures/typecheck/tsconfig.json');
  assert.equal(status, 2);
  assert.deepEqual(errors, [
    "test/fixtures/typecheck/AsyncBad.tsrx(4,13): error TS2322: Type 'string' is not assignable to type 'number'.",
    "test/fixtures/typecheck/AsyncBad.tsrx(9,11): error TS18046: 'error' is of type 'unknown'.",
    "test/fixtures/typecheck/Attributes.tsrx(3,27): error TS2322: Type '{ type: string; onClik: () => void; children: string; }' is not assignable to type 'HtmlAttributes'.",
    "test/fixtures/typecheck/Attributes.tsrx(5,20): error TS2322: Type '{ for: string; clas: string; children: string; }' is not assignable to type 'HtmlAttributes'.",
    "test/fixtures/typecheck/Bad.tsrx(10,9): error TS2304: Cannot find name 'missing'.",
    "test/fixtures/typecheck/Bad.tsrx(12,34): error TS2339: Property 'toUpperCase' does not exist on type 'number'.",
    "test/fixtures/typecheck/Bad.tsrx(5,9): error TS2322: Type 'number' is not assignable to type 'string'.",
    "test/fixtures/typecheck/Bad.tsrx(6,24): error TS2322: Type 'string' is not assignable to type 'number'.",
  ]);
});

test('the projection imports its helpers from isle/tsrx-types', () => {
  const { code, errors } = compile_to_volar_mappings(readFileSync(new URL('../examples/feed/Feed.tsrx', import.meta.url), 'utf8'), 'Feed.tsrx');
  assert.deepEqual(errors, []);
  assert.deepEqual([...code.matchAll(/^import .* from '([^']+)';$/gm)].map(m => m[1]).filter(s => !s.startsWith('.') && s !== 'isle'), ['isle/tsrx-types', 'isle/tsrx-types', 'isle/tsrx-types']);
});

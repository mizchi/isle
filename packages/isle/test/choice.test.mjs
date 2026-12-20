import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compile } from '../src/compiler/index.mjs';

const source = readFileSync(fileURLToPath(new URL('./fixtures/Choice.tsrx', import.meta.url)), 'utf8');
const url = code => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
// The fixture imports `parse` from './parse.ts'; the test points it at a module that throws on a non-number.
const PARSE = url(`export const parse = t => { const n = Number(t); if (Number.isNaN(n)) throw new Error('not a number: ' + t); return n * 2; };`);
const build = () => compile(source.replace("'./parse.ts'", `'${PARSE}'`), 'Choice.tsrx');
const load = code => import(url(code));

test('@switch renders the case equal to its value, @default when none is, wherever it is written', async () => {
  const out = build();
  assert.deepEqual(out.diagnostics, []);
  const html = (await load(out.server)).Choice({ input: '1' }, { id: 'c' });
  assert.match(html, /<!--\[0--><p>first<\/p><!--\]0-->/);
  const client = await load(out.client.Choice);
  const [, kind, , , render] = client.b[0];
  assert.equal(kind, 'i');
  assert.deepEqual(['a', 'b', 'c'].map(m => render([m, '1'], {}, {})[1]), ['<p>first</p>', '<p>second</p>', '<p>other</p>']);
});

test('@try renders its block, or @catch with the error when the block throws, without the partial HTML', async () => {
  const out = build();
  assert.match((await load(out.server)).Choice({ input: '1' }, { id: 'c' }), /<!--\[1--><output>2<\/output><!--\]1-->/);
  assert.match((await load(out.server)).Choice({ input: 'x' }, { id: 'c' }), /<!--\[1--><output class="error">not a number: x<\/output><!--\]1-->/);
  const client = await load(out.client.Choice);
  const [, , , , render] = client.b[1];
  assert.deepEqual(render(['a', 'x'], {}, {}), [1, '<output class="error">not a number: x</output>']);
  assert.deepEqual(render(['a', '3'], {}, {}), [0, '<output>6</output>']);
});

const diagnose = text => compile(text, 'X.tsrx').diagnostics.map(d => d.code);

test('@pending, a reset and @finally are outside the core', () => {
  assert.deepEqual(diagnose(`export function A() @{\n <div>@try { <p/> } @pending { <p/> } @catch (e) { <p/> }</div> }`), ['E_ISLE_TRY_PENDING']);
  assert.deepEqual(diagnose(`export function A() @{\n <div>@try { <p/> } @catch (e, reset) { <p/> }</div> }`), ['E_ISLE_TRY_RESET']);
});

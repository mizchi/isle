import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compile } from '../src/compiler/index.mjs';

const fixture = name => readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8');
const url = code => `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`;
const load = code => import(url(code));
const items = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }];
const unhash = html => html.replace(/tsrx-[0-9a-z]+/g, 'H');

test('a @for that reads a track renders keyed rows inside its markers; a @if renders its branch', async () => {
  const out = compile(fixture('List.tsrx'), 'List.tsrx');
  assert.deepEqual(out.diagnostics, []);
  const html = unhash((await load(out.server)).List({ initial: items }, { id: 'l' }));
  const remove = id => `<button type="button" class="H" data-isle-on="click:2" data-isle-c="[[{&quot;id&quot;:&quot;${id}&quot;,&quot;title&quot;:&quot;${id.toUpperCase()}&quot;}]]">Remove</button>`;
  assert.equal(html,
    '<section data-isle="List l"><header class="H">' +
      '<button type="button" class="H" data-isle-on="click:0"><!--[0-->Show hint<!--]0--></button>' +
      '<button type="button" class="H" data-isle-on="click:1">Add</button></header>' +
      '<!--[1--><!--]1-->' +
      '<ul class="H"><!--[2-->' +
      `<!--(2--><li class="row H">1. A ${remove('a')}</li><!--)2-->` +
      `<!--(2--><li class="row H">2. B ${remove('b')}</li><!--)2-->` +
      '<!--]2--></ul></section>' +
      '<script type="isle/s" data-isle-s="l">[[[{"id":"a","title":"A"},{"id":"b","title":"B"}],false,3],{},{}]</script>');
});

test('the @empty branch is a row of its own', async () => {
  const server = await load(compile(fixture('List.tsrx'), 'List.tsrx').server);
  assert.match(unhash(server.List({ initial: [] }, { id: 'e' })), /<ul class="H"><!--\[2--><!--\(2--><li class="row H">No items<\/li><!--\)2--><!--\]2--><\/ul>/);
});

test('the client module renders the rows of a state the server did not see', async () => {
  const client = await load(compile(fixture('List.tsrx'), 'List.tsrx').client.List);
  const [deps, kind, id, , rows] = client.b.find(b => b[1] === 'f');
  assert.deepEqual([deps, kind, id], [[0], 'f', 2]);
  assert.deepEqual(rows([[items[1]], false, 3], {}, {}).map(r => r[0]), ['b']);
  assert.throws(() => rows([[items[0], items[0]], false, 3], {}, {}), /duplicate key a/);
  const [, , , , branch] = client.b.find(b => b[1] === 'i');
  assert.deepEqual(unhash(branch([[], true, 1], {}, {})[1]), '<p class="hint H">Remove a row with its button.</p>');
});

test('the scoped style selects the children of its element, not the element', () => {
  const out = compile(fixture('List.tsrx'), 'List.tsrx');
  assert.match(unhash(out.css), /\.row\.H \{ display: flex; gap: 8px; \}/);
});

test('a handler in a row receives the row it captured and calls a named handler', async () => {
  const first = compile(fixture('List.tsrx'), 'List.tsrx');
  const out = compile(fixture('List.tsrx'), 'List.tsrx', { handlerModuleId: (c, id) => url(first.handlers[c][id].code) });
  const removeRow = await load(out.handlers.List[2].code);
  const s = [[...items], false, 3];
  await removeRow.default(s, {}, {}, [items[0]]);
  assert.deepEqual(s[0], [items[1]]);
  assert.deepEqual(out.explain[0].handlers.map(h => [h.id, h.name, h.touches]),
    [[0, null, ['open']], [1, 'add', ['items', 'next']], [2, null, ['items']], [3, 'remove', ['items']]]);
});

const diagnose = source => compile(source, 'X.tsrx').diagnostics.map(d => d.code);

test('what isle cannot place on the server or in a handler is a diagnostic with a position', () => {
  assert.deepEqual(diagnose(`const x = 1;\nexport function A() { return <p/>; }`), ['E_ISLE_MODULE_STATEMENT']);
  assert.deepEqual(diagnose(`export function A() @{ if (true) {}\n <p/> }`), ['E_ISLE_SETUP_STATEMENT']);
  assert.deepEqual(diagnose(`export function A() { return <B/>; }`), ['E_ISLE_ROOT']);
  assert.deepEqual(diagnose(`export function A() { return <p><B/></p>; }`), ['E_ISLE_COMPONENT_UNKNOWN']);
  assert.deepEqual(diagnose(`import { track } from 'isle';\nexport function A() @{ let n = track(1);\n <p>{n}</p> }`), ['E_ISLE_TRACK_VALUE']);
  assert.deepEqual(diagnose(`import { track } from 'isle';\nexport function A() @{ let n = track(1);\n <p>{n.value++}</p> }`), ['E_ISLE_PURE_WRITE']);
  assert.deepEqual(diagnose(`import { track } from 'isle';\nexport function A() @{ let n = track(1); const m = n.value;\n <p>{m}</p> }`), ['E_ISLE_SETUP_READ']);
  assert.deepEqual(diagnose(`export function A(props: { xs: string[] }) @{\n <ul>@for (const x of props.xs) { <li>{x}</li> }</ul> }`), ['E_ISLE_FOR_KEY']);
  assert.deepEqual(diagnose(`export function A() { return <><p/><p/></>; }`), ['E_ISLE_ROOT']);
  const [d] = compile(`export function A() { return <p><B/></p>; }`, 'X.tsrx').diagnostics;
  assert.deepEqual([d.line, d.column], [1, 32]);
});

test('a parse error from TSRX is a diagnostic too', () => {
  const [d] = compile(`export function A() @{ <p>{</p> }`, 'X.tsrx').diagnostics;
  assert.match(d.code, /^E_TSRX_/);
  assert.equal(d.line, 1);
});

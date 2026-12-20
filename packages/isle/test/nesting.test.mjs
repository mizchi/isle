import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compile, resumableFrom } from '../src/compiler/index.mjs';

const source = readFileSync(fileURLToPath(new URL('./fixtures/Nested.tsrx', import.meta.url)), 'utf8');
const load = code => import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

test('a static parent renders each client child as its own root with its own snapshot', async () => {
  const out = compile(source, 'Nested.tsrx');
  assert.deepEqual(out.diagnostics, []);
  const counter = (id, n) => `<button type="button" data-isle-on="click:0" data-isle="Counter ${id}"><!--[0-->${n}<!--]0--></button>`
    + `<script type="isle/s" data-isle-s="${id}">[[${n}],{},{}]</script>`;
  assert.equal((await load(out.server)).Page({ seed: 5 }, { id: 'p' }),
    `<main>${counter('p.1', 5)}${counter('p.2', 15)}<output class="value">5</output></main>`);
});

test('a client parent re-renders a static child whose props read its track', async () => {
  const out = compile(source, 'Nested.tsrx');
  assert.equal((await load(out.server)).Parent({ initial: 3 }, { id: 'q' }),
    '<div data-isle="Parent q"><button type="button" data-isle-on="click:0">Add</button>'
    + '<!--[0--><output class="value">3</output><!--]0--></div><script type="isle/s" data-isle-s="q">[[3],{},{}]</script>');
  const client = await load(out.client.Parent);
  const [deps, kind, , , render] = client.b[0];
  assert.deepEqual([deps, kind], [[0], 'i']);
  assert.equal(render([4], {}, {})[1], '<output class="value">4</output>');
});

test('a mount reaches the client components it renders, through static ones', () => {
  const out = compile(source, 'Nested.tsrx');
  assert.deepEqual(resumableFrom(out, ['Page']), ['Counter']);
  assert.deepEqual(resumableFrom(out, ['Parent', 'Value']), ['Parent']);
  assert.deepEqual(out.explain.map(e => [e.name, e.client, e.uses]),
    [['Value', false, []], ['Counter', true, []], ['Page', false, ['Counter', 'Value']], ['Parent', true, ['Value']], ['Host', true, ['Counter']]]);
});

const diagnose = text => compile(`import { track } from 'isle';\n${text}`, 'X.tsrx').diagnostics.map(d => d.code);
const child = `export function C({ n }: { n: number }) @{ let c = track(n);\n <button onClick={() => c.value++}>{c.value}</button> }\n`;

test('a client child takes props that do not change, outside a region that re-renders', () => {
  assert.deepEqual(diagnose(child + `export function P() @{ let n = track(1);\n <div><button onClick={() => n.value++}>+</button><C n={n.value} /></div> }`), ['E_ISLE_COMPONENT_CAPTURE']);
  assert.deepEqual(diagnose(child + `export function P() @{ let on = track(true);\n <div><button onClick={() => on.value = !on.value}>t</button>@if (on.value) { <C n={1} /> }</div> }`), ['E_ISLE_COMPONENT_REGION']);
  assert.deepEqual(diagnose(`export function V({ n }: { n: number }) @{ const m = n + 1;\n <p>{m}</p> }\nexport function P() @{ let n = track(1);\n <div><button onClick={() => n.value++}>+</button><V n={n.value} /></div> }`), ['E_ISLE_COMPONENT_REGION']);
});

test('an unknown component, a cycle, a children attribute and an event on a component are diagnostics', () => {
  assert.deepEqual(diagnose(`export function P() { return <div><Missing /></div>; }`), ['E_ISLE_COMPONENT_UNKNOWN']);
  assert.deepEqual(diagnose(`export function A() { return <div><B /></div>; }\nexport function B() { return <div><A /></div>; }`), ['E_ISLE_COMPONENT_CYCLE']);
  assert.deepEqual(diagnose(child + `export function P() { return <div><C n={1} children="x" /></div>; }`), ['E_ISLE_COMPONENT_PROPS']);
  assert.deepEqual(diagnose(child + `export function P() { return <div><C n={1} onClick={() => {}} /></div>; }`), ['E_ISLE_COMPONENT_PROPS']);
});

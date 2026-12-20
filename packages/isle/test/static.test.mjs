import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/compiler/index.mjs';
import { checkWithVeriss } from '../src/check.mjs';

const load = code => import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

test('a component without a track or a handler is HTML only: no snapshot, no client module', async () => {
  const out = compile(`export function Note({ text }: { text: string }) { return <p class="note">{text}</p>; }`, 'Note.tsrx');
  assert.deepEqual(out.diagnostics, []);
  assert.equal((await load(out.server)).Note({ text: '<b>' }, { id: 'n' }), '<p class="note" data-isle="Note n">&lt;b&gt;</p>');
  assert.equal(out.client.Note, null);
  assert.deepEqual(out.explain.map(e => [e.client, e.reasons, e.snapshot]), [[false, [], null]]);
});

test('a loop variable named like a generated name does not shadow it', async () => {
  const source = `import { track } from 'isle';
export function L() @{
  let xs = track(['a', 'b']);
  <ul>@for (const $S of xs.value; index h; key $S) { <li onClick={() => { xs.value = xs.value.filter(s => s !== $S); }}>{h}:{$S}</li> }</ul>
}`;
  const out = compile(source, 'L.tsrx');
  assert.deepEqual(out.diagnostics, []);
  assert.match((await load(out.server)).L({}, { id: 'x' }), /<li data-isle-on="click:0" data-isle-c="\[\[&quot;a&quot;\]\]">0:a<\/li>/);
  const s = [['a', 'b']];
  await (await load(out.handlers.L[0].code)).default(s, {}, {}, ['a']);
  assert.deepEqual(s, [['b']]);
});

test('until veriss-tsrx is connected the layout check is Unknown, not a pass', async () => {
  const verdict = await checkWithVeriss({ file: 'A.tsrx', source: '', css: '', mounts: [] });
  assert.deepEqual([verdict.ok, verdict.status], [false, 'unknown']);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compile } from '../src/compiler/index.mjs';

const fixture = name => readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), 'utf8');
const load = code => import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

test('the server module renders the HTML, the snapshot and the markers of dynamic text', async () => {
  const out = compile(fixture('Counter.tsrx'), 'Counter.tsrx');
  assert.deepEqual(out.diagnostics, []);
  const server = await load(out.server);
  assert.equal(
    server.Counter({ initial: 3 }, { id: 'c1' }),
    '<section class="counter" data-isle="Counter c1">' +
      '<output><!--[0-->3<!--]0--> / <!--[1-->6<!--]1--></output>' +
      '<button type="button" data-isle-on="click:0">Increment</button>' +
      '<button type="button" data-isle-on="click:1">Reset</button>' +
      '</section><script type="isle/s" data-isle-s="c1">[[3],{"initial":3},{}]</script>',
  );
});

test('data-veriss is removed by default and kept on request', async () => {
  const kept = await load(compile(fixture('Counter.tsrx'), 'Counter.tsrx', { contracts: 'keep' }).server);
  const html = kept.Counter({ initial: 0 }, { id: 'a' });
  assert.match(html, /<section class="counter" data-veriss="host: fill 320px 960px" data-isle="Counter a">/);
  assert.match(html, /<output data-veriss="noshift: total; max-length: 9">/);
});

test('explain says why a component resumes and what each handler touches', () => {
  const [counter] = compile(fixture('Counter.tsrx'), 'Counter.tsrx').explain;
  assert.equal(counter.client, true);
  assert.deepEqual(counter.reasons, ['track count', 'track doubled', 'handler #0 (click)', 'handler reset']);
  assert.deepEqual(counter.handlers.map(h => [h.name, h.touches]), [[null, ['count']], ['reset', ['count']]]);
  assert.deepEqual(counter.bindings.map(b => [b.kind, b.reads]), [['text', ['count']], ['text', ['count']]]);
  assert.deepEqual(counter.snapshot, { states: ['count'], props: ['initial'], consts: [] });
});

test('the client module recomputes a binding from the snapshot', async () => {
  const out = compile(fixture('Counter.tsrx'), 'Counter.tsrx');
  const client = await load(out.client.Counter);
  const [, , , , text] = client.b[1];
  assert.equal(text([5], { initial: 3 }, {}), '10');
});

test('a handler chunk changes the state it is given and nothing else', async () => {
  const out = compile(fixture('Counter.tsrx'), 'Counter.tsrx', { clientModuleId: () => 'data:text/javascript,' });
  const [increment, reset] = await Promise.all(out.handlers.Counter.map(h => load(h.code)));
  const s = [3];
  await increment.default(s, { initial: 3 }, {}, []);
  assert.deepEqual(s, [4]);
  await reset.default(s, { initial: 3 }, {}, []);
  assert.deepEqual(s, [3]);
});

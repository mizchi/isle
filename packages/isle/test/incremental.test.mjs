// A check made with createVerissCheck keeps the component summaries of the modules it read (veriss ADR 0032): called
// again, as the Vite plugin does on every render, it makes again only the summaries of what changed, with the verdict
// of a check without them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkWithVeriss, createVerissCheck } from '../src/check.mjs';

const dir = fileURLToPath(new URL('../examples/modules/', import.meta.url));
const files = () => Object.fromEntries(['Page.tsrx', 'Card.tsrx', 'Counter.tsrx'].map(name => [`${dir}${name}`, readFileSync(`${dir}${name}`, 'utf8')]));
const input = fs => ({ file: `${dir}Page.tsrx`, source: fs[`${dir}Page.tsrx`], mounts: [{ component: 'Page' }, { component: 'Panel' }], resolve: f => fs[f] });
const made = check => check.store.inc.stats().get('summary') ?? 0;

test('a check made with createVerissCheck gives the verdict of checkWithVeriss', async () => {
  const fs = files(), check = createVerissCheck();
  assert.deepEqual(await check(input(fs)), await checkWithVeriss(input(fs)));
});

test('called again with nothing changed, it makes no summary again', async () => {
  const fs = files(), check = createVerissCheck();
  await check(input(fs));
  const first = made(check);
  assert.ok(first > 0);
  await check(input(fs));
  assert.equal(made(check), first);
});

test('after a module changes, only the summaries that read it are made again', async () => {
  const fs = files(), check = createVerissCheck();
  await check(input(fs));
  const first = made(check);
  fs[`${dir}Card.tsrx`] = fs[`${dir}Card.tsrx`].replace('font-size: 20px', 'font-size: 24px');
  assert.deepEqual(await check(input(fs)), await checkWithVeriss(input(fs)));
  // Card's alone: a summary is made from its component's part of the module (veriss ADR 0032), so Badge, in the same
  // module, and Panel, which renders Badge, are as they were, and so is Counter.
  assert.equal(first, 4);
  assert.equal(made(check), first + 1);
  // (the control: a change to Badge makes Badge's again, and Panel's, which renders it)
  fs[`${dir}Card.tsrx`] = fs[`${dir}Card.tsrx`].replace('<p class="badge">Level', '<p class="badge">Rank');
  assert.deepEqual(await check(input(fs)), await checkWithVeriss(input(fs)));
  assert.equal(made(check), first + 3);
});

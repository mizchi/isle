import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });

test('isle check passes files that compile and names each diagnostic of those that do not', () => {
  const dir = mkdtempSync(join(tmpdir(), 'isle-check-'));
  writeFileSync(join(dir, 'Good.tsrx'), 'export function Good() { return <p>ok</p>; }\n');
  writeFileSync(join(dir, 'Bad.tsrx'), 'export function Bad() { return <p><Missing /></p>; }\n');
  const good = run('check', join(dir, 'Good.tsrx'));
  assert.equal(good.status, 0, good.stderr);
  const bad = run('check', join(dir, 'Good.tsrx'), join(dir, 'Bad.tsrx'));
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /Bad\.tsrx:1:35 E_ISLE_COMPONENT_UNKNOWN/);
  assert.doesNotMatch(bad.stderr, /Good\.tsrx/);
});

test('isle layout and isle check name a .tsrx import that is not found, without a stack trace', () => {
  const dir = mkdtempSync(join(tmpdir(), 'isle-missing-'));
  writeFileSync(join(dir, 'Page.tsrx'), "import { Card } from './Card.tsrx';\nexport function Page() { return <main><Card /></main>; }\n");
  for (const command of ['layout', 'check']) {
    const out = run(command, join(dir, 'Page.tsrx'));
    assert.equal(out.status, 1, command);
    assert.match(out.stderr, /Page\.tsrx:1:\d+ E_ISLE_IMPORT_UNREADABLE .*\.\/Card\.tsrx/, command);
    assert.doesNotMatch(out.stderr, /\n\s+at /, command);
  }
  const none = run('check', join(dir, 'None.tsrx'));
  assert.equal(none.status, 1);
  assert.match(none.stderr, /None\.tsrx:1:1 E_ISLE_MODULE_UNREADABLE/);
});

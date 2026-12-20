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

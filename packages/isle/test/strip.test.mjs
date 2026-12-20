import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('compiling writes no warning: the type stripping is not an experimental Node API', () => {
  const script = `import { compile } from ${JSON.stringify(fileURLToPath(new URL('../src/compiler/index.mjs', import.meta.url)))};
const out = compile("export function A({ n }: { n: number }) { return <p>{(n as number) + 1}</p>; }", 'A.tsrx');
if (out.diagnostics.length || !out.server.includes('+ 1')) process.exit(1);`;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(run.stderr, '');
});

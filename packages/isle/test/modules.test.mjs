import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { compileModules, resumableIn } from '../src/compiler/graph.mjs';

const dir = fileURLToPath(new URL('../examples/modules/', import.meta.url));
const memory = files => ({ read: async file => { if (!(file in files)) throw new Error(`no ${file}`); return files[file]; } });

test('a module renders the components it imports from other .tsrx modules, each compiled once', async () => {
  const { modules, diagnostics } = await compileModules(`${dir}Page.tsrx`);
  assert.deepEqual(diagnostics, []);
  assert.deepEqual([...modules.keys()].map(f => f.slice(dir.length)), ['Card.tsrx', 'Counter.tsrx', 'Page.tsrx']);
  const page = modules.get(`${dir}Page.tsrx`).result;
  assert.deepEqual(page.explain.map(e => [e.name, e.client, e.uses]), [['Page', false, ['Card', 'Counter', 'Panel']], ['Panel', true, ['Badge']]]);
  // Panel re-renders Badge in the browser: its client module takes Badge from Card.tsrx's pure module, not its server module.
  assert.match(page.client.Panel, /import \{ Badge \} from "\.\/Card\.tsrx\?isle=pure&c=Badge";/);
  assert.doesNotMatch(page.client.Panel, /from "\.\/Card\.tsrx"/);
  const card = modules.get(`${dir}Card.tsrx`).result;
  assert.deepEqual(Object.keys(card.pure), ['Card', 'Badge']);
  const { Badge } = await import(`data:text/javascript;base64,${Buffer.from(card.pure.Badge).toString('base64')}`);
  assert.equal(Badge({ level: 2 }), '<p class="badge">Level 2</p>');
  assert.deepEqual(resumableIn(modules, `${dir}Page.tsrx`, ['Page']).map(r => [r.file.slice(dir.length), r.name]), [['Counter.tsrx', 'Counter'], ['Page.tsrx', 'Panel']]);
});

test('an import cycle, a missing export and a non-relative .tsrx path are diagnostics at the import', async () => {
  const cycle = await compileModules('/m/A.tsrx', memory({
    '/m/A.tsrx': `import { B } from './B.tsrx';\nexport function A() { return <p><B /></p>; }`,
    '/m/B.tsrx': `import { A } from './A.tsrx';\nexport function B() { return <p><A /></p>; }`,
  }));
  assert.deepEqual(cycle.diagnostics.map(d => [d.file, d.code, d.line]), [['/m/B.tsrx', 'E_ISLE_IMPORT_CYCLE', 1]]);
  assert.match(cycle.diagnostics[0].message, /A\.tsrx -> B\.tsrx -> A\.tsrx/);
  const missing = await compileModules('/m/A.tsrx', memory({
    '/m/A.tsrx': `import { Nope } from './B.tsrx';\nexport function A() { return <p><Nope /></p>; }`,
    '/m/B.tsrx': `export function B() { return <p>b</p>; }`,
  }));
  assert.deepEqual(missing.diagnostics.map(d => [d.file, d.code]), [['/m/A.tsrx', 'E_ISLE_IMPORT_NAME']]);
  const bare = await compileModules('/m/A.tsrx', memory({ '/m/A.tsrx': `import { B } from 'lib/B.tsrx';\nexport function A() { return <p><B /></p>; }` }));
  assert.deepEqual(bare.diagnostics.map(d => d.code), ['E_ISLE_IMPORT_PATH']);
});

test('a module that cannot be read is a diagnostic at each import of it, and an entry that cannot be read is one of its own', async () => {
  const out = await compileModules('/m/A.tsrx', memory({
    '/m/A.tsrx': `import { B } from './B.tsrx';\nimport { Gone } from './Gone.tsrx';\nexport function A() { return <p><B /><Gone /></p>; }`,
    '/m/B.tsrx': `import { Gone } from './Gone.tsrx';\nexport function B() { return <p><Gone /></p>; }`,
  }));
  assert.deepEqual(out.diagnostics.map(d => [d.file, d.code, d.line]), [['/m/B.tsrx', 'E_ISLE_IMPORT_UNREADABLE', 1], ['/m/A.tsrx', 'E_ISLE_IMPORT_UNREADABLE', 2]]);
  assert.match(out.diagnostics[0].message, /\.\/Gone\.tsrx/);
  assert.match(out.diagnostics[0].message, /no \/m\/Gone\.tsrx/);
  assert.deepEqual([...out.modules.keys()], []);
  const entry = await compileModules('/m/None.tsrx', memory({}));
  assert.deepEqual(entry.diagnostics.map(d => [d.file, d.code, d.line, d.column]), [['/m/None.tsrx', 'E_ISLE_MODULE_UNREADABLE', 1, 0]]);
});

test('a client component imported keeps the rules of one in the same module', async () => {
  const out = await compileModules('/m/A.tsrx', memory({
    '/m/A.tsrx': `import { track } from 'isle';\nimport { C } from './C.tsrx';\nexport function A() @{\n let n = track(0);\n <p><C n={n.value} /></p>\n}`,
    '/m/C.tsrx': `import { track } from 'isle';\nexport function C({ n }: { n: number }) @{\n let m = track(n);\n <b onClick={() => m.value++}>{m.value}</b>\n}`,
  }));
  assert.deepEqual(out.diagnostics.map(d => [d.file, d.code]), [['/m/A.tsrx', 'E_ISLE_COMPONENT_CAPTURE']]);
});

test('compile alone says that a .tsrx import needs the module graph', async () => {
  const { compile } = await import('../src/compiler/index.mjs');
  const source = await readFile(`${dir}Page.tsrx`, 'utf8');
  assert.deepEqual(compile(source, 'Page.tsrx').diagnostics.map(d => d.code), ['E_ISLE_IMPORT_MODULE', 'E_ISLE_IMPORT_MODULE']);
});

test('isle check and isle layout read a module with the modules it imports', async () => {
  const { spawnSync } = await import('node:child_process');
  const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
  const check = spawnSync(process.execPath, [cli, 'check', `${dir}Page.tsrx`], { encoding: 'utf8' });
  assert.equal(check.status, 0, check.stderr);
  const explain = spawnSync(process.execPath, [cli, 'explain', `${dir}Page.tsrx`], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(explain.stdout).map(e => e.name), ['Page', 'Panel']);
});

test('veriss verifies the imported modules; the page is Unknown only for the components it renders', async () => {
  const { checkWithVeriss } = await import('../src/check.mjs');
  const verdictOf = async (name, components) => checkWithVeriss({
    file: name, source: await readFile(`${dir}${name}`, 'utf8'), mounts: components.map(component => ({ component })),
  });
  for (const [name, components] of [['Card.tsrx', ['Card', 'Badge']], ['Counter.tsrx', ['Counter']]]) {
    const verdict = await verdictOf(name, components);
    assert.equal(verdict.status, 'verified', `${name}\n${verdict.report}`);
  }
  const page = await verdictOf('Page.tsrx', ['Page', 'Panel']);
  assert.equal(page.status, 'unknown', page.report);
  const reasons = new Set(page.report.split('\n').map(line => /\b(U_[A-Z_]+)\b/.exec(line)?.[1]).filter(Boolean));
  assert.deepEqual([...reasons], ['U_TSRX_CHILD_COMPONENT'], page.report);
});

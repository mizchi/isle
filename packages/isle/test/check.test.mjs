import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkWithVeriss } from '../src/check.mjs';

// A banner that the track shows: at 480px it does not fit a 320px viewport; with max-width it does.
const banner = width => `import { track } from 'isle';
export function Banner() @{
  let pinned = track(false);
  <section>
    <div class="bar">
      <button type="button" onClick={() => pinned.value = !pinned.value}>Pin</button>
      @if (pinned.value) {
        <aside class="banner"><p>Pinned announcement</p></aside>
      }
    </div>
    <style>
      .bar { display: grid; gap: 8px; }
      .banner { ${width}: 480px; padding: 12px; }
    </style>
  </section>
}`;

test('a layout mistake in a state a track reaches is violated, with the finding at its .tsrx line', async () => {
  const verdict = await checkWithVeriss({ file: 'Banner.tsrx', source: banner('width'), css: '', mounts: [{ component: 'Banner' }] });
  assert.equal(verdict.status, 'violated', verdict.report);
  assert.equal(verdict.ok, false);
  assert.match(verdict.report, /Banner\.tsrx:5 +error +E_LAYOUT_TRACKS .*requires 480px.*\[pinned\.value=true\]/);
});

test('the fixed layout is verified in every state', async () => {
  const verdict = await checkWithVeriss({ file: 'Banner.tsrx', source: banner('max-width'), css: '', mounts: [{ component: 'Banner' }] });
  assert.deepEqual([verdict.status, verdict.ok], ['verified', true], verdict.report);
});

test('what veriss does not check stays Unknown, never a pass', async () => {
  const source = `export function Wide({ items }: { items: string[] }) @{
  <ul>@for (const item of items; key item) { <Row text={item} /> }</ul>
}
function Row({ text }: { text: string }) { return <li>{text}</li>; }`;
  const verdict = await checkWithVeriss({ file: 'Wide.tsrx', source, css: '', mounts: [{ component: 'Wide' }] });
  assert.equal(verdict.status, 'unknown', verdict.report);
  assert.equal(verdict.ok, false);
  assert.match(verdict.report, /U_TSRX_CHILD_COMPONENT/);
});

test('each mount is checked, and the worst verdict is the file\'s', async () => {
  const source = `${banner('width')}\nexport function Plain() @{ <p class="plain">x</p> }`;
  const verdict = await checkWithVeriss({ file: 'Two.tsrx', source, css: '', mounts: [{ component: 'Plain' }, { component: 'Banner' }] });
  assert.equal(verdict.status, 'violated', verdict.report);
});

test('isle layout checks a file\'s components and exits 1 on a violation, 0 when verified, 3 when Unknown', async () => {
  const { spawnSync } = await import('node:child_process');
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), 'isle-layout-'));
  const write = (name, source) => { const file = join(dir, name); writeFileSync(file, source); return file; };
  const run = (...args) => spawnSync(process.execPath, [cli, 'layout', ...args], { encoding: 'utf8' });

  const broken = run(write('Broken.tsrx', banner('width')));
  assert.equal(broken.status, 1, broken.stdout + broken.stderr);
  assert.match(broken.stdout, /E_LAYOUT_TRACKS/);
  const fixed = run(write('Fixed.tsrx', banner('max-width')), 'Banner');
  assert.equal(fixed.status, 0, fixed.stdout + fixed.stderr);
  assert.match(fixed.stdout, /verified/);
  const open = run(write('Open.tsrx', `export function Wide({ items }: { items: string[] }) @{
  <ul>@for (const item of items; key item) { <Row text={item} /> }</ul>
}
function Row({ text }: { text: string }) { return <li>{text}</li>; }`), 'Wide');
  assert.equal(open.status, 3, open.stdout + open.stderr);
  assert.match(open.stdout, /unknown/);
});

test('the component\'s own <style> is read from the source: a page stylesheet given beside it applies too', async () => {
  const page = '.banner { min-width: 600px; }';
  const verdict = await checkWithVeriss({ file: 'Banner.tsrx', source: banner('max-width'), css: page, mounts: [{ component: 'Banner' }] });
  assert.equal(verdict.status, 'violated', verdict.report);
  assert.doesNotMatch(verdict.report, /W_CSS_SELECTOR_UNMATCHED/);
});

test('the examples are verified, and nested is Unknown only for its child components', async () => {
  const { readFileSync } = await import('node:fs');
  const { compile } = await import('../src/compiler/index.mjs');
  const verdictOf = async path => {
    const file = new URL(`../examples/${path}`, import.meta.url);
    const source = readFileSync(file, 'utf8');
    const mounts = compile(source, path).explain.map(e => ({ component: e.name }));
    return checkWithVeriss({ file: path, source, mounts });
  };
  for (const path of ['counter/Counter.tsrx', 'list/List.tsrx', 'choice/Choice.tsrx', 'resume/Resume.tsrx']) {
    const verdict = await verdictOf(path);
    assert.equal(verdict.status, 'verified', `${path}\n${verdict.report}`);
  }
  const nested = await verdictOf('nested/Nested.tsrx');
  assert.equal(nested.status, 'unknown', nested.report);
  const reasons = new Set(nested.report.split('\n').map(line => /\b(U_[A-Z_]+)\b/.exec(line)?.[1]).filter(Boolean));
  assert.deepEqual([...reasons].filter(code => code !== 'U_TSRX_CHILD_COMPONENT' && code !== 'U_LAYOUT_INLINE'), [], nested.report);
});

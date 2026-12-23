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

test('what veriss does not check stays Unknown, never a pass: an imported child', async () => {
  const source = `import { Row } from './Row.tsrx';
export function Wide({ items }: { items: string[] }) @{
  <ul>@for (const item of items; key item) { <Row text={item} /> }</ul>
}`;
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
  // An imported child is read through its summary, which gives its width: in an auto column it is verified. A child
  // in a vertical writing mode has a geometry its summary does not give, so the file stays Unknown.
  const tag = css => `export function Tag() @{
  <div class="wrap">
    <div class="tag">new</div>
    <style>.tag { ${css} }</style>
  </div>
}`;
  const bar = write('Bar.tsrx', `import { Tag } from './Tag.tsrx';
export function Bar() @{
  <div class="bar">
    <Tag />
    <style>.bar { display: grid; grid-template-columns: auto; }</style>
  </div>
}`);
  write('Tag.tsrx', tag('width: 100px;'));
  const sized = run(bar, 'Bar');
  assert.equal(sized.status, 0, sized.stdout + sized.stderr);
  write('Tag.tsrx', tag('writing-mode: vertical-rl;'));
  const open = run(bar, 'Bar');
  assert.equal(open.status, 3, open.stdout + open.stderr);
  assert.match(open.stdout, /unknown/);
});

test('the component\'s own <style> is read from the source: a page stylesheet given beside it applies too', async () => {
  const page = '.banner { min-width: 600px; }';
  const verdict = await checkWithVeriss({ file: 'Banner.tsrx', source: banner('max-width'), css: page, mounts: [{ component: 'Banner' }] });
  assert.equal(verdict.status, 'violated', verdict.report);
  assert.doesNotMatch(verdict.report, /W_CSS_SELECTOR_UNMATCHED/);
});

test('the examples are verified, children in the same module included', async () => {
  const { readFileSync } = await import('node:fs');
  const { compile } = await import('../src/compiler/index.mjs');
  const verdictOf = async path => {
    const file = new URL(`../examples/${path}`, import.meta.url);
    const source = readFileSync(file, 'utf8');
    const mounts = compile(source, path).explain.map(e => ({ component: e.name }));
    return checkWithVeriss({ file: path, source, mounts });
  };
  for (const path of ['counter/Counter.tsrx', 'list/List.tsrx', 'choice/Choice.tsrx', 'resume/Resume.tsrx', 'nested/Nested.tsrx', 'newsletter/Newsletter.tsrx', 'feed/Feed.tsrx']) {
    const verdict = await verdictOf(path);
    assert.equal(verdict.status, 'verified', `${path}\n${verdict.report}`);
  }
});

// An imported module's components are checked through their summaries; a style mistake in that module (a rule the
// tsrx compiler removes) does not change a summary, so each component the verdict rests on is also checked on its own,
// and its CSS mistakes are reported at their line in that module. The rest of what that check finds is about the
// component as a page of its own (no main, no h1) or at widths its parent may not give it: the parent's check judges it.
test('a style mistake in an imported module is reported at its line; the rest of that component\'s own check is not', async () => {
  const { mkdtempSync, writeFileSync, readFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'isle-deps-'));
  const parts = `export function Tag({ text }: { text: string }) @{
  <p class="tag">
    <span class="text">{text}</span>
    <style>
      .tag { color: red; }
      .text { display: block; }
    </style>
  </p>
}
`;
  const page = `import { Tag } from './parts.tsrx';
export function Page() {
  return <main class="page"><Tag text="New" /></main>;
}
`;
  writeFileSync(join(dir, 'parts.tsrx'), parts);
  writeFileSync(join(dir, 'Page.tsrx'), page);
  const file = join(dir, 'Page.tsrx'), resolve = f => { try { return readFileSync(f, 'utf8'); } catch { return undefined; } };
  const verdict = await checkWithVeriss({ file, source: page, mounts: [{ component: 'Page' }], resolve });
  assert.match(verdict.report, /parts\.tsrx:5 +warning +W_CSS_SELECTOR_UNMATCHED +\.tag/, verdict.report);
  assert.match(verdict.warnings, /parts\.tsrx:5 +warning +W_CSS_SELECTOR_UNMATCHED/);
  assert.equal(verdict.status, 'verified', verdict.report);
  assert.doesNotMatch(verdict.report, /parts\.tsrx.*W_A11Y_/, verdict.report);
  // (the control: written right, nothing is reported)
  writeFileSync(join(dir, 'parts.tsrx'), parts.replace('.tag { color: red; }', '.text { font-weight: 700; }'));
  const fixed = await checkWithVeriss({ file, source: page, mounts: [{ component: 'Page' }], resolve });
  assert.equal(fixed.warnings, '', fixed.report);
  assert.equal(fixed.status, 'verified', fixed.report);
});

// (A component that overflows on its own at the narrow widths, which its parent hides it at: its own check is violated,
// the parent's verified, and the parent's verdict is not changed by the child's own.)
test('an imported component\'s own layout findings do not change the parent\'s verdict', async () => {
  const { mkdtempSync, writeFileSync, readFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'isle-deps-'));
  writeFileSync(join(dir, 'parts.tsrx'), `export function Wide({ text }: { text: string }) @{
  <div class="wide">
    <p class="text">{text}</p>
    <style>.text { width: 400px; }</style>
  </div>
}
`);
  const page = `import { Wide } from './parts.tsrx';
export function Page() @{
  <main class="page">
    <div class="slot"><Wide text="Long" /></div>
    <style>@media (max-width: 479px) { .slot { display: none; } }</style>
  </main>
}
`;
  writeFileSync(join(dir, 'Page.tsrx'), page);
  const resolve = f => { try { return readFileSync(f, 'utf8'); } catch { return undefined; } };
  const alone = await checkWithVeriss({ file: join(dir, 'parts.tsrx'), source: resolve(join(dir, 'parts.tsrx')), mounts: [{ component: 'Wide' }] });
  assert.equal(alone.status, 'violated', alone.report);
  const verdict = await checkWithVeriss({ file: join(dir, 'Page.tsrx'), source: page, mounts: [{ component: 'Page' }], resolve });
  assert.equal(verdict.status, 'verified', verdict.report);
  assert.doesNotMatch(verdict.report, /parts\.tsrx/, verdict.report);
});

// (The inbox example renders Stat from another module inside its noshift toolbar: the verdict rests on Stat's summary.
// The control widens Stat past the narrowest viewport, which the summary carries into the toolbar.)
test('the inbox example is verified with the components it imports, and a too-wide import is a violation', async () => {
  const { mkdtempSync, writeFileSync, readFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const example = name => readFileSync(new URL(`../examples/inbox/${name}`, import.meta.url), 'utf8');
  const check = async parts => {
    const dir = mkdtempSync(join(tmpdir(), 'isle-inbox-'));
    writeFileSync(join(dir, 'parts.tsrx'), parts);
    writeFileSync(join(dir, 'Inbox.tsrx'), example('Inbox.tsrx'));
    const resolve = f => { try { return readFileSync(f, 'utf8'); } catch { return undefined; } };
    return checkWithVeriss({ file: join(dir, 'Inbox.tsrx'), source: example('Inbox.tsrx'), mounts: [{ component: 'Inbox' }], resolve });
  };
  const verdict = await check(example('parts.tsrx'));
  assert.equal(verdict.status, 'verified', verdict.report);
  assert.equal(verdict.warnings, '', verdict.report);
  const wide = await check(example('parts.tsrx').replace('minmax(0, 1fr) 48px', 'minmax(0, 1fr) 480px'));
  assert.equal(wide.status, 'violated', wide.report);
});

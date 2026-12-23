import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compile } from '../src/compiler/index.mjs';

const source = readFileSync(fileURLToPath(new URL('./fixtures/Children.tsrx', import.meta.url)), 'utf8');
const load = code => import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

test('markup passed as children renders where the child writes {children}; the parent keeps its bindings', async () => {
  const out = compile(source, 'Children.tsrx');
  assert.deepEqual(out.diagnostics, []);
  const html = (await load(out.server)).Page({}, { id: 'p' });
  // The parent's binding 0 and handler 0 sit inside Frame's markup: Frame is static, so they are in Page's root.
  assert.match(html, /^<main data-isle="Page p"><section class="frame"><h2>Fixed<\/h2><div class="body"><output><!--\[0-->0<!--\]0--><\/output><button type="button" data-isle-on="click:0">Add<\/button><\/div><\/section>/);
  // A Frame whose props read count is a region of Page; its children are re-rendered with it.
  assert.match(html, /<!--\[1--><section class="frame"><h2>Few<\/h2><div class="body"><p>0 clicks<\/p><\/div><\/section><!--\]1-->/);
  // A client child takes static children; they are its markup from then on.
  assert.match(html, /<div class="toggle" data-isle="Toggle p\.1"><button type="button" aria-pressed="false" data-isle-on="click:0" data-isle-b="0">More<\/button><p>Static <b>markup<\/b><\/p><\/div>/);
  const client = await load(out.client.Page);
  const region = client.b.find(b => b[2] === 1);
  assert.deepEqual(region[4]([3], {}, {}), [0, '<section class="frame"><h2>Many</h2><div class="body"><p>3 clicks</p></div></section>']);
});

test('children given as a value, from a mount or a prop, are text, not markup', async () => {
  const out = compile(source, 'Children.tsrx');
  const { Frame } = await load(out.server);
  assert.equal(Frame({ title: 't', children: '<img src=x onerror=alert(1)>' }), '<section class="frame"><h2>t</h2><div class="body">&lt;img src=x onerror=alert(1)&gt;</div></section>');
});

const diagnose = text => compile(`import { track } from 'isle';\n${text}`, 'X.tsrx').diagnostics.map(d => d.code);
const toggle = `export function T({ children }: { children?: unknown }) @{\n let o = track(false);\n <div onClick={() => o.value = !o.value}>{children}</div>\n}\n`;

test('children of a client child are static; {children} is written once, outside a block', () => {
  assert.deepEqual(diagnose(`${toggle}export function P() @{\n let n = track(0);\n <main><T><p>{n.value}</p></T></main>\n}`), ['E_ISLE_COMPONENT_CHILDREN']);
  assert.deepEqual(diagnose(`${toggle}export function P() @{\n let n = track(0);\n <main><T><p onClick={() => n.value++}>x</p></T></main>\n}`), ['E_ISLE_COMPONENT_CHILDREN']);
  assert.deepEqual(diagnose(`export function F({ children, on }: { children?: unknown, on: boolean }) @{\n <div>@if (on) { <p>{children}</p> }</div>\n}`), ['E_ISLE_CHILDREN_PLACE']);
  assert.deepEqual(diagnose(`export function F({ children }: { children?: unknown }) @{\n <div>{children}</div>\n}\nexport function P() { return <main><F children="x" /></main>; }`), ['E_ISLE_COMPONENT_PROPS']);
});

test('veriss checks Page through the summaries of Frame and Toggle, which it reads from their modules', async () => {
  const { checkWithVeriss } = await import('../src/check.mjs');
  const dir = fileURLToPath(new URL('../examples/children/', import.meta.url));
  const resolve = file => { try { return readFileSync(`${dir}${file}`, 'utf8'); } catch { return undefined; } };
  const verdictOf = (name, component) => checkWithVeriss({ file: name, source: readFileSync(`${dir}${name}`, 'utf8'), mounts: [{ component }], resolve });
  const reasons = verdict => new Set(verdict.report.split('\n').map(line => /\b(U_[A-Z_]+)\b/.exec(line)?.[1]).filter(Boolean));
  // Frame and Toggle are judged without knowing what is passed to them: their widths are an obligation on the caller,
  // and what depends on the children's size (Frame's heights, Toggle's grid of children) stays Unknown.
  const frame = await verdictOf('Frame.tsrx', 'Frame');
  assert.equal(frame.status, 'unknown', frame.report);
  assert.match(frame.report, /OBLIGATION.*viewport - 16px/);
  assert.deepEqual([...reasons(frame)], ['U_LAYOUT_SLOT_SIZE'], frame.report);
  const toggle = await verdictOf('Toggle.tsrx', 'Toggle');
  assert.deepEqual([...reasons(toggle)], ['U_LAYOUT_SLOT_SIZE'], toggle.report);
  // Page uses their summaries and gives them what they need: the children it passes fit, and Toggle's grid column
  // does not depend on them. The verdict names the summaries it depends on.
  const page = await verdictOf('Page.tsrx', 'Page');
  assert.equal(page.status, 'verified', page.report);
  assert.ok(!reasons(page).has('U_TSRX_CHILD_COMPONENT'), page.report);
  assert.deepEqual(page.dependencies.map(d => `${d.file}#${d.component}`).sort(), ['Frame.tsrx#Frame', 'Toggle.tsrx#Toggle']);
  assert.ok(page.dependencies.every(d => /^[0-9a-f]{16,}$/.test(d.fingerprint)), JSON.stringify(page.dependencies));
  // Without a resolver the imported components stay Unknown, never verified.
  const alone = await checkWithVeriss({ file: 'Page.tsrx', source: readFileSync(`${dir}Page.tsrx`, 'utf8'), mounts: [{ component: 'Page' }] });
  assert.ok(reasons(alone).has('U_TSRX_CHILD_COMPONENT'), alone.report);
});

// ADR 0012: an async component's @try may await in its block. The page is rendered with @pending in its place; the
// browser runs the block once the loader starts, and puts what it renders (or @catch, if it throws) there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileModules } from '../src/compiler/graph.mjs';
import { compile } from '../src/compiler/index.mjs';

const SERVER = `import { action } from 'isle/server';
export const listPosts = action({}, async () => [{ id: 1, title: 'First' }, { id: 2, title: 'Second <b>' }]);
`;
const FEED = `import { listPosts } from './posts.server.ts';
export async function Feed({ heading }: { heading: string }) @{
  <section class="feed">
    <h2>{heading}</h2>
    @try {
      const result = await listPosts({});
      const posts = result.ok ? result.value : [];
      <ul>@for (const post of posts; key post.id) { <li>{post.title}</li> }</ul>
    } @pending {
      <p class="loading">Loading…</p>
    } @catch (error) {
      <p class="error">{String(error)}</p>
    }
  </section>
}`;
const compiled = async (feed = FEED) => {
  const out = await compileModules('/app/Feed.tsrx', {
    read: async file => ({ '/app/posts.server.ts': SERVER, '/app/Feed.tsrx': feed })[file] ?? Promise.reject(new Error(`no ${file}`)),
  });
  return { out, result: out.modules.get('/app/Feed.tsrx').result };
};
const load = code => import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

test('the page has @pending in the place of the block, and its root says it loads', async () => {
  const { result } = await compiled();
  assert.deepEqual(result.diagnostics, []);
  const { Feed } = await load(result.server.replace(/^import .*\.server\.ts['"];?$/m, ''));
  const html = Feed({ heading: 'Posts' }, { id: 'f0' });
  assert.match(html, /^<section class="feed" data-isle="Feed f0" data-isle-a>/);
  assert.match(html, /<!--\[0--><p class="loading">Loading…<\/p><!--\]0-->/);
  // The block never runs on the server: the action is not called there.
  assert.doesNotMatch(html, /First/);
  assert.match(html, /<script type="isle\/s" data-isle-s="f0">/);
});

test('the client module renders the block with the action through its stub, and @catch where it throws', async () => {
  const { result } = await compiled();
  const client = result.client.Feed;
  // The action's module stays on the server: the client imports the stub that posts to it.
  assert.match(client, /from "\.\/posts\.server\.ts\?isle=action&n=listPosts"/);
  assert.doesNotMatch(client, /isle\/server/);
  let answer = { ok: true, value: [{ id: 1, title: 'First' }, { id: 2, title: 'Second <b>' }] };
  globalThis.__stub = async input => { assert.deepEqual(input, {}); if (answer instanceof Error) throw answer; return answer; };
  const mod = await load(client.replace(/^import \{ listPosts \} from .*$/m, 'const listPosts = (...a) => globalThis.__stub(...a);'));
  assert.equal(mod.a.length, 1);
  const [id, render] = mod.a[0];
  assert.equal(id, 0);
  const [branch, html] = await render([], { heading: 'Posts' }, {});
  assert.equal(branch, 0);
  assert.match(html, /^<ul><!--\*--><!--=number%3A1--><li>First<\/li><!--=number%3A2--><li>Second &lt;b&gt;<\/li><!--\/\*--><\/ul>$/);
  // Thrown halfway through the markup: what the block wrote is dropped.
  answer = { ok: true, value: [{ id: 1, title: 'First' }, null] };
  const [half, written] = await render([], { heading: 'Posts' }, {});
  assert.equal(half, 1);
  assert.match(written, /^<p class="error">TypeError: /);
  answer = new Error('offline');
  const [caught, error] = await render([], { heading: 'Posts' }, {});
  assert.equal(caught, 1);
  assert.match(error, /^<p class="error">Error: offline<\/p>$/);
});

test('await is for the block of a @try with @pending, in an async component', async () => {
  const diagnose = source => compile(source, 'A.tsrx').diagnostics.map(d => d.code);
  // @pending needs an async component, and an async component a @try with @pending.
  assert.deepEqual(diagnose('export function A() @{\n <div>@try { <p/> } @pending { <p/> }</div> }'), ['E_ISLE_TRY_PENDING']);
  assert.deepEqual(diagnose('export async function A() @{\n <div><p/></div> }'), ['E_ISLE_ASYNC']);
  // await outside such a block.
  assert.deepEqual(diagnose("export async function A() @{\n const x = await fetch('/');\n <div>@try { <p/> } @pending { <p/> }</div> }"), ['E_ISLE_AWAIT']);
  assert.deepEqual(diagnose('export async function A() @{\n <div>@try { const x = await fetch(\'/\'); <p>{x.status}</p> } @catch (e) { <p/> }</div> }'), ['E_ISLE_AWAIT']);
  // It is not inside another block.
  assert.deepEqual(diagnose(`export async function A({ items }: { items: string[] }) @{
  <div>@for (const item of items; key item) { @try { <p>{item}</p> } @pending { <p/> } }</div>
}`), ['E_ISLE_TRY_PENDING_PLACE']);
});

test('a block that reads a track exports what it reads, and @pending renders in the browser too', async () => {
  const feed = `import { track } from 'isle';
import { listPosts } from './posts.server.ts';
export async function Feed() @{
  let topic = track('all');
  <section>
    <button onClick={() => topic.value = 'css'}>CSS</button>
    @try {
      const result = await listPosts({ topic: topic.value });
      <ul>@for (const post of result.value; key post.id) { <li>{post.title}</li> }</ul>
    } @pending {
      <p class="loading">Loading {topic.value}…</p>
    }
  </section>
}`;
  const { result } = await compiled(feed);
  assert.deepEqual(result.diagnostics, []);
  const { Feed } = await load(result.server.replace(/^import .*\.server\.ts['"];?$/m, ''));
  assert.match(Feed({}, { id: 'f0' }), /<!--\[0--><p class="loading">Loading all…<\/p><!--\]0-->/);
  globalThis.__stub = async input => ({ ok: true, value: [{ id: 1, title: `On ${input.topic}` }] });
  const mod = await load(result.client.Feed.replace(/^import \{ listPosts \} from .*$/m, 'const listPosts = (...a) => globalThis.__stub(...a);'));
  const [id, render, pending, deps] = mod.a[0];
  assert.equal(id, 0);
  // It reads the track topic (state 0): the browser renders it again when a handler changes that.
  assert.deepEqual(deps, [0]);
  assert.deepEqual(mod.w[0], [0]);
  assert.equal(pending(['css'], {}, {}), '<p class="loading">Loading css…</p>');
  assert.deepEqual(await render(['css'], {}, {}), [0, '<ul><!--*--><!--=number%3A1--><li>On css</li><!--/*--></ul>']);
});

test('data-isle-reload="keep" on the element holding the @try keeps the result while the block runs again', async () => {
  const feed = `import { track } from 'isle';
import { listPosts } from './posts.server.ts';
export async function Feed() @{
  let topic = track('all');
  <section>
    <button onClick={() => topic.value = 'css'}>CSS</button>
    <div class="slot" data-isle-reload="keep">
      @try {
        const result = await listPosts({ topic: topic.value });
        <p>{result.value.length}</p>
      } @pending {
        <p class="loading">Loading…</p>
      }
    </div>
  </section>
}`;
  const { result } = await compiled(feed);
  assert.deepEqual(result.diagnostics, []);
  const { Feed } = await load(result.server.replace(/^import .*\.server\.ts['"];?$/m, ''));
  // The attribute is the compiler's: the page has @pending in the slot, and no attribute.
  assert.match(Feed({}, { id: 'f0' }), /<div class="slot"><!--\[0--><p class="loading">Loading…<\/p><!--\]0--><\/div>/);
  const mod = await load(result.client.Feed.replace(/^import \{ listPosts \} from .*$/m, 'const listPosts = async () => ({ ok: true, value: [] });'));
  assert.equal(mod.a[0][4], 1);
  const diagnose = source => compile(source, 'A.tsrx').diagnostics.map(d => d.code);
  // Only keep, on the element that holds the @try with @pending.
  assert.deepEqual(diagnose(`export async function A() @{\n <div data-isle-reload="soon">@try { const x = await fetch('/'); <p>{x.status}</p> } @pending { <p/> }</div> }`), ['E_ISLE_RELOAD']);
  assert.deepEqual(diagnose(`export async function A() @{\n <div data-isle-reload="keep"><section>@try { const x = await fetch('/'); <p>{x.status}</p> } @pending { <p/> }</section></div> }`), ['E_ISLE_RELOAD']);
});

test('data-isle-load="visible" on the element holding the @try starts the block when that element is seen', async () => {
  const feed = `import { listPosts } from './posts.server.ts';
export async function Feed() @{
  <section>
    <div class="slot" data-isle-load="visible" data-isle-reload="keep">
      @try {
        const result = await listPosts({});
        <p>{result.value.length}</p>
      } @pending {
        <p class="loading">Loading…</p>
      }
    </div>
  </section>
}`;
  const { result } = await compiled(feed);
  assert.deepEqual(result.diagnostics, []);
  const { Feed } = await load(result.server.replace(/^import .*\.server\.ts['"];?$/m, ''));
  assert.match(Feed({}, { id: 'f0' }), /<div class="slot"><!--\[0-->/);
  const mod = await load(result.client.Feed.replace(/^import \{ listPosts \} from .*$/m, 'const listPosts = async () => ({ ok: true, value: [] });'));
  assert.deepEqual(mod.a[0].slice(4), [1, 1]);
  const diagnose = source => compile(source, 'A.tsrx').diagnostics.map(d => d.code);
  assert.deepEqual(diagnose(`export async function A() @{\n <div data-isle-load="idle">@try { const x = await fetch('/'); <p>{x.status}</p> } @pending { <p/> }</div> }`), ['E_ISLE_LOAD']);
  assert.deepEqual(diagnose(`export async function A() @{\n <div data-isle-load="visible"><section>@try { const x = await fetch('/'); <p>{x.status}</p> } @pending { <p/> }</section></div> }`), ['E_ISLE_LOAD']);
});

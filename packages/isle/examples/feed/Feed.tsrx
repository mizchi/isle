import { track } from 'isle';
import { listPosts } from './feed.server.ts';

// The posts are read when the page loads: the page has "Loading posts…" in their place until they arrive. Choosing a
// topic reads them again.
export async function Feed() @{
  let topic = track('all');

  <section class="feed">
    <h2>Latest posts</h2>
    <div class="topics">
      <button type="button" aria-pressed={topic.value === 'all' ? 'true' : 'false'} onClick={() => topic.value = 'all'}>All</button>
      <button type="button" aria-pressed={topic.value === 'css' ? 'true' : 'false'} onClick={() => topic.value = 'css'}>CSS</button>
      <button type="button" aria-pressed={topic.value === 'js' ? 'true' : 'false'} onClick={() => topic.value = 'js'}>JavaScript</button>
    </div>
    <div class="slot">
      @try {
        const result = await listPosts({ topic: topic.value });
        @if (result.ok) {
          <ul class="posts">@for (const post of result.value; key post.id) { <li>{post.title}</li> }</ul>
        } @else {
          <p class="note">Could not load the posts.</p>
        }
      } @pending {
        <p class="note">Loading posts…</p>
      } @catch (error) {
        <p class="note">Could not read the posts.</p>
      }
    </div>
    <p class="more" data-veriss="noshift: more">New posts every week. <a href="/archive">See the archive</a></p>
    <style>
      h2 { font-size: 18px; }
      .topics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin: 8px 0; }
      .posts { margin: 0; padding-left: 20px; }
      .note { margin: 0; color: #444; }
      .slot { block-size: 96px; overflow: auto; }
      .more { margin: 8px 0 0; }
    </style>
  </section>
}

// The same posts, kept on the page while another topic is read: the list is aria-busy meanwhile.
export async function Archive() @{
  let topic = track('all');

  <section class="archive">
    <h2>Archive</h2>
    <div class="topics">
      <button type="button" aria-pressed={topic.value === 'all' ? 'true' : 'false'} onClick={() => topic.value = 'all'}>All</button>
      <button type="button" aria-pressed={topic.value === 'css' ? 'true' : 'false'} onClick={() => topic.value = 'css'}>CSS</button>
      <button type="button" aria-pressed={topic.value === 'js' ? 'true' : 'false'} onClick={() => topic.value = 'js'}>JavaScript</button>
    </div>
    <div class="slot" data-isle-reload="keep">
      @try {
        const result = await listPosts({ topic: topic.value });
        @if (result.ok) {
          <ul class="posts">@for (const post of result.value; key post.id) { <li>{post.title}</li> }</ul>
        } @else {
          <p class="note">Could not load the posts.</p>
        }
      } @pending {
        <p class="note">Loading posts…</p>
      }
    </div>
    <p class="more" data-veriss="noshift: archive">Older posts are kept here.</p>
    <style>
      h2 { font-size: 18px; }
      .topics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin: 8px 0; }
      .posts { margin: 0; padding-left: 20px; }
      .note { margin: 0; color: #444; }
      .slot { block-size: 96px; overflow: auto; }
      .more { margin: 8px 0 0; }
    </style>
  </section>
}

// Read once its list is seen: the page below the fold costs nothing until then.
export async function Later() @{
  let topic = track('all');

  <section class="later">
    <h2>Further down</h2>
    <div class="topics">
      <button type="button" aria-pressed={topic.value === 'all' ? 'true' : 'false'} onClick={() => topic.value = 'all'}>All</button>
      <button type="button" aria-pressed={topic.value === 'css' ? 'true' : 'false'} onClick={() => topic.value = 'css'}>CSS</button>
    </div>
    <div class="spacer"></div>
    <div class="slot" data-isle-load="visible">
      @try {
        const result = await listPosts({ topic: topic.value });
        @if (result.ok) {
          <ul class="posts">@for (const post of result.value; key post.id) { <li>{post.title}</li> }</ul>
        } @else {
          <p class="note">Could not load the posts.</p>
        }
      } @pending {
        <p class="note">Loading posts…</p>
      }
    </div>
    <style>
      h2 { font-size: 18px; }
      .topics { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin: 8px 0; }
      .spacer { block-size: 1200px; }
      .posts { margin: 0; padding-left: 20px; }
      .note { margin: 0; color: #444; }
      .slot { block-size: 96px; overflow: auto; }
    </style>
  </section>
}

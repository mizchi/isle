import { listPosts } from './feed.server.ts';

// The posts are read when the page loads: the page has "Loading posts…" in their place until they arrive.
export async function Feed() @{
  <section class="feed">
    <h2>Latest posts</h2>
    <div class="slot">
      @try {
        const result = await listPosts({});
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
      .posts { margin: 0; padding-left: 20px; }
      .note { margin: 0; color: #444; }
      .slot { block-size: 96px; overflow: auto; }
      .more { margin: 8px 0 0; }
    </style>
  </section>
}

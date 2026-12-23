import { action } from 'isle/server';

const posts = [
  { id: 1, topic: 'css', title: 'Layout contracts, checked statically' },
  { id: 2, topic: 'js', title: 'Resuming on the first event' },
  { id: 3, topic: 'js', title: 'Server actions with a schema' },
];

// Read when the page loads, in the browser: the page itself is rendered at build time.
export const listPosts = action({ topic: { type: 'string', pattern: 'all|css|js' } }, async ({ topic }) =>
  posts.filter(post => topic === 'all' || post.topic === topic));

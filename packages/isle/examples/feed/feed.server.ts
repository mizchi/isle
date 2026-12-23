import { action } from 'isle/server';

const posts = [
  { id: 1, title: 'Layout contracts, checked statically' },
  { id: 2, title: 'Resuming on the first event' },
  { id: 3, title: 'Server actions with a schema' },
];

// Read when the page loads, in the browser: the page itself is rendered at build time.
export const listPosts = action({}, async () => posts);

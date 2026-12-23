// Runs on the server only: the browser gets a stub that posts to it. (The e2e test checks no script carries this
// module's text, `subscribers`.)
import { action, invalid } from 'isle/server';

const subscribers: string[] = [];

export const subscribe = action({
  email: { type: 'string', minLength: 3, maxLength: 120, format: 'email' },
  weekly: { type: 'boolean' },
  topics: { type: 'string', multiple: true, pattern: 'css|js' },
}, async ({ email, weekly, topics }) => {
  if (subscribers.includes(email)) return invalid([{ field: 'email', code: 'taken', message: 'is already subscribed' }]);
  subscribers.push(email);
  return { email, weekly, topics, count: subscribers.length };
});

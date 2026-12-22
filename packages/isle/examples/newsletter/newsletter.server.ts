// Runs on the server only: the browser gets a stub that posts to it. (The e2e test checks no script carries this
// module's text: SERVER-ONLY-NEWSLETTER.)
import { action } from 'isle/server';

const subscribers: string[] = [];

export const subscribe = action({
  email: { type: 'string', minLength: 3, maxLength: 120, format: 'email' },
  weekly: { type: 'boolean' },
}, async ({ email, weekly }) => {
  subscribers.push(email);
  return { email, weekly, count: subscribers.length, note: 'SERVER-ONLY-NEWSLETTER'.length };
});

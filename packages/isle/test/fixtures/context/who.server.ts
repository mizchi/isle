import { action, deny } from 'isle/server';

export const whoami = action({ note: { type: 'string' } }, async ({ note }, { user }) => (user ? `${user}: ${note}` : deny('unauthenticated')));

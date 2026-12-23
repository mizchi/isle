import { whoami } from './who.server.ts';

export function Who() {
  return <main><form action={whoami}><input name="note" aria-label="Note" /><button type="submit">Send</button></form></main>;
}

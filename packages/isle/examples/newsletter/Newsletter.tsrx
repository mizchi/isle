import { track } from 'isle';
import { subscribe } from './newsletter.server.ts';

export function Newsletter() @{
  let message = track('');
  let pending = track(false);
  const send = async (event: SubmitEvent) => {
    pending.value = true;
    message.value = 'Sending…';
    const result = await subscribe(event.target as HTMLFormElement);
    pending.value = false;
    message.value = result.ok ? `Subscribed ${result.value.email} (#${result.value.count})${result.value.topics.length ? ` on ${result.value.topics.join(', ')}` : ''}`
      : 'issues' in result ? `Check: ${result.issues.map(i => `${i.field} ${i.code}`).join(', ')}` : `Not sent: ${result.error}`;
  };

  <section class="signup">
    <form class="newsletter" action={subscribe} onSubmit={send}>
      <label for="email">Email</label>
      <input id="email" name="email" type="email" />
      <label class="weekly"><input name="weekly" type="checkbox" /><span>Weekly digest</span></label>
      <label class="weekly"><input name="topics" type="checkbox" value="css" /><span>CSS</span></label>
      <label class="weekly"><input name="topics" type="checkbox" value="js" /><span>JavaScript</span></label>
      <button type="submit" disabled={pending.value}>Subscribe</button>
      <output aria-live="polite">{message.value}</output>
    </form>
    <style>
      .newsletter { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
      input, button { display: block; box-sizing: border-box; min-height: 44px; margin: 0; }
      button { padding: 8px 16px; border: 1px solid #333; border-radius: 4px; }
      #email { appearance: none; width: 100%; height: 44px; padding: 8px; border: 1px solid #555; border-radius: 4px; }
      .weekly { display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 8px; align-items: center; min-height: 44px; }
      .weekly input { appearance: none; width: 24px; height: 24px; min-width: 24px; min-height: 24px; padding: 0; border: 2px solid #333; border-radius: 4px; }
      .weekly input:checked { background: #333; }
    </style>
  </section>
}

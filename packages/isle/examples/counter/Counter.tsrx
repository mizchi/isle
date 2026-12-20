import { track } from 'isle';
import { describe } from './describe.ts';

export function Counter({ initial }: { initial: number }) @{
  const label = describe(initial);
  let count = track(initial);
  const doubled = track(() => count.value * 2);
  const reset = () => { count.value = initial; };

  <section class="counter" data-veriss="host: fill 320px 960px">
    <h2>{label}</h2>
    <output aria-live="polite" data-veriss="noshift: total; max-length: 9; chars: '0123456789 /'">{count.value} / {doubled.value}</output>
    <div class="actions">
      <button type="button" onClick={() => count.value++}>Increment</button>
      <button type="button" onClick={reset} disabled={count.value === initial}>Reset</button>
    </div>
    <style>
      h2 { margin: 0 0 8px; font-size: 18px; }
      output { display: block; font: 600 32px/40px ui-monospace, monospace; }
      .actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; margin-top: 12px; }
      button { min-height: 44px; padding: 0 16px; font: inherit; }
    </style>
  </section>
}

import { track } from 'isle';

export function Counter({ initial }: { initial: number }) @{
  let count = track(initial);
  const doubled = track(() => count.value * 2);
  const reset = () => { count.value = initial; };

  <section class="counter" data-veriss="host: fill 320px 960px">
    <output data-veriss="noshift: total; max-length: 9">{count.value} / {doubled.value}</output>
    <button type="button" onClick={() => count.value++}>Increment</button>
    <button type="button" onClick={reset}>Reset</button>
  </section>
}

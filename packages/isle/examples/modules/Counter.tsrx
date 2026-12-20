import { track } from 'isle';
import { describe } from './describe.ts';

export function Counter({ initial }: { initial: number }) @{
  let count = track(initial);
  const label = describe(initial);

  <div class="counter">
    <div class="row">
      <p>{label}</p>
      <output>{count.value}</output>
      <button type="button" onClick={() => count.value++}>Add</button>
    </div>
    <style>
      .row { display: grid; gap: 8px; }
      output { font-weight: bold; }
    </style>
  </div>
}

import { track } from 'isle';

export function Value({ value }: { value: number }) {
  return <output class="value">{value}</output>;
}

export function Counter({ initial }: { initial: number }) @{
  let count = track(initial);
  <button type="button" onClick={() => count.value++}>{count.value}</button>
}

// A static parent with client children: each child resumes on its own.
export function Page({ seed }: { seed: number }) {
  return <main><Counter initial={seed} /><Counter initial={seed + 10} /><Value value={seed} /></main>;
}

// A client parent with a static child that follows the parent's track.
export function Parent({ initial }: { initial: number }) @{
  let count = track(initial);
  <div><button type="button" onClick={() => count.value++}>Add</button><Value value={count.value} /></div>
}

// A client parent with a client child: both use marker 0, and each updates only its own.
export function Host() @{
  let clicks = track(0);
  <section class="host"><Counter initial={100} /><button type="button" onClick={() => clicks.value++}>{clicks.value}</button></section>
}

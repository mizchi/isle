import { track } from 'isle';

export function Value({ value }: { value: number }) {
  return <output class="value">{value}</output>;
}

export function Counter({ initial }: { initial: number }) @{
  let count = track(initial);
  <div class="counter">
    <button type="button" onClick={() => count.value++}>{count.value}</button>
    <style>
      button { display: block; width: 100%; min-height: 44px; }
    </style>
  </div>
}

// A static parent with client children: each child resumes on its own.
export function Page({ seed }: { seed: number }) @{
  <main>
    <div class="row">
      <Counter initial={seed} />
      <Counter initial={seed + 10} />
      <Value value={seed} />
    </div>
    <style>
      .row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
    </style>
  </main>
}

// A client parent with a static child that follows the parent's track.
export function Parent({ initial }: { initial: number }) @{
  let count = track(initial);
  <div>
    <div class="row">
      <button type="button" onClick={() => count.value++}>Add</button>
      <Value value={count.value} />
    </div>
    <style>
      .row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    </style>
  </div>
}

// A client parent with a client child: both use marker 0, and each updates only its own.
export function Host() @{
  let clicks = track(0);
  <section class="host">
    <div class="row">
      <Counter initial={100} />
      <button type="button" class="clicks" onClick={() => clicks.value++}>{clicks.value}</button>
    </div>
    <style>
      .row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    </style>
  </section>
}

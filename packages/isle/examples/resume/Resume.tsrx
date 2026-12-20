import { track } from 'isle';

// The initial value differs between the server (42) and a browser (0). A framework that reruns the setup in the
// browser starts from 0; isle reads the server's value from the snapshot.
export function Resume() @{
  let count = track(typeof window === 'undefined' ? 42 : 0);

  <section class="resume">
    <div class="row">
      <output>{count.value}</output>
      <button type="button" onClick={() => count.value++}>Add</button>
    </div>
    <style>
      .row { display: grid; grid-template-columns: minmax(0, 1fr) 96px; gap: 8px; align-items: center; }
    </style>
  </section>
}

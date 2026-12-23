import { track } from 'isle';
import { note } from './note.ts';

// A client component that takes static markup: once rendered inside it, the markup is its own.
export function Toggle({ label, children }: { label: string, children?: unknown }) @{
  let open = track(false);
  const hint = note(label);

  <div class="toggle">
    <div class="controls">
      <button type="button" aria-pressed={open.value ? 'true' : 'false'} onClick={() => open.value = !open.value}>{label}</button>
      <p class="state">{open.value ? 'Open' : 'Closed'}</p>
      <p class="hint">{hint}</p>
      {children}
    </div>
    <style>.controls { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }</style>
  </div>
}

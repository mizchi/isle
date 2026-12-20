import { track } from 'isle';
import { Frame } from './Frame.tsrx';
import { Toggle } from './Toggle.tsrx';

export function Page() @{
  let count = track(0);

  <main class="page">
    <Frame title="Counter in a frame">
      <div class="row">
        <output>{count.value}</output>
        <button type="button" onClick={() => count.value++}>Add</button>
      </div>
      <style>.row { display: grid; gap: 8px; }</style>
    </Frame>
    <Frame title={count.value > 2 ? 'Many clicks' : 'Few clicks'}>
      <p class="clicks">{count.value} clicks</p>
    </Frame>
    <Toggle label="Details">
      <p class="static">Markup from Page, static inside Toggle.</p>
    </Toggle>
  </main>
}

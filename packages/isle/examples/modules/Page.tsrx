import { track } from 'isle';
import { Badge, Card } from './Card.tsrx';
import { Counter } from './Counter.tsrx';

export function Page() {
  return <main class="page">
    <Card title="Static card" />
    <Counter initial={5} />
    <Counter initial={15} />
    <Panel />
  </main>;
}

export function Panel() @{
  let level = track(1);

  <section class="panel">
    <div class="controls">
      <button type="button" onClick={() => level.value++}>Raise</button>
      <Badge level={level.value} />
    </div>
    <style>.controls { display: grid; gap: 8px; }</style>
  </section>
}

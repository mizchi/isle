import { track } from 'isle';

type Item = { id: string; title: string };

export function List({ initial }: { initial: Item[] }) @{
  let items = track(initial);
  let open = track(false);
  let next = track(initial.length + 1);
  const add = () => {
    items.value = [...items.value, { id: `n${next.value}`, title: `Item ${next.value}` }];
    next.value++;
  };
  const remove = (id: string) => {
    items.value = items.value.filter(item => item.id !== id);
  };

  <section>
    <header>
      <button type="button" onClick={() => open.value = !open.value}>{open.value ? 'Hide hint' : 'Show hint'}</button>
      <button type="button" onClick={add}>Add</button>
    </header>
    @if (open.value) {
      <p class="hint">Remove a row with its button.</p>
    }
    <ul>
      @for (const item of items.value; index i; key item.id) {
        <li class="row">{i + 1}. {item.title} <button type="button" onClick={() => remove(item.id)}>Remove</button></li>
      } @empty {
        <li class="row">No items</li>
      }
    </ul>
    <style>
      .row { display: flex; gap: 8px; }
    </style>
  </section>
}

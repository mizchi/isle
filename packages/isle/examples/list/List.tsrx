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
  const reverse = () => {
    items.value.reverse();
  };
  const remove = (id: string) => {
    items.value = items.value.filter(item => item.id !== id);
  };

  <section>
    <header>
      <button type="button" onClick={() => open.value = !open.value}>{open.value ? 'Hide hint' : 'Show hint'}</button>
      <button type="button" onClick={add}>Add</button>
      <button type="button" onClick={reverse}>Reverse</button>
    </header>
    @if (open.value) {
      <div class="help">
        <p class="hint">Remove a row with its button ({items.value.length} left).</p>
        <input class="note" aria-label="Note" />
        <ul class="notes" role="list">
          @for (const item of items.value; key item.id) {
            <li><input class="note" aria-label={`Note on ${item.title}`} /></li>
          }
        </ul>
        @if (items.value.length > 2) {
          <input class="note" aria-label="Many items" />
        } @else {
          <input class="note" aria-label="Few items" />
        }
      </div>
    }
    <ul role="list">
      @for (const item of items.value; index i; key item.id) {
        <li class="row"><span>{i + 1}. {item.title}</span> <button type="button" onClick={() => remove(item.id)}>Remove</button></li>
      } @empty {
        <li class="row"><span>No items</span></li>
      }
    </ul>
    <style>
      header { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
      ul { display: grid; gap: 4px; padding: 0; list-style: none; }
      .note { appearance: none; display: block; box-sizing: border-box; width: 100%; height: 32px; min-height: 32px; margin: 0; padding: 4px 8px; border: 1px solid #555; border-radius: 4px; }
      .notes { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; margin: 0; padding: 0; list-style: none; }
      .row { display: grid; grid-template-columns: minmax(0, 1fr) 96px; gap: 8px; align-items: center; }
    </style>
  </section>
}

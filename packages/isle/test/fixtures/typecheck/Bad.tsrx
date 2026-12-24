import { track } from 'isle';

export function Bad({ start }: { start: number }) @{
  let count = track(start);
  const label: string = count.value;
  const bump = () => { count.value = 'one'; };

  <section>
    <button type="button" onClick={bump}>{label}</button>
    <p>{missing}</p>
    @for (const item of [1, 2]; index i; key item) {
      <span>{i.toFixed(0)} {item.toUpperCase()}</span>
    }
  </section>
}

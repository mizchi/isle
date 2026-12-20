import { track } from 'isle';

export function Frame({ title, children }: { title: string, children?: unknown }) {
  return <section class="frame"><h2>{title}</h2><div class="body">{children}</div></section>;
}

export function Toggle({ label, children }: { label: string, children?: unknown }) @{
  let open = track(false);
  <div class="toggle"><button type="button" aria-pressed={open.value ? 'true' : 'false'} onClick={() => open.value = !open.value}>{label}</button>{children}</div>
}

export function Page() @{
  let count = track(0);
  <main>
    <Frame title="Fixed"><output>{count.value}</output><button type="button" onClick={() => count.value++}>Add</button></Frame>
    <Frame title={count.value > 2 ? 'Many' : 'Few'}><p>{count.value} clicks</p></Frame>
    <Toggle label="More"><p>Static <b>markup</b></p></Toggle>
  </main>
}

// Static parts another module renders: Stat inside Inbox's region (re-rendered in the browser), Empty on the server.
export function Stat({ label, value }: { label: string, value: number }) @{
  <div class="stat">
    <p class="row">
      <span class="label">{label}</span>
      <strong class="value">{value}</strong>
    </p>
    <style>
      .row { display: grid; grid-template-columns: minmax(0, 1fr) 48px; gap: 8px; align-items: center; }
      .value { text-align: end; }
    </style>
  </div>
}

export function Empty() {
  return <p class="empty">Nothing to read.</p>;
}

// Static components another module renders: Card on the server only, Badge also in the browser, inside Panel's region.
export function Card({ title }: { title: string }) @{
  <article class="card">
    <h2>{title}</h2>
    <p>Rendered on the server.</p>
    <style>h2 { font-size: 20px; }</style>
  </article>
}

export function Badge({ level }: { level: number }) {
  return <p class="badge">Level {level}</p>;
}

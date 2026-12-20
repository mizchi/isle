// A static frame around markup its parent passes: the markup, and the bindings in it, stay the parent's.
export function Frame({ title, children }: { title: string, children?: unknown }) @{
  <section class="frame">
    <h2>{title}</h2>
    <div class="body">{children}</div>
    <style>
      h2 { font-size: 18px; }
      .body { padding: 8px; }
    </style>
  </section>
}

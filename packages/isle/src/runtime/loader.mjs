// The browser side of isle. Nothing of a component runs until its first event: then the loader fetches the
// component's client module and the handler's module together, reads the snapshot the server wrote, runs the
// handler, and recomputes only the bindings that read a track the handler touched. The setup never runs here.
// An async component (data-isle-a) is the exception: its client module is fetched when the loader starts, and each of
// its @try blocks with @pending is rendered in the place of @pending; when a handler changes a track a block reads,
// @pending shows again while the block runs again. A region with data-isle-load="visible" first runs when its element
// is seen.

/** @typedef {[() => Promise<any>, (() => Promise<any>)[]]} ComponentChunks */

const roots = new WeakMap();
// What a submitted form held at its submit, by form, while its handler runs: isle/remote sends it (the handler runs
// later, once its module arrives).
const FORM = Symbol.for('isle.form');
const forms = (globalThis[Symbol.for('isle.forms')] ??= new WeakMap());

/**
 * @param {Record<string, ComponentChunks>} components
 * @param {string[]} events
 */
export function start(components, events) {
  const listener = event => dispatch(event, components);
  for (const type of events) document.addEventListener(type, listener);
  // Events the inline capture (CAPTURE below) queued before this module arrived. Its listener comes off in this
  // same task, after ours went on, so no event is both queued and handled.
  const early = globalThis.$isle;
  if (early) {
    early.off();
    delete globalThis.$isle;
    for (const event of early.q) dispatch(event, components);
  }
  for (const root of document.querySelectorAll('[data-isle-a]')) load(root, components);
}

async function load(root, components) {
  try {
    const state = stateOf(root);
    const mod = await components[state.name][0]();
    for (const region of mod.a) {
      if (!region[5]) { rerender(root, state, region, false); continue; }
      // (data-isle-load="visible": the first run waits until the element holding the region is seen.)
      const observer = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        observer.disconnect();
        rerender(root, state, region, false);
      });
      observer.observe(mark(root, state, region[0]).parentElement);
    }
  } catch (error) { reportError(error); }
}

// (Not on the root's queue: an event does not wait for the data.) Each run reads the state as it was when it began;
// a run that a later one has replaced puts nothing in the page. Running again, the region shows @pending, or, kept
// (data-isle-reload="keep"), keeps what it shows and its element is aria-busy until the last run ends.
async function rerender(root, state, [id, render, pending, , keep], waiting) {
  const run = (state.runs.get(id) ?? 0) + 1;
  state.runs.set(id, run);
  const { p, k } = state, s = structuredClone(state.s);
  const busy = waiting && keep ? mark(root, state, id).parentElement : null;
  if (busy) busy.setAttribute('aria-busy', 'true');
  else if (waiting) { const start = mark(root, state, id); replace(start, closing(start, `]${id}`), parse(pending(s, p, k))); }
  try {
    const [, html] = await render(s, p, k);
    if (state.runs.get(id) !== run) return;
    const start = mark(root, state, id);
    replace(start, closing(start, `]${id}`), parse(html));
  } catch (error) { reportError(error); } finally {
    if (busy && state.runs.get(id) === run) busy.removeAttribute('aria-busy');
  }
}

function stateOf(root) {
  let state = roots.get(root);
  if (!state) {
    const [name, id] = root.getAttribute('data-isle').split(' ');
    const [s, p, k] = JSON.parse(document.querySelector(`script[data-isle-s="${CSS.escape(id)}"]`).textContent);
    state = { name, s, p, k, queue: Promise.resolve(), marks: new Map(), runs: new Map() };
    roots.set(root, state);
  }
  return state;
}

/**
 * The inline script the page runs first: it queues the events isle handles until the loader takes over. A module
 * script runs after the document is parsed, so without it a click on server HTML before then would be lost.
 * @param {string[]} events
 */
export const CAPTURE = events => `(()=>{const q=[],t=${JSON.stringify(events)},f=e=>{q.push(e);if(e.type==='submit'&&e.target.closest?.('[data-isle-on]')){e.preventDefault();e[Symbol.for('isle.form')]=new FormData(e.target,e.submitter)}};for(const x of t)document.addEventListener(x,f,true);globalThis.$isle={q,off:()=>{for(const x of t)document.removeEventListener(x,f,true)}}})()`;

function dispatch(event, components) {
  let el = event.target instanceof Element ? event.target : event.target?.parentElement;
  for (; el; el = el.parentElement) {
    const entries = el.getAttribute('data-isle-on')?.split(' ');
    const at = entries?.findIndex(entry => entry.startsWith(event.type + ':')) ?? -1;
    if (at < 0) continue;
    // The handler runs after its module arrives, too late to cancel the default; a form is not submitted twice.
    if (event.type === 'submit') event.preventDefault();
    const captures = el.hasAttribute('data-isle-c') ? JSON.parse(el.getAttribute('data-isle-c'))[at] : [];
    const submitted = event.type === 'submit' && event.target instanceof HTMLFormElement
      ? [event.target, event[FORM] ??= new FormData(event.target, event.submitter)] : null;
    run(el.closest('[data-isle]'), +entries[at].slice(event.type.length + 1), captures, event, components, submitted);
  }
}

function run(root, handler, captures, event, components, submitted) {
  const state = stateOf(root);
  const [client, handlers] = components[state.name];
  // Events on one root run in order, each after the previous one's update.
  state.queue = state.queue.then(async () => {
    const [mod, h] = await Promise.all([client(), handlers[handler]()]);
    const touched = new Set(mod.w[handler]);
    let old = structuredClone(state.s), scheduled = false;
    const flush = () => {
      scheduled = false;
      const before = old;
      old = structuredClone(state.s);
      update(root, state, mod, touched, before);
    };
    // (Not one update at the end: an async handler's writes before an await are shown while it waits.)
    const s = new Proxy(state.s, {
      set(target, key, value) {
        target[key] = value;
        if (!scheduled) { scheduled = true; queueMicrotask(() => scheduled && flush()); }
        return true;
      },
    });
    if (submitted) forms.set(...submitted);
    try { await h.default(s, state.p, state.k, captures, event); } finally {
      if (submitted && forms.get(submitted[0]) === submitted[1]) forms.delete(submitted[0]);
      flush();
    }
  }).catch(reportError);
}

function update(root, state, mod, touched, old) {
  const { s, p, k } = state;
  for (const [deps, kind, id, attr, fn] of mod.b) {
    if (!deps.some(d => touched.has(d))) continue;
    if (kind === 'a') { setAttribute(element(root, id), attr, fn(s, p, k)); continue; }
    const start = mark(root, state, id), end = closing(start, `]${id}`);
    if (kind === 't') {
      const text = fn(s, p, k);
      if (text !== fn(old, p, k)) replace(start, end, [document.createTextNode(text)]);
    } else if (kind === 'i') {
      const [branch, html] = fn(s, p, k), [was, before] = fn(old, p, k);
      if (html !== before) place(start.parentNode, start.nextSibling, end, branch === was ? patch(between(start, end), html) : parse(html));
    } else {
      rows(start, end, id, fn(old, p, k), fn(s, p, k));
    }
  }
  for (const region of mod.a ?? []) {
    const deps = region[3];
    // A region that has not started yet (data-isle-load) reads the state when it starts.
    if (state.runs.has(region[0]) && deps.some(d => touched.has(d)) && deps.some(d => JSON.stringify(s[d]) !== JSON.stringify(old[d]))) rerender(root, state, region, true);
  }
}

/** Keeps the DOM of each row whose key stays, patched to its new HTML, builds the others, and puts all in the new order. */
function rows(start, end, id, before, after) {
  const dom = [];
  for (const node of between(start, end)) {
    if (node.nodeType === 8 && node.data === `(${id}`) dom.push([]);
    dom.at(-1)?.push(node);
  }
  if (dom.length !== before.length) return replace(start, end, parse(after.map(r => r[1]).join('')));
  const kept = new Map(before.map(([key, html], i) => [key, { html, nodes: dom[i] }]));
  const next = after.flatMap(([key, html]) => {
    const row = kept.get(key);
    if (!row) return parse(html);
    kept.delete(key);
    return row.html === html ? row.nodes : patch(row.nodes, html);
  });
  place(start.parentNode, start.nextSibling, end, next);
}

const between = (start, end) => {
  const nodes = [];
  for (let node = start.nextSibling; node !== end; node = node.nextSibling) nodes.push(node);
  return nodes;
};

// Puts the nodes from `at` up to `end` in this order, removing the rest; a node already in its place is not moved
// (moving a focused element blurs it).
function place(parent, at, end, nodes) {
  const keep = new Set(nodes);
  for (let node = at; node !== end;) { const next = node.nextSibling; if (!keep.has(node)) { if (node === at) at = next; node.remove(); } node = next; }
  for (const node of nodes) {
    if (node === at) at = at.nextSibling;
    else parent.insertBefore(node, at);
  }
}

// The same region (one branch, one row) with new HTML keeps its elements: their attributes and text change, so an
// input keeps its focus and what was typed unless its value changes. A block inside it is matched by its marks: the
// branch it took is kept or built anew, a @for's rows are matched by key.
function patch(olds, html) {
  return morph(olds, parse(html));
}

function morph(olds, news) {
  const before = items(olds);
  return items(news).flatMap((n, i) => match(before[i], n));
}

function match(o, n) {
  if (Array.isArray(n)) {
    if (!Array.isArray(o) || o[0].data !== n[0].data) return flat(n);
    if (n[0].data !== '*') return [o[0], ...morph(o[1], n[1]), o[2]];
    const kept = new Map(rowsOf(o[1]).map(row => [row[0].data, row]));
    return [o[0], ...rowsOf(n[1]).flatMap(row => {
      const old = kept.get(row[0].data);
      if (!old) return row.flatMap(flat);
      kept.delete(row[0].data);
      return [old[0], ...morph(old.slice(1).flatMap(flat), row.slice(1).flatMap(flat))];
    }), o[2]];
  }
  if (!o || Array.isArray(o) || o.nodeName !== n.nodeName || (o.nodeType === 1 && o.getAttribute('data-isle') !== n.getAttribute('data-isle'))) return [n];
  if (o.nodeType !== 1) { if (o.data !== n.data) o.data = n.data; return [o]; }
  // (A client child's subtree is its own.)
  if (o.hasAttribute('data-isle')) return [o];
  for (const { name } of [...o.attributes]) if (!n.hasAttribute(name)) setAttribute(o, name, null);
  for (const { name, value } of n.attributes) if (o.getAttribute(name) !== value) setAttribute(o, name, value);
  place(o, o.firstChild, null, morph([...o.childNodes], [...n.childNodes]));
  return [o];
}

// 1 where a mark opens a block (a branch `?N`, a @for `*`), -1 where one closes.
const depth = n => (n?.nodeType !== 8 ? 0 : n.data[0] === '?' || n.data === '*' ? 1 : n.data === '/?' || n.data === '/*' ? -1 : 0);
// Sibling nodes as items: a node, or a block [open, its nodes, close].
function items(nodes) {
  const out = [];
  for (let i = 0; i < nodes.length; i++) {
    if (depth(nodes[i]) !== 1) { out.push(nodes[i]); continue; }
    let level = 1, j = i;
    while (level && j < nodes.length - 1) level += depth(nodes[++j]);
    out.push([nodes[i], nodes.slice(i + 1, j), nodes[j]]);
    i = j;
  }
  return out;
}
const flat = item => (Array.isArray(item) ? [item[0], ...item[1], item[2]] : [item]);
// A @for's rows: each its `=key` mark and its items.
function rowsOf(nodes) {
  const out = [];
  for (const item of items(nodes)) {
    if (!Array.isArray(item) && item.nodeType === 8 && item.data[0] === '=') out.push([item]);
    else out.at(-1)?.push(item);
  }
  return out;
}

function mark(root, state, id) {
  let node = state.marks.get(id);
  if (node?.isConnected) return node;
  // A nested root (a client child) has markers of its own; its subtree is not this root's.
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_COMMENT | NodeFilter.SHOW_ELEMENT, node =>
    node.nodeType === 8 ? NodeFilter.FILTER_ACCEPT : node !== root && node.hasAttribute('data-isle') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP);
  while ((node = walker.nextNode())) if (node.data === `[${id}`) break;
  state.marks.set(id, node);
  return node;
}

function closing(start, data) {
  let node = start.nextSibling;
  while (!(node.nodeType === 8 && node.data === data)) node = node.nextSibling;
  return node;
}

function replace(start, end, nodes) {
  while (start.nextSibling !== end) start.nextSibling.remove();
  end.before(...nodes);
}

function parse(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  return [...template.content.childNodes];
}

function element(root, id) {
  const selector = `[data-isle-b~="${id}"]`;
  return root.matches(selector) ? root : [...root.querySelectorAll(selector)].find(el => el.parentElement.closest('[data-isle]') === root);
}

const PROPERTIES = new Set(['value', 'checked', 'selected', 'disabled']);
function setAttribute(el, name, value) {
  if (value == null || value === false) el.removeAttribute(name);
  else el.setAttribute(name, value === true ? '' : String(value));
  if (PROPERTIES.has(name)) el[name] = name === 'value' ? (value == null || value === false ? '' : String(value)) : value != null && value !== false;
}

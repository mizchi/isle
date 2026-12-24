// Generates, for each component, the code that renders it on the server and the code a browser loads on its first
// event. The template is emitted once as statements that append to `h`; the same emission serves the server render
// and the client's re-render of a region, so both produce the same HTML for the same state.
//
// Markers in the HTML: `<!--[N-->…<!--]N-->` around a dynamic text or region, `<!--(N-->…<!--)N-->` around a row of
// a dynamic `@for`, `data-isle-b="N …"` on an element with dynamic attributes, `data-isle-on="type:handler …"` on an
// element with handlers and `data-isle-c` for the loop values its handlers capture.

import { getStyleElementStylesheet, prepareStylesheetForRender, renderStylesheets } from '@tsrx/core';
import { compileExpr, patternNames } from './expr.mjs';
import { diagnostic } from './diagnostics.mjs';

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const escapeHtml = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const str = v => JSON.stringify(v);

/** Helpers every generated module carries; each is a few bytes, and inlining them keeps the modules import-free. */
export const HELPERS = [
  `const $esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);`,
  `const $str=v=>v==null||typeof v==='boolean'?'':String(v);`,
  `const $txt=v=>$esc($str(v));`,
  `const $attr=(n,v)=>v==null||v===false?'':v===true?' '+n+'=""':' '+n+'="'+$esc(v)+'"';`,
  `const $cls=(v,x)=>{const c=v==null||typeof v==='boolean'?'':String(v);return c?c+' '+x:x};`,
  `const $key=(seen,key)=>{if(seen.has(key))throw new Error('isle: duplicate key '+String(key));seen.add(key);return key};`,
  // A key as a comment can hold it (no `>`), and as two keys equal only when they are.
  `const $mk=(seen,key)=>encodeURIComponent(typeof $key(seen,key)+':'+String(key));`,
  // Children are HTML the parent's code rendered; the mark is a registered symbol, so it holds across modules and no
  // JSON or string a page receives can carry it. Anything else given as children is text.
  `const $html=s=>({[Symbol.for('isle.html')]:s});`,
  `const $kids=v=>v!=null&&typeof v==='object'&&Symbol.for('isle.html') in v?v[Symbol.for('isle.html')]:$txt(v);`,
].join('\n');
/** Only the server module serializes a snapshot; `<` is escaped so the JSON cannot close its script element. */
export const SERVER_HELPERS = `let $n=0;const $json=v=>JSON.stringify(v).replace(/</g,'\\u003c').replace(/\\u2028/g,'\\\\u2028').replace(/\\u2029/g,'\\\\u2029');`;

/** JSX text as React and TSRX read it: lines trimmed, line breaks between words become one space. */
export function jsxText(value) {
  const lines = value.split(/\r\n|\n|\r/);
  let last = 0;
  lines.forEach((line, i) => { if (/[^ \t]/.test(line)) last = i; });
  let out = '';
  lines.forEach((line, i) => {
    let text = line.replace(/\t/g, ' ');
    if (i !== 0) text = text.replace(/^[ ]+/, '');
    if (i !== lines.length - 1) text = text.replace(/[ ]+$/, '');
    if (text) out += i !== last ? text + ' ' : text;
  });
  return out;
}

/**
 * @typedef {{ id: number, kind: 'text' | 'attr' | 'if' | 'for', attr: string | null, deps: number[], fn: string }} BindingCode
 * @typedef {{ id: number, name: string | null, event: string | null, code: string, captures: string[], deps: Set<number>,
 *   derived: Set<string>, props: Set<string>, wholeProps: boolean, consts: Set<string>, imports: Set<string>, calls: Set<number> }} HandlerCode
 */

/**
 * @param {import('./component.mjs').Component} component
 * @param {string} source
 * @param {{ contracts: 'strip' | 'keep' }} options
 */
/**
 * @typedef {{ components: Map<string, import('./component.mjs').Component>, resumable: (name: string) => boolean,
 *   pure: (name: string) => boolean }} World what the generator knows of the module's other components
 */
const FIELDS = new Set(['input', 'select', 'textarea']);
const literalOf = (node, name) => {
  const v = node.openingElement.attributes.find(a => a.type === 'JSXAttribute' && a.name.type === 'JSXIdentifier' && a.name.name === name)?.value;
  return v?.type === 'Literal' || v?.type === 'StringLiteral' ? String(v.value) : undefined;
};
const tagOf = node => (node.openingElement.name.type === 'JSXIdentifier' ? node.openingElement.name.name : '');

// The text of a label: static text only, the fields in it left out.
function labelText(node) {
  let out = '';
  for (const c of node.children) {
    if (c.type === 'JSXText') out += jsxText(c.value);
    else if (c.type === 'JSXElement' && /^[a-z]/.test(tagOf(c))) {
      if (FIELDS.has(tagOf(c))) continue;
      const text = labelText(c);
      if (text === null) return null;
      out += text;
    } else return null;
  }
  return out;
}

/**
 * The label each named field of a form has: its aria-label, the label around it, or the label naming its id, from
 * static text only. A field with none (or aria-labelledby, or a name two of its fields share with different labels)
 * is left out: the page a refused post gets names it by its name.
 */
export function formLabels(form) {
  const fields = [], byId = new Map();
  const walk = (node, label) => {
    for (const c of node.children ?? []) {
      if (c.type === 'JSXFragment') { walk(c, label); continue; }
      if (c.type !== 'JSXElement') continue;
      const tag = tagOf(c);
      if (tag === 'label' && literalOf(c, 'for') !== undefined) byId.set(literalOf(c, 'for'), byId.has(literalOf(c, 'for')) ? null : c);
      if (FIELDS.has(tag)) fields.push({ node: c, label });
      walk(c, tag === 'label' ? c : label);
    }
  };
  walk(form, null);
  const found = new Map();
  for (const { node, label } of fields) {
    const name = literalOf(node, 'name');
    if (name === undefined) continue;
    const id = literalOf(node, 'id'), named = id === undefined ? undefined : byId.get(id);
    const from = literalOf(node, 'aria-labelledby') !== undefined || node.openingElement.attributes.some(a => a.type === 'JSXAttribute' && a.name.name === 'aria-labelledby') ? null
      : literalOf(node, 'aria-label') ?? (label ? labelText(label) : named ? labelText(named) : null);
    const text = from?.replace(/\s+/g, ' ').trim() || null;
    found.set(name, found.has(name) && found.get(name) !== text ? null : text);
  }
  return Object.fromEntries([...found].filter(([, text]) => text));
}

/** The labels every form posting to one action gives alike: a field another form labels otherwise, or lacks, is left out. */
export function commonLabels(list) {
  if (!list.length) return {};
  return Object.fromEntries(Object.entries(list[0]).filter(([name, text]) => list.every(labels => labels[name] === text)));
}

export function generateComponent(component, source, options, diagnostics, world) {
  const fail = (node, code, message) => diagnostics.push(diagnostic(source, node, code, message));
  const { env } = component;
  const resumableHere = world.resumable(component.name);
  const pure = { mode: /** @type {const} */ ('pure'), loop: n => `$l_${n}` };

  // Derived values: their code and the states they read, through other derived values.
  const derived = new Map();
  for (const value of component.setup) if (value.kind === 'derived') derived.set(value.name, compileExpr(value.expr, source, env, pure, diagnostics));
  const derivedDeps = new Map();
  const resolveDerived = (name, path = []) => {
    if (derivedDeps.has(name)) return derivedDeps.get(name);
    if (path.includes(name)) {
      fail(component.setup.find(v => v.name === name).expr, 'E_ISLE_DERIVED_CYCLE', `Derived values read each other in a cycle: ${[...path, name].join(' -> ')}.`);
      return new Set();
    }
    const out = new Set(derived.get(name).reads);
    for (const d of derived.get(name).derived) for (const i of resolveDerived(d, [...path, name])) out.add(i);
    derivedDeps.set(name, out);
    return out;
  };
  const depsOf = compiled => {
    const out = new Set(compiled.reads);
    for (const d of compiled.derived) for (const i of resolveDerived(d)) out.add(i);
    return out;
  };

  // Handlers get ids in the order the template uses them; a named handler only another handler calls comes after.
  /** @type {HandlerCode[]} */
  const handlers = [];
  const pending = [];
  let nextHandler = 0;
  const handlerId = binding => {
    if (binding.id < 0) {
      binding.id = nextHandler++;
      pending.push(binding);
    }
    return binding.id;
  };
  const compileHandler = (id, fn, name, event, loopEnv) => {
    const captures = [];
    const compiled = compileExpr(fn, source, loopEnv, {
      mode: 'handler',
      loop: n => { if (!captures.includes(n)) captures.push(n); return `$C[${captures.indexOf(n)}]`; },
      handler: b => `((...a)=>$h${handlerId(b)}($S,$P,$K,[],...a))`,
    }, diagnostics);
    const code = fn.type === 'FunctionDeclaration' ? `(${compiled.code.replace(/^function\s+[\w$]+/, 'function')})` : `(${compiled.code})`;
    handlers[id] = {
      id, name, event, code, captures, deps: new Set(compiled.reads), derived: compiled.derived, props: compiled.props,
      wholeProps: compiled.wholeProps, consts: compiled.consts, imports: compiled.imports, calls: compiled.handlers,
    };
  };
  const flushPending = () => {
    while (pending.length) {
      const binding = pending.shift();
      const named = component.named.find(n => n.binding === binding);
      compileHandler(binding.id, named.fn, named.name, handlers[binding.id]?.event ?? null, env);
    }
  };

  /** @type {BindingCode[]} */
  const bindings = [];
  let markers = 0;
  const styles = [];
  const clientRefs = { derived: new Set(), props: new Set(), wholeProps: false, consts: new Set(), imports: new Set(), components: new Set() };
  const allImports = new Set();
  const uses = [];
  const useInClient = compiled => {
    for (const d of compiled.derived) clientRefs.derived.add(d);
    for (const p of compiled.props) clientRefs.props.add(p);
    for (const c of compiled.consts) clientRefs.consts.add(c);
    for (const i of compiled.imports) clientRefs.imports.add(i);
    if (compiled.wholeProps) clientRefs.wholeProps = true;
  };

  /**
   * Emits statements appending the nodes' HTML to `h`.
   * @param {any[]} nodes
   * @param {{ top: boolean, loops: Map<string, any>, hashes: string[] }} ctx
   * @returns {{ code: string, deps: Set<number>, compiled: any[] }}
   */
  const emitNodes = (nodes, ctx) => {
    let code = '';
    const deps = new Set();
    const compiled = [];
    const styleNodes = nodes.filter(n => n.type === 'JSXStyleElement');
    let hashes = ctx.hashes;
    if (styleNodes.length) {
      hashes = [...hashes, styleNodes[0].metadata.styleScopeHash];
      for (const node of styleNodes) {
        const sheet = getStyleElementStylesheet(node);
        if (sheet) styles.push(renderStylesheets([prepareStylesheetForRender(sheet, 'scope')]));
      }
    }
    for (const node of nodes) {
      if (node.type === 'JSXStyleElement') continue;
      const out = emitNode(node, { ...ctx, hashes });
      code += out.code;
      for (const d of out.deps) deps.add(d);
      compiled.push(...out.compiled);
    }
    return { code, deps, compiled };
  };

  const pureIn = (node, loops) => {
    const compiled = compileExpr(node, source, loops.size ? new Map([...env, ...loops]) : env, pure, diagnostics);
    for (const i of compiled.imports) allImports.add(i);
    return { compiled, deps: depsOf(compiled) };
  };

  const emitNode = (node, ctx) => {
    switch (node.type) {
      case 'JSXText': {
        const text = jsxText(node.value);
        return { code: text ? `$h+=${str(escapeHtml(text))};` : '', deps: new Set(), compiled: [] };
      }
      case 'JSXExpressionContainer': {
        if (node.expression.type === 'JSXEmptyExpression') return { code: '', deps: new Set(), compiled: [] };
        if (isChildren(node.expression, ctx.loops)) {
          // The parent's markers and handlers may be in the children: rendered twice or re-rendered here, they would
          // no longer match the parent's table.
          if (!ctx.top) fail(node, 'E_ISLE_CHILDREN_PLACE', 'Write `{children}` once, outside @if, @for, @switch and @try.');
          const { compiled } = pureIn(node.expression, ctx.loops);
          return { code: `$h+=$kids(${compiled.code});`, deps: new Set(), compiled: [] };
        }
        const { compiled, deps } = pureIn(node.expression, ctx.loops);
        if (ctx.top && deps.size) {
          const id = markers++;
          bindings.push({ id, kind: 'text', attr: null, deps: [...deps], fn: `($S,$P,$K)=>$str(${compiled.code})` });
          useInClient(compiled);
          return { code: `$h+='<!--[${id}-->'+$txt(${compiled.code})+'<!--]${id}-->';`, deps, compiled: [compiled] };
        }
        return { code: `$h+=$txt(${compiled.code});`, deps, compiled: [compiled] };
      }
      case 'JSXFragment': return emitNodes(node.children, ctx);
      case 'JSXElement': return emitElement(node, ctx);
      case 'JSXTryExpression': if (node.pending) return emitAsync(node, ctx);
      // falls through
      case 'JSXIfExpression': case 'JSXForExpression': case 'JSXSwitchExpression': return emitRegion(node, ctx);
      case 'VariableDeclaration':
        if (hasAwait(node)) awaits = true, fail(node, 'E_ISLE_AWAIT', '`await` is written in the block of a @try with @pending, in an async component.');
        else fail(node, 'E_ISLE_TRY_STATEMENT', 'A declaration in the template is for the block of a @try with @pending.');
        return { code: '', deps: new Set(), compiled: [] };
      default:
        fail(node, 'E_ISLE_TEMPLATE', `\`${node.type}\` is not supported in an isle template yet.`);
        return { code: '', deps: new Set(), compiled: [] };
    }
  };

  const isChildren = (expression, loops) => {
    if (expression.type === 'Identifier') {
      const binding = loops.has(expression.name) ? null : env.get(expression.name);
      return binding?.kind === 'prop' && binding.key === 'children';
    }
    return expression.type === 'MemberExpression' && !expression.computed && expression.object.type === 'Identifier'
      && expression.property.type === 'Identifier' && expression.property.name === 'children'
      && !loops.has(expression.object.name) && env.get(expression.object.name)?.kind === 'props';
  };

  // A control-flow block is a region: when it reads no state its HTML is written inline; when it does, it is a
  // function both modules share, and the browser re-renders it as a whole (a `@for` row by row, by key). A block
  // inside another is written inline with marks the browser matches by (ADR 0013): `<!--?N-->…<!--/?-->` around
  // the branch it took, `<!--*-->…<!--/*-->` around a `@for` and `<!--=key-->` before each of its rows.
  const emitRegion = (node, ctx) => {
    const inner = { ...ctx, top: false, calls: new Set(), boundary: [] };
    const nested = !ctx.top;
    let body, kind;
    if (node.type === 'JSXIfExpression') {
      kind = 'if';
      body = emitIf(node, inner, nested);
    } else if (node.type === 'JSXSwitchExpression') {
      kind = 'if';
      body = emitSwitch(node, inner, nested);
    } else if (node.type === 'JSXTryExpression') {
      kind = 'if';
      body = emitTry(node, inner, nested);
    } else {
      kind = 'for';
      body = emitFor(node, inner, nested);
    }
    for (const name of inner.calls) ctx.calls.add(name);
    if (!(ctx.top && body.deps.size)) {
      ctx.boundary.push(...inner.boundary);
      return { code: body.inline, deps: body.deps, compiled: body.compiled };
    }
    // The browser re-renders this region, so what it renders must be renderable there: no client child (whose state
    // would be lost) and no static child with a setup (which runs on the server only).
    if (inner.boundary.length) fail(inner.boundary[0], 'E_ISLE_COMPONENT_REGION', 'A client component inside a block that changes in the browser is not supported yet; place it outside.');
    for (const name of inner.calls) needInClient(name, node);
    const id = markers++;
    const fn = `function $r${id}($S,$P,$K){${body.fn(id)}}`;
    bindings.push({ id, kind, attr: null, deps: [...body.deps], fn });
    for (const c of body.compiled) useInClient(c);
    const join = kind === 'if' ? `$r${id}($S,$P,$K)[1]` : `$r${id}($S,$P,$K).map(r=>r[1]).join('')`;
    return { code: `$h+='<!--[${id}-->'+${join}+'<!--]${id}-->';`, deps: body.deps, compiled: body.compiled };
  };

  const branchMark = i => `$h+='<!--?${i}-->';`;
  const BRANCH_END = "$h+='<!--/?-->';";
  // The branches of an if-chain, marked when nested; a chain without a last else marks that it took none.
  const markedChain = (chain, parts) => chain((code, i) => branchMark(i) + code) + (parts.at(-1)?.test !== null ? `else{${branchMark('')}}` : '');

  const emitIf = (node, ctx, nested) => {
    const branches = [];
    for (let at = node; at; ) {
      if (at.type === 'BlockStatement') { branches.push({ test: null, body: at }); break; }
      branches.push({ test: at.test, body: at.consequent });
      at = at.alternate;
    }
    const deps = new Set();
    const compiled = [];
    const parts = branches.map(branch => {
      const test = branch.test && pureIn(branch.test, ctx.loops);
      if (test) { for (const d of test.deps) deps.add(d); compiled.push(test.compiled); }
      const out = emitNodes(branch.body.body, ctx);
      for (const d of out.deps) deps.add(d);
      compiled.push(...out.compiled);
      return { test: test?.compiled.code ?? null, code: out.code };
    });
    const chain = wrap => parts.map((part, i) => `${i ? 'else ' : ''}${part.test === null ? '' : `if(${part.test})`}{${wrap(part.code, i)}}`).join('');
    return {
      deps, compiled,
      inline: nested ? markedChain(chain, parts) + BRANCH_END : chain(code => code),
      fn: () => `let $h='',$b=-1;${chain((code, i) => `$b=${i};${code}`)}return [$b,$h];`,
    };
  };

  // A switch has no fall-through in TSRX, so it is an if-chain on one evaluation of its value, @default last.
  let switches = 0;
  const emitSwitch = (node, ctx, nested) => {
    const value = pureIn(node.discriminant, ctx.loops);
    const name = `$sw${switches++}`;
    const cases = [...node.cases.filter(c => c.test), ...node.cases.filter(c => !c.test)];
    const deps = new Set(value.deps);
    const compiled = [value.compiled];
    const parts = cases.map(c => {
      const test = c.test && pureIn(c.test, ctx.loops);
      if (test) { for (const d of test.deps) deps.add(d); compiled.push(test.compiled); }
      const out = emitNodes(c.consequent.flatMap(s => (s.type === 'BlockStatement' ? s.body : [s])), ctx);
      for (const d of out.deps) deps.add(d);
      compiled.push(...out.compiled);
      return { test: test ? `${name}===(${test.compiled.code})` : null, code: out.code };
    });
    const chain = wrap => `const ${name}=(${value.compiled.code});` + parts.map((part, i) => `${i ? 'else ' : ''}${part.test === null ? '' : `if(${part.test})`}{${wrap(part.code, i)}}`).join('');
    return {
      deps, compiled,
      inline: nested ? `{${markedChain(chain, parts)}}${BRANCH_END}` : `{${chain(code => code)}}`,
      fn: () => `let $h='',$b=-1;${chain((code, i) => `$b=${i};${code}`)}return [$b,$h];`,
    };
  };

  // @try renders its block; when the block throws while rendering, the HTML it wrote so far is dropped and @catch
  // renders with the error. Rendering on the server and in the browser follows the same code.
  const emitTry = (node, ctx, nested) => {
    const none = { deps: new Set(), compiled: [], inline: '', fn: () => "return [-1,''];" };
    if (node.pending) return fail(node.pending, 'E_ISLE_TRY_PENDING', '`@pending` waits for async rendering, which isle does not do yet.'), none;
    if (node.finalizer) return fail(node.finalizer, 'E_ISLE_TRY_FINALLY', '`@finally` is not supported yet.'), none;
    const handler = node.handler;
    if (handler?.resetParam) return fail(handler.resetParam, 'E_ISLE_TRY_RESET', 'A reset re-renders on demand, which isle does not do yet; change a track instead.'), none;
    const block = emitNodes(node.block.body, ctx);
    const loops = new Map(ctx.loops);
    if (handler?.param) for (const name of patternNames(handler.param)) loops.set(name, { kind: 'loop', name });
    const caught = handler ? emitNodes(handler.body.body, { ...ctx, loops }) : { code: '', deps: new Set(), compiled: [] };
    const param = handler?.param ? renamePattern(handler.param, source) : '$e';
    const deps = new Set([...block.deps, ...caught.deps]);
    const run = (mark0, mark1) => `{const $t=$h;try{${mark0}${block.code}}catch(${param}){$h=$t;${mark1}${caught.code}}}`;
    return {
      deps, compiled: [...block.compiled, ...caught.compiled],
      inline: nested ? run(branchMark(0), branchMark(1)) + BRANCH_END : run('', ''),
      fn: () => `let $h='',$b=0;${run('', '$b=1;')}return [$b,$h];`,
    };
  };

  // A @try with @pending (ADR 0012): the page has @pending in its place; the browser runs the block when the loader
  // starts, and puts what it renders there, or @catch where it throws. The block's declarations may await. When a
  // handler changes a track it reads, the browser shows @pending again and runs the block again.
  const asyncRegions = [];
  const labelled = [];
  // The region attributes (data-isle-reload="keep", data-isle-load="visible"), and whether the element holding one
  // holds a @try with @pending.
  const REGION_ATTRIBUTES = {
    'data-isle-reload': { value: 'keep', code: 'E_ISLE_RELOAD', what: 'the result stays while the block runs again' },
    'data-isle-load': { value: 'visible', code: 'E_ISLE_LOAD', what: 'the block starts when its element is seen' },
  };
  const regionAttributes = new Map();
  let awaits = false;
  const emitAsync = (node, ctx) => {
    const none = { code: '', deps: new Set(), compiled: [] };
    awaits = true;
    if (!component.async) return fail(node.pending, 'E_ISLE_TRY_PENDING', `\`@pending\` shows while the block awaits: make \`${component.name}\` an async component.`), none;
    if (!ctx.top) return fail(node, 'E_ISLE_TRY_PENDING_PLACE', 'A @try with @pending loads with the page: place it outside @if, @for, @switch and @try.'), none;
    if (node.finalizer) return fail(node.finalizer, 'E_ISLE_TRY_FINALLY', '`@finally` is not supported yet.'), none;
    const handler = node.handler;
    if (handler?.resetParam) return fail(handler.resetParam, 'E_ISLE_TRY_RESET', 'A reset re-renders on demand, which isle does not do yet.'), none;
    const inner = { ...ctx, top: false, calls: new Set(), boundary: [] };
    const loops = new Map(ctx.loops), declarations = [], deps = new Set(), compiled = [];
    const markup = [];
    for (const statement of node.block.body) {
      if (statement.type !== 'VariableDeclaration') { markup.push(statement); continue; }
      if (statement.kind !== 'const') { fail(statement, 'E_ISLE_TRY_STATEMENT', 'Declare the values of the block with `const`.'); continue; }
      for (const d of statement.declarations) {
        const init = compileExpr(d.init, source, new Map([...env, ...loops]), { ...pure, await: true, actions: true }, diagnostics);
        for (const x of depsOf(init)) deps.add(x);
        compiled.push(init);
        declarations.push(`const ${renamePattern(d.id, source)}=(${init.code});`);
        for (const name of patternNames(d.id)) loops.set(name, { kind: 'loop', name });
      }
    }
    const block = emitNodes(markup, { ...inner, loops });
    const waiting = emitNodes(node.pending.body, inner);
    const caughtLoops = new Map(ctx.loops);
    if (handler?.param) for (const name of patternNames(handler.param)) caughtLoops.set(name, { kind: 'loop', name });
    const caught = handler ? emitNodes(handler.body.body, { ...inner, loops: caughtLoops }) : null;
    for (const out of [block, waiting, caught]) if (out) for (const d of out.deps) deps.add(d);
    if (inner.boundary.length) return fail(inner.boundary[0], 'E_ISLE_COMPONENT_REGION', 'A client component inside a @try with @pending is not supported yet; place it outside.'), none;
    for (const name of inner.calls) { ctx.calls.add(name); needInClient(name, node); }
    const id = markers++;
    const body = declarations.join('') + block.code;
    const param = handler?.param ? renamePattern(handler.param, source) : '$e';
    const own = ctx.regionAttributes ?? {};
    for (const attr of Object.values(own)) regionAttributes.set(attr, true);
    const keep = Boolean(own['data-isle-reload']), visible = Boolean(own['data-isle-load']);
    asyncRegions.push({ id, keep, visible, deps: [...deps], fn: `async function $a${id}($S,$P,$K){let $h='',$b=0;${caught ? `try{${body}}catch(${param}){$h='';$b=1;${caught.code}}` : body}return [$b,$h];}\nfunction $p${id}($S,$P,$K){let $h='';${waiting.code}return $h;}` });
    for (const c of [...compiled, ...block.compiled, ...waiting.compiled, ...(caught?.compiled ?? [])]) useInClient(c);
    return { code: `$h+='<!--[${id}-->';${waiting.code}$h+='<!--]${id}-->';`, deps: new Set(), compiled: waiting.compiled };
  };

  const emitFor = (node, ctx, nested) => {
    const declaration = node.left;
    const pattern = declaration.declarations[0].id;
    const names = patternNames(pattern);
    if (node.index) names.add(node.index.name);
    const loops = new Map(ctx.loops);
    for (const name of names) loops.set(name, { kind: 'loop', name });
    const right = pureIn(node.right, ctx.loops);
    const key = node.key ? pureIn(node.key, loops) : null;
    if (!key) fail(node, 'E_ISLE_FOR_KEY', 'A `@for` that changes in the browser needs `key …`; give every `@for` a key.');
    const body = emitNodes(node.body.body, { ...ctx, loops });
    const empty = node.empty ? emitNodes(node.empty.body, ctx) : null;
    const deps = new Set([...right.deps, ...(key?.deps ?? []), ...body.deps, ...(empty?.deps ?? [])]);
    const compiled = [right.compiled, ...(key ? [key.compiled] : []), ...body.compiled, ...(empty?.compiled ?? [])];
    const head = `for(const ${renamePattern(pattern, source)} of (${right.compiled.code}))`;
    const index = node.index ? `$l_${node.index.name}` : '$i';
    const inline = nested
      ? `{let ${index}=0;const $seen=new Set();$h+='<!--*-->';${head}{$h+='<!--='+$mk($seen,${key ? key.compiled.code : index})+'-->';${body.code}${index}++;}${empty ? `if(${index}===0){$h+='<!--=-->';${empty.code}}` : ''}$h+='<!--/*-->';}`
      : `{let ${index}=0;${head}{${body.code}${index}++;}${empty ? `if(${index}===0){${empty.code}}` : ''}}`;
    const fn = id => `const $rows=[],$seen=new Set();let ${index}=0;${head}{let $h='';${body.code}$rows.push([$key($seen,${key ? key.compiled.code : index}),'<!--(${id}-->'+$h+'<!--)${id}-->']);${index}++;}`
      + `${empty ? `if(!$rows.length){let $h='';${empty.code}$rows.push([null,'<!--(${id}-->'+$h+'<!--)${id}-->']);}` : ''}return $rows;`;
    return { deps, compiled, inline, fn };
  };

  const emitElement = (node, ctx) => {
    const opening = node.openingElement;
    if (opening.name.type !== 'JSXIdentifier') {
      fail(opening, 'E_ISLE_COMPONENT_CALL', 'A tag is an HTML element or a component of this module, named by an identifier.');
      return { code: '', deps: new Set(), compiled: [] };
    }
    if (/^[A-Z]/.test(opening.name.name)) return emitComponent(node, ctx);
    const tag = opening.name.name;
    const isRoot = node === component.root;
    let code = `$h+=${str('<' + tag)};`;
    const deps = new Set();
    const compiled = [];
    const dynamic = [];
    const events = [];
    let hasClass = false;
    const hash = ctx.hashes.join(' ');
    let form = null;
    const projected = ctx.form ? fieldAttributes(node, tag, ctx.form) : [];
    const own = {};
    for (const attr of opening.attributes) {
      if (attr.type !== 'JSXAttribute' || attr.name.type !== 'JSXIdentifier') {
        fail(attr, 'E_ISLE_ATTRIBUTE', 'Spread and namespaced attributes are not supported.');
        continue;
      }
      const name = attr.name.name;
      if (/^on[A-Z]/.test(name)) { events.push(attr); continue; }
      if (name === 'key' || name === 'ref' || name === 'className') {
        fail(attr, 'E_ISLE_ATTRIBUTE', name === 'className' ? 'Write `class`.' : `\`${name}\` is not supported yet.`);
        continue;
      }
      if (name === 'data-veriss' && options.contracts !== 'keep') continue;
      if (Object.hasOwn(REGION_ATTRIBUTES, name)) {
        const rule = REGION_ATTRIBUTES[name];
        if (attr.value?.type !== 'Literal' && attr.value?.type !== 'StringLiteral' || attr.value.value !== rule.value) fail(attr, rule.code, `\`${name}\` takes "${rule.value}": ${rule.what}.`);
        else regionAttributes.set(attr, false), own[name] = attr;
        continue;
      }
      // A form's action names a server action: the form posts to it, with JavaScript or without (the server answers
      // a post without it by a redirect back).
      const actionBinding = name === 'action' && tag === 'form' && attr.value?.type === 'JSXExpressionContainer' && attr.value.expression.type === 'Identifier'
        && !ctx.loops.has(attr.value.expression.name) ? env.get(attr.value.expression.name) : null;
      if (actionBinding?.kind === 'action') {
        const method = opening.attributes.find(a => a.type === 'JSXAttribute' && a.name.name === 'method');
        if (method) fail(method, 'E_ISLE_ACTION_FORM', 'A form whose action is a server action posts to it; leave its `method` out.');
        code += `$h+=${str(` method="post" action="${escapeHtml(options.actionUrl(actionBinding))}"`)};`;
        const schema = options.actionSchema?.(actionBinding);
        if (schema === null) fail(attr, 'E_ISLE_ACTION_SCHEMA', `The schema of \`${actionBinding.imported}\` is not read: write it in ${actionBinding.from} as \`export const ${actionBinding.imported} = action({ … }, run)\`, its fields object literals (or consts of them) of literal values.`);
        if (schema) form = { schema, action: actionBinding.imported };
        labelled.push({ from: actionBinding.from, name: actionBinding.imported, labels: formLabels(node) });
        continue;
      }
      const isClass = name === 'class' && hash;
      if (name === 'class') hasClass = true;
      const value = attr.value;
      if (value === null || value.type === 'Literal' || value.type === 'StringLiteral') {
        const text = value === null ? '' : String(value.value);
        code += `$h+=${str(` ${name}="${escapeHtml(isClass ? (text ? `${text} ${hash}` : hash) : text)}"`)};`;
        continue;
      }
      if (value.type !== 'JSXExpressionContainer' || value.expression.type === 'JSXEmptyExpression') {
        fail(attr, 'E_ISLE_ATTRIBUTE', `The value of \`${name}\` is a string or an expression.`);
        continue;
      }
      const { compiled: expr, deps: d } = pureIn(value.expression, ctx.loops);
      compiled.push(expr);
      for (const x of d) deps.add(x);
      const valueCode = isClass ? `$cls(${expr.code},${str(hash)})` : `(${expr.code})`;
      if (ctx.top && d.size) {
        const id = markers++;
        dynamic.push(id);
        bindings.push({ id, kind: 'attr', attr: name, deps: [...d], fn: `($S,$P,$K)=>${valueCode}` });
        useInClient(expr);
      }
      code += `$h+=$attr(${str(name)},${valueCode});`;
    }
    if (hash && !hasClass) code += `$h+=${str(` class="${hash}"`)};`;
    for (const [name, value] of projected) code += `$h+=${str(value === true ? ` ${name}` : ` ${name}="${escapeHtml(String(value))}"`)};`;
    if (events.length) {
      const entries = [], captureCode = [];
      for (const attr of events) {
        const handler = eventHandler(attr, ctx);
        if (!handler) continue;
        entries.push(`${handler.event}:${handler.id}`);
        captureCode.push(`[${handler.captures.map(n => `$l_${n}`).join(',')}]`);
      }
      code += `$h+=${str(` data-isle-on="${entries.join(' ')}"`)};`;
      if (captureCode.some(c => c !== '[]')) code += `$h+=' data-isle-c="'+$esc(JSON.stringify([${captureCode.join(',')}]))+'"';`;
    }
    if (dynamic.length) code += `$h+=${str(` data-isle-b="${dynamic.join(' ')}"`)};`;
    if (isRoot && resumableHere) code += `$h+=' data-isle="${component.name} '+$esc($id)+'"';`;
    if (isRoot && component.async) code += `$h+=' data-isle-a';`;
    code += `$h+='>';`;
    const children = emitNodes(node.children, { ...ctx, ...(form ? { form } : {}), regionAttributes: own });
    if (VOID.has(tag)) {
      if (node.children.some(c => c.type !== 'JSXText' || jsxText(c.value))) fail(node, 'E_ISLE_VOID', `\`<${tag}>\` has no children.`);
    } else {
      code += children.code + `$h+=${str(`</${tag}>`)};`;
    }
    for (const d of children.deps) deps.add(d);
    compiled.push(...children.compiled);
    return { code, deps, compiled };
  };

  // (An attribute the field gives is a diagnostic when written by hand: a constraint has one source.)
  const fieldAttributes = (node, tag, form) => {
    if (!['input', 'textarea', 'select'].includes(tag)) return [];
    const attrs = new Map(node.openingElement.attributes.filter(a => a.type === 'JSXAttribute' && a.name.type === 'JSXIdentifier').map(a => [a.name.name, a]));
    const literal = name => { const v = attrs.get(name)?.value; return v === null ? '' : v?.type === 'Literal' || v?.type === 'StringLiteral' ? String(v.value) : undefined; };
    const name = literal('name');
    if (name === undefined) return [];
    const rule = Object.hasOwn(form.schema, name) ? form.schema[name] : undefined;
    if (!rule) {
      fail(attrs.get('name'), 'E_ISLE_ACTION_FIELD', `The action \`${form.action}\` has no field \`${name}\`: the server refuses a post with it.`);
      return [];
    }
    const type = tag === 'input' ? literal('type') : undefined, out = [];
    const want = rule.multiple ? undefined : rule.type === 'boolean' ? 'checkbox' : rule.type === 'number' ? 'number' : rule.format === 'email' ? 'email' : undefined;
    if (tag === 'input' && want) {
      if (type === undefined) out.push(['type', want]);
      else if (type !== want && !(want === 'number' && type === 'range')) fail(attrs.get('type'), 'E_ISLE_ACTION_ATTRIBUTE', `The field \`${name}\` of \`${form.action}\` is ${want === 'email' ? 'an email address' : want === 'number' ? 'a number' : 'a checkbox'}: write type="${want}" or leave type out.`);
    }
    const numeric = rule.type === 'number' && (type ?? want) !== undefined && ['number', 'range'].includes(type ?? want);
    if (rule.multiple && tag === 'select') out.push(['multiple', true]);
    if (!rule.optional && !rule.multiple && (rule.type === 'number' || (rule.type === 'string' && rule.minLength > 0))) out.push(['required', true]);
    if (rule.type === 'string' && tag !== 'select' && !['checkbox', 'radio'].includes(type)) {
      if (rule.minLength > 0) out.push(['minlength', rule.minLength]);
      if ('maxLength' in rule) out.push(['maxlength', rule.maxLength]);
      if ('pattern' in rule && tag === 'input') out.push(['pattern', rule.pattern]);
    }
    if (numeric) {
      if ('min' in rule) out.push(['min', rule.min]);
      if ('max' in rule) out.push(['max', rule.max]);
      out.push(['step', rule.integer ? 1 : 'any']);
    }
    for (const [attr] of out) {
      if (attr !== 'type' && attrs.has(attr)) fail(attrs.get(attr), 'E_ISLE_ACTION_ATTRIBUTE', `\`${attr}\` comes from the field \`${name}\` of \`${form.action}\`; leave it out.`);
    }
    return out;
  };

  const needInClient = (name, at) => {
    if (!world.pure(name)) fail(at, 'E_ISLE_COMPONENT_REGION', `\`${name}\` has a setup, which runs on the server only; it cannot be re-rendered in the browser.`);
    clientRefs.components.add(name);
  };

  // A client child is a root of its own (its id, its snapshot) and takes props that do not change. A static child is
  // expanded in place; when its props read a track, it is a region of this component.
  const emitComponent = (node, ctx) => {
    const name = node.openingElement.name.name;
    const none = { code: '', deps: new Set(), compiled: [] };
    if (!world.components.has(name)) return fail(node, 'E_ISLE_COMPONENT_UNKNOWN', `\`${name}\` is not a component of this module or of a .tsrx module it imports.`), none;
    if (!uses.includes(name)) uses.push(name);
    const kids = node.children.filter(c => c.type !== 'JSXText' || jsxText(c.value));
    const entries = [];
    const deps = new Set();
    const compiled = [];
    for (const attr of node.openingElement.attributes) {
      if (attr.type !== 'JSXAttribute' || attr.name.type !== 'JSXIdentifier' || /^on[A-Z]/.test(attr.name.name) || ['key', 'ref', 'children'].includes(attr.name.name)) {
        fail(attr, 'E_ISLE_COMPONENT_PROPS', 'A component takes named props with values; spreads, events, key, ref and a children attribute (write the markup between the tags) are not supported.');
        continue;
      }
      const value = attr.value;
      if (value === null) { entries.push(`${str(attr.name.name)}:true`); continue; }
      if (value.type === 'Literal' || value.type === 'StringLiteral') { entries.push(`${str(attr.name.name)}:${str(value.value)}`); continue; }
      if (value.type !== 'JSXExpressionContainer' || value.expression.type === 'JSXEmptyExpression') {
        fail(attr, 'E_ISLE_COMPONENT_PROPS', `The value of \`${attr.name.name}\` is a string or an expression.`);
        continue;
      }
      const prop = pureIn(value.expression, ctx.loops);
      compiled.push(prop.compiled);
      for (const d of prop.deps) deps.add(d);
      entries.push(`${str(attr.name.name)}:(${prop.compiled.code})`);
    }
    // Children are the parent's markup: their expressions and handlers are the parent's, and so are the bindings in
    // them. The child receives their HTML and writes it where it says {children}.
    const region = ctx.top && deps.size > 0;
    const resumable = world.resumable(name);
    const kidsCtx = region || resumable ? { ...ctx, top: false, calls: new Set(), boundary: [] } : ctx;
    const handlersBefore = nextHandler;
    const children = kids.length ? emitNodes(kids, kidsCtx) : null;
    if (children) {
      entries.push(`"children":$html((()=>{let $h='';${children.code}return $h;})())`);
      compiled.push(...children.compiled);
      if (resumable && (children.deps.size || nextHandler !== handlersBefore)) {
        fail(node, 'E_ISLE_COMPONENT_CHILDREN', `\`${name}\` resumes on its own, and markup inside it is its own: its children cannot read a track or handle an event of this component.`);
      }
      if (kidsCtx !== ctx) {
        for (const c of kidsCtx.calls) ctx.calls.add(c);
        ctx.boundary.push(...kidsCtx.boundary);
      }
      if (region || !ctx.top) for (const d of children.deps) deps.add(d);
    }
    const props = `{${entries.join(',')}}`;
    if (resumable) {
      if (deps.size) fail(node, 'E_ISLE_COMPONENT_CAPTURE', `\`${name}\` resumes on its own; pass it values that do not change in the browser.`);
      ctx.boundary.push(node);
      return { code: `$h+=${name}(${props},{id:$id+'.'+(++$cn)});`, deps: new Set(), compiled };
    }
    ctx.calls.add(name);
    const code = `$h+=${name}(${props});`;
    if (!region) return { code, deps, compiled };
    if (kidsCtx.boundary.length) fail(kidsCtx.boundary[0], 'E_ISLE_COMPONENT_REGION', 'A client component inside a block that changes in the browser is not supported yet; place it outside.');
    for (const c of kidsCtx.calls) needInClient(c, node);
    needInClient(name, node);
    const id = markers++;
    bindings.push({ id, kind: 'if', attr: null, deps: [...deps], fn: `function $r${id}($S,$P,$K){let $h='';${code}return [0,$h];}` });
    for (const c of compiled) useInClient(c);
    return { code: `$h+='<!--[${id}-->'+$r${id}($S,$P,$K)[1]+'<!--]${id}-->';`, deps, compiled };
  };

  const eventHandler = (attr, ctx) => {
    const event = attr.name.name.slice(2).toLowerCase();
    const expression = attr.value?.type === 'JSXExpressionContainer' ? attr.value.expression : null;
    if (expression?.type === 'Identifier' && env.get(expression.name)?.kind === 'handler' && !ctx.loops.has(expression.name)) {
      const binding = env.get(expression.name);
      const id = handlerId(binding);
      if (!handlers[id]) handlers[id] = { event };
      return { event, id, captures: [] };
    }
    if (expression?.type === 'ArrowFunctionExpression' || expression?.type === 'FunctionExpression') {
      const id = nextHandler++;
      handlers[id] = /** @type {any} */ ({});
      compileHandler(id, expression, null, event, ctx.loops.size ? new Map([...env, ...ctx.loops]) : env);
      return { event, id, captures: handlers[id].captures };
    }
    fail(attr, 'E_ISLE_EVENT', `\`${attr.name.name}\` takes a handler declared in the setup or an inline function.`);
    return null;
  };

  // Setup: constants and initial states, in the order they are written. Neither may read a track.
  const setupCode = [];
  for (const value of component.setup) {
    if (value.kind === 'derived') continue;
    const compiled = compileExpr(value.init, source, env, pure, diagnostics);
    if (compiled.reads.size || compiled.derived.size) {
      fail(value.init, 'E_ISLE_SETUP_READ', `\`${value.name}\` is computed once on the server; read a track in \`track(() => …)\` instead.`);
    }
    setupCode.push(value.kind === 'const' ? `$K.${value.name}=(${compiled.code});` : `$S[${value.index}]=(${compiled.code});`);
  }
  const propsCode = (() => {
    const { props } = component;
    if (props.kind === 'none') return 'const $P={};';
    if (props.kind === 'props') return 'const $P=$props??{};';
    return `const $P={${props.fields.map(f => {
      if (!f.fallback) return `${str(f.key)}:$props?.[${str(f.key)}]`;
      const fallback = compileExpr(f.fallback, source, env, pure, diagnostics).code;
      return `${str(f.key)}:$props?.[${str(f.key)}]===undefined?(${fallback}):$props[${str(f.key)}]`;
    }).join(',')}};`;
  })();

  const rootCtx = { top: true, loops: new Map(), hashes: [], calls: new Set(), boundary: [] };
  const root = emitElement(component.root, rootCtx);
  flushPending();
  for (const [attr, used] of regionAttributes) if (!used) fail(attr, REGION_ATTRIBUTES[attr.name.name].code, `\`${attr.name.name}\` belongs on the element that holds a @try with @pending.`);
  if (component.async && !awaits) fail(component.node, 'E_ISLE_ASYNC', `\`${component.name}\` is async: it awaits in the block of a @try with @pending, which it does not have.`);
  for (const h of handlers) useInClient(h);

  // Derived values the client reads, and what they read in turn.
  const clientDerived = new Set();
  const addDerived = name => {
    if (clientDerived.has(name)) return;
    clientDerived.add(name);
    useInClient(derived.get(name));
    for (const d of derived.get(name).derived) addDerived(d);
  };
  for (const d of [...clientRefs.derived]) addDerived(d);

  // A handler touches the states it reads or writes, and those of the handlers it calls.
  const touches = id => {
    const seen = new Set(), out = new Set();
    const visit = i => { if (seen.has(i)) return; seen.add(i); for (const d of handlers[i].deps) out.add(d); for (const c of handlers[i].calls) visit(c); };
    visit(id);
    return [...out].sort((a, b) => a - b);
  };

  const states = component.setup.filter(v => v.kind === 'state');
  const resumable = handlers.length > 0 || asyncRegions.length > 0;
  const ids = resumable || rootCtx.boundary.length > 0;
  const derivedCode = [...derived].map(([name, c]) => `function $d_${name}($S,$P,$K){return (${c.code});}`).join('\n');
  const regionCode = bindings.filter(b => b.kind === 'if' || b.kind === 'for').map(b => b.fn).join('\n');
  const pick = (object, names) => `{${[...names].map(n => `${str(n)}:${object}[${str(n)}]`).join(',')}}`;
  const snapshotProps = clientRefs.wholeProps ? '$P' : pick('$P', clientRefs.props);

  const server = [
    derivedCode,
    regionCode,
    `export function ${component.name}($props,$o={}){`,
    propsCode,
    'const $K={},$S=[];',
    ...setupCode,
    ids ? `const $id=$o.id??String(++$n);let $h='',$cn=0;` : `let $h='';`,
    root.code,
    resumable ? `$h+='<script type="isle/s" data-isle-s="'+$esc($id)+'">'+$json([$S,${snapshotProps},${pick('$K', clientRefs.consts)}])+'</script>';` : '',
    'return $h;}',
  ].filter(Boolean).join('\n');

  const client = resumable ? [
    HELPERS,
    derivedCode,
    regionCode,
    `export const b=[${bindings.map(b => `[${str(b.deps)},${str(b.kind[0])},${b.id},${str(b.attr)},${b.kind === 'if' || b.kind === 'for' ? `$r${b.id}` : b.fn}]`).join(',')}];`,
    `export const w=[${handlers.map(h => str(touches(h.id))).join(',')}];`,
    ...asyncRegions.map(r => r.fn),
    asyncRegions.length ? `export const a=[${asyncRegions.map(r => `[${r.id},$a${r.id},$p${r.id},${str(r.deps)},${r.keep ? 1 : 0},${r.visible ? 1 : 0}]`).join(',')}];` : '',
    [...derived.keys()].length ? `export {${[...derived.keys()].map(n => `$d_${n}`).join(',')}};` : '',
  ].filter(Boolean).join('\n') : null;

  const names = i => states[i].name;
  const explain = {
    name: component.name,
    uses,
    client: states.length > 0 || handlers.length > 0,
    reasons: [
      ...component.setup.filter(v => v.kind !== 'const').map(v => `track ${v.name}`),
      ...handlers.map(h => (h.name ? `handler ${h.name}` : `handler #${h.id} (${h.event})`)),
    ],
    states: states.map(s => s.name),
    handlers: handlers.map(h => ({ id: h.id, name: h.name, event: h.event, touches: touches(h.id).map(names) })),
    bindings: [...bindings.map(b => ({ id: b.id, kind: b.kind, attr: b.attr, reads: b.deps.map(names) })), ...asyncRegions.map(r => ({ id: r.id, kind: 'pending', attr: null, reads: r.deps.map(names) }))],
    snapshot: resumable
      ? { states: states.map(s => s.name), props: clientRefs.wholeProps ? ['*'] : [...clientRefs.props], consts: [...clientRefs.consts] }
      : null,
  };
  return { server, client, handlers, styles, explain, labelled, clientImports: clientRefs.imports, clientComponents: clientRefs.components, imports: allImports };
}

/** Whether an await is in the node, outside the functions in it. */
function hasAwait(node) {
  if (!node || typeof node !== 'object') return false;
  if (Array.isArray(node)) return node.some(hasAwait);
  if (node.type === 'AwaitExpression') return true;
  if (/Function/.test(node.type ?? '')) return false;
  return Object.entries(node).some(([key, value]) => key !== 'metadata' && key !== 'loc' && hasAwait(value));
}

/** The loop's pattern with every bound name prefixed, as the template's references to them are. */
function renamePattern(pattern, source) {
  const edits = [];
  (function visit(node) {
    if (!node) return;
    switch (node.type) {
      case 'Identifier': edits.push({ start: node.start, end: node.start + node.name.length, text: `$l_${node.name}` }); break;
      case 'ObjectPattern': for (const p of node.properties) {
        if (p.type === 'RestElement') { visit(p.argument); continue; }
        if (p.shorthand) {
          const local = p.value.type === 'AssignmentPattern' ? p.value.left : p.value;
          edits.push({ start: local.start, end: local.start + local.name.length, text: `${local.name}: $l_${local.name}` });
          if (p.value.type === 'AssignmentPattern') visitDefault(p.value.right);
        } else visit(p.value);
      } break;
      case 'ArrayPattern': node.elements.forEach(visit); break;
      case 'RestElement': visit(node.argument); break;
      case 'AssignmentPattern': visit(node.left); visitDefault(node.right); break;
    }
  })(pattern);
  function visitDefault(node) {
    throw Object.assign(new Error('isle: a default value in a @for pattern is not supported'), { node });
  }
  edits.sort((a, b) => a.start - b.start);
  let out = '', at = pattern.start;
  for (const e of edits) { out += source.slice(at, e.start) + e.text; at = e.end; }
  return out + source.slice(at, pattern.end);
}

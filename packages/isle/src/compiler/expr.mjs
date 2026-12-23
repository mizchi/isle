// Rewrites a setup, template or handler expression into the generated code's terms: a state's `.value` becomes a slot of
// `s`, a prop a key of `p`, a setup constant a key of `k`, a derived value a call. The source text is sliced and only
// the references are replaced, so TypeScript syntax inside the expression survives until the module is stripped whole.

import { diagnostic } from './diagnostics.mjs';

const SKIP = new Set(['loc', 'start', 'end', 'metadata', 'parent', 'typeAnnotation', 'returnType', 'typeParameters', 'typeArguments', 'predicate']);
const FUNCTION = new Set(['ArrowFunctionExpression', 'FunctionExpression', 'FunctionDeclaration']);

/** @param {any} pattern @param {Set<string>} out */
export function patternNames(pattern, out = new Set()) {
  if (!pattern) return out;
  switch (pattern.type) {
    case 'Identifier': out.add(pattern.name); break;
    case 'ObjectPattern': for (const p of pattern.properties) patternNames(p.type === 'RestElement' ? p.argument : p.value, out); break;
    case 'ArrayPattern': for (const e of pattern.elements) patternNames(e, out); break;
    case 'RestElement': patternNames(pattern.argument, out); break;
    case 'AssignmentPattern': patternNames(pattern.left, out); break;
    case 'TSParameterProperty': patternNames(pattern.parameter, out); break;
  }
  return out;
}

/** Names a function declares in its own scope: parameters and declarations in its body, not in nested functions. */
function declaredIn(fn) {
  const names = new Set();
  for (const param of fn.params) patternNames(param, names);
  (function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(visit);
    if (node.type === 'VariableDeclaration') for (const d of node.declarations) patternNames(d.id, names);
    if (node.type === 'FunctionDeclaration' && node.id) names.add(node.id.name);
    if (node.type === 'ClassDeclaration' && node.id) names.add(node.id.name);
    if (node.type === 'CatchClause' && node.param) patternNames(node.param, names);
    if (FUNCTION.has(node.type)) return;
    for (const [key, value] of Object.entries(node)) if (!SKIP.has(key)) visit(value);
  })(fn.body);
  return names;
}

/**
 * @typedef {{ kind: 'state', index: number, name: string }
 *   | { kind: 'derived', name: string }
 *   | { kind: 'prop', key: string }
 *   | { kind: 'props' }
 *   | { kind: 'const', name: string }
 *   | { kind: 'handler', id: number, name: string }
 *   | { kind: 'import', name: string }
 *   | { kind: 'action', name: string, from: string, imported: string }
 *   | { kind: 'loop', name: string }
 *   | { kind: 'track' }} Binding
 *
 * @typedef {{
 *   mode: 'pure' | 'handler',
 *   await?: boolean,
 *   actions?: boolean,
 *   loop?: (name: string) => string,
 *   handler?: (binding: Binding & { kind: 'handler' }) => string,
 * }} Context
 *
 * @typedef {{
 *   code: string, reads: Set<number>, derived: Set<string>, props: Set<string>, wholeProps: boolean,
 *   consts: Set<string>, handlers: Set<number>, imports: Set<string>, loops: Set<string>,
 * }} Compiled
 */

/**
 * @param {any} node the expression (or function) to rewrite
 * @param {string} source the module source the node's offsets point into
 * @param {Map<string, Binding>} env the setup bindings in scope
 * @param {Context} context
 * @param {any[]} diagnostics
 * @returns {Compiled}
 */
export function compileExpr(node, source, env, context, diagnostics) {
  /** @type {Compiled} */
  const out = {
    code: '', reads: new Set(), derived: new Set(), props: new Set(), wholeProps: false,
    consts: new Set(), handlers: new Set(), imports: new Set(), loops: new Set(),
  };
  /** @type {{ start: number, end: number, text: string }[]} */
  const edits = [];
  const fail = (at, code, message) => diagnostics.push(diagnostic(source, at, code, message));

  /** @param {any} id @param {Set<string>[]} shadows */
  const lookup = (name, shadows) => (shadows.some(s => s.has(name)) ? undefined : env.get(name));

  /** The replacement for a reference to `binding` at `id`, given its parent. */
  const reference = (id, binding, parent, grand) => {
    const isValue = parent?.type === 'MemberExpression' && parent.object === id && !parent.computed && parent.property.name === 'value';
    switch (binding.kind) {
      case 'state': case 'derived': {
        if (!isValue) return fail(id, 'E_ISLE_TRACK_VALUE', `Read and write \`${id.name}\` through \`${id.name}.value\`; a track does not leave its component.`);
        const written = writes(parent, grand);
        if (binding.kind === 'derived') {
          if (written) return fail(id, 'E_ISLE_DERIVED_WRITE', `\`${id.name}\` is derived; write the tracks it reads instead.`);
          out.derived.add(binding.name);
          return edits.push({ start: parent.start, end: parent.end, text: `$d_${binding.name}($S,$P,$K)` });
        }
        if (written && context.mode !== 'handler') return fail(id, 'E_ISLE_PURE_WRITE', `\`${id.name}.value\` is written only in an event handler.`);
        out.reads.add(binding.index);
        return edits.push({ start: parent.start, end: parent.end, text: `$S[${binding.index}]` });
      }
      case 'prop': out.props.add(binding.key); return edits.push({ start: id.start, end: id.end, text: `$P.${binding.key}` });
      case 'props': {
        if (parent?.type === 'MemberExpression' && parent.object === id && !parent.computed) out.props.add(parent.property.name);
        else out.wholeProps = true;
        return edits.push({ start: id.start, end: id.end, text: '$P' });
      }
      case 'const': out.consts.add(binding.name); return edits.push({ start: id.start, end: id.end, text: `$K.${binding.name}` });
      case 'handler': {
        if (context.mode !== 'handler' || !context.handler) return fail(id, 'E_ISLE_HANDLER_REFERENCE', `\`${id.name}\` is an event handler; pass it to an \`on*\` attribute or call it from another handler.`);
        const text = context.handler(binding);
        out.handlers.add(binding.id);
        return edits.push({ start: id.start, end: id.end, text });
      }
      case 'import': out.imports.add(binding.name); return;
      case 'action': {
        if (context.mode !== 'handler' && !context.actions) return fail(id, 'E_ISLE_ACTION_PLACE', `\`${id.name}\` is a server action: give it to a form's \`action\`, call it in an event handler, or await it in the block of a @try with @pending.`);
        out.imports.add(binding.name);
        return;
      }
      case 'loop': {
        out.loops.add(binding.name);
        if (context.loop) edits.push({ start: id.start, end: id.end, text: context.loop(binding.name) });
        return;
      }
      case 'track': return fail(id, 'E_ISLE_TRACK_CALL', '`track` is called only to declare a value at the top of the setup.');
    }
  };

  let functions = 0;
  const visit = (node, parent, grand, shadows) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) return node.forEach(n => visit(n, parent, grand, shadows));
    if (typeof node.type === 'string' && node.type.startsWith('TS') && !['TSAsExpression', 'TSNonNullExpression', 'TSSatisfiesExpression', 'TSTypeAssertion'].includes(node.type)) return;
    if (node.type?.startsWith('JSX')) return fail(node, 'E_ISLE_JSX_VALUE', 'Markup is written in the template, not inside an expression.');
    if (FUNCTION.has(node.type)) {
      const inner = [...shadows, declaredIn(node)];
      for (const param of node.params) visitPattern(param, inner);
      functions++;
      visit(node.body, node, parent, inner);
      functions--;
      return;
    }
    if (node.type === 'AwaitExpression' && !functions && !context.await) fail(node, 'E_ISLE_AWAIT', '\`await\` is written in the block of a @try with @pending, in an async component.');
    if (node.type === 'Identifier') {
      const binding = lookup(node.name, shadows);
      if (binding) reference(node, binding, parent, grand);
      return;
    }
    if (node.type === 'MemberExpression') {
      visit(node.object, node, parent, shadows);
      if (node.computed) visit(node.property, node, parent, shadows);
      return;
    }
    if (node.type === 'Property') {
      if (node.computed) visit(node.key, node, parent, shadows);
      if (node.shorthand && node.value.type === 'Identifier') {
        const binding = lookup(node.value.name, shadows);
        if (binding) {
          const before = edits.length;
          reference(node.value, binding, node, parent);
          if (edits.length > before) edits[edits.length - 1].text = `${node.value.name}: ${edits[edits.length - 1].text}`;
        }
        return;
      }
      return visit(node.value, node, parent, shadows);
    }
    if (node.type === 'LabeledStatement' || node.type === 'BreakStatement' || node.type === 'ContinueStatement') return visit(node.body, node, parent, shadows);
    for (const [key, value] of Object.entries(node)) if (!SKIP.has(key)) visit(value, node, parent, shadows);
  };
  // Default values in parameters are expressions; the bound names are not references.
  const visitPattern = (pattern, shadows) => {
    if (!pattern) return;
    if (pattern.type === 'AssignmentPattern') { visitPattern(pattern.left, shadows); visit(pattern.right, pattern, null, shadows); }
    else if (pattern.type === 'ObjectPattern') for (const p of pattern.properties) { if (p.computed) visit(p.key, p, null, shadows); visitPattern(p.type === 'RestElement' ? p.argument : p.value, shadows); }
    else if (pattern.type === 'ArrayPattern') pattern.elements.forEach(e => visitPattern(e, shadows));
    else if (pattern.type === 'RestElement') visitPattern(pattern.argument, shadows);
  };

  visit(node, null, null, []);
  edits.sort((a, b) => a.start - b.start);
  let code = '', at = node.start;
  for (const edit of edits) {
    if (edit.start < at) continue;
    code += source.slice(at, edit.start) + edit.text;
    at = edit.end;
  }
  out.code = code + source.slice(at, node.end);
  return out;
}

/** Whether the `x.value` member expression `member` is assigned, updated or has a method called on it. */
function writes(member, parent) {
  if (!parent) return false;
  if (parent.type === 'AssignmentExpression' && parent.left === member) return true;
  if (parent.type === 'UpdateExpression') return true;
  return false;
}

// The schemas of a `*.server.ts` module's actions, read without running it: `export const x = action({ … }, run)` (or
// `export default action(…)`), the schema and each field an object literal of literals or a top-level const of one.

import { parseModule } from '@tsrx/core';

/**
 * @param {string} source @param {string} file
 * @returns {Record<string, Record<string, Record<string, string | number | boolean>> | null>} by export name; null where
 *   the schema is not literal
 */
export function readActionSchemas(source, file) {
  let ast;
  try { ast = parseModule(source, file); } catch { return {}; }
  const consts = new Map();
  for (const s of ast.body) {
    const decl = s.type === 'ExportNamedDeclaration' ? s.declaration : s;
    if (decl?.type === 'VariableDeclaration' && decl.kind === 'const') for (const d of decl.declarations) if (d.id.type === 'Identifier' && d.init) consts.set(d.id.name, d.init);
  }
  const unwrap = node => (node && ['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'ParenthesizedExpression'].includes(node.type) ? unwrap(node.expression) : node);
  const object = (node, read) => {
    node = unwrap(node);
    if (node?.type === 'Identifier' && consts.has(node.name)) node = unwrap(consts.get(node.name));
    if (node?.type !== 'ObjectExpression') return null;
    const out = {};
    for (const p of node.properties) {
      if (p.type !== 'Property' || p.computed || p.kind !== 'init') return null;
      const key = p.key.type === 'Identifier' ? p.key.name : typeof p.key.value === 'string' ? p.key.value : null;
      const value = key === null ? undefined : read(p.value);
      if (value === undefined || value === null) return null;
      out[key] = value;
    }
    return out;
  };
  const literal = node => {
    node = unwrap(node);
    if (node?.type === 'Literal' && ['string', 'number', 'boolean'].includes(typeof node.value)) return node.value;
    if (node?.type === 'UnaryExpression' && node.operator === '-' && typeof unwrap(node.argument)?.value === 'number') return -unwrap(node.argument).value;
    return undefined;
  };
  const schemaOf = call => {
    call = unwrap(call);
    if (call?.type !== 'CallExpression' || call.callee.type !== 'Identifier' || call.callee.name !== 'action') return null;
    return object(call.arguments[0], field => object(field, literal));
  };
  const out = {};
  for (const s of ast.body) {
    if (s.type === 'ExportDefaultDeclaration') out.default = schemaOf(s.declaration);
    if (s.type === 'ExportNamedDeclaration' && s.declaration?.type === 'VariableDeclaration') {
      for (const d of s.declaration.declarations) if (d.id.type === 'Identifier') out[d.id.name] = schemaOf(d.init);
    }
  }
  return out;
}

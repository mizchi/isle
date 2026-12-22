// Reads a parsed .tsrx module into components: their props, their setup (tracks, derived values, constants,
// handlers) and the root element of their template. Anything else in a module or a setup is a diagnostic: isle does
// not run code it cannot place on the server or in a handler.

import { diagnostic } from './diagnostics.mjs';

/**
 * @typedef {import('./expr.mjs').Binding} Binding
 * @typedef {{ key: string, local: string, fallback: any | null }} PropField
 * @typedef {{ kind: 'none' } | { kind: 'props', name: string } | { kind: 'pattern', fields: PropField[] }} PropsParam
 * @typedef {{ kind: 'state', name: string, index: number, init: any }
 *   | { kind: 'derived', name: string, expr: any }
 *   | { kind: 'const', name: string, init: any }} SetupValue
 * @typedef {{ name: string, fn: any, binding: Binding & { kind: 'handler' } }} NamedHandler
 * @typedef {{
 *   name: string, node: any, props: PropsParam, setup: SetupValue[], named: NamedHandler[],
 *   env: Map<string, Binding>, root: any, exported?: boolean,
 * }} Component
 * @typedef {{ node: any, from: string, specifiers: string[],
 *   names: { local: string, imported: string | null, node: any }[] }} UserImport imported is null for a default or namespace import
 */

/** A module whose exports are server actions: `signup.server.ts`. */
export const isServerModule = from => /\.server\.(?:ts|mts|js|mjs)$/.test(from);

/** @returns {{ imports: UserImport[], components: Component[] }} */
export function readModule(ast, source, diagnostics) {
  const fail = (node, code, message) => { diagnostics.push(diagnostic(source, node, code, message)); };
  /** @type {Map<string, Binding>} */
  const moduleEnv = new Map();
  /** @type {UserImport[]} */
  const imports = [];
  const functions = [];
  const exported = new Set();
  for (const statement of ast.body) {
    if (statement.type === 'ImportDeclaration') {
      if (statement.importKind === 'type') continue;
      const specifiers = statement.specifiers.filter(s => s.importKind !== 'type');
      if (statement.source.value === 'isle') {
        for (const s of specifiers) {
          if (s.type === 'ImportSpecifier' && s.imported.name === 'track') moduleEnv.set(s.local.name, { kind: 'track' });
          else fail(s, 'E_ISLE_IMPORT', `\`isle\` exports \`track\` only; \`${s.local.name}\` is not one of its names.`);
        }
        continue;
      }
      // A name from a *.server module is a server action: it never runs in the browser (see codegen and expr).
      const server = isServerModule(statement.source.value);
      for (const s of specifiers) {
        if (!server) { moduleEnv.set(s.local.name, { kind: 'import', name: s.local.name }); continue; }
        if (s.type === 'ImportNamespaceSpecifier') { fail(s, 'E_ISLE_ACTION_IMPORT', `Import actions from \`${statement.source.value}\` by name.`); continue; }
        moduleEnv.set(s.local.name, { kind: 'action', name: s.local.name, from: statement.source.value, imported: s.type === 'ImportSpecifier' ? (s.imported.name ?? s.imported.value) : 'default' });
      }
      imports.push({ server,
        node: statement, from: statement.source.value, specifiers: specifiers.map(s => s.local.name),
        names: specifiers.map(s => ({ local: s.local.name, imported: s.type === 'ImportSpecifier' ? (s.imported.name ?? s.imported.value) : null, node: s })),
      });
      continue;
    }
    if (statement.type === 'ExportNamedDeclaration' && statement.declaration?.type === 'FunctionDeclaration') {
      functions.push(statement.declaration);
      exported.add(statement.declaration);
    }
    else if (statement.type === 'FunctionDeclaration') functions.push(statement);
    else if (statement.type.startsWith('TS') || (statement.type === 'ExportNamedDeclaration' && statement.declaration?.type?.startsWith('TS'))) continue;
    else fail(statement, 'E_ISLE_MODULE_STATEMENT', 'A module holds imports, types and components; other top-level code is not supported yet.');
  }
  const components = functions.map(fn => readComponent(fn, source, moduleEnv, fail)).filter(Boolean);
  for (const component of components) component.exported = exported.has(component.node);
  return { imports, components };
}

function readComponent(fn, source, moduleEnv, fail) {
  const name = fn.id.name;
  if (fn.async || fn.generator) return fail(fn, 'E_ISLE_COMPONENT', `\`${name}\` is a component; it is neither async nor a generator.`);
  if (fn.params.length > 1) return fail(fn.params[1], 'E_ISLE_PROPS', 'A component takes one props object.');
  const env = new Map(moduleEnv);
  const props = readProps(fn.params[0], env, fail);
  /** @type {SetupValue[]} */
  const setup = [];
  /** @type {NamedHandler[]} */
  const named = [];
  let root;
  if (fn.body.type === 'JSXCodeBlock') {
    root = fn.body.render;
    for (const statement of fn.body.body) readSetup(statement, env, setup, named, fail);
  } else {
    const statements = fn.body.body;
    if (statements.length !== 1 || statements[0].type !== 'ReturnStatement') {
      return fail(fn.body, 'E_ISLE_COMPONENT_BODY', `Write the setup of \`${name}\` in a \`@{ … }\` body; a plain function body only returns its markup.`);
    }
    root = statements[0].argument;
  }
  if (root?.type !== 'JSXElement' || !/^[a-z]/.test(root.openingElement.name.name ?? '')) {
    return fail(root ?? fn, 'E_ISLE_ROOT', `\`${name}\` renders one HTML element at its root.`);
  }
  return { name, node: fn, props, setup, named, env, root };
}

/** @returns {PropsParam} */
function readProps(param, env, fail) {
  if (!param) return { kind: 'none' };
  if (param.type === 'Identifier') {
    env.set(param.name, { kind: 'props' });
    return { kind: 'props', name: param.name };
  }
  if (param.type !== 'ObjectPattern') return fail(param, 'E_ISLE_PROPS', 'Props are one object, named or destructured.'), { kind: 'none' };
  const fields = [];
  for (const property of param.properties) {
    if (property.type === 'RestElement' || property.computed || property.key.type !== 'Identifier') {
      fail(property, 'E_ISLE_PROPS', 'Destructure props by name; a rest or computed key is not supported.');
      continue;
    }
    let value = property.value, fallback = null;
    if (value.type === 'AssignmentPattern') { fallback = value.right; value = value.left; }
    if (value.type !== 'Identifier') { fail(value, 'E_ISLE_PROPS', 'Destructure props one level deep.'); continue; }
    fields.push({ key: property.key.name, local: value.name, fallback });
  }
  for (const field of fields) env.set(field.local, { kind: 'prop', key: field.key });
  return { kind: 'pattern', fields };
}

function readSetup(statement, env, setup, named, fail) {
  if (statement.type === 'FunctionDeclaration') {
    const binding = { kind: 'handler', id: -1, name: statement.id.name };
    env.set(statement.id.name, binding);
    return named.push({ name: statement.id.name, fn: statement, binding });
  }
  if (statement.type !== 'VariableDeclaration' || statement.kind === 'var' || statement.declarations.length !== 1) {
    return fail(statement, 'E_ISLE_SETUP_STATEMENT', 'A setup declares tracks, constants and handlers with `let` or `const`, one per statement.');
  }
  const [declarator] = statement.declarations;
  if (declarator.id.type !== 'Identifier' || !declarator.init) {
    return fail(declarator, 'E_ISLE_SETUP_STATEMENT', 'A setup declaration names one value and initializes it.');
  }
  const name = declarator.id.name;
  const init = declarator.init;
  if (init.type === 'CallExpression' && init.callee.type === 'Identifier' && env.get(init.callee.name)?.kind === 'track') {
    if (init.arguments.length !== 1) return fail(init, 'E_ISLE_TRACK', '`track` takes one value, or one function for a derived value.');
    const [arg] = init.arguments;
    if (arg.type === 'ArrowFunctionExpression' || arg.type === 'FunctionExpression') {
      if (arg.params.length || arg.async || arg.body.type === 'BlockStatement') {
        return fail(arg, 'E_ISLE_DERIVED', 'A derived value is `track(() => expression)`: no parameters, no statements, not async.');
      }
      env.set(name, { kind: 'derived', name });
      return setup.push({ kind: 'derived', name, expr: arg.body });
    }
    const index = setup.filter(v => v.kind === 'state').length;
    env.set(name, { kind: 'state', index, name });
    return setup.push({ kind: 'state', name, index, init: arg });
  }
  if (init.type === 'ArrowFunctionExpression' || init.type === 'FunctionExpression') {
    if (statement.kind !== 'const') return fail(statement, 'E_ISLE_SETUP_STATEMENT', `Declare the handler \`${name}\` with \`const\`.`);
    const binding = { kind: 'handler', id: -1, name };
    env.set(name, binding);
    return named.push({ name, fn: init, binding });
  }
  if (statement.kind !== 'const') return fail(statement, 'E_ISLE_SETUP_STATEMENT', `\`${name}\` changes; declare it with \`track\`.`);
  env.set(name, { kind: 'const', name });
  setup.push({ kind: 'const', name, init });
}

// isle/server: server actions. An action is a schema and a function; the server decodes what a form posts by the
// schema, strictly, and runs the function only on a valid input. The browser never receives this module: a .tsrx
// module that imports an action gets, in its handlers, a stub that posts to it (isle/remote).

const ACTION = Symbol.for('isle.action');
const TYPES = new Set(['string', 'number', 'boolean']);
const LIST = ['optional', 'multiple', 'minItems', 'maxItems'];
const RULES = { string: ['minLength', 'maxLength', 'pattern', 'format', ...LIST], number: ['min', 'max', 'integer', ...LIST], boolean: [] };
// The order issues come in, for a field: the HTML constraints' order.
const ORDER = ['minLength', 'maxLength', 'min', 'max', 'integer', 'pattern', 'format'];
// HTML's valid e-mail address (the grammar a type="email" input checks), not RFC 5322.
const EMAIL = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
// A number as a form writes it: no blanks, no hex, no Infinity (Number() takes all of those).
const NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

/**
 * @template {import('./server.d.mts').Schema} S
 * @template R
 * @param {S} schema
 * @param {(input: import('./server.d.mts').Infer<S>, context: { request: Request }) => Promise<R> | R} run
 */
export function action(schema, run) {
  const valid = checkSchema(schema);
  if (typeof run !== 'function') throw new TypeError('isle: action(schema, run): run is not a function');
  return Object.freeze({ [ACTION]: true, schema: valid, run });
}

export const isAction = value => Boolean(value?.[ACTION]);

// (Symbol.for: the action may come from another instance of this module, as in dev, where Vite loads it on its own.)
const DENIED = Symbol.for('isle.denied'), INVALID = Symbol.for('isle.invalid');
const DENY = { unauthenticated: { status: 401, title: 'Sign in to do this' }, forbidden: { status: 403, title: 'Not allowed' } };

/** What an action returns to refuse the request: 401 to one not signed in, 403 (the default) to one not allowed. */
export function deny(reason = 'forbidden') {
  if (!Object.hasOwn(DENY, reason)) throw new TypeError("isle: deny() takes 'unauthenticated' or 'forbidden'");
  return Object.freeze({ [DENIED]: reason });
}

/** What an action returns to refuse an input it checked itself: the same 422 as the schema's issues. */
export function invalid(issues) {
  const ok = Array.isArray(issues) && issues.length > 0 && issues.every(i => typeof i?.field === 'string' && typeof i.code === 'string' && (i.message === undefined || typeof i.message === 'string'));
  if (!ok) throw new TypeError('isle: invalid() takes a non-empty list of { field, code, message? } with string values');
  return Object.freeze({ [INVALID]: issues.map(({ field, code, message }) => (message === undefined ? { field, code } : { field, code, message })) });
}

// A schema is checked when the action is declared, so a mistake in it is not a request's. (One already checked, as
// another action's schema, is taken as it is.) A pattern's RegExp is kept beside its rule.
const checked = new WeakSet(), patterns = new WeakMap();
function checkSchema(schema) {
  if (checked.has(schema)) return schema;
  if (!schema || typeof schema !== 'object') throw new TypeError('isle: an action schema is an object of fields');
  const out = {};
  for (const [field, rule] of Object.entries(schema)) {
    if (!TYPES.has(rule?.type)) throw new TypeError(`isle: the field \`${field}\` has no type string, number or boolean`);
    for (const key of Object.keys(rule)) {
      if (key !== 'type' && !RULES[rule.type].includes(key)) throw new TypeError(`isle: the field \`${field}\` (${rule.type}) has no rule \`${key}\``);
    }
    for (const key of ['minLength', 'maxLength', 'minItems', 'maxItems']) if (key in rule && !(Number.isSafeInteger(rule[key]) && rule[key] >= 0)) throw new TypeError(`isle: \`${field}\`.${key} is not a length`);
    for (const key of ['optional', 'multiple']) if (key in rule && typeof rule[key] !== 'boolean') throw new TypeError(`isle: \`${field}\`.${key} is true or false`);
    if (rule.optional && rule.multiple) throw new TypeError(`isle: \`${field}\` is optional or multiple, not both (a multiple field may be empty)`);
    for (const key of ['minItems', 'maxItems']) if (key in rule && !rule.multiple) throw new TypeError(`isle: \`${field}\`.${key} is for a multiple field`);
    for (const key of ['min', 'max']) if (key in rule && !Number.isFinite(rule[key])) throw new TypeError(`isle: \`${field}\`.${key} is not a number`);
    if ('integer' in rule && typeof rule.integer !== 'boolean') throw new TypeError(`isle: \`${field}\`.integer is true or false`);
    if ('format' in rule && rule.format !== 'email') throw new TypeError(`isle: \`${field}\`.format is 'email'`);
    let pattern;
    if ('pattern' in rule) {
      // HTML's pattern: the whole value matches, with the v flag in browsers; u is the part both read alike.
      try { pattern = new RegExp(`^(?:${rule.pattern})$`, 'u'); } catch { throw new TypeError(`isle: \`${field}\`.pattern is not a regular expression`); }
    }
    out[field] = Object.freeze({ ...rule });
    if (pattern) patterns.set(out[field], pattern);
  }
  const frozen = Object.freeze(out);
  checked.add(frozen);
  return frozen;
}

/**
 * The input a form posted, by the schema: every field once (a checkbox: present is true, absent false), nothing else,
 * no file. Issues are by field and code, never the value.
 * @returns {{ ok: true, value: object } | { ok: false, issues: { field: string, code: string }[] }}
 */
export function decode(schema, formData) {
  const issues = [], value = {};
  const names = new Set();
  for (const [name] of formData) {
    if (!Object.hasOwn(schema, name) && !names.has(name)) issues.push({ field: name, code: 'unknown' });
    names.add(name);
  }
  for (const [field, rule] of Object.entries(schema)) {
    const all = formData.getAll(field);
    if (rule.type === 'boolean') {
      if (all.length > 1) { issues.push({ field, code: 'duplicate' }); continue; }
      if (all.some(v => typeof v !== 'string')) { issues.push({ field, code: 'type' }); continue; }
      value[field] = all.length === 1;
      continue;
    }
    if (rule.multiple) {
      const codes = new Set();
      if ('minItems' in rule && all.length < rule.minItems) codes.add('minItems');
      if ('maxItems' in rule && all.length > rule.maxItems) codes.add('maxItems');
      const read = all.map(raw => one(rule, raw));
      for (const r of read) if (r.code) codes.add(r.code);
      for (const code of ORDER) if (code in rule && read.some(r => !r.code && !holds(code, rule, r.value))) codes.add(code);
      if (codes.size) { for (const code of ['minItems', 'maxItems', 'type', ...ORDER]) if (codes.has(code)) issues.push({ field, code }); continue; }
      value[field] = read.map(r => r.value);
      continue;
    }
    if (rule.optional && (all.length === 0 || (all.length === 1 && all[0] === ''))) { value[field] = undefined; continue; }
    if (all.length === 0) { issues.push({ field, code: 'missing' }); continue; }
    if (all.length > 1) { issues.push({ field, code: 'duplicate' }); continue; }
    const r = one(rule, all[0]);
    if (r.code) { issues.push({ field, code: r.code }); continue; }
    value[field] = r.value;
    for (const code of ORDER) if (code in rule && !holds(code, rule, value[field])) issues.push({ field, code });
  }
  return issues.length ? { ok: false, issues } : { ok: true, value };
}

// One posted value as the field's type: text (a textarea posts CRLF; its value in the browser is LF, which its length was
// checked against there) or a number as a form writes it.
function one(rule, raw) {
  if (typeof raw !== 'string') return { code: 'type' };
  const text = raw.replace(/\r\n?/g, '\n');
  if (rule.type !== 'number') return { value: text };
  const n = NUMBER.test(text) ? Number(text) : NaN;
  return !Number.isFinite(n) || Object.is(n, -0) ? { code: 'type' } : { value: n };
}

// (Compiled here when this instance has not: the rule may come from another instance's action(), as in dev.)
function patternOf(rule) {
  let pattern = patterns.get(rule);
  if (!pattern) patterns.set(rule, (pattern = new RegExp(`^(?:${rule.pattern})$`, 'u')));
  return pattern;
}

function holds(code, rule, v) {
  switch (code) {
    case 'minLength': return v.length >= rule.minLength;
    case 'maxLength': return v.length <= rule.maxLength;
    case 'min': return v >= rule.min;
    case 'max': return v <= rule.max;
    case 'integer': return !rule.integer || Number.isSafeInteger(v);
    case 'pattern': return patternOf(rule).test(v);
    case 'format': return EMAIL.test(v);
  }
  return true;
}

/**
 * One request to an action, as the web's Request and Response: what a server (the Vite plugin in dev and preview, or
 * any fetch handler) answers at POST /__isle/action/<id>.
 * - From the page's own origin only (Origin, or Sec-Fetch-Site): a form on another site could post here otherwise.
 * - JSON for the browser's fetch (Accept: application/json); a 303 back to the page for a form posted without
 *   JavaScript, its own origin only.
 * - An action that throws answers `internal`, never the error's text.
 * @param {Request} request
 * @param {ReturnType<typeof action> | undefined} found
 * @param {object | ((request: Request) => object | Promise<object>)} [context] what the action gets beside the request
 * @param {Record<string, string>} [labels] the label each field has in the form, by field: the page a post without
 *   JavaScript gets names a field by it
 * @returns {Promise<Response>}
 */
export async function handleAction(request, found, context = {}, labels = {}) {
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
  const origin = new URL(request.url).origin, from = request.headers.get('origin');
  if ((from && from !== origin) || request.headers.get('sec-fetch-site') === 'cross-site') return new Response(null, { status: 403 });
  if (!isAction(found)) return new Response(null, { status: 404 });
  const accept = request.headers.get('accept') ?? '', wantsJson = accept.includes('application/json');
  let form;
  try { form = await request.formData(); } catch { return wantsJson ? json(400, { ok: false, error: 'body' }) : new Response(null, { status: 400 }); }
  const html = (status, title, lines) => new Response(page(title, lines, backTo(request)), { status, headers: { 'content-type': 'text/html; charset=utf-8' } });
  const refuse = (issues, sentences) => {
    if (wantsJson) return json(422, { ok: false, issues });
    if (accept.includes('text/html')) return html(422, 'Check the form', issues.map((i, n) => `${Object.hasOwn(found.schema, i.field) && Object.hasOwn(labels, i.field) ? labels[i.field] : i.field}: ${sentences[n]}`));
    return new Response(issues.map(i => `${i.field}: ${i.code}`).join('\n'), { status: 422, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  };
  const input = decode(found.schema, form);
  if (!input.ok) return refuse(input.issues, input.issues.map(i => sentence(i, found.schema[i.field])));
  let value;
  try {
    const made = typeof context === 'function' ? await context(request) : context;
    value = await found.run(input.value, { ...made, request });
  } catch (error) {
    console.error(error);
    return wantsJson ? json(500, { ok: false, error: 'internal' }) : new Response(null, { status: 500 });
  }
  if (value?.[INVALID]) return refuse(value[INVALID], value[INVALID].map(i => i.message ?? i.code));
  if (value?.[DENIED]) {
    const { status, title } = DENY[value[DENIED]];
    if (wantsJson) return json(status, { ok: false, error: value[DENIED] });
    return accept.includes('text/html') ? html(status, title, []) : new Response(null, { status });
  }
  if (wantsJson) return json(200, { ok: true, value: value ?? null });
  return new Response(null, { status: 303, headers: { location: backTo(request) } });
}

// The page the form was on, from its own origin only.
function backTo(request) {
  const origin = new URL(request.url).origin;
  try { const url = new URL(request.headers.get('referer') ?? '', origin); if (url.origin === origin) return url.pathname + url.search; } catch {}
  return '/';
}

function sentence({ code }, rule) {
  switch (code) {
    case 'unknown': return 'is not a field of this form';
    case 'missing': return 'is required';
    case 'duplicate': return 'was sent more than once';
    case 'type': return rule.type === 'number' ? 'must be a number' : 'must be text';
    case 'minItems': return `must have at least ${rule.minItems} ${rule.minItems === 1 ? 'value' : 'values'}`;
    case 'maxItems': return `must have at most ${rule.maxItems} ${rule.maxItems === 1 ? 'value' : 'values'}`;
    case 'minLength': return `must be at least ${rule.minLength} characters`;
    case 'maxLength': return `must be at most ${rule.maxLength} characters`;
    case 'min': return `must be at least ${rule.min}`;
    case 'max': return `must be at most ${rule.max}`;
    case 'integer': return 'must be a whole number';
    case 'pattern': return 'does not match the format asked for';
    case 'format': return 'must be an email address';
  }
  return code;
}

const escapeHtml = text => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function page(title, lines, back) {
  return `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${title}</title></head>`
    + `<body><main><h1>${title}</h1>${lines.length ? `<ul>${lines.map(line => `<li>${escapeHtml(line)}</li>`).join('')}</ul>` : ''}`
    + `<p><a href="${escapeHtml(back)}">Back to the form</a> (your browser's back button keeps what you typed)</p></main></body></html>`;
}

/** The path a form's action and a handler's call post to, followed by the action's id. */
export const ACTION_PATH = '/__isle/action/';

/**
 * A request handler for the actions a build emitted, by id: it answers a post to `ACTION_PATH<id>`, and `undefined`
 * for any other path, so a server goes on to its other routes.
 * @param {Record<string, ReturnType<typeof action>>} actions
 * @param {{ context?: (request: Request) => object | Promise<object> }} [options] context: what each action gets beside
 *   the request (the user a session names, say), made per request; labels: the label of each field, by action id and
 *   field (the build emits them beside the actions)
 * @returns {(request: Request) => Promise<Response | undefined>}
 */
export function createActionHandler(actions, options = {}) {
  return async request => {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith(ACTION_PATH)) return undefined;
    let id;
    try { id = decodeURIComponent(pathname.slice(ACTION_PATH.length)); } catch { return new Response(null, { status: 404 }); }
    return handleAction(request, Object.hasOwn(actions, id) ? actions[id] : undefined, options.context, Object.hasOwn(options.labels ?? {}, id) ? options.labels[id] : {});
  };
}

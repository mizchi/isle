// isle/server: server actions. An action is a schema and a function; the server decodes what a form posts by the
// schema, strictly, and runs the function only on a valid input. The browser never receives this module: a .tsrx
// module that imports an action gets, in its handlers, a stub that posts to it (isle/remote).

const ACTION = Symbol.for('isle.action');
const TYPES = new Set(['string', 'number', 'boolean']);
const RULES = { string: ['minLength', 'maxLength', 'pattern', 'format'], number: ['min', 'max', 'integer'], boolean: [] };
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
    for (const key of ['minLength', 'maxLength']) if (key in rule && !(Number.isSafeInteger(rule[key]) && rule[key] >= 0)) throw new TypeError(`isle: \`${field}\`.${key} is not a length`);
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
    if (all.length === 0) { issues.push({ field, code: 'missing' }); continue; }
    if (all.length > 1) { issues.push({ field, code: 'duplicate' }); continue; }
    const raw = all[0];
    if (typeof raw !== 'string') { issues.push({ field, code: 'type' }); continue; }
    // A textarea posts CRLF; its value in the browser is LF, which its length was checked against there.
    const text = raw.replace(/\r\n?/g, '\n');
    if (rule.type === 'number') {
      const n = NUMBER.test(text) ? Number(text) : NaN;
      if (!Number.isFinite(n) || Object.is(n, -0)) { issues.push({ field, code: 'type' }); continue; }
      value[field] = n;
    } else value[field] = text;
    for (const code of ORDER) if (code in rule && !holds(code, rule, value[field])) issues.push({ field, code });
  }
  return issues.length ? { ok: false, issues } : { ok: true, value };
}

function holds(code, rule, v) {
  switch (code) {
    case 'minLength': return v.length >= rule.minLength;
    case 'maxLength': return v.length <= rule.maxLength;
    case 'min': return v >= rule.min;
    case 'max': return v <= rule.max;
    case 'integer': return !rule.integer || Number.isSafeInteger(v);
    case 'pattern': return patterns.get(rule).test(v);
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
 * @returns {Promise<Response>}
 */
export async function handleAction(request, found) {
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } });
  const origin = new URL(request.url).origin, from = request.headers.get('origin');
  if ((from && from !== origin) || request.headers.get('sec-fetch-site') === 'cross-site') return new Response(null, { status: 403 });
  if (!isAction(found)) return new Response(null, { status: 404 });
  const accept = request.headers.get('accept') ?? '', wantsJson = accept.includes('application/json');
  let form;
  try { form = await request.formData(); } catch { return wantsJson ? json(400, { ok: false, error: 'body' }) : new Response(null, { status: 400 }); }
  const input = decode(found.schema, form);
  if (!input.ok) {
    if (wantsJson) return json(422, input);
    if (accept.includes('text/html')) {
      return new Response(issuesPage(input.issues.map(i => `${i.field}: ${sentence(i, found.schema[i.field])}`), backTo(request)), { status: 422, headers: { 'content-type': 'text/html; charset=utf-8' } });
    }
    return new Response(input.issues.map(i => `${i.field}: ${i.code}`).join('\n'), { status: 422, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
  let value;
  try { value = await found.run(input.value, { request }); } catch (error) {
    console.error(error);
    return wantsJson ? json(500, { ok: false, error: 'internal' }) : new Response(null, { status: 500 });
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

function issuesPage(lines, back) {
  return `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Check the form</title></head>`
    + `<body><main><h1>Check the form</h1><ul>${lines.map(line => `<li>${escapeHtml(line)}</li>`).join('')}</ul>`
    + `<p><a href="${escapeHtml(back)}">Back to the form</a> (your browser's back button keeps what you typed)</p></main></body></html>`;
}

/** The path a form's action and a handler's call post to, followed by the action's id. */
export const ACTION_PATH = '/__isle/action/';

/**
 * A request handler for the actions a build emitted, by id: it answers a post to `ACTION_PATH<id>`, and `undefined`
 * for any other path, so a server goes on to its other routes.
 * @param {Record<string, ReturnType<typeof action>>} actions
 * @returns {(request: Request) => Promise<Response | undefined>}
 */
export function createActionHandler(actions) {
  return async request => {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith(ACTION_PATH)) return undefined;
    let id;
    try { id = decodeURIComponent(pathname.slice(ACTION_PATH.length)); } catch { return new Response(null, { status: 404 }); }
    return handleAction(request, Object.hasOwn(actions, id) ? actions[id] : undefined);
  };
}

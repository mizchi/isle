// isle/server: a server action decodes the submitted FormData by its schema, strictly, and runs only on a valid
// input. What it answers is JSON for the browser's fetch, and a redirect back for a form posted without JavaScript.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { action, createActionHandler, decode, deny, handleAction, invalid } from '../src/server.mjs';

const signup = action({
  email: { type: 'string', minLength: 3, maxLength: 80, format: 'email' },
  age: { type: 'number', min: 18, integer: true },
  accepted: { type: 'boolean' },
  code: { type: 'string', pattern: '[A-Z]{3}' },
}, async input => ({ welcome: input.email }));

const form = entries => { const f = new FormData(); for (const [k, v] of entries) f.append(k, v); return f; };
const valid = [['email', 'a@b.example'], ['age', '21'], ['accepted', 'on'], ['code', 'ABC']];

test('a valid form decodes to typed values: a number, a checkbox present as true', () => {
  assert.deepEqual(decode(signup.schema, form(valid)), { ok: true, value: { email: 'a@b.example', age: 21, accepted: true, code: 'ABC' } });
  // an unchecked checkbox is absent, and false
  assert.deepEqual(decode(signup.schema, form(valid.filter(([k]) => k !== 'accepted'))).value.accepted, false);
});

test('each constraint, a missing, repeated or unknown field and a file are issues, by field and code', () => {
  const issues = entries => decode(signup.schema, form(entries)).issues;
  const with_ = (k, v) => valid.map(([a, b]) => [a, a === k ? v : b]);
  assert.deepEqual(issues(with_('email', 'ab')), [{ field: 'email', code: 'minLength' }, { field: 'email', code: 'format' }]);
  assert.deepEqual(issues(with_('email', `${'a'.repeat(80)}@b.example`)), [{ field: 'email', code: 'maxLength' }]);
  assert.deepEqual(issues(with_('age', '17')), [{ field: 'age', code: 'min' }]);
  assert.deepEqual(issues(with_('age', '18.5')), [{ field: 'age', code: 'integer' }]);
  for (const bad of ['', ' 21', '0x15', 'Infinity', '-0', '1e400']) assert.deepEqual(issues(with_('age', bad)), [{ field: 'age', code: 'type' }], bad);
  assert.deepEqual(issues(with_('code', 'ABCD')), [{ field: 'code', code: 'pattern' }]);
  assert.deepEqual(issues(valid.filter(([k]) => k !== 'email')), [{ field: 'email', code: 'missing' }]);
  assert.deepEqual(issues([...valid, ['email', 'c@d.example']]), [{ field: 'email', code: 'duplicate' }]);
  assert.deepEqual(issues([...valid, ['admin', 'true']]), [{ field: 'admin', code: 'unknown' }]);
  assert.deepEqual(issues(with_('code', new Blob(['ABC']))), [{ field: 'code', code: 'type' }]);
});

const post = (body, headers = {}) => new Request('http://site.example/__isle/action/x', { method: 'POST', body, headers: { origin: 'http://site.example', ...headers } });

test('a valid post runs the action and answers its value as JSON; an invalid one answers 422 and does not run it', async () => {
  let runs = 0;
  const counted = action(signup.schema, async input => { runs++; return { welcome: input.email }; });
  const ok = await handleAction(post(form(valid), { accept: 'application/json' }), counted);
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true, value: { welcome: 'a@b.example' } });
  const bad = await handleAction(post(form([...valid.slice(1)]), { accept: 'application/json' }), counted);
  assert.equal(bad.status, 422);
  assert.deepEqual(await bad.json(), { ok: false, issues: [{ field: 'email', code: 'missing' }] });
  assert.equal(runs, 1);
});

test('a form posted without JavaScript is redirected back to the page it came from, on its own origin only', async () => {
  const back = await handleAction(post(form(valid), { referer: 'http://site.example/signup?x=1' }), signup);
  assert.equal(back.status, 303);
  assert.equal(back.headers.get('location'), '/signup?x=1');
  const elsewhere = await handleAction(post(form(valid), { referer: 'http://evil.example/phish' }), signup);
  assert.equal(elsewhere.headers.get('location'), '/');
});

test('a post from another origin, another method, an unknown action and a failing action are refused without detail', async () => {
  const cross = await handleAction(post(form(valid), { origin: 'http://evil.example' }), signup);
  assert.equal(cross.status, 403);
  const site = await handleAction(new Request('http://site.example/__isle/action/x', { method: 'POST', body: form(valid), headers: { 'sec-fetch-site': 'cross-site' } }), signup);
  assert.equal(site.status, 403);
  assert.equal((await handleAction(new Request('http://site.example/__isle/action/x'), signup)).status, 405);
  assert.equal((await handleAction(post(form(valid)), undefined)).status, 404);
  const failing = action(signup.schema, async () => { throw new Error('db password is hunter2'); });
  const broken = await handleAction(post(form(valid), { accept: 'application/json' }), failing);
  assert.equal(broken.status, 500);
  assert.deepEqual(await broken.json(), { ok: false, error: 'internal' });
});

test('a schema that is not one is refused when the action is declared', () => {
  assert.throws(() => action({ email: { type: 'date' } }, async () => 0), /email/);
  assert.throws(() => action({ email: { type: 'string', minLenght: 3 } }, async () => 0), /minLenght/);
  assert.throws(() => action({ email: { type: 'string', pattern: '(' } }, async () => 0), /pattern/);
});

test('a handler built from the actions by id answers the posts to their path, and nothing else', async () => {
  const handle = createActionHandler({ abc123: signup });
  const post = (path, init = {}) => new Request(`http://site.example${path}`, { method: 'POST', body: form(valid), headers: { accept: 'application/json' }, ...init });
  const ok = await handle(post('/__isle/action/abc123'));
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true, value: { welcome: 'a@b.example' } });
  // another path is not the handler's: the server goes on to its other routes
  assert.equal(await handle(post('/signup')), undefined);
  assert.equal(await handle(post('/__isle/actionabc123')), undefined);
  // an id the build did not emit, or one only the object's prototype has, is not found
  for (const id of ['nope', '__proto__', 'constructor', 'toString']) assert.equal((await handle(post(`/__isle/action/${id}`))).status, 404, id);
  // the method and origin checks of handleAction still apply
  assert.equal((await handle(new Request('http://site.example/__isle/action/abc123'))).status, 405);
  assert.equal((await handle(post('/__isle/action/abc123', { headers: { origin: 'http://evil.example' } }))).status, 403);
});

test('a form posted without JavaScript and refused gets a page that says what to fix, and links back', async () => {
  const html = { accept: 'text/html,application/xhtml+xml,*/*;q=0.8', referer: 'http://site.example/signup?x=1' };
  const entries = [['email', 'ab'], ['age', '17.5'], ['code', 'abc'], ['<img src=x onerror=alert(1)>', '1']];
  const page = await handleAction(post(form(entries), html), signup);
  assert.equal(page.status, 422);
  assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8');
  const text = await page.text();
  assert.match(text, /^<!doctype html>\n<html lang="en">/);
  assert.deepEqual([...text.matchAll(/<li>(.*?)<\/li>/g)].map(m => m[1]), [
    '&lt;img src=x onerror=alert(1)&gt;: is not a field of this form',
    'email: must be at least 3 characters',
    'email: must be an email address',
    'age: must be at least 18',
    'age: must be a whole number',
    'code: does not match the format asked for',
  ]);
  assert.match(text, /<a href="\/signup\?x=1">/);
  assert.doesNotMatch(text, /<img/);
  // The values sent are not echoed.
  assert.doesNotMatch(text, /\bab\b|17\.5|abc/);
  // From another origin's page the link goes to the root.
  assert.match(await (await handleAction(post(form(entries), { ...html, referer: 'http://evil.example/x"><script>' }), signup)).text(), /<a href="\/">/);
  // Each remaining code reads as a sentence.
  const lines = async (schema, entries) => [...(await (await handleAction(post(form(entries), html), action(schema, () => null))).text()).matchAll(/<li>(.*?)<\/li>/g)].map(m => m[1]);
  assert.deepEqual(await lines({ name: { type: 'string', maxLength: 2 }, n: { type: 'number', max: 5 } }, [['name', 'abc'], ['n', 'x']]), ['name: must be at most 2 characters', 'n: must be a number']);
  assert.deepEqual(await lines({ name: { type: 'string' }, n: { type: 'number', max: 5 } }, [['name', 'a'], ['name', 'b'], ['n', '6']]), ['name: was sent more than once', 'n: must be at most 5']);
  assert.deepEqual(await lines({ name: { type: 'string' } }, []), ['name: is required']);
});

test('the context the server makes from the request reaches the action beside the request, which it cannot replace', async () => {
  let seen;
  const whoami = action({ email: signup.schema.email }, async (input, context) => { seen = context; return context.user; });
  const request = post(form([['email', 'a@b.example']]), { accept: 'application/json' });
  assert.deepEqual(await (await handleAction(request, whoami, { user: 'ada', request: 'forged' })).json(), { ok: true, value: 'ada' });
  assert.equal(seen.request, request);
  const handle = createActionHandler({ id1: whoami }, { context: async r => ({ user: r.headers.get('x-user') }) });
  const body = () => form([['email', 'a@b.example']]);
  const via = await handle(new Request('http://site.example/__isle/action/id1', { method: 'POST', body: body(), headers: { accept: 'application/json', 'x-user': 'grace' } }));
  assert.deepEqual(await via.json(), { ok: true, value: 'grace' });
  // A context that fails is the server's error: 500, without its text, and the action does not run.
  seen = undefined;
  const broken = createActionHandler({ id1: whoami }, { context: async () => { throw new Error('session store down'); } });
  const failed = await broken(new Request('http://site.example/__isle/action/id1', { method: 'POST', body: body(), headers: { accept: 'application/json' } }));
  assert.equal(failed.status, 500);
  assert.deepEqual(await failed.json(), { ok: false, error: 'internal' });
  assert.equal(seen, undefined);
});

test('an action denies a request by returning deny(): 401 to one not signed in, 403 to one not allowed', async () => {
  const remove = action({ email: signup.schema.email }, async (input, { user }) => (!user ? deny('unauthenticated') : user !== 'admin' ? deny() : 'removed'));
  const send = async (user, accept) => handleAction(post(form([['email', 'a@b.example']]), { accept, referer: 'http://site.example/admin' }), remove, { user });
  const anonymous = await send(undefined, 'application/json');
  assert.equal(anonymous.status, 401);
  assert.deepEqual(await anonymous.json(), { ok: false, error: 'unauthenticated' });
  const other = await send('bob', 'application/json');
  assert.equal(other.status, 403);
  assert.deepEqual(await other.json(), { ok: false, error: 'forbidden' });
  assert.deepEqual(await (await send('admin', 'application/json')).json(), { ok: true, value: 'removed' });
  // A form posted without JavaScript gets a page, not the redirect a success gets.
  const page = await send('bob', 'text/html');
  assert.equal(page.status, 403);
  const text = await page.text();
  assert.match(text, /<h1>Not allowed<\/h1>/);
  assert.match(text, /<a href="\/admin">/);
  assert.match(await (await send(undefined, 'text/html')).text(), /<h1>Sign in to do this<\/h1>/);
  assert.throws(() => deny('nope'), /deny\(\) takes 'unauthenticated' or 'forbidden'/);
});

test('an action refuses an input it checks itself by returning invalid(): the same 422 as the schema\'s issues', async () => {
  let registered = ['taken@b.example'];
  const join = action({ email: signup.schema.email, password: { type: 'string', minLength: 1 }, confirm: { type: 'string' } }, async input => {
    const issues = [];
    if (registered.includes(input.email)) issues.push({ field: 'email', code: 'taken', message: 'is already registered' });
    if (input.password !== input.confirm) issues.push({ field: 'confirm', code: 'sameAs' });
    if (issues.length) return invalid(issues);
    registered.push(input.email);
    return input.email;
  });
  const send = (entries, accept = 'application/json') => handleAction(post(form(entries), { accept }), join);
  const bad = await send([['email', 'taken@b.example'], ['password', 'x'], ['confirm', 'y']]);
  assert.equal(bad.status, 422);
  assert.deepEqual(await bad.json(), { ok: false, issues: [{ field: 'email', code: 'taken', message: 'is already registered' }, { field: 'confirm', code: 'sameAs' }] });
  // On the page a form without JavaScript gets, the message is the sentence; without one, the code.
  const page = await (await send([['email', 'taken@b.example'], ['password', 'x'], ['confirm', 'y']], 'text/html')).text();
  assert.deepEqual([...page.matchAll(/<li>(.*?)<\/li>/g)].map(m => m[1]), ['email: is already registered', 'confirm: sameAs']);
  assert.deepEqual(await (await send([['email', 'new@b.example'], ['password', 'x'], ['confirm', 'x']])).json(), { ok: true, value: 'new@b.example' });
  for (const wrong of [[], [{ field: 'email' }], [{ field: 'email', code: 'taken', message: 3 }], 'email']) assert.throws(() => invalid(wrong), /invalid\(\) takes/, JSON.stringify(wrong));
});

test('an optional field may be left out or empty, and is then undefined and unchecked', () => {
  const schema = action({
    phone: { type: 'string', optional: true, pattern: '[0-9]{3,}' },
    age: { type: 'number', optional: true, min: 18 },
  }, () => null).schema;
  assert.deepEqual(decode(schema, form([])), { ok: true, value: { phone: undefined, age: undefined } });
  assert.deepEqual(decode(schema, form([['phone', ''], ['age', '']])), { ok: true, value: { phone: undefined, age: undefined } });
  assert.deepEqual(decode(schema, form([['phone', '0123'], ['age', '20']])), { ok: true, value: { phone: '0123', age: 20 } });
  // Given, it is checked as any field is.
  assert.deepEqual(decode(schema, form([['phone', 'x'], ['age', '17']])).issues, [{ field: 'phone', code: 'pattern' }, { field: 'age', code: 'min' }]);
  assert.deepEqual(decode(schema, form([['phone', '1234'], ['phone', '5678']])).issues, [{ field: 'phone', code: 'duplicate' }]);
});

test('a multiple field takes every value of its name, each checked, as many as minItems and maxItems allow', () => {
  const schema = action({
    topics: { type: 'string', multiple: true, maxItems: 2, pattern: '[a-z]+' },
    ids: { type: 'number', multiple: true, minItems: 1, integer: true },
  }, () => null).schema;
  assert.deepEqual(decode(schema, form([['topics', 'css'], ['topics', 'js'], ['ids', '1'], ['ids', '2']])), { ok: true, value: { topics: ['css', 'js'], ids: [1, 2] } });
  // None sent is an empty list (an unchecked group of checkboxes sends nothing).
  assert.deepEqual(decode(schema, form([['ids', '3']])), { ok: true, value: { topics: [], ids: [3] } });
  assert.deepEqual(decode(schema, form([['topics', 'a'], ['topics', 'b'], ['topics', 'c']])).issues, [{ field: 'topics', code: 'maxItems' }, { field: 'ids', code: 'minItems' }]);
  // Each value is checked; a code is given once for the field however many values break it.
  assert.deepEqual(decode(schema, form([['topics', 'A'], ['topics', 'B'], ['ids', '1.5'], ['ids', 'x']])).issues, [{ field: 'topics', code: 'pattern' }, { field: 'ids', code: 'type' }, { field: 'ids', code: 'integer' }]);
});

test('optional and multiple are for text and number fields, one at a time, with list bounds only on a multiple one', () => {
  for (const [field, message] of [
    [{ type: 'boolean', optional: true }, /has no rule `optional`/],
    [{ type: 'boolean', multiple: true }, /has no rule `multiple`/],
    [{ type: 'string', optional: true, multiple: true }, /optional or multiple, not both/],
    [{ type: 'string', maxItems: 2 }, /maxItems is for a multiple field/],
    [{ type: 'string', multiple: true, minItems: -1 }, /minItems is not a length/],
    [{ type: 'string', optional: 'yes' }, /optional is true or false/],
  ]) assert.throws(() => action({ f: field }, () => null), message, JSON.stringify(field));
});

// (In dev and preview the action is made by another instance of this module than the one that answers the post: Vite
// loads it again with the action's module, and a build's bundle carries its own copy.)
test('an action made by another instance of isle/server is answered with its pattern checked', async () => {
  const other = await import('../src/server.mjs?another-instance');
  assert.notEqual(other.action, action);
  const coded = other.action({ code: { type: 'string', pattern: '[A-Z]{3}' }, tags: { type: 'string', multiple: true, pattern: '[a-z]+' } }, async input => input);
  const answer = async entries => (await handleAction(post(form(entries), { accept: 'application/json' }), coded)).json();
  assert.deepEqual(await answer([['code', 'ABC'], ['tags', 'a']]), { ok: true, value: { code: 'ABC', tags: ['a'] } });
  assert.deepEqual(await answer([['code', 'abc'], ['tags', 'A']]), { ok: false, issues: [{ field: 'code', code: 'pattern' }, { field: 'tags', code: 'pattern' }] });
});

test('the page names a field by the label its form gives it, and an unknown field by its name', async () => {
  const html = { accept: 'text/html', referer: 'http://site.example/signup' };
  const page = await handleAction(post(form([['email', 'ab'], ['age', '18'], ['code', 'ABC'], ['x', '1']]), html), signup, {}, { email: 'Email address', x: 'Not a field' });
  assert.deepEqual([...(await page.text()).matchAll(/<li>(.*?)<\/li>/g)].map(m => m[1]), [
    'x: is not a field of this form',
    'Email address: must be at least 3 characters',
    'Email address: must be an email address',
  ]);
  const handle = createActionHandler({ x: signup }, { labels: { x: { email: '<b>Email</b>' } } });
  const listed = await (await handle(post(form([['email', 'ab'], ['age', '18'], ['code', 'ABC']]), html))).text();
  assert.match(listed, /<li>&lt;b&gt;Email&lt;\/b&gt;: must be at least 3 characters<\/li>/);
});

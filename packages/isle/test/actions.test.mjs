// Server actions in a .tsrx module: a name imported from a `*.server.ts` module is an action. A form's `action` posts
// to it (also without JavaScript); a handler calls it through a stub (`?isle=action`), so the browser never gets the
// action's module. Anywhere else it is a diagnostic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../src/compiler/index.mjs';

const actionId = (file, name) => `${file}#${name}`;
const run = (body, { imports = "import { signup } from './signup.server.ts';", setup = '' } = {}) => compile(`import { track } from 'isle';
${imports}
export function Signup() @{
  let message = track('');
  ${setup}
  ${body}
}`, '/app/Signup.tsrx', { actionId });
const codes = r => r.diagnostics.map(d => d.code);
const render = async (r, name = 'Signup') => (await import(`data:text/javascript;base64,${Buffer.from(r.server.replace(/^import .*\.server\.ts['"];?$/m, '')).toString('base64')}`))[name]({}, { id: 'm0' });

test('a form\'s action posts to the action, by its id, with method post', async () => {
  const r = run(`<form action={signup}><input name="email" /><button type="submit">Join</button></form>`);
  assert.deepEqual(r.diagnostics, []);
  assert.match(await render(r), /^<form method="post" action="\/__isle\/action\/%2Fapp%2Fsignup\.server\.ts%23signup"[ >]/);
  assert.deepEqual(r.actions, [{ from: './signup.server.ts', name: 'signup', id: '/app/signup.server.ts#signup', labels: {} }]);
});

test('a handler calls the action through the stub; the browser modules never import the action\'s module', () => {
  const r = run(`<form action={signup} onSubmit={async (event) => { const result = await signup(event.target); message.value = result.ok ? 'Thanks' : 'Check the form'; }}>
    <input name="email" />
    <button type="submit">Join</button>
    <output>{message.value}</output>
  </form>`);
  assert.deepEqual(r.diagnostics, []);
  const [handler] = r.handlers.Signup;
  assert.match(handler.code, /import \{ signup \} from "\.\/signup\.server\.ts\?isle=action&n=signup";/);
  for (const code of [r.client.Signup, ...r.handlers.Signup.map(h => h.code)]) assert.doesNotMatch(code, /from ['"]\.\/signup\.server\.ts['"]/);
});

test('an action imported under another name keeps its own in the stub', () => {
  const r = run(`<form action={join} onSubmit={async (event) => { await join(event.target); message.value = 'sent'; }}><button type="submit">Join</button></form>`,
    { imports: "import { signup as join } from './signup.server.ts';" });
  assert.deepEqual(r.diagnostics, []);
  assert.match(r.handlers.Signup[0].code, /import \{ signup as join \} from "\.\/signup\.server\.ts\?isle=action&n=signup";/);
  assert.deepEqual(r.actions.map(a => a.id), ['/app/signup.server.ts#signup']);
});

test('an action anywhere but a form\'s action and a handler is a diagnostic', () => {
  assert.deepEqual(codes(run(`<p>{String(signup)}</p>`)), ['E_ISLE_ACTION_PLACE']);
  assert.deepEqual(codes(run(`<div title={signup}></div>`)), ['E_ISLE_ACTION_PLACE']);
  assert.deepEqual(codes(run(`<p>{label}</p>`, { setup: 'const label = signup.name;' })), ['E_ISLE_ACTION_PLACE']);
  // the form decides how it posts: a method beside an action is a diagnostic
  assert.deepEqual(codes(run(`<form action={signup} method="get"><button type="submit">Go</button></form>`)), ['E_ISLE_ACTION_FORM']);
  // a namespace import names no action
  assert.deepEqual(codes(run(`<p>x</p>`, { imports: "import * as actions from './signup.server.ts';" })), ['E_ISLE_ACTION_IMPORT']);
});

test('the labels of a form\'s fields go with its action, for the page a refused post without JavaScript gets', () => {
  const r = run(`<form action={signup}>
    <label for="email">Email   address</label><input id="email" name="email" />
    <label><input name="weekly" type="checkbox" /><span>Weekly</span> digest</label>
    <input name="code" aria-label="Invite code" />
    <label><input name="topics" type="checkbox" value="css" />CSS</label><label><input name="topics" type="checkbox" value="js" />JavaScript</label>
    <label for="nick">{message.value}</label><input id="nick" name="nick" />
    <input name="age" />
    <button type="submit">Join</button>
  </form>`);
  assert.deepEqual(r.diagnostics, []);
  // Static text only; a field with two labels (topics) or none keeps its name.
  assert.deepEqual(r.actions, [{ from: './signup.server.ts', name: 'signup', id: '/app/signup.server.ts#signup', labels: { email: 'Email address', weekly: 'Weekly digest', code: 'Invite code' } }]);
  const two = run(`<section><form action={signup}><label for="a">Email</label><input id="a" name="email" /></form><form action={signup}><label for="b">Mail</label><input id="b" name="email" /></form></section>`);
  assert.deepEqual(two.diagnostics, []);
  assert.deepEqual(two.actions[0].labels, {});
});

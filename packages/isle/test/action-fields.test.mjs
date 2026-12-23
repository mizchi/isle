// The inputs of a form whose action is a server action take their constraints from the action's schema, so the
// browser asks for what the server checks, and an input the server would refuse is a diagnostic.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileModules } from '../src/compiler/graph.mjs';

const SERVER = `import { action } from 'isle/server';
const contact = { type: 'string', maxLength: 200 } as const;
export const signup = action({
  email: { type: 'string', minLength: 3, maxLength: 80, format: 'email' },
  age: { type: 'number', min: 18, max: 130, integer: true },
  height: { type: 'number', min: 0.5 },
  code: { type: 'string', pattern: '[A-Z]{3}' },
  note: contact,
  accepted: { type: 'boolean' },
}, async input => input);
export const profile = action({
  phone: { type: 'string', optional: true, minLength: 3, maxLength: 20 },
  age: { type: 'number', optional: true, min: 18 },
  topics: { type: 'string', multiple: true, maxItems: 2, pattern: '[a-z]+' },
  lang: { type: 'string', multiple: true },
}, async input => input);
export const opaque = action(makeSchema(), async input => input);
function makeSchema() { return { email: { type: 'string' } }; }
`;
const page = (form, imports = "import { signup } from './signup.server.ts';") => `import { track } from 'isle';
${imports}
export function Signup() @{
  let message = track('');
  ${form}
}`;
const compileWith = async (form, imports) => compileModules('/app/Signup.tsrx', {
  read: async file => ({ '/app/signup.server.ts': SERVER, '/app/Signup.tsrx': page(form, imports) })[file] ?? Promise.reject(new Error(`no ${file}`)),
});
const render = async ({ modules }) => {
  const { server } = modules.get('/app/Signup.tsrx').result;
  return (await import(`data:text/javascript;base64,${Buffer.from(server.replace(/^import .*\.server\.ts['"];?$/m, '')).toString('base64')}`)).Signup({}, { id: 'm0' });
};
const tagOf = (html, name) => new RegExp(`<(?:input|textarea|select)[^>]* name="${name}"[^>]*>`).exec(html)?.[0];

test('each input takes the constraints of its field: what the browser asks for is what the server checks', async () => {
  const out = await compileWith(`<form action={signup}>
    <input name="email" />
    <input name="age" />
    <input name="height" type="number" />
    <input name="code" />
    <textarea name="note"></textarea>
    @if (message.value === '') { <input name="accepted" /> }
    <button type="button" onClick={() => message.value = 'x'}>Hide</button>
    <button type="submit">Join</button>
  </form>`);
  assert.deepEqual(out.diagnostics, []);
  const html = await render(out);
  assert.equal(tagOf(html, 'email'), '<input name="email" type="email" required minlength="3" maxlength="80">');
  // A number field is never empty on the server (an empty string is not a number); a decimal one takes any step.
  assert.equal(tagOf(html, 'age'), '<input name="age" type="number" required min="18" max="130" step="1">');
  assert.equal(tagOf(html, 'height'), '<input name="height" type="number" required min="0.5" step="any">');
  assert.equal(tagOf(html, 'code'), '<input name="code" pattern="[A-Z]{3}">');
  // A field written as a const of the server module is read too; an empty textarea is a valid string.
  assert.equal(tagOf(html, 'note'), '<textarea name="note" maxlength="200">');
  // Inside a region (re-rendered in the browser) as well.
  assert.equal(tagOf(html, 'accepted'), '<input name="accepted" type="checkbox">');
  const client = await import(`data:text/javascript;base64,${Buffer.from(out.modules.get('/app/Signup.tsrx').result.client.Signup).toString('base64')}`);
  assert.deepEqual(client.b[0][4](['']), [0, '<input name="accepted" type="checkbox">']);
});

test('an input the server would refuse, a constraint written twice and a schema that is not literal are diagnostics', async () => {
  const codes = async (form, imports) => (await compileWith(form, imports)).diagnostics.map(d => [d.code, d.line]);
  assert.deepEqual(await codes(`<form action={signup}>
    <input name="nickname" />
  </form>`), [['E_ISLE_ACTION_FIELD', 6]]);
  assert.deepEqual(await codes(`<form action={signup}>
    <input name="email" maxlength="80" />
  </form>`), [['E_ISLE_ACTION_ATTRIBUTE', 6]]);
  assert.deepEqual(await codes(`<form action={signup}>
    <input name="email" type="text" />
  </form>`), [['E_ISLE_ACTION_ATTRIBUTE', 6]]);
  assert.deepEqual(await codes(`<form action={opaque}>
    <input name="email" />
  </form>`, "import { opaque } from './signup.server.ts';"), [['E_ISLE_ACTION_SCHEMA', 5]]);
  // The type the schema gives may be written; inputs outside the form and named by an expression are left alone.
  assert.deepEqual(await codes(`<div>
    <form action={signup}><input name="email" type="email" /><input name={message.value} /></form>
    <input name="nickname" />
  </div>`), []);
});

test('an optional field asks for nothing when empty, and a multiple one is a group of choices or a select with multiple', async () => {
  const out = await compileWith(`<form action={profile}>
    <input name="phone" />
    <input name="age" />
    <input name="topics" type="checkbox" value="css" />
    <input name="topics" type="checkbox" value="js" />
    <select name="lang"><option>en</option><option>ja</option></select>
  </form>`, "import { profile } from './signup.server.ts';");
  assert.deepEqual(out.diagnostics, []);
  const html = await render(out);
  // HTML's minlength does not apply to an empty value, as the optional field is not checked when empty.
  assert.equal(tagOf(html, 'phone'), '<input name="phone" minlength="3" maxlength="20">');
  assert.equal(tagOf(html, 'age'), '<input name="age" type="number" min="18" step="any">');
  assert.deepEqual([...html.matchAll(/<input[^>]* name="topics"[^>]*>/g)].map(m => m[0]), ['<input name="topics" type="checkbox" value="css">', '<input name="topics" type="checkbox" value="js">']);
  assert.equal(tagOf(html, 'lang'), '<select name="lang" multiple>');
});

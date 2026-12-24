// A build emits the actions a page posts to as a server module beside the client output, not in it: a server of
// one's own answers the posts with it, and preview runs it in place of the source.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'vite';

const config = fileURLToPath(new URL('../examples/newsletter/vite.config.mjs', import.meta.url));
const files = dir => readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath, e.name));

test('a build emits the actions as a server module beside the client output, which answers the form\'s posts', async () => {
  const out = mkdtempSync(join(tmpdir(), 'isle-actions-'));
  await build({ configFile: config, logLevel: 'silent', build: { outDir: join(out, 'dist'), emptyOutDir: true } });
  const html = readFileSync(join(out, 'dist', 'index.html'), 'utf8');
  const id = /action="\/__isle\/action\/([0-9a-f]{16})"/.exec(html)?.[1];
  assert.ok(id, html);
  const server = join(out, 'dist-server', 'actions.mjs');
  assert.ok(existsSync(server), `no ${server}`);
  const { actions, handle } = await import(pathToFileURL(server).href);
  assert.deepEqual(Object.keys(actions), [id]);
  const body = new FormData();
  body.append('email', 'g@h.example');
  const response = await handle(new Request(`http://127.0.0.1/__isle/action/${id}`, { method: 'POST', body, headers: { accept: 'application/json' } }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).value.email, 'g@h.example');
  assert.equal(await handle(new Request('http://127.0.0.1/', { method: 'POST', body })), undefined);
  // The labels the form gives go with it: the page a refused post without JavaScript gets names the field by its label.
  const { labels } = await import(pathToFileURL(server).href);
  assert.deepEqual(labels, { [id]: { email: 'Email', weekly: 'Weekly digest' } });
  const refused = new FormData();
  refused.append('email', 'nope');
  const page = await handle(new Request(`http://127.0.0.1/__isle/action/${id}`, { method: 'POST', body: refused, headers: { accept: 'text/html' } }));
  assert.match(await page.text(), /<li>Email: must be an email address<\/li>/);
  // The action's code is in the server module only.
  assert.match(readFileSync(server, 'utf8'), /subscribers\.push\(email\)/);
  assert.deepEqual(files(join(out, 'dist')).filter(f => /subscribers/.test(readFileSync(f, 'utf8'))), []);
});

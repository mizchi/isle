// The Vite plugin's actionContext makes, per request, what each action gets beside the request: in dev from the
// action's source, and in preview from the server module the build emitted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, createServer, preview } from 'vite';
import { isle } from '../src/vite.mjs';

const root = fileURLToPath(new URL('./fixtures/context/', import.meta.url));
const config = outDir => ({
  configFile: false, root, logLevel: 'silent',
  plugins: [isle({ entry: join(root, 'Who.tsrx'), mounts: [{ component: 'Who' }], actionContext: request => ({ user: request.headers.get('x-user') ?? undefined }) })],
  build: { outDir, emptyOutDir: true },
});
const ask = async (base, headers = {}) => {
  const html = await (await fetch(base)).text();
  const path = /action="([^"]+)"/.exec(html)[1];
  const body = new FormData();
  body.append('note', 'hi');
  const r = await fetch(new URL(path, base), { method: 'POST', body, headers: { accept: 'application/json', ...headers } });
  return [r.status, await r.json()];
};

test('dev and preview give each action the context the plugin makes from the request, and the labels of its form', async () => {
  const outDir = join(mkdtempSync(join(tmpdir(), 'isle-context-')), 'dist');
  await build(config(outDir));
  for (const start of [() => createServer({ ...config(outDir), server: { port: 4396, strictPort: true } }).then(s => s.listen()), () => preview({ ...config(outDir), preview: { port: 4397, strictPort: true } })]) {
    const server = await start();
    try {
      const base = server.resolvedUrls.local[0];
      assert.deepEqual(await ask(base), [401, { ok: false, error: 'unauthenticated' }], base);
      assert.deepEqual(await ask(base, { 'x-user': 'ada' }), [200, { ok: true, value: 'ada: hi' }], base);
      // The page a refused post without JavaScript gets names the field by the label its form gives it.
      const path = /action="([^"]+)"/.exec(await (await fetch(base)).text())[1];
      const refused = await fetch(new URL(path, base), { method: 'POST', body: new FormData(), headers: { accept: 'text/html' } });
      assert.match(await refused.text(), /<li>Note: is required<\/li>/, base);
    } finally {
      await (server.close ? server.close() : server.httpServer.close());
    }
  }
});

import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { isle } from 'isle/vite';
import { createVerissCheck } from 'isle/check';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [isle({ entry: fileURLToPath(new URL('./Feed.tsrx', import.meta.url)), mounts: [{ component: 'Feed' }, { component: 'Archive' }, { component: 'Later' }], check: createVerissCheck() })],
  server: { host: '127.0.0.1', port: 4300, strictPort: true },
  preview: { host: '127.0.0.1', port: 4301, strictPort: true },
  build: { outDir: 'dist', emptyOutDir: true },
});

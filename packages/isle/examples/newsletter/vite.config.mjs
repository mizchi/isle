import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { isle } from 'isle/vite';
import { createVerissCheck } from 'isle/check';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [isle({ entry: fileURLToPath(new URL('./Newsletter.tsrx', import.meta.url)), mounts: [{ component: 'Newsletter' }], check: createVerissCheck() })],
  server: { host: '127.0.0.1', port: 4298, strictPort: true },
  preview: { host: '127.0.0.1', port: 4299, strictPort: true },
  build: { outDir: 'dist', emptyOutDir: true },
});

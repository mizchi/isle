import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { isle } from 'isle/vite';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [isle({ entry: fileURLToPath(new URL('./Page.tsrx', import.meta.url)), mounts: [{ component: 'Page' }] })],
  server: { host: '127.0.0.1', port: 4292, strictPort: true },
  preview: { host: '127.0.0.1', port: 4293, strictPort: true },
  build: { outDir: 'dist', emptyOutDir: true },
});

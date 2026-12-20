import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { isle } from 'isle/vite';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [isle({ entry: fileURLToPath(new URL('./Resume.tsrx', import.meta.url)), mounts: [{ component: 'Resume' }] })],
  server: { host: '127.0.0.1', port: 4284, strictPort: true },
  preview: { host: '127.0.0.1', port: 4285, strictPort: true },
  build: { outDir: 'dist', emptyOutDir: true },
});

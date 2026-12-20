import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { isle } from 'isle/vite';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [isle({ entry: fileURLToPath(new URL('./Choice.tsrx', import.meta.url)), mounts: [{ component: 'Choice', props: { input: '1' } }] })],
  server: { host: '127.0.0.1', port: 4288, strictPort: true },
  preview: { host: '127.0.0.1', port: 4289, strictPort: true },
  build: { outDir: 'dist', emptyOutDir: true },
});

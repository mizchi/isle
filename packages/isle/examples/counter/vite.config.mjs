import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { isle } from 'isle/vite';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [isle({
    entry: fileURLToPath(new URL('./Counter.tsrx', import.meta.url)),
    mounts: [{ component: 'Counter', props: { initial: 37 } }, { component: 'Counter', props: { initial: 5 } }],
  })],
  server: { host: '127.0.0.1', port: 4280, strictPort: true },
  preview: { host: '127.0.0.1', port: 4281, strictPort: true },
  build: { outDir: 'dist', emptyOutDir: true },
});

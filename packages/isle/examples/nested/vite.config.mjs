import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { isle } from 'isle/vite';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [isle({
    entry: fileURLToPath(new URL('./Nested.tsrx', import.meta.url)),
    mounts: [{ component: 'Page', props: { seed: 5 } }, { component: 'Parent', props: { initial: 3 } }, { component: 'Host' }],
  })],
  server: { host: '127.0.0.1', port: 4286, strictPort: true },
  preview: { host: '127.0.0.1', port: 4287, strictPort: true },
  build: { outDir: 'dist', emptyOutDir: true },
});

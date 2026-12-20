import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { isle } from 'isle/vite';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [isle({
    entry: fileURLToPath(new URL('./List.tsrx', import.meta.url)),
    mounts: [{ component: 'List', props: { initial: [{ id: 'a', title: 'Read the ADR' }, { id: 'b', title: 'Write a test' }, { id: 'c', title: 'Ship the core' }] } }],
  })],
  server: { host: '127.0.0.1', port: 4282, strictPort: true },
  preview: { host: '127.0.0.1', port: 4283, strictPort: true },
  build: { outDir: 'dist', emptyOutDir: true },
});

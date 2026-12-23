import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { isle } from 'isle/vite';
import { createVerissCheck } from 'isle/check';

const initial = [
  { id: 'm1', from: 'Aiko', subject: 'Review the layout contracts', unread: true },
  { id: 'm2', from: 'Ben', subject: 'Lunch on Friday', unread: false },
  { id: 'm3', from: 'Chen', subject: 'The summaries are incremental now', unread: true },
];

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  // The layout check is the build's gate: anything but verified stops it.
  plugins: [isle({ entry: fileURLToPath(new URL('./Inbox.tsrx', import.meta.url)), mounts: [{ component: 'Inbox', props: { initial } }], check: createVerissCheck() })],
  server: { host: '127.0.0.1', port: 4294, strictPort: true },
  preview: { host: '127.0.0.1', port: 4295, strictPort: true },
  build: { outDir: 'dist', emptyOutDir: true },
});

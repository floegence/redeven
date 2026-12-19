import { build } from 'esbuild';
import path from 'node:path';

// Only the Node adapter and SDK belong in the Runtime. Never ship a second
// Claude executable or make this server-side code a browser asset.
const models = path.resolve(import.meta.dirname, '../../../ai/worker_models');
await build({
  entryPoints: [path.join(models, 'claude.mjs')],
  outfile: path.join(models, 'claude.bundle.mjs'),
  nodePaths: [path.resolve(import.meta.dirname, '../node_modules')],
  platform: 'node',
  format: 'esm',
  bundle: true,
});

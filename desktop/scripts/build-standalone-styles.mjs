import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { standaloneAppearance } from '../../scripts/standalone_appearance.mjs';

const { desktopSource: source } = await standaloneAppearance(build, createRequire(import.meta.url).resolve);
const target = new URL('../src/shared/floeStandaloneStyles.generated.ts', import.meta.url);
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== source) throw new Error('floeStandaloneStyles.generated.ts is stale');
} else writeFileSync(target, source);

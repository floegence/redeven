import { open, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { PORTABLE_THEME_LIMIT, readPortableShellTheme } from '@floegence/floe-webapp-core/themes';
import { exportRedevenPreset, redevenShellPresets } from '../../../../desktop/src/shared/appearanceFields';
import { readRedevenTheme } from '../../../../desktop/src/shared/customShellThemes';
import { themeAuthoringSchema } from '../../../../desktop/src/shared/themeAuthoringSchema';

async function readTheme(path: string, reader = readRedevenTheme) {
  const file = await open(path, 'r');
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > PORTABLE_THEME_LIMIT) throw new Error('Expected a regular theme file of at most 128 KiB');
    const buffer = Buffer.alloc(PORTABLE_THEME_LIMIT + 1);
    let size = 0;
    while (size < buffer.length) {
      const { bytesRead } = await file.read(buffer, size, buffer.length - size);
      if (!bytesRead) break;
      size += bytesRead;
    }
    return reader(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, size)));
  } finally { await file.close(); }
}

async function run([command, ...args]: string[]) {
  if (command === 'schema' && !args.length) return themeAuthoringSchema;
  if (command === 'list' && !args.length) return redevenShellPresets.map(({ name, mode }) => ({preset: name, mode}));
  if (command === 'export' && args.length === 3 && ['--preset', '--file'].includes(args[0])) {
    const [source, input, output] = args;
    if (!output.endsWith('.floe-theme.json')) throw new Error('Expected an output ending in .floe-theme.json');
    const preset = source === '--preset' && redevenShellPresets.find(entry => entry.name === input);
    if (source === '--preset' && !preset) throw new Error('Unknown preset; see theme list');
    const document = preset ? exportRedevenPreset(preset) : await readTheme(input, readPortableShellTheme);
    await writeFile(output, JSON.stringify(document, null, 2) + '\n', {flag: 'wx', mode: 0o600});
    return {status: 'exported', path: resolve(output), name: document.name, mode: document.mode};
  }
  if ((command === 'validate' || command === 'import') && args.length === 1) {
    const path = resolve(args[0]);
    if (command === 'import' && !path.endsWith('.floe-theme.json')) throw new Error('Expected a .floe-theme.json file');
    const {name, mode} = await readTheme(path);
    return {status: command === 'import' ? 'ready_for_user_import' : 'valid', path, name, mode};
  }
  throw new Error('Invalid arguments; see redeven theme --help');
}

try { console.log(JSON.stringify(await run(process.argv.slice(2)))); }
catch (error) { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; }

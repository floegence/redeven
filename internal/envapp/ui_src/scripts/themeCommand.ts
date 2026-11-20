import { link, open, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { isAbsolute, join, resolve } from 'node:path';
import { themeImportFilename } from '../src/ui/flower/themeImportRequest';
import { PORTABLE_THEME_LIMIT, readPortableShellTheme } from '@floegence/floe-webapp-core/themes';
import { exportRedevenPreset, redevenShellPresets } from '../../../../desktop/src/shared/appearanceFields';
import { readRedevenTheme, readThemeLibrary } from '../../../../desktop/src/shared/customShellThemes';
import { themeAuthoringSchema } from '../../../../desktop/src/shared/themeAuthoringSchema';
import { TERMINAL_THEME_DEFINITIONS } from '@floegence/floeterm-terminal-web/semantic';
import { readTerminalTheme, terminalPresetDocument, terminalThemeSchema, terminalThemeSuffix } from '../src/ui/services/terminalThemeDocument';

async function readTheme(path: string, reader: (value: string) => ReturnType<typeof readRedevenTheme | typeof readTerminalTheme>) {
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

async function run(argv: string[]) {
  if (argv.length === 2 && argv[0] === 'validate-library') {
    const chunks: Buffer[] = [];
    let length = 0;
    for await (const chunk of process.stdin) {
      length += chunk.length;
      if (length > 15 * 1024 * 1024) throw new Error('Theme library too large');
      chunks.push(chunk);
    }
    const state = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!Array.isArray(state.library) || state.library.length > 100) throw new Error('Invalid theme collection');
    const shell = argv[1] === 'shell';
    const keys = shell ? ['source', 'light', 'dark', 'library'] : ['selected', 'library'];
    if (Object.keys(state).some(key => !keys.includes(key))) throw new Error('Unknown library field');
    const ids = new Set<string>();
    for (const entry of state.library) {
      if (!/^custom-[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(entry.id) || ids.has(entry.id) || Object.keys(entry).some(key => key !== 'id' && key !== 'document')) throw new Error('Invalid theme entry');
      ids.add(entry.id);
      (shell ? readRedevenTheme : readTerminalTheme)(JSON.stringify(entry.document));
    }
    if (shell) {
      const library = readThemeLibrary(state.library);
      if (!['system','light','dark'].includes(state.source)) throw new Error('Invalid theme source');
      for (const mode of ['light','dark'] as const) if (!library.some(entry => entry.id === state[mode] && entry.document.mode === mode) && !redevenShellPresets.some(preset => preset.name === state[mode] && preset.mode === mode)) throw new Error('Invalid shell theme selection');
    } else if (argv[1] !== 'terminal' || (state.selected !== 'system' && !ids.has(state.selected) && !TERMINAL_THEME_DEFINITIONS.some(preset => preset.id === state.selected))) throw new Error('Invalid terminal selection');
    return {status:'valid'};
  }
  const terminal = argv[0] === 'terminal';
  const [command, ...args] = terminal ? argv.slice(1) : argv;
  const suffix = terminal ? terminalThemeSuffix : '.floe-theme.json';
  if (command === 'schema' && !args.length) return terminal ? terminalThemeSchema : themeAuthoringSchema;
  if (command === 'list' && !args.length) return terminal ? TERMINAL_THEME_DEFINITIONS.map(({id, appearance}) => ({preset:id, mode:appearance})) : redevenShellPresets.map(({ name, mode }) => ({preset: name, mode}));
  if (command === 'export' && args.length === 3 && ['--preset', '--file'].includes(args[0])) {
    const [source, input, output] = args;
    if (!output.endsWith(suffix)) throw new Error(`Expected an output ending in ${suffix}`);
    const preset = terminal ? TERMINAL_THEME_DEFINITIONS.find(entry => entry.id === input) : redevenShellPresets.find(entry => entry.name === input);
    if (source === '--preset' && !preset) throw new Error(`Unknown preset; see theme ${terminal ? 'terminal ' : ''}list`);
    const document = source === '--preset' && preset ? ('appearance' in preset ? terminalPresetDocument(preset) : exportRedevenPreset(preset)) : await readTheme(input, terminal ? readTerminalTheme : readPortableShellTheme);
    await writeFile(output, JSON.stringify(document, null, 2) + '\n', {flag: 'wx', mode: 0o600});
    return {status: 'exported', path: resolve(output), name: document.name, mode: document.mode};
  }
  const requestedImport = command === 'import' && args.length === 3 && args[1] === '--request';
  if (((command === 'validate' || command === 'import') && args.length === 1) || requestedImport) {
    const path = resolve(args[0]);
    if (command === 'import' && !path.endsWith(suffix)) throw new Error(`Expected a ${suffix} file`);
    const doc = await readTheme(path, terminal ? readTerminalTheme : readRedevenTheme);
    const {name, mode} = doc;
    if (requestedImport) {
      const scratch = process.env.FLOWER_SCRATCH_DIR;
      if (!scratch || !isAbsolute(scratch)) throw new Error('A Flower thread scratch directory is required');
      const output = join(scratch, themeImportFilename(args[2], terminal ? 'terminal' : 'appearance'));
      const temporary = join(scratch, `.theme-${randomUUID()}`);
      await writeFile(temporary, JSON.stringify(doc), {flag:'wx', mode:0o600});
      try { await link(temporary, output); } finally { await unlink(temporary); }
      return {status:'queued_for_client_import', request:args[2], name, mode};
    }
    return {status: command === 'import' ? 'ready_for_user_import' : 'valid', path, name, mode};
  }
  throw new Error('Invalid arguments; see redeven theme --help');
}

try { console.log(JSON.stringify(await run(process.argv.slice(2)))); }
catch (error) { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; }

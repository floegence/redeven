import { TERMINAL_THEME_DEFINITIONS, type TerminalThemeColors } from '@floegence/floeterm-terminal-web/semantic';
import terracottaDark from './terracotta-dark.terminal-theme.json';

export type TerminalThemeDocument = {version: 1; kind: 'terminal'; name: string; mode: 'light' | 'dark'; colors: TerminalThemeColors};
export const terminalThemeSuffix = '.terminal-theme.json';
export const terminalThemeRoles = Object.keys(TERMINAL_THEME_DEFINITIONS[0].colors) as (keyof TerminalThemeColors)[];
export const terminalThemeLimit = 16 * 1024;
const hex = /^#[\da-f]{6}(?:[\da-f]{2})?$/i;
export const terminalThemeSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'Redeven terminal theme', type: 'object', additionalProperties: false,
  required: ['version', 'kind', 'name', 'mode', 'colors'], properties: {
    version: {const: 1}, kind: {const: 'terminal'}, name: {type:'string', minLength:1, maxLength:80, description:'Nonblank display name, without control or format characters.'}, mode: {enum:['dark','light'], description:'Appearance group for the palette, independent of the shell mode.'},
    colors: {type:'object', required: terminalThemeRoles, propertyNames:{enum:terminalThemeRoles}, additionalProperties:{type:'string',pattern:'^#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$'}, description:'All 22 colors are required: surface and text, cursor and text under cursor, selected surface and text, eight ANSI colors and their eight bright counterparts. No CSS, references or fonts.'},
  },
};

function record(value: unknown): value is Record<string, unknown> { return !!value && typeof value === 'object' && !Array.isArray(value); }
export function readTerminalTheme(value: unknown): TerminalThemeDocument {
  if (typeof value === 'string') {
    if (value.length > terminalThemeLimit || new TextEncoder().encode(value).length > terminalThemeLimit) throw new Error('16 KiB');
    value = JSON.parse(value);
  }
  if (!record(value) || value.version !== 1 || value.kind !== 'terminal' || Object.keys(value).some(key => !terminalThemeSchema.required.includes(key))) throw new Error('terminal theme');
  if (typeof value.name !== 'string' || !value.name.trim() || value.name.length > 80 || /[\p{Cc}\p{Cf}]/u.test(value.name)) throw new Error('name');
  if (value.mode !== 'dark' && value.mode !== 'light') throw new Error('mode');
  const colors = value.colors;
  if (!record(colors) || Object.keys(colors).length !== terminalThemeRoles.length) throw new Error('colors');
  for (const role of terminalThemeRoles) if (typeof colors[role] !== 'string' || !hex.test(colors[role])) throw new Error(`colors.${role}`);
  return {version:1, kind:'terminal', name:value.name.trim(), mode:value.mode, colors:{...colors} as TerminalThemeColors};
}

const terracotta = readTerminalTheme(terracottaDark);
export const redevenTerminalPresets = [
  ...TERMINAL_THEME_DEFINITIONS,
  { id: 'terracottaDark', label: terracotta.name, appearance: terracotta.mode, colors: terracotta.colors },
] as const;
export type TerminalPreset = typeof redevenTerminalPresets[number];
export function terminalPreset(id: string) {
  return redevenTerminalPresets.find(preset => preset.id === id);
}

export function terminalPresetDocument(preset: TerminalPreset): TerminalThemeDocument {
  return {version:1, kind:'terminal', name:preset.label, mode:preset.appearance, colors:{...preset.colors}};
}

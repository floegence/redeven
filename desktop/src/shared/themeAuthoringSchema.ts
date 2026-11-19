import { PORTABLE_THEME_LIMIT, REQUIRED_SHELL_THEME_TOKENS, shellColorRoles, terminalThemeRoles, type PortableShellTheme } from '@floegence/floe-webapp-core/themes';
import { appearanceFeatures, appearanceParts } from './appearanceFields';

const color = { type: 'string', maxLength: 256 };
const distance = { type: 'number', minimum: -256, maximum: 256 };
const roleMap = (roles: readonly string[]) => ({ type: 'object', propertyNames: { enum: roles }, additionalProperties: color });

const properties = {
  version: { const: 2, description: 'Integer 2. One independent document per mode; no base preset or installation ID.' },
  name: { type: 'string', minLength: 1, maxLength: 80, pattern: '\\S', description: 'Display name, 1 to 80 UTF-16 units, nonblank, without control or format characters.' },
  mode: { enum: ['light', 'dark'], description: 'Either "light" or "dark". Start with a matching mode so surface and text pairs remain readable.' },
  palette: { type: 'object', maxProperties: 256, propertyNames: {pattern: '^[a-z][a-z0-9-]{0,63}$'}, additionalProperties: color,
    description: 'Named reusable colors, up to 256. Start keys with a lowercase letter; follow with lowercase letters, digits or hyphens (64 characters total). Use $name to reuse a color.' },
  colors: { ...roleMap(shellColorRoles), required: REQUIRED_SHELL_THEME_TOKENS.filter(role => shellColorRoles.includes(role)),
    description: 'Semantic role to color. Keys include the -- prefix; references omit it (@foreground). Preserve required keys and existing window recipes. --floe-progress-primary-white-mix takes a percentage, not a color.' },
  shadow: { type: 'array', maxItems: 8, items: { type: 'object', required: ['x', 'y', 'blur', 'spread', 'color'], additionalProperties: false,
    properties: { x: distance, y: distance, blur: {...distance, minimum: 0}, spread: distance, color: {...color, maxLength: 100} } },
    description: 'Ordered array of up to 8 {x, y, blur, spread, color} layers, or [] for none. Distances are numbers in pixels from -256 to 256; blur cannot be negative. Color resolves to hex or supported RGB notation.' },
  editor: { type: 'object', maxProperties: 512, propertyNames: {pattern: '^[a-zA-Z][\\w-]{0,79}(?:\\.[\\w-]{1,80}){1,5}$'}, additionalProperties: color,
    description: 'Map of up to 512 dotted Monaco color IDs (e.g. editor.background) to hex colors or references.' },
  syntax: { type: 'array', maxItems: 512, items: { type: 'object', required: ['token', 'foreground'], additionalProperties: false,
    properties: { token: {type: 'string', pattern: '^[\\w.-]{0,128}$'}, foreground: {...color, maxLength: 128}, fontStyle: {type: 'string', pattern: '^(?:(?:bold|italic|underline|strikethrough)(?: |$)){0,4}$'} } },
    description: 'Ordered array of up to 512 {token, foreground, fontStyle?} rules. Foreground resolves to opaque #RRGGBB. Optional fontStyle combines bold, italic, underline or strikethrough; it only styles syntax.' },
  features: { type: 'array', maxItems: 32, uniqueItems: true, items: {enum: appearanceFeatures}, description: 'Array of distinct appearance feature IDs; [] enables none. Keep unrelated flags.' },
  terminal: { ...roleMap(terminalThemeRoles), description: 'Optional map of terminal roles to hex or references. Use for cursor, selection and ANSI colors.' },
  parts: { ...roleMap(appearanceParts), description: 'Optional map of Redeven component roles to hex or references. Use these for local exceptions, e.g. flower-link, instead of recoloring every surface.' },
} satisfies Record<keyof PortableShellTheme, {description: string} & Record<string, unknown>>;

export const themeAuthoringSchema = {
  $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'Redeven portable theme v2', type: 'object', additionalProperties: false,
  description: `Authoring structure for a .floe-theme.json document (at most ${PORTABLE_THEME_LIMIT / 1024} KiB). Use theme validate for resolved colors, cycles, serialized size and contrast. Interface font family and size are separate preferences.`,
  required: ['version', 'name', 'mode', 'palette', 'colors', 'shadow', 'editor', 'syntax', 'features'], properties,
};

import {
  assertUniqueThemePresetNames,
  builtInShellThemePresets as floePresets,
  readPortableShellTheme,
  resolvePortableShellTheme,
} from '@floegence/floe-webapp-core/themes';
import terracottaLight from './themes/terracotta-light.floe-theme.json';
import terracottaDark from './themes/terracotta-dark.floe-theme.json';

export { BUILT_IN_SHELL_THEME_DEFAULTS, type FloeThemePreset } from '@floegence/floe-webapp-core/themes';

// Ship portable documents without installing anything into the user's library.
export const bundledShellPresets = [
  resolvePortableShellTheme('terracotta-light', readPortableShellTheme(terracottaLight)),
  resolvePortableShellTheme('terracotta-dark', readPortableShellTheme(terracottaDark)),
];
export const builtInShellThemePresets = [...floePresets, ...bundledShellPresets];
assertUniqueThemePresetNames(builtInShellThemePresets);

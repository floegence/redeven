import { useFloeConfig, useTheme } from '@floegence/floe-webapp-core';
import { installClientTheme } from './browserThemeLibrary';
import { ensureTerminalPreferencesInitialized, installTerminalTheme } from './terminalPreferences';
import { readTerminalTheme } from './terminalThemeDocument';
import { readRedevenTheme } from '../../../../../../desktop/src/shared/customShellThemes';
import { requestWorkbenchRenderTransaction } from '../workbench/workbenchRenderBoundary';
import type { ThemeImportKind } from '../flower/themeImportRequest';

export class InvalidThemeDocument extends Error {}

export function useThemeDocumentInstaller() {
  const config = useFloeConfig(), theme = useTheme();
  return async (kind: ThemeImportKind, text: string) => {
    let doc;
    try { doc = kind === 'terminal' ? readTerminalTheme(text) : readRedevenTheme(text); }
    catch (error) { throw new InvalidThemeDocument(String(error)); }
    if (kind === 'terminal') {
      ensureTerminalPreferencesInitialized(config.persist);
      installTerminalTheme(doc);
    } else {
      requestWorkbenchRenderTransaction('theme');
      await installClientTheme(config.config.storage.namespace, doc, (mode, id) => { theme.setShellPreset(id); return theme.shellPresetForMode(mode)?.name === id; });
    }
  };
}

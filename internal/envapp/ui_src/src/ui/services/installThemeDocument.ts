import { installClientTheme } from './personalThemes';
import { installTerminalTheme } from './terminalPreferences';
import { readTerminalTheme } from './terminalThemeDocument';
import { readRedevenTheme } from '../../../../../../desktop/src/shared/customShellThemes';
import { requestWorkbenchRenderTransaction } from '../workbench/workbenchRenderBoundary';
import type { ThemeImportKind } from '../flower/themeImportRequest';

export class InvalidThemeDocument extends Error {}

export function useThemeDocumentInstaller() {
  return async (kind: ThemeImportKind, text: string) => {
    let doc;
    try { doc = kind === 'terminal' ? readTerminalTheme(text) : readRedevenTheme(text); }
    catch (error) { throw new InvalidThemeDocument(String(error)); }
    if (kind === 'terminal') {
      await installTerminalTheme(doc);
    } else {
      requestWorkbenchRenderTransaction('theme');
      await installClientTheme(doc);
    }
  };
}

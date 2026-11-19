import { Show, createSignal } from 'solid-js';
import { useFloeConfig, useTheme } from '@floegence/floe-webapp-core';
import { Button } from '@floegence/floe-webapp-core/ui';
import { Check, Download } from '@floegence/floe-webapp-core/icons';
import { readRedevenTheme } from '../../../../../../desktop/src/shared/customShellThemes';
import { themeStudioLabel } from '../../../../../settings_ui/src/themeStudioLocale';
import { installClientTheme } from '../services/browserThemeLibrary';
import { requestWorkbenchRenderTransaction } from '../workbench/workbenchRenderBoundary';
import { useI18n } from '../i18n';
import { ensureTerminalPreferencesInitialized, installTerminalTheme } from '../services/terminalPreferences';
import { readTerminalTheme } from '../services/terminalThemeDocument';

export default function ThemeImportAction(props: { text: string; active: boolean; terminal?: boolean }) {
  const config = useFloeConfig(), theme = useTheme(), i18n = useI18n();
  const [state, setState] = createSignal<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = createSignal('');
  const install = async () => {
    if (!props.active || state() !== 'idle') return;
    setError('');
    if (props.terminal) {
      let terminal;
      try { terminal = readTerminalTheme(props.text); } catch { setError(themeStudioLabel(i18n.locale(), 'invalid')); return; }
      try { ensureTerminalPreferencesInitialized(config.persist); installTerminalTheme(terminal); setState('saved'); }
      catch { setError(themeStudioLabel(i18n.locale(), 'failed')); }
      return;
    }
    let doc;
    try { doc = readRedevenTheme(props.text); }
    catch { setError(themeStudioLabel(i18n.locale(), 'invalid')); return; }
    setState('saving');
    try {
      requestWorkbenchRenderTransaction('theme');
      await installClientTheme(config.config.storage.namespace, doc, (mode, id) => { theme.setShellPreset(id); return theme.shellPresetForMode(mode)?.name === id; });
      setState('saved');
    } catch { setState('idle'); setError(themeStudioLabel(i18n.locale(), 'failed')); }
  };
  return <div class="flex items-center gap-2 px-3 py-2"><Button size="sm" variant="outline" icon={state() === 'saved' ? Check : Download} disabled={!props.active || state() !== 'idle'} onClick={() => void install()}>{themeStudioLabel(i18n.locale(), state() === 'saved' ? 'imported' : 'import')}</Button><Show when={error()}><span role="alert">{error()}</span></Show></div>;
}

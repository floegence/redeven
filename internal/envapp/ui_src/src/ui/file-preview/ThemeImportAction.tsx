import { Show, createSignal } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import { Check, Download } from '@floegence/floe-webapp-core/icons';
import { themeStudioLabel } from '../../../../../settings_ui/src/themeStudioLocale';
import { InvalidThemeDocument, useThemeDocumentInstaller } from '../services/installThemeDocument';
import { useI18n } from '../i18n';

export default function ThemeImportAction(props: { text: string; active: boolean; terminal?: boolean }) {
  const installDocument = useThemeDocumentInstaller(), i18n = useI18n();
  const [state, setState] = createSignal<'idle' | 'saving' | 'saved'>('idle');
  const [error, setError] = createSignal('');
  const install = async () => {
    if (!props.active || state() !== 'idle') return;
    setError('');
    setState('saving');
    try {
      await installDocument(props.terminal ? 'terminal' : 'appearance', props.text);
      setState('saved');
    } catch (error) { setState('idle'); setError(themeStudioLabel(i18n.locale(), error instanceof InvalidThemeDocument ? 'invalid' : 'failed')); }
  };
  return <div class="flex items-center gap-2 px-3 py-2"><Button size="sm" variant="outline" icon={state() === 'saved' ? Check : Download} disabled={!props.active || state() !== 'idle'} onClick={() => void install()}>{themeStudioLabel(i18n.locale(), state() === 'saved' ? 'imported' : 'import')}</Button><Show when={error()}><span role="alert">{error()}</span></Show></div>;
}

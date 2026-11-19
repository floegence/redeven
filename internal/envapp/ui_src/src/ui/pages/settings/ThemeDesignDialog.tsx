import { Show, createSignal, lazy, onCleanup } from 'solid-js';
import { Dialog } from '@floegence/floe-webapp-core/ui';
import { FlowerTurnLauncherPanel } from '../../../../../../flower_ui/src/FlowerTurnLauncherWindow';
import type { ThemeDesignRequest } from '../../flower/themeExchangeIntent';
import { expectThemeImport } from '../../flower/themeImportDelivery';
import { useThemeDocumentInstaller } from '../../services/installThemeDocument';
import { themeStudioLabel } from '../../../../../../settings_ui/src/themeStudioLocale';
import { useI18n } from '../../i18n';
import { createFlowerTurnLauncherCopy } from '../../flower/turnLauncherCopy';
import { useEnvContext } from '../EnvContext';
import '../../flower-feature.css';

const GuidePreview = lazy(() => import('../../file-markdown/FileMarkdown').then(module => ({default: module.FileMarkdown})));

export default function ThemeDesignDialog(props: { intent: ThemeDesignRequest; close: () => void; openThread: (thread: string) => void }) {
  const env = useEnvContext();
  const installTheme = useThemeDocumentInstaller();
  const i18n = useI18n();
  const [locked, setLocked] = createSignal(false);
  const [reference, setReference] = createSignal<{ title: string; body: string; markdown: boolean }>();
  let live = true;
  onCleanup(() => { live = false; });
  return <Dialog open title={themeStudioLabel(i18n.locale(), 'generate')} closeLabel={i18n.t('common.actions.close')} onOpenChange={open => { if (!open && !locked()) props.close(); }}>
    <FlowerTurnLauncherPanel open autoFocus hideFooter intent={props.intent} copy={createFlowerTurnLauncherCopy(i18n)} onLockedChange={setLocked} onClose={() => { if (!locked()) props.close(); }} onContextAction={async action => {
      if (action.type === 'open_text_context_preview') setReference({title: action.title, body: action.body, markdown: true});
      if (action.type === 'open_attachment_snapshot_preview') {
        const body = await action.file.text();
        if (live) setReference({title: action.title, body, markdown: false});
      }
    }} onSubmit={async input => {
      const scope = () => env.flowerScopeKey?.() ?? env.env_id();
      const origin = scope();
      const accepted = await env.sendFlowerTurn(input);
      if (!live || scope() !== origin) return;
      expectThemeImport(origin, accepted, input.intent.id, props.intent.themeKind, installTheme);
      props.openThread(accepted);
    }} />
    <Show when={reference()}>{snapshot => <Dialog open title={snapshot().title} closeLabel={i18n.t('common.actions.close')} onOpenChange={open => { if (!open) setReference(undefined); }}>
      <Show when={snapshot().markdown} fallback={<pre class="whitespace-pre-wrap break-all text-xs">{snapshot().body}</pre>}><GuidePreview content={snapshot().body} showToc={false} /></Show>
    </Dialog>}</Show>
  </Dialog>;
}

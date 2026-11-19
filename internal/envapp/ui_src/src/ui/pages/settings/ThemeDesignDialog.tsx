import { Show, createSignal, lazy, onCleanup } from 'solid-js';
import { Button, Dialog } from '@floegence/floe-webapp-core/ui';
import { FlowerTurnLauncherPanel } from '../../../../../../flower_ui/src/FlowerTurnLauncherWindow';
import type { FlowerTurnLauncherIntent } from '../../../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { FlowerIcon } from '../../../../../../flower_ui/src/icons/FlowerIcon';
import { themeStudioLabel } from '../../../../../../settings_ui/src/themeStudioLocale';
import { useI18n } from '../../i18n';
import { createFlowerTurnLauncherCopy } from '../../flower/turnLauncherCopy';
import { useEnvContext } from '../EnvContext';
import '../../flower-feature.css';

const GuidePreview = lazy(() => import('../../file-markdown/FileMarkdown').then(module => ({default: module.FileMarkdown})));

export default function ThemeDesignDialog(props: { intent: FlowerTurnLauncherIntent; close: () => void; openThread: (thread: string) => void }) {
  const env = useEnvContext();
  const i18n = useI18n();
  const [locked, setLocked] = createSignal(false);
  const [thread, setThread] = createSignal('');
  const [reference, setReference] = createSignal<{ title: string; body: string; markdown: boolean }>();
  let live = true;
  onCleanup(() => { live = false; });
  return <Dialog open title={themeStudioLabel(i18n.locale(), 'generate')} closeLabel={i18n.t('common.actions.close')} onOpenChange={open => { if (!open && !locked()) props.close(); }}>
    <Show when={thread()} fallback={<FlowerTurnLauncherPanel open autoFocus intent={props.intent} copy={createFlowerTurnLauncherCopy(i18n)} onLockedChange={setLocked} onClose={() => { if (!locked()) props.close(); }} onContextAction={async action => {
      if (action.type === 'open_text_context_preview') setReference({title: action.title, body: action.body, markdown: true});
      if (action.type === 'open_attachment_snapshot_preview') {
        const body = await action.file.text();
        if (live) setReference({title: action.title, body, markdown: false});
      }
    }} onSubmit={async input => {
      const accepted = await env.sendFlowerTurn(input);
      if (live) { setLocked(false); setThread(accepted); }
    }} />}>
      {accepted => <div class="redeven-theme-design-receipt"><p role="status"><FlowerIcon size={20} />{themeStudioLabel(i18n.locale(), 'sent')}</p><Button onClick={() => props.openThread(accepted())}>{themeStudioLabel(i18n.locale(), 'conversation')}</Button></div>}
    </Show>
    <Show when={reference()}>{snapshot => <Dialog open title={snapshot().title} closeLabel={i18n.t('common.actions.close')} onOpenChange={open => { if (!open) setReference(undefined); }}>
      <Show when={snapshot().markdown} fallback={<pre class="whitespace-pre-wrap break-all text-xs">{snapshot().body}</pre>}><GuidePreview content={snapshot().body} showToc={false} /></Show>
    </Dialog>}</Show>
  </Dialog>;
}

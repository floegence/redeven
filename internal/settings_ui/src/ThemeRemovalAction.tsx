import { Show, createEffect, createMemo, createSignal } from 'solid-js';
import { Trash } from '@floegence/floe-webapp-core/icons';
import { Button, Dialog, Select } from '@floegence/floe-webapp-core/ui';
import type { RedevenLocale } from '../../../desktop/src/shared/i18n/localeMeta';
import { themeRemovalLabels, themeStudioLabel } from './themeStudioLocale';

type ThemeEntry = { id: string; document: { name: string; mode: 'light' | 'dark' } };

export function ThemeRemovalAction(props: {
  active: boolean;
  locale: RedevenLocale;
  entries: readonly ThemeEntry[];
  currentID?: string;
  fallbackName: (entry: ThemeEntry) => string | undefined;
  remove: (id: string) => void | Promise<unknown>;
}) {
  const [targetID, setTargetID] = createSignal<string>();
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const target = createMemo(() => props.entries.find(entry => entry.id === targetID()));
  const labels = () => themeRemovalLabels[props.locale];
  const choose = (id?: string) => { setFailed(false); setTargetID(id); };
  createEffect(() => { if (!props.active || !target()) setTargetID(undefined); });
  const confirm = async () => {
    const entry = target();
    if (!props.active || !entry || busy()) return;
    setBusy(true);
    try { await props.remove(entry.id); choose(); }
    catch { setFailed(true); }
    finally { setBusy(false); }
  };
  return <>
    <Show when={props.entries.length}><Button icon={Trash} size="sm" variant="ghost" aria-label={labels().action} title={labels().action} aria-haspopup="dialog" disabled={!props.active || busy()}
      onClick={() => choose(props.entries.find(entry => entry.id === props.currentID)?.id ?? props.entries[0]?.id)} /></Show>
    <Show when={target()}>{entry => <Dialog open title={labels().action} closeLabel={themeStudioLabel(props.locale, 'cancel')} escapeKeyPhase="bubble"
      onOpenChange={open => { if (!open && !busy()) choose(); }} footer={<>
        <Button variant="ghost" disabled={busy()} onClick={() => choose()}>{themeStudioLabel(props.locale, 'cancel')}</Button>
        <Button variant="destructive" loading={busy()} onClick={confirm}>{themeStudioLabel(props.locale, 'remove')}</Button>
      </>}>
      <Show when={props.entries.length > 1} fallback={<strong class="break-words">{entry().document.name}</strong>}>
        <Select ariaLabel={themeStudioLabel(props.locale, 'name')} value={entry().id} disabled={busy()} onChange={choose}
          options={props.entries.map(item => ({ value: item.id, label: item.document.name, description: themeStudioLabel(props.locale, item.document.mode) }))} />
      </Show>
      <Show when={props.fallbackName(entry())}>{name => <p class="mt-2 text-sm text-muted-foreground">{labels().fallback.replace('{name}', () => name())}</p>}</Show>
      <Show when={failed()}><p role="alert" class="mt-2 text-sm text-destructive">{labels().failed}</p></Show>
    </Dialog>}</Show>
  </>;
}

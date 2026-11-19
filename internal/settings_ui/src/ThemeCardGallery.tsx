import { For, Show, createEffect, createMemo, createSignal, createUniqueId, type JSX } from 'solid-js';
import { Trash } from '@floegence/floe-webapp-core/icons';
import { Button, Dialog } from '@floegence/floe-webapp-core/ui';
import type { RedevenLocale } from '../../../desktop/src/shared/i18n/localeMeta';
import { themeRemovalLabels, themeStudioLabel } from './themeStudioLocale';
import './theme-card-gallery.css';

type ThemeEntry = { id: string; document: { name: string; mode: 'light' | 'dark' } };

export function ThemeCardGallery(props: {
  active: boolean;
  locale: RedevenLocale;
  entries: readonly ThemeEntry[];
  children: JSX.Element;
  fallbackName: (entry: ThemeEntry) => string | undefined;
  remove?: (id: string) => void | Promise<unknown>;
}) {
  const scope = createUniqueId();
  let gallery!: HTMLDivElement;
  const anchor = (index: number) => `--theme-${scope}-${index}`;
  const [targetID, setTargetID] = createSignal<string>();
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const target = createMemo(() => props.entries.find(entry => entry.id === targetID()));
  const labels = () => themeRemovalLabels[props.locale];
  const choose = (id?: string) => { setFailed(false); setTargetID(id); };
  createEffect(() => { if (!props.active || !target()) setTargetID(undefined); });
  const confirm = async () => {
    const entry = target();
    if (!props.active || !entry || busy() || !props.remove) return;
    setBusy(true);
    try {
      await props.remove(entry.id); choose();
      if (props.active && gallery.isConnected && document.activeElement === document.body) {
        gallery.querySelector<HTMLElement>('[data-theme-preset][aria-checked="true"], input[type="radio"]:checked')?.focus({ preventScroll: true });
      }
    }
    catch { setFailed(true); }
    finally { setBusy(false); }
  };
  return <div ref={gallery} data-theme-card-gallery={scope}>
    {props.children}
    <Show when={props.remove && props.entries.length}>
      <style>{props.entries.map((entry, index) => `[data-theme-card-gallery="${scope}"] [data-theme-preset="${CSS.escape(entry.id)}"]{anchor-name:${anchor(index)}}`).join('\n')}</style>
      <For each={props.entries}>{(entry, index) => <Button class="redeven-theme-card-remove" style={{ 'position-anchor': anchor(index()) } as JSX.CSSProperties}
        icon={Trash} size="sm" variant="outline" aria-label={`${labels().action}: ${entry.document.name}`} title={`${labels().action}: ${entry.document.name}`} aria-haspopup="dialog"
        disabled={!props.active || busy()} onClick={() => { if (props.active && !busy()) choose(entry.id); }} />}</For>
    </Show>
    <Show when={target()}>{entry => <Dialog open title={labels().action} closeLabel={themeStudioLabel(props.locale, 'cancel')} escapeKeyPhase="bubble"
      onOpenChange={open => { if (!open && !busy()) choose(); }} footer={<>
        <Button variant="ghost" disabled={busy()} onClick={() => choose()}>{themeStudioLabel(props.locale, 'cancel')}</Button>
        <Button variant="destructive" loading={busy()} onClick={confirm}>{themeStudioLabel(props.locale, 'remove')}</Button>
      </>}>
      <strong class="break-words">{entry().document.name}</strong>
      <Show when={props.fallbackName(entry())}>{name => <p class="mt-2 text-sm text-muted-foreground">{labels().fallback.replace('{name}', () => name())}</p>}</Show>
      <Show when={failed()}><p role="alert" class="mt-2 text-sm text-destructive">{labels().failed}</p></Show>
    </Dialog>}</Show>
  </div>;
}

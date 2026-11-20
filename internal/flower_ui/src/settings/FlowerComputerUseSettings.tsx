import { Button, SettingRow, SettingsList, Switch } from '@floegence/floe-webapp-core/ui';
import { Show, createResource, createSignal, onCleanup, type JSX } from 'solid-js';
import type { FlowerSurfaceAdapter } from '../contracts/flowerSurfaceContracts';
import type { FlowerSurfaceCopy } from '../copy';

export function FlowerComputerUseSettings(props: {
  adapter: Pick<FlowerSurfaceAdapter, 'loadSettings' | 'saveComputerUseEnabled' | 'canMutate'>;
  copy: FlowerSurfaceCopy; active: boolean; root: boolean; canEdit: boolean; revision?: number;
  onChanged: () => void; unavailable: string; children: JSX.Element;
}) {
  const lifetime = new AbortController();
  onCleanup(() => lifetime.abort());
  const [enabled, { mutate, refetch }] = createResource(() => props.active ? props.revision ?? 0 : false, async () =>
    (await props.adapter.loadSettings(true, lifetime.signal)).defaults.computer_use_enabled !== false);
  const [pending, setPending] = createSignal<boolean>();
  const [error, setError] = createSignal('');
  const canSave = () => props.active && props.root && props.canEdit && props.adapter.canMutate !== false && !!props.adapter.saveComputerUseEnabled && !enabled.loading && pending() === undefined;
  const save = async (value: boolean) => {
    if (!canSave() || lifetime.signal.aborted) return;
    setPending(value); setError('');
    try {
      const result = await props.adapter.saveComputerUseEnabled!(value);
      if (!lifetime.signal.aborted) { mutate(result.defaults.computer_use_enabled !== false); props.onChanged(); }
    } catch (cause) {
      if (!lifetime.signal.aborted) { setError(cause instanceof Error ? cause.message : String(cause)); void refetch(); }
    } finally { if (!lifetime.signal.aborted) setPending(undefined); }
  };
  return <Show when={!enabled.error} fallback={<><p role="alert">{String(enabled.error)}</p><Button onClick={() => void refetch()}>{props.copy.chat.handlerRetry}</Button></>}>
    <Show when={enabled() !== undefined} fallback={<p role="status">{props.copy.chat.loadingSettings}</p>}>
      <Show when={props.root}>
        <SettingsList data-flower-computer-use-settings><SettingRow title={props.copy.settings.computerUseLabel} control={
          <Switch aria-label={props.copy.settings.computerUseLabel} checked={pending() ?? enabled()} disabled={!canSave()} onChange={value => void save(value)} />
        } /></SettingsList>
        <Show when={error()}><p role="alert" class="text-xs text-destructive">{error()}</p></Show>
      </Show>
      <Show when={enabled() && pending() !== false} fallback={<Show when={!props.root}><p role="alert">{props.unavailable}</p></Show>}>{props.children}</Show>
    </Show>
  </Show>;
}

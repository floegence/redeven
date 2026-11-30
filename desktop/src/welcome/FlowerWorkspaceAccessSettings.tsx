import {Button} from '@floegence/floe-webapp-core/ui';
import {createSignal, For, onCleanup, onMount, Show} from 'solid-js';
import type {DesktopRuntimeTargetID} from '../shared/desktopRuntimePlacement';
import type {DesktopI18n} from '../shared/i18n';
import type {FlowerAccessMode, FlowerWorkspaceAccess} from '../shared/runtimeCloud';
import type {RuntimeServiceCloudLinkBinding} from '../shared/runtimeService';

export function FlowerWorkspaceAccessSettings(props: Readonly<{
  targetID: DesktopRuntimeTargetID; binding: RuntimeServiceCloudLinkBinding; i18n: DesktopI18n; onBack: () => void;
}>) {
  const t = props.i18n.t;
  const [preview, setPreview] = createSignal<FlowerWorkspaceAccess>();
  const [selection, setSelection] = createSignal<FlowerAccessMode>();
  const [plugins, setPlugins] = createSignal(false);
  const [busy, setBusy] = createSignal(false), [error, setError] = createSignal(''), [saved, setSaved] = createSignal(false);
  let disposed = false;
  onCleanup(() => { disposed = true; });

  function matches(access: FlowerWorkspaceAccess) {
    const expected = props.binding, actual = access.binding;
    return expected.local_environment_public_id === actual.runtime_public_id && expected.cloud_origin === access.cloud_origin
      && expected.env_public_id === actual.env_public_id && expected.cloud_id === actual.cloud_id && expected.binding_generation === actual.generation;
  }

  function canSave() {
    const previous = preview(), mode = selection();
    if (!previous || !mode || !matches(previous) || busy()) return false;
    if (!previous.can_grant && ((mode !== previous.mode && mode !== 'off') || (plugins() && !previous.plugins))) return false;
    return mode !== previous.mode || plugins() !== previous.plugins;
  }

  async function request(save: boolean) {
    const previous = preview(), mode = selection(), sharePlugins = plugins();
    if (busy() || save && !canSave()) return;
    setBusy(true); setError(''); setSaved(false);
    try {
      const result = await window.redevenDesktopLauncher?.performAction({kind: 'manage_runtime_cloud', runtime_target_id: props.targetID,
        ...(save && previous && mode ? {operation: 'set_workspace_access', expected_version: previous.version, mode, plugins: sharePlugins} as const : {operation: 'get_workspace_access'} as const)});
      if (disposed) return;
      const access = result?.ok ? result.flower_workspace_access : undefined;
      if (!result?.ok || !access || !matches(access) || save && (access.mode !== mode || access.plugins !== sharePlugins || access.version === previous?.version)) {
        setPreview(undefined); setSelection(undefined);
        setError(t(result?.cloud_error_code === 'FLOWER_ACCESS_CHANGED' ? 'flowerWorkspace.changed' : 'flowerWorkspace.unverified'));
        return;
      }
      setPreview(access); setSelection(access.mode); setPlugins(access.plugins); setSaved(save);
    } catch {
      if (!disposed) { setPreview(undefined); setSelection(undefined); setError(t('flowerWorkspace.unverified')); }
    } finally { if (!disposed) setBusy(false); }
  }

  onMount(() => { void request(false); });
  return <section class="space-y-4" aria-label={t('flowerWorkspace.title')} aria-busy={busy()}>
    <Show when={preview()}>{access => <>
      <div class="space-y-1 text-sm"><strong class="break-all">{access().cloud_origin}</strong>
        <p class="break-all text-muted-foreground">{t('flowerWorkspace.audience', {namespace: access().binding.namespace_public_id})}</p>
      </div>
      <p class="text-sm text-muted-foreground">{t('flowerWorkspace.scope')}</p>
      <fieldset class="flex flex-col gap-2" disabled={busy()}><legend class="sr-only">{t('flowerWorkspace.title')}</legend>
        <For each={['off','read','collaborate'] as const}>{mode => <label class={`flex items-center gap-2 ${mode !== 'off' && !access().can_grant ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
          <input type="radio" name="flower-workspace-access" value={mode} checked={selection() === mode} disabled={mode !== 'off' && !access().can_grant}
            onChange={() => { setSelection(mode); setSaved(false); }}/>{t(`flowerWorkspace.${mode}`)}
        </label>}</For>
      </fieldset>
      <label class={`flex items-center gap-2 ${busy() || !access().can_grant && !access().plugins ? 'cursor-not-allowed' : 'cursor-pointer'}`}>
        <input type="checkbox" checked={plugins()} disabled={busy() || !access().can_grant && !access().plugins}
          onChange={event => { setPlugins(event.currentTarget.checked); setSaved(false); }}/>{t('flowerWorkspace.plugins')}
      </label>
      <Show when={!access().can_grant}><p role="status" class="text-sm text-warning">{t('flowerWorkspace.inactive')}</p></Show>
    </>}</Show>
    <Show when={busy()}><p role="status">{t('flowerWorkspace.checking')}</p></Show>
    <Show when={saved()}><p role="status">{t('flowerWorkspace.saved')}</p></Show>
    <Show when={error()}><p role="alert" class="text-error">{error()}</p></Show>
    <div class="flex flex-wrap justify-end gap-2"><Button variant="ghost" onClick={props.onBack}>{t('common.back')}</Button>
      <Button variant="outline" disabled={busy()} onClick={() => void request(false)}>{t('common.refresh')}</Button>
      <Button disabled={!canSave()} onClick={() => void request(true)}>{t('common.save')}</Button>
    </div>
  </section>;
}

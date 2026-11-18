import { For, Show, createEffect, createSignal, on, onCleanup, type JSX } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import { Dialog } from '../primitives/EnvAppModal';
import { useI18n } from '../i18n';
import { inspectAuthorCapabilities, type AuthorCapabilityInspection } from './pluginAuthorApi';
import type { PluginAuthorSettingsTarget } from './pluginSettingsTarget';

type Props = {
  open: boolean;
  workspaceID: string;
  artifactID?: string;
  onOpenChange: (open: boolean) => void;
  onPermissions?: (target: PluginAuthorSettingsTarget) => void;
};

export function PluginAuthorCapabilities(props: Props): JSX.Element {
  const i18n = useI18n();
  const [inspection, setInspection] = createSignal<AuthorCapabilityInspection>();
  const [loading, setLoading] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  let controller: AbortController | undefined;
  const cancel = () => { controller?.abort(); controller = undefined; };
  async function load() {
    cancel();
    setInspection(undefined);
    setLoading(false); setFailed(false);
    if (!props.open || !props.workspaceID) return;
    const request = new AbortController();
    controller = request;
    setLoading(true);
    try {
      const value = await inspectAuthorCapabilities(props.workspaceID, request.signal);
      if (controller !== request || request.signal.aborted) return;
      // Only the server-observed preview supplies the settings target. A failed
      // read must never retain an old result or imply that admission passed.
      setInspection(value);
      setFailed(value.state === 'unavailable');
    } catch {
      if (controller === request && !request.signal.aborted) setFailed(true);
    } finally {
      if (controller === request && !request.signal.aborted) setLoading(false);
    }
  }
  createEffect(on(() => [props.open, props.workspaceID, props.artifactID] as const, () => { void load(); }));
  onCleanup(cancel);
  const missingAccess = () => inspection()?.preview?.capabilities?.bindings.some(binding => binding.methods.some(method => method.declared && method.blockers.includes('permission_required') && method.missing_permissions.length > 0));
  function blockerLabel(code: string): string {
    switch (code) {
      case 'method_not_declared': return i18n.t('uiCopy.plugin.creation.capabilities.undeclared');
      case 'permission_required': return i18n.t('uiCopy.plugin.creation.capabilities.permissionRequired');
      case 'adapter_unavailable': return i18n.t('uiCopy.plugin.creation.capabilities.adapterUnavailable');
      default: return `${i18n.t('uiCopy.plugin.creation.capabilities.blocked')} (${code})`;
    }
  }
  return <Dialog open={props.open} onOpenChange={props.onOpenChange} title={i18n.t('uiCopy.plugin.creation.capabilities.title')}
    footer={<Show when={!loading() && !failed() && missingAccess() && inspection()?.settings_target && props.onPermissions}><div class="flex justify-end">
      <Button size="sm" variant="outline" onClick={() => {
        const target = inspection()?.settings_target;
        if (target && !loading() && !failed()) { props.onOpenChange(false); props.onPermissions?.(target); }
      }}>{i18n.t('uiCopy.plugin.creation.capabilities.permissions')}</Button>
    </div></Show>}>
    <div class="space-y-4" data-plugin-author-capabilities aria-busy={loading()}>
      <Show when={loading()}><p role="status" class="text-sm text-muted-foreground">{i18n.t('common.status.loading')}</p></Show>
      <Show when={failed()}><div role="alert" class="flex items-center gap-3 text-sm">
        <span class="flex-1">{i18n.t('uiCopy.plugin.creation.capabilities.loadFailed')}</span>
        <Button size="sm" variant="outline" onClick={() => void load()}>{i18n.t('common.actions.retry')}</Button>
      </div></Show>
      <Show when={inspection()?.state === 'not_applied'}><p class="text-sm text-muted-foreground">{i18n.t('uiCopy.plugin.creation.capabilities.notApplied')}</p></Show>
      <Show when={!failed() && inspection()?.preview?.capabilities}>{value => <>
        <div class="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>{i18n.t('uiCopy.plugin.creation.capabilities.version', { version: value().plugin_version })}</span>
          <Button size="sm" variant="ghost" onClick={() => void load()}>{i18n.t('common.actions.refresh')}</Button>
        </div>
        <p class="text-xs text-muted-foreground">{i18n.t('uiCopy.plugin.creation.capabilities.note')}</p>
        <Show when={inspection()?.preview?.latest_rejection}>{last => <section class="space-y-1 border-s-2 border-muted ps-3" data-preview-last-rejection>
          <h3 class="text-xs font-medium">{i18n.t('uiCopy.plugin.creation.capabilities.lastRequest')}</h3>
          <p class="text-sm">{last().business_error_code === 'AGENT_ROLE_NOT_DECLARED' ? i18n.t('uiCopy.plugin.creation.capabilities.roleMissing') :
            last().method === 'agent.conversation.bind' && last().business_error_code === 'CONVERSATION_CONFLICT' ? i18n.t('uiCopy.plugin.creation.capabilities.roleConflict') : i18n.t('uiCopy.plugin.creation.capabilities.requestFailed')}</p>
          <code class="block break-all text-xs text-muted-foreground">{last().method}{last().business_error_code ? ` · ${last().business_error_code}` : ''}</code>
        </section>}</Show>
        <Show when={value().bindings.length === 0}><p class="text-sm text-muted-foreground">{i18n.t('uiCopy.plugin.creation.capabilities.empty')}</p></Show>
        <For each={value().bindings}>{binding => <section class="space-y-2">
          <h3 class="break-all text-sm font-medium">{binding.binding_id}</h3>
          <p class="break-all text-xs text-muted-foreground">{binding.contract.contract_id} · {binding.contract.contract_version}</p>
          <Show when={!binding.contract_available}><p class="text-sm text-destructive">{i18n.t('uiCopy.plugin.creation.capabilities.contractUnavailable')}</p></Show>
          <Show when={binding.contract_available && !binding.adapter_registered}><p class="text-sm text-destructive">{i18n.t('uiCopy.plugin.creation.capabilities.adapterUnavailable')}</p></Show>
          <ul class="divide-y border-y">
            <For each={binding.methods}>{method => <li class="space-y-1 py-2" data-capability-method={method.method}>
              <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs">
                <code class="break-all">{method.method}</code>
                <span class={method.blockers.some(code => code !== 'method_not_declared') ? 'text-destructive' : 'text-muted-foreground'}>
                  {method.blockers.length ? method.blockers.map(blockerLabel).join(' · ') : i18n.t('uiCopy.plugin.creation.capabilities.noBlockers')}
                </span>
              </div>
              <Show when={method.missing_permissions.length}><p class="break-all text-xs text-muted-foreground">{method.missing_permissions.join(', ')}</p></Show>
              <Show when={method.declared && method.confirmation_required}><p class="text-xs text-muted-foreground">{i18n.t('uiCopy.plugin.creation.capabilities.confirmation')}</p></Show>
            </li>}</For>
          </ul>
        </section>}</For>
      </>}</Show>
    </div>
  </Dialog>;
}

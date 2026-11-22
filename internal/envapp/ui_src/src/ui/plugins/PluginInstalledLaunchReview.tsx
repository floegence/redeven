import { Show, createEffect, createSignal, onCleanup, type JSX } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import CircleCheck from 'lucide-solid/icons/circle-check';
import LockKeyhole from 'lucide-solid/icons/lock-keyhole';
import Package from 'lucide-solid/icons/package';
import Power from 'lucide-solid/icons/power';
import ShieldBan from 'lucide-solid/icons/shield-ban';
import { pluginMutationOutcome } from '@floegence/redevplugin-ui';
import { Dialog } from '../primitives/EnvAppModal';
import { useI18n } from '../i18n';
import { PluginPermissionInventory } from './PluginCenterView';
import { installedPluginLaunchAction } from './pluginInstalledLaunch';
import { PLUGIN_PACKAGE_DIALOG_CLASS, PLUGIN_ENTER_MOTION_CLASS } from './pluginPresentation';
import type { PluginInventoryItem, PluginInventoryProjection, PluginManagementCommand, PluginSurfaceLaunchTarget } from './pluginTypes';

export function CreationInstalledAccess(props: {
  owner: object | false; project?: string | null; items?: readonly PluginInventoryItem[]; canManage: boolean;
  refresh: () => Promise<PluginInventoryProjection>; reconcile: (id: string) => Promise<unknown> | undefined;
  launch: (target: PluginSurfaceLaunchTarget, project: string) => Promise<void>;
  command: (command: PluginManagementCommand, signal: AbortSignal) => Promise<void>;
  details: (id: string) => void;
  children: (open: (instance: string) => Promise<boolean>) => JSX.Element;
}) {
  const [review, setReview] = createSignal<{ owner: object; project: string; id: string; hash?: string }>();
  let live = true;
  onCleanup(() => { live = false; });
  const current = () => {
    const selected = review();
    if (selected && props.owner === selected.owner && props.project === selected.project) return props.items?.find(item => item.pluginInstanceID === selected.id && item.installedPackage?.packageHash === selected.hash);
  };
  createEffect(() => { const selected = review(); if (selected && (selected.owner !== props.owner || selected.project !== props.project)) setReview(undefined); });
  const open = async (id: string, fromReview = false) => {
    const owner = props.owner, project = props.project, selected = review();
    if (!owner || !project) return false;
    const inventory = await props.refresh();
    if (!live || owner !== props.owner || project !== props.project) return false;
    const item = inventory.items.find(candidate => candidate.pluginInstanceID === id);
    if (fromReview && (!selected || review() !== selected || selected.hash !== item?.installedPackage?.packageHash)) return false;
    if (item?.defaultLaunchTarget && installedPluginLaunchAction(item) === 'open') {
      await props.launch(item.defaultLaunchTarget, project);
      return true;
    }
    if (!fromReview) setReview({ owner, project, id, hash: item?.installedPackage?.packageHash });
    return false;
  };
  return <>{props.children(open)}<Show when={review()} keyed>{selected => <PluginInstalledLaunchReview
    item={current()} canManage={props.canManage && props.owner === selected.owner} onClose={() => setReview(undefined)}
    onRefresh={async () => {
      await props.reconcile(selected.id);
      const inventory = await props.refresh();
      if (!live || review() !== selected || props.owner !== selected.owner || props.project !== selected.project || selected.hash) return;
      const hash = inventory.items.find(item => item.pluginInstanceID === selected.id)?.installedPackage?.packageHash;
      if (hash) setReview({ ...selected, hash });
    }}
    onCommand={async (command, signal) => { if (current() && command.pluginInstanceID === selected.id && selected === review()) await props.command(command, signal); }}
    onOpen={() => open(selected.id, true)} onDetails={() => { setReview(undefined); props.details(selected.id); }}
  />}</Show></>;
}

/** A focused review of the installed instance, without leaving the creation page. */
export function PluginInstalledLaunchReview(props: {
  item?: PluginInventoryItem;
  canManage: boolean;
  onClose: () => void;
  onRefresh: () => Promise<unknown>;
  onCommand: (command: PluginManagementCommand, signal: AbortSignal) => Promise<unknown>;
  onOpen: () => Promise<boolean>;
  onDetails: () => void;
}) {
  const i18n = useI18n();
  const [busy, setBusy] = createSignal(false), [failed, setFailed] = createSignal(false), [uncertain, setUncertain] = createSignal(false);
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  const action = () => installedPluginLaunchAction(props.item);
  const run = async (operation: () => Promise<unknown>, mutation = false) => {
    if (busy()) return;
    setBusy(true); setFailed(false);
    try { await operation(); } catch (error) {
      if (!controller.signal.aborted) { setFailed(true); if (mutation && pluginMutationOutcome(error) === 'unknown') setUncertain(true); }
    } finally { if (!controller.signal.aborted) setBusy(false); }
  };
  const command = (value: PluginManagementCommand) => {
    if (!props.canManage || uncertain() || value.pluginInstanceID !== props.item?.pluginInstanceID) return;
    void run(() => props.onCommand(value, controller.signal), true);
  };
  const description = () => {
    switch (action()) {
      case 'open': return i18n.t('uiCopy.plugin.continuity.ready');
      case 'permission': return i18n.t('uiCopy.plugin.continuity.permission');
      case 'policy': return i18n.t('uiCopy.plugin.permissionDisabledByPolicy');
      case 'disabled': return i18n.t('uiCopy.plugin.disabled');
      case 'runtime': return i18n.t('uiCopy.plugin.runtimeIssueRecovery');
      default: return i18n.t('uiCopy.plugin.continuity.unavailable');
    }
  };
  return <Dialog open onOpenChange={open => { if (!open && !busy()) props.onClose(); }}
    title={props.item?.displayName ?? i18n.t('uiCopy.plugin.viewDetails')} class={PLUGIN_PACKAGE_DIALOG_CLASS}
    footer={<>
      <Button variant="ghost" disabled={busy()} onClick={props.onClose}>{i18n.t('common.actions.cancel')}</Button>
      <Show when={action() === 'open' && !uncertain()} fallback={
        <Show when={action() === 'disabled' && props.canManage && !uncertain()} fallback={
          <Button variant="outline" loading={busy()} onClick={() => void run(async () => { await props.onRefresh(); setUncertain(false); })}>{i18n.t('uiCopy.plugin.continuity.retryAction')}</Button>
        }><Button loading={busy()} onClick={() => { const item = props.item; if (item?.pluginInstanceID && item.managementRevision !== undefined) command({ type: 'enable', pluginInstanceID: item.pluginInstanceID, expectedManagementRevision: item.managementRevision }); }}>{i18n.t('uiCopy.plugin.continuity.enableAction')}</Button></Show>
      }><Button loading={busy()} onClick={() => void run(async () => { if (await props.onOpen()) props.onClose(); })}>{i18n.t('common.actions.open')}</Button></Show>
    </>}>
    <div class={`space-y-5 ${PLUGIN_ENTER_MOTION_CLASS}`} data-installed-plugin-review={action()} aria-busy={busy()}>
      <div class="flex items-center gap-3 rounded-xl border bg-muted/20 p-4" role="status">
        <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border bg-background" aria-hidden="true">
          <Show when={action() === 'permission'}><LockKeyhole size={18} /></Show>
          <Show when={action() === 'policy'}><ShieldBan size={18} /></Show>
          <Show when={action() === 'disabled'}><Power size={18} /></Show>
          <Show when={action() === 'open'}><CircleCheck size={18} /></Show>
          <Show when={action() === 'runtime' || action() === 'unavailable'}><Package size={18} /></Show>
        </span><p class="text-sm leading-6">{description()}</p>
      </div>
      <Show when={failed()}><p role="alert" class="text-sm text-destructive">{i18n.t(uncertain() ? 'uiCopy.plugin.continuity.unknown' : 'uiCopy.plugin.creation.previewAccess.checkFailed')}</p></Show>
      <Show when={props.item && ['permission', 'policy', 'open'].includes(action())}><PluginPermissionInventory
        item={props.item!} canManage={props.canManage && !uncertain()} commandPending={busy()} onCommand={command} /></Show>
      <Show when={action() === 'runtime' || action() === 'unavailable'}><Button variant="ghost" disabled={busy()} onClick={props.onDetails}>{i18n.t('uiCopy.plugin.viewDetails')}</Button></Show>
    </div>
  </Dialog>;
}

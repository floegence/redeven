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
import { AppPermissionInventory } from './AppCenterView';
import { installedAppLaunchAction } from './appInstalledLaunch';
import { PLUGIN_PACKAGE_DIALOG_CLASS, PLUGIN_ENTER_MOTION_CLASS } from './appPresentation';
import type { AppInventoryItem, AppInventoryProjection, AppManagementCommand, AppSurfaceLaunchTarget } from './appTypes';

export function CreationInstalledAccess(props: {
  owner: object | false; project?: string | null; items?: readonly AppInventoryItem[]; canManage: boolean;
  refresh: () => Promise<AppInventoryProjection>; reconcile: (id: string) => Promise<unknown> | undefined;
  launch: (target: AppSurfaceLaunchTarget, project: string) => Promise<void>;
  command: (command: AppManagementCommand, signal: AbortSignal) => Promise<void>;
  details: (id: string) => void;
  children: (open: (instance: string) => Promise<boolean>) => JSX.Element;
}) {
  const [review, setReview] = createSignal<{ owner: object; project: string; id: string; hash?: string }>();
  let live = true;
  onCleanup(() => { live = false; });
  const current = () => {
    const selected = review();
    if (selected && props.owner === selected.owner && props.project === selected.project) return props.items?.find(item => item.appInstanceID === selected.id && item.installedPackage?.packageHash === selected.hash);
  };
  createEffect(() => { const selected = review(); if (selected && (selected.owner !== props.owner || selected.project !== props.project)) setReview(undefined); });
  const open = async (id: string, fromReview = false) => {
    const owner = props.owner, project = props.project, selected = review();
    if (!owner || !project) return false;
    const inventory = await props.refresh();
    if (!live || owner !== props.owner || project !== props.project) return false;
    const item = inventory.items.find(candidate => candidate.appInstanceID === id);
    if (fromReview && (!selected || review() !== selected || selected.hash !== item?.installedPackage?.packageHash)) return false;
    if (item?.defaultLaunchTarget && installedAppLaunchAction(item) === 'open') {
      await props.launch(item.defaultLaunchTarget, project);
      return true;
    }
    if (!fromReview) setReview({ owner, project, id, hash: item?.installedPackage?.packageHash });
    return false;
  };
  return <>{props.children(open)}<Show when={review()} keyed>{selected => <AppInstalledLaunchReview
    item={current()} canManage={props.canManage && props.owner === selected.owner} onClose={() => setReview(undefined)}
    onRefresh={async () => {
      await props.reconcile(selected.id);
      const inventory = await props.refresh();
      if (!live || review() !== selected || props.owner !== selected.owner || props.project !== selected.project || selected.hash) return;
      const hash = inventory.items.find(item => item.appInstanceID === selected.id)?.installedPackage?.packageHash;
      if (hash) setReview({ ...selected, hash });
    }}
    onCommand={async (command, signal) => { if (current() && command.appInstanceID === selected.id && selected === review()) await props.command(command, signal); }}
    onOpen={() => open(selected.id, true)} onDetails={() => { setReview(undefined); props.details(selected.id); }}
  />}</Show></>;
}

/** A focused review of the installed instance, without leaving the creation page. */
export function AppInstalledLaunchReview(props: {
  item?: AppInventoryItem;
  canManage: boolean;
  onClose: () => void;
  onRefresh: () => Promise<unknown>;
  onCommand: (command: AppManagementCommand, signal: AbortSignal) => Promise<unknown>;
  onOpen: () => Promise<boolean>;
  onDetails: () => void;
}) {
  const i18n = useI18n();
  const [busy, setBusy] = createSignal(false), [failed, setFailed] = createSignal(false), [uncertain, setUncertain] = createSignal(false);
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  const action = () => installedAppLaunchAction(props.item);
  const run = async (operation: () => Promise<unknown>, mutation = false) => {
    if (busy()) return;
    setBusy(true); setFailed(false);
    try { await operation(); } catch (error) {
      if (!controller.signal.aborted) { setFailed(true); if (mutation && pluginMutationOutcome(error) === 'unknown') setUncertain(true); }
    } finally { if (!controller.signal.aborted) setBusy(false); }
  };
  const command = (value: AppManagementCommand) => {
    if (!props.canManage || uncertain() || value.appInstanceID !== props.item?.appInstanceID) return;
    void run(() => props.onCommand(value, controller.signal), true);
  };
  const description = () => {
    switch (action()) {
      case 'open': return i18n.t('uiCopy.app.continuity.ready');
      case 'permission': return i18n.t('uiCopy.app.continuity.permission');
      case 'policy': return i18n.t('uiCopy.app.permissionDisabledByPolicy');
      case 'disabled': return i18n.t('uiCopy.app.disabled');
      case 'runtime': return i18n.t('uiCopy.app.runtimeIssueRecovery');
      default: return i18n.t('uiCopy.app.continuity.unavailable');
    }
  };
  return <Dialog open onOpenChange={open => { if (!open && !busy()) props.onClose(); }}
    title={props.item?.displayName ?? i18n.t('uiCopy.app.viewDetails')} class={PLUGIN_PACKAGE_DIALOG_CLASS}
    footer={<>
      <Button variant="ghost" disabled={busy()} onClick={props.onClose}>{i18n.t('common.actions.cancel')}</Button>
      <Show when={action() === 'open' && !uncertain()} fallback={
        <Show when={action() === 'disabled' && props.canManage && !uncertain()} fallback={
          <Button variant="outline" loading={busy()} onClick={() => void run(async () => { await props.onRefresh(); setUncertain(false); })}>{i18n.t('uiCopy.app.continuity.retryAction')}</Button>
        }><Button loading={busy()} onClick={() => { const item = props.item; if (item?.appInstanceID && item.managementRevision !== undefined) command({ type: 'enable', appInstanceID: item.appInstanceID, expectedManagementRevision: item.managementRevision }); }}>{i18n.t('uiCopy.app.continuity.enableAction')}</Button></Show>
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
      <Show when={failed()}><p role="alert" class="text-sm text-destructive">{i18n.t(uncertain() ? 'uiCopy.app.continuity.unknown' : 'uiCopy.app.creation.previewAccess.checkFailed')}</p></Show>
      <Show when={props.item && ['permission', 'policy', 'open'].includes(action())}><AppPermissionInventory
        item={props.item!} canManage={props.canManage && !uncertain()} commandPending={busy()} onCommand={command} /></Show>
      <Show when={action() === 'runtime' || action() === 'unavailable'}><Button variant="ghost" disabled={busy()} onClick={props.onDetails}>{i18n.t('uiCopy.app.viewDetails')}</Button></Show>
    </div>
  </Dialog>;
}

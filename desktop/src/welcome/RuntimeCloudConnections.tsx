import { FlowerContextDialog as Dialog } from '../../../internal/flower_ui/src/FlowerContextDialog';
import { DesktopTargetFeedback } from './DesktopTargetFeedback';
import { DesktopTooltip } from './DesktopTooltip';
import { EnvironmentValue } from './environmentCardPrimitives';
import { type DesktopRuntimeTargetID } from '../shared/desktopRuntimePlacement';
import {Button, Select} from '@floegence/floe-webapp-core/ui';
import { ChevronRight, Cloud, ExternalLink, Info, Monitor } from '@floegence/floe-webapp-core/icons';
import {createEffect, createMemo, createSignal, createUniqueId, on, onCleanup, Show} from 'solid-js';
import type {DesktopI18n} from '../shared/i18n';
import { normalizeControlPlaneOrigin } from '../shared/cloud';

import type {RuntimeGatewayAttachment, RuntimeServiceCloudLinkBinding} from '../shared/runtimeService';
import type {CloudRouteOperation, RuntimeCloudOperation} from '../shared/runtimeCloud';

/** Only Runtime commits a route. This view retains the original operation ID. */
export function RuntimeCloudConnections(props: Readonly<{
 available?: boolean; onOpenChange?: (open: boolean) => void;
 runtimeLabel: string; connect?: { label: string; enabled: boolean; reason?: string; run: () => void };
 targetID: DesktopRuntimeTargetID; binding: RuntimeServiceCloudLinkBinding;
 memberships: readonly RuntimeGatewayAttachment[]; i18n: DesktopI18n;
 onChanged: () => void | Promise<void>; openInBrowser: (url: string) => unknown;
}>) {
 const t = props.i18n.t;
 const routeControlID = createUniqueId();
 const routeHelpID = createUniqueId();
 const RouteHelp = () => <DesktopTooltip content={t('cloudRoute.explanation')} anchorClass="shrink-0">
  <Button variant="ghost" size="icon" class="size-7 cursor-help" icon={Info}
   aria-label={t('cloudRoute.helpLabel')} aria-describedby={routeHelpID} />
  <span hidden id={routeHelpID}>{t('cloudRoute.explanation')}</span>
 </DesktopTooltip>;
 const [open,setOpen] = createSignal(false), [selected,setSelected] = createSignal('direct');
 const [operation,setOperation] = createSignal<CloudRouteOperation>(), [pending,setPending] = createSignal('');
 const [error,setError] = createSignal(''), [busy,setBusy] = createSignal(false), [corrupt,setCorrupt] = createSignal(false);
 const cloud = () => props.binding.cloud;
 const approvalURL = createMemo(() => {
  const { cloud_origin, env_public_id } = props.binding;
  const environmentID = env_public_id?.trim();
  if (!cloud_origin || !environmentID || environmentID === '.' || environmentID === '..') return;
  try {
   return `${normalizeControlPlaneOrigin(cloud_origin)}/environments/${encodeURIComponent(environmentID)}/access`;
  } catch { return undefined; }
 });
 const [page, setPage] = createSignal<'overview' | 'route' | 'disconnect'>('overview');
 const [sessionKey, setSessionKey] = createSignal('');
 const [authorityRevoked, setAuthorityRevoked] = createSignal(false);
 const [sessionTarget, setSessionTarget] = createSignal(props.targetID);
 const available = createMemo(() => props.available !== false);
 const invalid = () => props.available === false || authorityRevoked() || (open() && sessionKey() !== storageKey());
 const selectionInvalid = () => selected() !== 'direct' && !props.memberships.some(member => member.attachment_id === selected());
 let targetLabel: HTMLSpanElement | undefined;
 function revalidate() {
  if (props.available === false || busy()) return;
  generation++; setAuthorityRevoked(false); setSessionTarget(props.targetID);
  setSessionKey(storageKey()); loadStored(storageKey());
  if (page() === 'disconnect') setPage('overview');
 }
 const storageKey = createMemo(() => `redeven-cloud-route:${JSON.stringify([props.targetID, props.binding.cloud_origin, props.binding.cloud_id, props.binding.env_public_id, cloud()?.association_revision])}`);
 let generation = 0;
 onCleanup(() => { generation++; });
 async function refresh(owner: number) {
  try { await props.onChanged(); } catch { if (owner === generation) setError(t('cloudRoute.reviewCurrent')); }
 }
 function loadStored(key: string) {
  setOperation(undefined); setError(''); setBusy(false); setPending(''); setCorrupt(false);
  try {
   let saved = window.localStorage.getItem(key);
   // Consume the pre-identity receipt once. Query/cancel still validates it in Runtime; never infer consent.
   const previousKey = `redeven-cloud-route:${props.targetID}:${cloud()?.association_revision}`;
   const previous = window.localStorage.getItem(previousKey);
   if (!saved && previous) {
    window.localStorage.setItem(key, previous);
    saved = previous;
    window.localStorage.removeItem(previousKey);
   }
   if (saved && /^[A-Za-z0-9_-]{43}$/u.test(saved)) setPending(saved);
   else if (saved) {setCorrupt(true); setError(t('cloudRoute.corrupt'));}
  } catch { setError(t('cloudRoute.storageFailed')); }
 }
 function changeOpen(value: boolean) {
  if (value === open()) return;
  generation++; setBusy(false);
  if (value) { setAuthorityRevoked(false); setSessionTarget(props.targetID); setSessionKey(storageKey()); loadStored(storageKey()); }
  setOpen(value); props.onOpenChange?.(value);
 }
 // IMPORTANT: Observations never reset an open route session or retire its original unknown operation.
 createEffect(on([storageKey, available], ([key]) => {
  generation++;
  if (open()) { setAuthorityRevoked(true); setBusy(false); return; }
  setSessionTarget(props.targetID); setSessionKey(key); loadStored(key);
 }));
 function remember(id: string) {
  window.localStorage.setItem(sessionKey(),id);
  setPending(id);
 }
 function retire(key: string) { window.localStorage.removeItem(key); setPending(''); setOperation(undefined); }
 async function run(request: RuntimeCloudOperation) {
  const recovering = request.operation === 'query' || request.operation === 'cancel';
  if (busy() || props.available === false || (invalid() && (!recovering || sessionTarget() !== props.targetID))) return;
  const owner = generation, key = open() ? sessionKey() : storageKey(), target = props.targetID;
  const current = () => owner === generation && target === props.targetID && props.available !== false && (key === storageKey() || recovering);
  setBusy(true); setError('');
  try {
   const result = await window.redevenDesktopLauncher?.performAction({kind:'manage_runtime_cloud',runtime_target_id:target,...request});
   if (!current()) return;
   if (!result?.ok && result?.cloud_error_code === 'ROUTE_OPERATION_NOT_FOUND') {retire(key);await refresh(owner);if(current())setError(t('cloudRoute.reviewCurrent'));return;}
   if (!result?.ok) {setError(result?.message || t('cloudRoute.unknown')); return;}
   if (result.cloud_route_operation) {
    if ('operation_id' in request && result.cloud_route_operation.operation_id !== request.operation_id) {setError(t('cloudRoute.unknown'));return;}
    setOperation(result.cloud_route_operation);
    if (result.cloud_route_operation.state !== 'awaiting_confirmation') {
     retire(key); await refresh(owner); if(current() && !invalid()) changeOpen(false);
    }
   } else if (request.operation === 'retry') await refresh(owner);
   else setError(t('cloudRoute.unknown'));
  } catch { if (current()) setError(t('cloudRoute.unknown')); }
  finally { if (owner === generation) setBusy(false); }
 }
 async function preflight() {
  if (pending() || corrupt() || invalid() || selectionInvalid() || busy()) return;
  try {
   const raw = crypto.getRandomValues(new Uint8Array(32));
   const id = btoa(String.fromCharCode(...raw)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
   remember(id);
   await run({operation:'preflight',operation_id:id,expected_route_revision:cloud()?.route_revision ?? props.binding.route_revision ?? 0,selection:selected() === 'direct' ? {kind:'direct'} : {kind:'gateway',attachment_id:selected()}});
  } catch {setError(t('cloudRoute.storageFailed'));}
 }
 const route = () => cloud()?.route ?? props.binding.route;
 const routeLabel = () => {
  if (route()?.kind !== 'gateway') return t('cloudRoute.direct');
  const gateway = props.memberships.find(member => member.attachment_id === route()?.attachment_id);
  return gateway?.gateway_name || gateway?.gateway_id || t('cloudRoute.gatewayUnavailable');
 };
 const connectionLabel = () => {
  switch (cloud()?.connection_state ?? props.binding.connection_state) {
   case 'connected': return t('cloudRoute.connected');
   case 'connecting': return t('providerRecovery.connecting');
   case 'retrying': return t('providerRecovery.retrying');
   case 'authorization_required': return t('providerRecovery.needsAuthorization');
   case 'disconnecting': return t('environmentAction.disconnectingFromProvider');
   case 'error': return t('providerRecovery.attention');
   case 'unknown': return t('providerRecovery.unknown');
   default: return t('cloudRoute.disconnected');
  }
 };
 function openRoute() {
  setSelected(route()?.attachment_id ?? 'direct');
  setPage('route');
 }
 async function disconnect() {
  if (busy() || invalid() || !cloud()?.enabled || page() !== 'disconnect') return;
  const owner = generation;
  setBusy(true); setError('');
  try {
   const result = await window.redevenDesktopLauncher?.performAction({kind:'disconnect_cloud_runtime',runtime_target_id:sessionTarget()});
   if (owner !== generation) return;
   if (result?.ok) {
    setPage('overview');
    changeOpen(false);
    await refresh(generation);
   }
   else setError(result?.message || t('cloudRoute.unknown'));
  } catch { if (owner === generation) setError(t('cloudRoute.unknown')); }
  finally { if (owner === generation) setBusy(false); }
 }
 const summary = () => {
  if (pending()) return t('cloudRoute.pendingOperation');
  const status = cloud();
  if (status && !status.enabled) return t('environmentAction.connectCloud');
  if (status && status.approval_state !== 'approved') return t(`cloudRoute.${status.approval_state}`);
  if (!status && props.binding.state === 'unbound' && props.connect) return props.connect.label;
  return connectionLabel();
 };
 const tone = () => {
  if (pending()) return 'warning';
  const status = cloud();
  if (!status?.enabled) return 'muted';
  return status.approval_state === 'approved' && status.connection_state === 'connected' ? 'success' : 'warning';
 };
 return <><button type="button" class="redeven-runtime-cloud-row redeven-cloud-connection-status" data-runtime-cloud-row data-tone={tone()}
   aria-haspopup="dialog" aria-expanded={open()} aria-label={`${t('environmentCenter.providerFilter')} · ${summary()}`} onClick={() => {
    setPage('overview'); changeOpen(true); if (pending() || corrupt()) openRoute();
   }}>
   <span class="redeven-cloud-connection-label"><Cloud aria-hidden="true"/>{t('environmentCenter.providerFilter')}</span>
   <span class="redeven-cloud-connection-trigger"><EnvironmentValue announce value={summary()} /><ChevronRight aria-hidden="true"/></span>
  </button>
  <Dialog open={open()} onOpenChange={changeOpen} presentation="side-drawer" drawerSide="right" class="redeven-runtime-cloud-drawer"
   title={page() === 'route' ? t('cloudRoute.change') : page() === 'disconnect' ? t('cloudRoute.cancelIntent') : t('environmentCenter.providerFilter')} closeLabel={t('common.close')}>
   <div class="space-y-4">
    <div class="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
     <Monitor class="size-4 shrink-0" aria-hidden="true"/><span ref={targetLabel} tabindex="-1" class="min-w-0 flex-1 break-all">{props.runtimeLabel}</span>
     <DesktopTargetFeedback i18n={props.i18n} unavailable={invalid()} error={error()} onRevalidate={revalidate}
      disabled={props.available === false || busy()} restoreFocus={() => targetLabel}
      info={page() === 'route' && operation() ? t(operation()?.state === 'awaiting_confirmation' ? 'cloudRoute.ready' : 'cloudRoute.committed') : undefined} />
    </div>
    <Show when={page() === 'overview'}>
     <Show when={cloud()}>{status => <div class="redeven-runtime-cloud-detail"><span>{t('cloudRoute.connection')}</span><strong>{status().enabled ? connectionLabel() : t('cloudRoute.disconnected')}</strong></div>}</Show>
     <section aria-label={t('cloudRoute.selected')}>
      <div class="redeven-runtime-cloud-detail"><span class="inline-flex min-w-0 items-center gap-1">{t('cloudRoute.selected')}<RouteHelp /></span>
       <Show when={cloud() || props.memberships.length}><Button size="sm" variant="ghost" disabled={busy()} onClick={openRoute}>{t('cloudRoute.change')}<ChevronRight class="size-3.5" aria-hidden="true"/></Button></Show>
      </div>
      <div class="redeven-runtime-cloud-path"><Monitor aria-hidden="true"/><strong>{routeLabel()}</strong><Cloud aria-hidden="true"/></div>
     </section>
     <Show when={cloud()} fallback={<Show when={props.connect}>{action => <Button disabled={!action().enabled || invalid()} title={action().reason} onClick={() => { if (!invalid() && action().enabled) { changeOpen(false); action().run(); } }}>{action().label}</Button>}</Show>}>{status => <>
      <div class="redeven-runtime-cloud-detail"><span>{t('cloudRoute.approval')}</span><div class="flex flex-wrap items-center justify-end gap-1"><strong>{t(`cloudRoute.${status().approval_state}`)}</strong>
       <Show when={approvalURL()}>{url => <Button size="sm" variant="ghost" disabled={invalid()} title={url()} onClick={() => { if (!invalid()) props.openInBrowser(url()); }}>{t('cloudRoute.manageApproval')}<ExternalLink class="size-3.5" aria-hidden="true"/></Button>}</Show>
      </div></div>
      <Show when={status().reason_code}><p class="break-all text-xs text-muted-foreground">{status().reason_code}</p></Show>
      <Show when={status().next_attempt_at_unix_ms}>{time => <p class="text-xs text-muted-foreground">{t('cloudRoute.nextAttempt', {time:props.i18n.formatDateTime(time(), {timeStyle:'medium'})})}</p>}</Show>
      <Show when={!['approved','pending','revoked'].includes(status().approval_state)}><p class="text-sm text-muted-foreground">{t('cloudRoute.reauthorizeHelp')}</p></Show>
      <div class="flex flex-wrap justify-between gap-2 border-t border-border pt-3">
       <Show when={status().enabled}><Button size="sm" variant="ghost" class="text-error" disabled={invalid() || busy()} onClick={() => setPage('disconnect')}>{t('cloudRoute.cancelIntent')}</Button></Show>
       <Button size="sm" variant="outline" disabled={invalid() || busy()} onClick={() => void run({operation:'retry',expected_association_revision:status().association_revision})}>{status().enabled ? t('cloudRoute.retry') : t('environmentAction.connectCloud')}</Button>
      </div>
     </>}</Show>
    </Show>
    <Show when={page() === 'disconnect'}><p>{t('environmentCenter.disconnectProviderQuestion',{label:props.runtimeLabel})}</p><p class="text-muted-foreground">{t('environmentCenter.disconnectProviderRuntimeNote')}</p>
     <div class="flex flex-wrap justify-end gap-2"><Button variant="outline" disabled={busy()} onClick={() => setPage('overview')}>{t('common.cancel')}</Button><Button variant="destructive" disabled={busy() || invalid() || !cloud()?.enabled} onClick={() => void disconnect()}>{t('cloudRoute.cancelIntent')}</Button></div>
    </Show>
    <Show when={page() === 'route'}>
    <p>{t('cloudRoute.impact')}</p>
    <div class="space-y-2"><div class="flex items-center gap-1"><label for={routeControlID}>{t('cloudRoute.selected')}</label><RouteHelp /></div>
     <Select id={routeControlID} ariaLabel={t('cloudRoute.selected')} ariaDescribedBy={routeHelpID} value={selected()} disabled={busy() || !!pending() || corrupt()}
      onChange={setSelected} options={[
       ...(selectionInvalid() ? [{ value: selected(), label: t('cloudRoute.gatewayUnavailable'), disabled: true }] : []),
       { value: 'direct', label: t('cloudRoute.direct') },
       ...props.memberships.map(member => ({ value: member.attachment_id, label: member.gateway_name || member.gateway_id })),
      ]} />
    </div>
    <div class="flex flex-wrap justify-end gap-2">
     <Button class="cursor-pointer" variant="ghost" onClick={() => setPage('overview')} disabled={busy()}>{t('common.back')}</Button>
     <Show when={corrupt()}><Button class="cursor-pointer" variant="outline" onClick={() => {try {window.localStorage.removeItem(sessionKey());setSelected('direct');setCorrupt(false);setError('');} catch {setError(t('cloudRoute.storageFailed'));}}}>{t('cloudRoute.reviewCurrent')}</Button></Show>
     <Show when={pending()} fallback={<Button class="cursor-pointer" disabled={busy() || corrupt() || invalid() || selectionInvalid()} onClick={() => void preflight()}>{t('cloudRoute.verify')}</Button>}>
      <Button class="cursor-pointer" variant="outline" disabled={busy() || props.available === false || sessionTarget() !== props.targetID} onClick={() => void run({operation:'query',operation_id:pending()})}>{t('cloudRoute.query')}</Button>
      <Button class="cursor-pointer" variant="ghost" disabled={busy() || props.available === false || sessionTarget() !== props.targetID} onClick={() => void run({operation:'cancel',operation_id:pending()})}>{t('common.cancel')}</Button>
      <Show when={operation()?.state === 'awaiting_confirmation'}><Button class="cursor-pointer" disabled={busy() || invalid()} onClick={() => void run({operation:'commit',operation_id:pending()})}>{t('cloudRoute.confirm')}</Button></Show>
     </Show>
    </div></Show>
   </div>
  </Dialog>
 </>;
}

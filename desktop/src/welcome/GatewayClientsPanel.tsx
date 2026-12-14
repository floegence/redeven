import { FlowerContextDialog as Dialog } from '../../../internal/flower_ui/src/FlowerContextDialog';
import { KeyedFor, Button, Input } from '@floegence/floe-webapp-core/ui';
import { Check, ChevronDown, Copy, Globe, HelpIcon, Monitor, Plus, Refresh, Trash } from '@floegence/floe-webapp-core/icons';
import { createGatewayClipboard, GatewayCopyButton } from './GatewayCopyButton';
import { GatewayOperationFeedback } from './GatewayOperationFeedback';
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show, untrack } from 'solid-js';
import { gatewayConnectionOrigin } from '../shared/gatewayNetworkSettings';
import type { DesktopI18n } from '../shared/i18n';
import type { GatewayAuthorizedClient, GatewayClientAccessCode, GatewayEndpoint } from '../shared/gatewayMembership';
import type { DesktopLauncherActionRequest } from '../shared/desktopLauncherIPC';

function ClientTimestamp(props: Readonly<{ value?: number; locale: string }>) {
  const date = () => new Date(props.value ?? 0);
  return <Show when={props.value !== undefined} fallback="—"><time class="redeven-gateway-client-timestamp" dateTime={date().toISOString()} title={date().toLocaleString(props.locale)}>
    <span>{date().toLocaleDateString(props.locale, { year: 'numeric', month: 'short', day: 'numeric' })}</span>
    <span>{date().toLocaleTimeString(props.locale, { hour: 'numeric', minute: '2-digit' })}</span>
  </time></Show>;
}

export function GatewayClientsPanel(props: Readonly<{ available?: boolean; showAvailabilityNotice?: boolean; suspended?: boolean; onPresenceChange?: (present: boolean) => void; connectionID: string; currentClientKeyID?: string; endpoints?: readonly GatewayEndpoint[]; onNetwork?: () => void; enrolling: boolean; onEnrollmentChange: (value: boolean) => void; i18n: DesktopI18n }>) {
  const enrolling = () => props.enrolling;
  let enrollmentTrigger: HTMLButtonElement | undefined, addressInput: HTMLInputElement | undefined;
  const setEnrollment = (value: boolean) => {
    props.onEnrollmentChange(value);
    queueMicrotask(() => (value ? addressInput : enrollmentTrigger)?.focus());
  };
  const [manualAddress, setManualAddress] = createSignal<string>();
  const addresses = createMemo(() => (props.endpoints ?? []).map(item => item.address));
  const address = () => manualAddress() ?? addresses()[0] ?? '';
  const [staleAddress, setStaleAddress] = createSignal(false);
  createEffect(on(addresses, (next, previous) => {
    const manual = manualAddress();
    if (manual && previous?.includes(manual) && !next.includes(manual)) setStaleAddress(true);
    if (manual && next.includes(manual)) setStaleAddress(false);
  }));
  const validAddress = () => staleAddress() ? null : gatewayConnectionOrigin(address());
  const [clients, setClients] = createSignal<readonly GatewayAuthorizedClient[]>([]);
  const [code, setCode] = createSignal<GatewayClientAccessCode>();
  const [now, setNow] = createSignal(Date.now());
  const [busy, setBusy] = createSignal(false);
  const [issuing, setIssuing] = createSignal(false);
  const [error, setError] = createSignal('');
  const [uncertainOperation, setUncertainOperation] = createSignal('');
  const [confirmedRevocations, setConfirmedRevocations] = createSignal<ReadonlySet<string>>(new Set());
  const [revoking, setRevoking] = createSignal('');
  const { copy, copied, failed, reset } = createGatewayClipboard();
  const currentConnectionID = createMemo(() => props.connectionID);
  const mutationBlocked = () => props.available === false || busy() || !!uncertainOperation();
  let generation = 0;
  const timer = setInterval(() => setNow(Date.now()), 1000);
  onCleanup(() => { generation++; clearInterval(timer); });
  async function acknowledgeOperation() {
    const id = uncertainOperation(), connectionID = props.connectionID;
    if (!id || !connectionID || busy() || props.available === false) return;
    const owner = generation; setBusy(true);
    try {
      const result = await window.redevenDesktopLauncher?.performAction({ kind: 'acknowledge_gateway_operation', connection_id: connectionID, operation_id: id });
      if (owner !== generation) return;
      if (result?.ok) { setUncertainOperation(''); setRevoking(''); setError(''); }
      else setError(props.i18n.t('gatewayMembers.failed'));
    } catch { if (owner === generation) setError(props.i18n.t('gatewayMembers.failed')); }
    finally { if (owner === generation) setBusy(false); }
  }
  async function perform(request: DesktopLauncherActionRequest) {
    if (busy() || props.available === false || (uncertainOperation() && request.kind !== 'list_gateway_clients')) return;
    const current = generation;
    setBusy(true); setError('');
    setIssuing(request.kind === 'issue_gateway_access_code');
    try {
      const result = await window.redevenDesktopLauncher?.performAction(request);
      if (current !== generation) return;
      if (!result?.ok) {
        if (result?.gateway_error_code === 'OPERATION_RESULT_UNKNOWN') { setUncertainOperation(result.gateway_operation_id ?? ''); return; }
        throw new Error();
      }
      if (request.kind === 'revoke_gateway_client') {
        setRevoking('');
        setConfirmedRevocations(current => new Set(current).add(request.client_key_id));
      }
      if (request.kind === 'pair_gateway' || request.kind === 'revoke_gateway_client' && !result.gateway_clients) {
        const refreshed = await window.redevenDesktopLauncher?.performAction({kind:'list_gateway_clients',connection_id:props.connectionID}).catch(() => undefined);
        if (current !== generation) return;
        if (!refreshed?.ok || !refreshed.gateway_clients) {setError(props.i18n.t('gatewayMembers.refreshFailed'));return;}
        setClients(refreshed.gateway_clients);
      }
      if (result.gateway_clients) setClients(result.gateway_clients);
      if (result.gateway_access_code) { setNow(Date.now()); setCode(result.gateway_access_code); }
      setRevoking('');
    } catch { if (current === generation) setError(props.i18n.t('gatewayMembers.failed')); }
    finally { if (current === generation) { setBusy(false); setIssuing(false); } }
  }
  createEffect(() => {
    const connectionID = currentConnectionID();
    generation++; setIssuing(false); setUncertainOperation(''); setBusy(false); setClients([]); setConfirmedRevocations(new Set<string>()); setCode(undefined); setRevoking(''); setManualAddress(undefined); setStaleAddress(false);
    untrack(() => void perform({ kind: 'list_gateway_clients', connection_id: connectionID }));
  });
  createEffect(on(() => props.available, value => {
    if (value !== false) { untrack(() => void perform({ kind: 'list_gateway_clients', connection_id: props.connectionID })); return; }
    generation++; setIssuing(false); setBusy(false); setCode(undefined); setRevoking('');
    setError('');
  }, { defer: true }));
  const remaining = () => Math.max(0, Math.ceil(((code()?.expires_at_unix_ms ?? 0) - now()) / 1000));
  const copyDisabled = createMemo(() => !remaining() || !validAddress() || props.available === false || issuing());
  createEffect(on([code, address, enrolling, copyDisabled], reset));
  function copyCode(kind: 'code' | 'address' | 'all') {
    const origin = validAddress();
    const delivery = code();
    if (copyDisabled() || !origin || !delivery || delivery.expires_at_unix_ms <= Date.now()) return;
    const value = kind === 'all'
      ? props.i18n.t('gatewayExperience.clientDelivery', { address: origin, code: delivery.access_code })
      : kind === 'address' ? origin : delivery.access_code;
    void copy(kind, value);
  }
  const feedback = (dialog: boolean) => <GatewayOperationFeedback i18n={props.i18n}
    accessChanged={props.available === false && (dialog || props.showAvailabilityNotice !== false)}
    error={dialog && failed() ? props.i18n.t('gatewayJoin.copyFailed') : error()} operationID={uncertainOperation()} reviewDisabled={busy() || props.available === false}
    onReview={() => void acknowledgeOperation()} restoreFocus={() => dialog ? addressInput : enrollmentTrigger} />;
  return <div class="redeven-gateway-clients-panel">
    <div class="redeven-gateway-section-heading"><h3>{props.i18n.t('gatewayExperience.clients')}<span class="redeven-gateway-count">{clients().length}</span></h3><div class="redeven-gateway-toolbar-actions"><Show when={!enrolling()}>{feedback(false)}</Show><Button variant="ghost" size="icon" icon={Refresh} aria-label={props.i18n.t('common.refresh')} title={props.i18n.t('common.refresh')} disabled={props.available === false || busy()} onClick={() => void perform({ kind: 'list_gateway_clients', connection_id: props.connectionID })} /><Button ref={enrollmentTrigger} size="sm" icon={Monitor} disabled={props.available === false} onClick={() => setEnrollment(true)}>{props.i18n.t('gatewayExperience.connectClient')}</Button></div></div>
    <Dialog open={enrolling() && !props.suspended} onOpenChange={setEnrollment} onPresenceChange={props.onPresenceChange} title={props.i18n.t('gatewayExperience.connectClient')} closeLabel={props.i18n.t('common.close')} class="redeven-gateway-dialog redeven-gateway-task-dialog" contentClass="redeven-gateway-dialog__content"><section class="redeven-gateway-client-access" data-gateway-client-enrollment>
      <div class="redeven-gateway-delivery-row">
        <label class="redeven-gateway-field"><span>{props.i18n.t('gatewayJoin.address')}</span><Input ref={addressInput} leftIcon={<Globe class="h-4 w-4" aria-hidden="true" />} spellcheck={false} value={address()} placeholder={props.i18n.t('gatewayNetwork.addressPlaceholder')} aria-invalid={address() !== '' && !validAddress() || undefined} disabled={props.available === false || busy()} onInput={event => { setManualAddress(event.currentTarget.value); setStaleAddress(false); }} /></label>
        <Show when={code()}>
          <GatewayCopyButton label={props.i18n.t('gatewayJoin.copyAddress')} copiedLabel={props.i18n.t('gatewayJoin.copied')}
            copied={copied() === 'address'} disabled={copyDisabled()} onCopy={() => copyCode('address')} />
        </Show>
      </div>
      <Show when={staleAddress()}><p class="text-sm text-warning" role="alert">{props.i18n.t('gatewayClients.addressChanged')}</p></Show>
      <Show when={addresses().length > 1 || staleAddress()}>
        <div class="flex flex-wrap gap-2"><For each={addresses()}>{value => <Button size="xs" variant="outline" aria-pressed={value === address()} disabled={busy() || props.available === false} title={value} class="max-w-full truncate" onClick={() => {setManualAddress(value); setStaleAddress(false);}}>{value}</Button>}</For></div>
      </Show>
      <Show when={!addresses().length && props.onNetwork}><Button size="sm" variant="outline" onClick={() => { if (!address().trim()) setManualAddress(undefined); props.onNetwork?.(); }}>{props.i18n.t('gatewayExperience.network')}</Button></Show>
      <Show when={code()}>{value => <div class="redeven-gateway-content-enter redeven-gateway-access-code" data-expired={!remaining()}>
        <div class="redeven-gateway-delivery-row">
          <div class="redeven-gateway-delivery-field">
            <span>{props.i18n.t('connectionDialog.gatewayAccessCode')}</span>
            <code class="redeven-gateway-delivery-value font-mono">{value().access_code}</code>
          </div>
          <GatewayCopyButton label={props.i18n.t('common.copy')} copiedLabel={props.i18n.t('gatewayJoin.copied')}
            copied={copied() === 'code'} disabled={copyDisabled()} onCopy={() => copyCode('code')} />
        </div>
        <div class="redeven-gateway-issue-footer">
          <p class="redeven-gateway-expiry" role="timer">{remaining() ? props.i18n.t('gatewayClients.codeExpires', { time: `${Math.floor(remaining() / 60)}:${String(remaining() % 60).padStart(2, '0')}` }) : props.i18n.t('gatewayClients.codeExpired')}</p>
          <Button size="sm" variant="ghost" icon={Refresh} loading={issuing()} disabled={mutationBlocked() || !validAddress()}
            onClick={() => void perform({ kind: 'issue_gateway_access_code', connection_id: props.connectionID })}>{props.i18n.t('gatewayClients.createCode')}</Button>
        </div>
      </div>}</Show>
      <span class="sr-only" role="status">{copied() && props.i18n.t('gatewayJoin.copied')}</span>
      <div class="redeven-gateway-issue-actions">
        <details class="redeven-gateway-disclosure redeven-gateway-code-help">
          <summary><HelpIcon aria-hidden="true" />{props.i18n.t('gatewayClients.codeHelpTitle')}<ChevronDown aria-hidden="true" /></summary>
          <p>{props.i18n.t('gatewayClients.codeHelp')}</p>
        </details>
        {feedback(true)}
        <Show when={code()} fallback={
          <Button size="sm" icon={Plus} loading={issuing()} disabled={mutationBlocked() || !validAddress()}
            onClick={() => void perform({ kind: 'issue_gateway_access_code', connection_id: props.connectionID })}>{props.i18n.t('gatewayClients.createCode')}</Button>
        }>
          <Button size="sm" icon={copied() === 'all' ? Check : Copy} disabled={copyDisabled()} onClick={() => copyCode('all')}>
            {props.i18n.t(copied() === 'all' ? 'gatewayJoin.copied' : 'gatewayExperience.copyConnection')}
          </Button>
        </Show>
      </div>
    </section>
    </Dialog>
    <section class="redeven-gateway-settings-section">
      <Show when={clients().length} fallback={<div class="redeven-gateway-quiet-empty"><Monitor aria-hidden="true" /><span>{props.i18n.t('gatewayWorkspace.emptyClients')}</span></div>}>
        <ul class="redeven-gateway-authorized-client-list"><KeyedFor each={clients()} by={client => client.client_key_id}>{client => <li class="redeven-gateway-content-enter redeven-gateway-authorized-client-row">
          <div class="redeven-gateway-client-identity"><Monitor aria-hidden="true" /><div><strong>{client().client_name || props.i18n.t('gatewayClients.unnamedClient')}</strong><Show when={client().client_key_id === props.currentClientKeyID}><span>{props.i18n.t('gatewayClients.currentDevice')}</span></Show></div></div>
          <dl class="redeven-gateway-client-metadata"><div><dt>{props.i18n.t('gatewayClients.authorizedAt')}</dt><dd><ClientTimestamp value={client().paired_at_unix_ms} locale={props.i18n.locale} /></dd></div><div><dt>{props.i18n.t('gatewayClients.lastSeen')}</dt><dd><ClientTimestamp value={client().last_verified_at_unix_ms || undefined} locale={props.i18n.locale} /></dd></div></dl>
          <div class="redeven-gateway-client-actions">
            <Show when={!client().revoked_at_unix_ms && !confirmedRevocations().has(client().client_key_id)} fallback={<><span class="text-xs text-muted-foreground">{props.i18n.t('gatewayClients.revoked')}</span><Show when={client().client_key_id === props.currentClientKeyID}><Button size="sm" variant="outline" disabled={mutationBlocked()} onClick={() => void perform({kind:'pair_gateway',connection_id:props.connectionID})}>{props.i18n.t('gatewayClients.reauthorize')}</Button></Show></>}>
              <Button variant={revoking() === client().client_key_id ? 'destructive' : 'ghost'} size="sm" icon={Trash} disabled={mutationBlocked()} onClick={() => {
                if (revoking() !== client().client_key_id) { setRevoking(client().client_key_id); return; }
                void perform({ kind: 'revoke_gateway_client', connection_id: props.connectionID, client_key_id: client().client_key_id });
              }}>{props.i18n.t(revoking() === client().client_key_id ? 'gatewayClients.confirmRevoke' : 'gatewayClients.revoke')}</Button>
            </Show>
          </div>

          <Show when={revoking() === client().client_key_id}><div class="redeven-gateway-client-confirmation redeven-gateway-content-enter space-y-2"><p role="alert" class="text-xs text-warning">{props.i18n.t('gatewayClients.revokeHelp')}</p><Button variant="ghost" size="sm" onClick={() => setRevoking('')}>{props.i18n.t('common.cancel')}</Button></div></Show>
        </li>}</KeyedFor></ul>
      </Show>
    </section>
  </div>;
}

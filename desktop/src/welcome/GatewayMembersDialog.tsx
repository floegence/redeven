import { FlowerContextDialog as Dialog } from '../../../internal/flower_ui/src/FlowerContextDialog';
import { createGatewayClipboard, GatewayCopyButton } from './GatewayCopyButton';
import { GatewayPicker } from './GatewayPicker';
import { gatewayAllowedHost, gatewayConnectionOrigin, gatewayListenAddress } from '../shared/gatewayNetworkSettings';
import { KeyedFor, Button, Checkbox, Input, StableText } from '@floegence/floe-webapp-core/ui';
import { EnvironmentStatusIndicator } from './environmentCardPrimitives';
import { ArrowLeft, ChevronDown, ChevronRight, Globe, HelpIcon, Link, Plus, Refresh, Save, Shield, Terminal, Trash, X } from '@floegence/floe-webapp-core/icons';
import { DesktopTargetFeedback } from './DesktopTargetFeedback';
import { GatewayOperationFeedback } from './GatewayOperationFeedback';
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show, untrack } from 'solid-js';
import type { DesktopGatewaySource } from '../shared/desktopGateway';
import type { DesktopLauncherActionRequest, DesktopLauncherActionSuccess } from '../shared/desktopLauncherIPC';
import type { GatewayEgressPermission, GatewayEndpoint, GatewayInvitationCodeDelivery, GatewayPolicy } from '../shared/gatewayMembership';
import type { DesktopI18n } from '../shared/i18n';
import { gatewayInteractionIdentity } from './environmentInteractionIdentity';
import { DesktopTooltip } from './DesktopTooltip';

export function RuntimeAttachmentsPanel(props: Readonly<{
  available?: boolean;
  showAvailabilityNotice?: boolean;
  suspended?: boolean;
  onPresenceChange?: (present: boolean) => void;
  gateway?: DesktopGatewaySource; i18n: DesktopI18n;
  section: 'connection' | 'runtimes' | 'policy'; refresh: () => Promise<unknown>;
  onEnroll?: () => void;
  enrolling?: boolean;
  onEnrollmentChange?: (value: boolean) => void;
  onNetwork?: () => void;
  onRestart?: () => void;
}>) {
  const [enrollmentStep, setEnrollmentStep] = createSignal<'choice' | 'invite'>('choice');
  const enrolling = () => props.enrolling === true;
  let enrollmentTrigger: HTMLButtonElement | undefined, ownedRuntimeChoice: HTMLButtonElement | undefined, otherRuntimeChoice: HTMLButtonElement | undefined, invitationHeading: HTMLHeadingElement | undefined;
  function openEnrollment() {
    props.onEnrollmentChange?.(true);
    queueMicrotask(() => (enrollmentStep() === 'invite' ? invitationHeading : ownedRuntimeChoice)?.focus());
  }
  function closeEnrollment() {
    props.onEnrollmentChange?.(false);
    queueMicrotask(() => enrollmentTrigger?.focus());
  }
  function leaveInvitation() {
    setEnrollmentStep('choice');
    queueMicrotask(() => otherRuntimeChoice?.focus());
  }
  const canEnroll = () => props.available !== false && props.gateway?.connection_kind !== 'url' && props.gateway?.permissions?.manage_attachments === true;
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const [uncertainOperation, setUncertainOperation] = createSignal('');
  const [invitation, setInvitation] = createSignal<GatewayInvitationCodeDelivery>();
  const [invitationInvalidated, setInvitationInvalidated] = createSignal(false);
  const [shareAddress, setShareAddress] = createSignal('');
  const { copy, copied, failed, reset } = createGatewayClipboard();
  const issuerName = () => invitation()?.gateway_name ?? props.gateway?.display_name;
  const [now, setNow] = createSignal(Date.now());
  const delivering = () => !!invitation() && !endpointsDirty();
  const mutationBlocked = () => props.available === false || busy() || !!uncertainOperation();
  const canCopy = createMemo(() => canEnroll() && !busy() && !invitationInvalidated() && (invitation()?.expires_at_unix_ms ?? 0) > now());
  createEffect(on([invitation, shareAddress, enrolling, enrollmentStep, canCopy], reset));
  const canIssue = () => canEnroll() && !mutationBlocked() && !!savedEndpoints().length && !endpointsDirty() && endpointsValid();
  const expiryTimer = setInterval(() => setNow(Date.now()),1000);
  onCleanup(() => clearInterval(expiryTimer));
  const [draftPolicy, setDraftPolicy] = createSignal<GatewayPolicy>();
  const [overrides, setOverrides] = createSignal<Record<string, { expected_attachment_version: number; expected_egress_permission: GatewayEgressPermission; egress_permission: GatewayEgressPermission }>>({});
  const [networkVersion, setNetworkVersion] = createSignal<string>();
  const [networkConflict, setNetworkConflict] = createSignal(false);
  const [destinationText, setDestinationText] = createSignal<string>();
  const [invalidLine, setInvalidLine] = createSignal<number>();
  let destinationField: HTMLTextAreaElement | undefined;
  const [results, setResults] = createSignal<DesktopLauncherActionSuccess['gateway_member_results']>();
  const [removing, setRemoving] = createSignal('');
  const [savingPolicy, setSavingPolicy] = createSignal(false);
  const [endpointDraft, setEndpointDraft] = createSignal<GatewayEndpoint[]>([]);
  const [listenDraft, setListenDraft] = createSignal('');
  const [hostsDraft, setHostsDraft] = createSignal('');
  const [forwardingDraft, setForwardingDraft] = createSignal<Readonly<Record<string,string>>>({});
  const [savedNetwork, setSavedNetwork] = createSignal<ReturnType<typeof networkSnapshot>>();
  const [networkFieldError, setNetworkFieldError] = createSignal<'listen' | 'hosts'>();
  let listenInput: HTMLInputElement | undefined, hostsInput: HTMLInputElement | undefined, networkAdvanced: HTMLDetailsElement | undefined;
  const [networkSaved, setNetworkSaved] = createSignal(false);
  const [restartRequired, setRestartRequired] = createSignal(false);
  const [savedEndpoints, setSavedEndpoints] = createSignal<readonly GatewayEndpoint[]>([]);
  const [removingEndpointID, setRemovingEndpointID] = createSignal('');
  let generation = 0, gatewayID = '', removalTimer: number | undefined;
  createEffect(() => {
    const next = props.gateway?.connection_id ?? '';
    if (!next) { generation++; setBusy(false); setInvitationInvalidated(true); return; }
    if (next === gatewayID) return;
    if (removalTimer !== undefined) window.clearTimeout(removalTimer);
    removalTimer = undefined;
    gatewayID = next; generation++; setBusy(false); setError(''); setInvitation(undefined);
    setDestinationText(undefined); setInvalidLine(undefined); setNetworkVersion(props.gateway?.network_version); setNetworkConflict(false);
    setDraftPolicy(undefined); setOverrides({}); setResults(undefined); setRemoving(''); setSavingPolicy(false); setRemovingEndpointID(''); setEndpointDraft([...(props.gateway?.endpoints ?? [])]);
    setSavedEndpoints(props.gateway?.endpoints ?? []);
    const listen = props.gateway?.listener_addresses?.length ? props.gateway.listener_addresses : [props.gateway?.listener_address || ':7443'];
    setListenDraft(listen.join(', ')); setHostsDraft((props.gateway?.allowed_hosts ?? []).join(', '));
    setForwardingDraft(props.gateway?.forwarded_origins ?? {});
    setSavedNetwork(networkSnapshot());
    setNetworkFieldError(undefined); setNetworkSaved(false); setRestartRequired(props.gateway?.listener_restart_required === true);
  });
  onCleanup(() => { generation++; if (removalTimer !== undefined) window.clearTimeout(removalTimer); });
  createEffect(() => setRestartRequired(props.gateway?.listener_restart_required === true));
  createEffect(on(() => props.available, value => {
    if (value !== false) return;
    generation++; setBusy(false); setInvitationInvalidated(true); setRemoving(''); setSavingPolicy(false);
    setError('');
  }, { defer: true }));
  const currentMembers = () => props.gateway?.environments.filter(member => member.state === 'active') ?? [];
  const members = createMemo<ReturnType<typeof currentMembers>>(previous => {
    const current = currentMembers();
    return [...current, ...(previous ?? []).filter(member => !current.some(item => item.attachment_id === member.attachment_id)
      && (removing() === member.attachment_id || overrides()[member.attachment_id] !== undefined))];
  }, [] as ReturnType<typeof currentMembers>);
  const currentMember = (id: string) => currentMembers().find(member => member.attachment_id === id);
  const authority = createMemo(() => JSON.stringify([props.gateway && gatewayInteractionIdentity(props.gateway), props.gateway?.permissions]));
  createEffect(on(authority, () => { generation++; setUncertainOperation(''); setBusy(false); setInvitationInvalidated(true); setRemoving(''); setSavingPolicy(false); }, { defer: true }));
  const policy = () => draftPolicy() ?? props.gateway?.policy;
  function reviewPolicy() {
    const draft = draftPolicy();
    if (!draft) return;
    const raw = destinationText() ?? draft.destinations.join('\n');
    const destinations = new Set<string>();
    for (const [i, line] of raw.split(/\r?\n/u).entries()) {
      const address = line.trim();
      if (!address) continue;
      const canonical = gatewayListenAddress(address);
      if (!canonical || canonical !== address || address.startsWith(':') || address.endsWith(':0') || destinations.has(address) || destinations.size >= 64) {
        setInvalidLine(i + 1);
        destinationField?.focus();
        const start = raw.split('\n').slice(0,i).reduce((offset,value) => offset + value.length + 1, 0);
        destinationField?.setSelectionRange(start, start + line.length);
        return;
      }
      destinations.add(address);
    }
    setDraftPolicy({...draft, destinations: [...destinations]});
    setSavingPolicy(true);
  }
  const normalizedEndpoints = () => endpointDraft().map(endpoint => ({
    ...endpoint, address: gatewayConnectionOrigin(endpoint.address) ?? endpoint.address.trim(),
  }));
  const endpointsDirty = () => JSON.stringify(normalizedEndpoints()) !== JSON.stringify(savedEndpoints());
  const endpointsValid = () => {
    const endpoints = normalizedEndpoints();
    if (endpoints.length === 0) return true;
    const ids = new Set<string>();
    const addresses = new Set<string>();
    return endpoints.every(endpoint => {
      if (gatewayConnectionOrigin(endpoint.address) !== endpoint.address) return false;
      if (ids.has(endpoint.endpoint_id) || addresses.has(endpoint.address)) return false;
      ids.add(endpoint.endpoint_id); addresses.add(endpoint.address);
      return Number.isSafeInteger(endpoint.priority) && endpoint.priority >= 0 && endpoint.priority <= 1000;
    });
  };
  const affected = () => members().filter(member => {
    const before = props.gateway?.policy, after = policy();
    if (!before || !after || member.state !== 'active' || member.egress_permission === 'deny') return false;
    const defaultChanged = member.egress_permission === 'inherit' && before.default_egress_allowed !== after.default_egress_allowed;
    const proposed = destinationText()?.split(/\r?\n/u).map(line => line.trim()).filter(Boolean) ?? after.destinations;
    const destinationsChanged = JSON.stringify([...before.destinations].sort()) !== JSON.stringify([...proposed].sort());
    return defaultChanged || (destinationsChanged && (member.egress_permission === 'allow' || before.default_egress_allowed || after.default_egress_allowed));
  });
  async function acknowledgeOperation() {
    const id = uncertainOperation(), gatewayID = props.gateway?.connection_id;
    if (!id || !gatewayID || busy() || props.available === false) return;
    const owner = generation; setBusy(true);
    try {
      const result = await window.redevenDesktopLauncher?.performAction({ kind: 'acknowledge_gateway_operation', connection_id: gatewayID, operation_id: id });
      if (owner !== generation) return;
      if (result?.ok) { setUncertainOperation(''); setError(''); }
      else setError(props.i18n.t('gatewayMembers.failed'));
    } catch { if (owner === generation) setError(props.i18n.t('gatewayMembers.failed')); }
    finally { if (owner === generation) setBusy(false); }
  }
  async function perform(request: DesktopLauncherActionRequest): Promise<DesktopLauncherActionSuccess | undefined> {
    const permissions = props.gateway?.permissions;
    const networkMutation = request.kind === 'reevaluate_gateway_egress' || request.kind === 'update_gateway_members' || request.kind === 'update_gateway_policy' || request.kind === 'update_gateway_network_settings' || request.kind === 'update_gateway_endpoints';
    if (mutationBlocked() || !props.gateway || !(networkMutation ? permissions?.manage_network : permissions?.manage_attachments)) return;
    const current = generation;
    setBusy(true); setError('');
    try {
      const result = await window.redevenDesktopLauncher?.performAction(request);
      if (current !== generation) return;
      if (!result?.ok) {
        if (result?.gateway_error_code === 'NETWORK_VERSION_CONFLICT') {
          await props.refresh();
          if (current !== generation) return;
          if (!props.gateway?.network_version) {
            setError(props.i18n.t('environmentCenter.gatewayPanelUpdateRequiredTitle'));
          } else if (props.gateway.network_version === networkVersion()) {
            setError(props.i18n.t('gatewayMembers.memberChanged'));
          } else {
            setNetworkConflict(true);
          }
          return;
        }
        if (result?.gateway_error_code === 'OPERATION_RESULT_UNKNOWN') {
          if (request.kind === 'invite_gateway_runtime') setInvitationInvalidated(true);
          setUncertainOperation(result.gateway_operation_id ?? '');
          setError(props.i18n.t('gatewayMembers.operationUnknown', { id: result.gateway_operation_id ?? '' }));
          return;
        }
        throw new Error();
      }
      // A failed refresh cannot undo an accepted mutation or hide its delivery.
      try { await props.refresh(); }
      catch { if (current === generation) setError(props.i18n.t('gatewayMembers.refreshFailed')); }
      if (current === generation) return result;
    } catch { if (current === generation) setError(props.i18n.t('gatewayMembers.failed')); }
    finally { if (current === generation) setBusy(false); }
  }
  async function invite() {
    if (!props.gateway || !canIssue()) return;
    const result = await perform({ kind: 'invite_gateway_runtime', connection_id: props.gateway.connection_id });
    const delivery = result?.gateway_invitation_code;
    if (!delivery) return;
    setInvitation(delivery);
    setInvitationInvalidated(false);
    setShareAddress(delivery.share_address);
    setNow(Date.now());
  }
  function copyInvitation(kind: 'address' | 'code') {
    const delivery = invitation();
    if (!canCopy() || !delivery || delivery.expires_at_unix_ms <= Date.now()) return;
    void copy(kind, kind === 'address' ? shareAddress() : delivery.code);
  }
  async function saveMembers() {
    if (!props.gateway) return;
    const items = Object.entries(overrides()).flatMap(([attachment_id, change]) => currentMember(attachment_id) ? [{attachment_id, ...change}] : []);
    if (!items.length) return;
    const result = await perform({ kind: 'update_gateway_members', connection_id: props.gateway.connection_id, items });
    if (!result) return;
    setResults(result.gateway_member_results);
    setOverrides(current => Object.fromEntries(Object.entries(current).filter(([id]) => !result.gateway_member_results?.some(item => item.attachment_id === id && !item.error_code))));
  }
  async function savePolicy() {
    if (!props.gateway || !policy()) return;
    const result = await perform({ kind: 'update_gateway_policy', connection_id: props.gateway.connection_id, policy: policy()! });
    if (result) { setDestinationText(undefined); setDraftPolicy(undefined); setSavingPolicy(false); }
  }
  const entries = (value: string) => value.split(/[,\n]/u).map(item => item.trim()).filter(Boolean);
  const forwardingBindings = () => entries(listenDraft()).map(gatewayListenAddress).filter((value): value is string => value !== null);
  const forwarding = () => Object.fromEntries(normalizedEndpoints().flatMap(({address}) => {
    const binding = forwardingDraft()[address];
    return binding && forwardingBindings().includes(binding) ? [[address,binding]] : [];
  }));
  function networkSnapshot() {
    return { listen: listenDraft(), hosts: hostsDraft(), endpoints: normalizedEndpoints(), forwarding: forwarding() };
  }
  const networkDirty = () => JSON.stringify(networkSnapshot()) !== JSON.stringify(savedNetwork());
  createEffect(on(() => props.gateway, source => untrack(() => {
    if (!source || source.connection_id !== gatewayID || busy()) return;
    if (networkDirty()) {
      if (source.network_version && source.network_version !== networkVersion()) setNetworkConflict(true);
      return;
    }
    loadNetwork(source);
  })));
  function mergeNetwork(source: DesktopGatewaySource) {
    const baseline = savedNetwork();
    if (!baseline || !source.network_version || source.network_version === networkVersion()) return;
    const draft = networkSnapshot();
    const endpoints = endpointDraft();
    const mappings = forwardingDraft();
    loadNetwork(source);
    if (draft.listen !== baseline.listen) setListenDraft(draft.listen);
    if (draft.hosts !== baseline.hosts) setHostsDraft(draft.hosts);
    if (JSON.stringify(draft.endpoints) !== JSON.stringify(baseline.endpoints)) setEndpointDraft(endpoints);
    if (JSON.stringify(draft.forwarding) !== JSON.stringify(baseline.forwarding)) setForwardingDraft(mappings);
  }
  function loadNetwork(source: DesktopGatewaySource) {
    setNetworkVersion(source.network_version);
    setNetworkConflict(false);
    setNetworkSaved(false);
    setNetworkFieldError(undefined);
    setError('');
    const endpoints = source.endpoints ?? [];
    if (JSON.stringify(endpoints) !== JSON.stringify(savedEndpoints())) setInvitationInvalidated(true);
    const listen = source.listener_addresses?.length ? source.listener_addresses : [source.listener_address || ':7443'];
    setSavedEndpoints(endpoints); setEndpointDraft([...endpoints]);
    setListenDraft(listen.join(', ')); setHostsDraft((source.allowed_hosts ?? []).join(', '));
    setForwardingDraft(source.forwarded_origins ?? {});
    setSavedNetwork(networkSnapshot());
  }
  function invalidNetworkField(field: 'listen' | 'hosts') {
    setNetworkFieldError(field); setError(props.i18n.t(field === 'listen' ? 'gatewayNetwork.invalidListen' : 'gatewayNetwork.invalidHosts'));
    if (field === 'hosts' && networkAdvanced) networkAdvanced.open = true;
    queueMicrotask(() => (field === 'listen' ? listenInput : hostsInput)?.focus());
  }
  async function saveEndpoints() {
    if (!props.gateway) return;
    if (removingEndpointID()) return;
    if (!endpointsValid()) { setError(props.i18n.t('gatewayMembers.invalidConnectionAddresses')); return; }
    const listen = entries(listenDraft()).map(gatewayListenAddress);
    const hosts = entries(hostsDraft()).map(gatewayAllowedHost);
    if (!listen.length || listen.includes(null) || new Set(listen).size !== listen.length || listen.length > 16) { invalidNetworkField('listen'); return; }
    if (hosts.includes(null) || new Set(hosts).size !== hosts.length || hosts.length > 64) { invalidNetworkField('hosts'); return; }
    setNetworkFieldError(undefined);
    const endpoints = normalizedEndpoints();
    const changedBinding = listen.join(', ') !== (props.gateway.listener_addresses?.join(', ') || props.gateway.listener_address || ':7443');
    const mappings = forwarding();
    const requested = {listen_addresses:listen as string[],allowed_hosts:hosts as string[],endpoints,
      ...(Object.keys(mappings).length || Object.keys(props.gateway.forwarded_origins ?? {}).length ? {forwarded_origins:mappings} : {})};
    const result = await perform({ kind: 'update_gateway_network_settings', connection_id: props.gateway.connection_id, expected_network_version: networkVersion(), settings:requested });
    if (result) {
      const settings = result.gateway_network_settings?.settings ?? requested;
      setNetworkVersion(result.gateway_network_settings?.network_version ?? props.gateway.network_version);
      setNetworkConflict(false);
      setSavedEndpoints(settings.endpoints); setEndpointDraft([...settings.endpoints]); setInvitation(undefined);
      setListenDraft(settings.listen_addresses.join(', ')); setHostsDraft(settings.allowed_hosts.join(', '));
      setForwardingDraft(settings.forwarded_origins ?? {});
      setSavedNetwork(networkSnapshot());
      setRestartRequired(result.gateway_network_settings?.restart_required ?? changedBinding); setNetworkSaved(true);
    }
  }
  let endpointList: HTMLDivElement | undefined;
  let addAddressButton: HTMLButtonElement | undefined;
  function addEndpoint() {
    const id = `endpoint_${crypto.randomUUID().replaceAll('-', '')}`;
    setEndpointDraft(current => [...current, { endpoint_id: id, address: '', scope: 'lan', priority: current.length }]);
    endpointList?.querySelector<HTMLInputElement>(`[data-endpoint-id="${id}"] input`)?.focus();
  }
  function removeEndpoint(endpointID: string) {
    if (removingEndpointID()) return;
    // Move focus before the retiring row becomes inert. Never take it back after the animation.
    const index = endpointDraft().findIndex(endpoint => endpoint.endpoint_id === endpointID);
    const fields = endpointList?.querySelectorAll<HTMLInputElement>('input');
    const next = fields?.[index + 1] ?? fields?.[index - 1] ?? addAddressButton;
    next?.focus({ preventScroll: true });
    const finishRemoval = () => setEndpointDraft(current => current.filter(endpoint => endpoint.endpoint_id !== endpointID));
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true) {
      finishRemoval();
      return;
    }
    setRemovingEndpointID(endpointID);
    removalTimer = window.setTimeout(() => {
      finishRemoval();
      setRemovingEndpointID(current => current === endpointID ? '' : current);
      removalTimer = undefined;
    }, 180);
  }
  let sectionAnchor: HTMLElement | undefined, enrollmentBack: HTMLButtonElement | undefined;
  const feedback = (dialog = false) => <GatewayOperationFeedback i18n={props.i18n}
    accessChanged={props.available === false && (dialog || props.showAvailabilityNotice !== false)}
    error={dialog && failed() ? props.i18n.t('gatewayJoin.copyFailed') : error()} operationID={uncertainOperation()} reviewDisabled={busy() || props.available === false}
    onReview={() => void acknowledgeOperation()} restoreFocus={() => dialog ? enrollmentStep() === 'invite' ? enrollmentBack : ownedRuntimeChoice : sectionAnchor}
    entries={props.section === 'connection' && (networkSaved() || restartRequired()) ? [{
      id: 'saved', severity: 'info', summary: props.i18n.t(restartRequired() ? 'gatewayNetwork.restartRequired' : 'gatewayNetwork.saved'),
      actions: restartRequired() && props.onRestart && <Button variant="outline" size="sm" icon={Refresh} onClick={props.onRestart}>{props.i18n.t('gatewayExperience.reviewRestart')}</Button>,
    }] : []} />;
  const memberResult = (id: string) => {
    const result = results()?.find(item => item.attachment_id === id);
    if (!result) return [];
    const code = result.error_code;
    return [{ id: 'result', severity: code ? 'error' as const : 'info' as const, detail: code && <details>
      <summary>{props.i18n.t('gatewayJoin.technicalDetails')}</summary><code class="break-all">{code}</code></details>,
      summary: props.i18n.t(!code ? 'gatewayMembers.saved' : code === 'ATTACHMENT_VERSION_CONFLICT' ? 'gatewayMembers.memberChanged'
        : code === 'ATTACHMENT_DENIED' ? 'gatewayMembers.memberDenied' : code === 'ATTACHMENT_CAPACITY' ? 'gatewayMembers.memberCapacity' : 'gatewayMembers.failed') }];
  };
  return (
    <div class="redeven-gateway-members-panel" data-gateway-panel={props.section}>
      <Show when={props.section === 'connection'}>
      <section class="redeven-gateway-settings-section redeven-gateway-setting-row">
        <div class="redeven-gateway-setting-label"><Globe aria-hidden="true" /><h3 ref={el => { sectionAnchor = el; }} tabIndex={-1}>{props.i18n.t('gatewayWorkspace.addresses')}</h3><DesktopTooltip content={props.i18n.t('gatewayMembers.connectionAddressesHelp')}><button type="button" class="redeven-gateway-help-trigger" aria-label={props.i18n.t('gatewayMembers.connectionAddressesHelp')}><HelpIcon aria-hidden="true" /></button></DesktopTooltip></div>
        <div class="redeven-gateway-setting-value">
        <div class="redeven-gateway-endpoint-list" ref={endpointList}>
          <KeyedFor each={endpointDraft()} by={endpoint => endpoint.endpoint_id}>{endpoint => <div class="redeven-gateway-endpoint-shell" data-endpoint-id={endpoint().endpoint_id} classList={{ 'redeven-gateway-endpoint-shell--removing': removingEndpointID() === endpoint().endpoint_id }} inert={removingEndpointID() === endpoint().endpoint_id}>
            <div class="redeven-gateway-endpoint">
            <div class="redeven-gateway-endpoint__address">
              <label class="redeven-gateway-field"><span class="sr-only">{props.i18n.t('gatewayMembers.address')}</span>
                <Input aria-label={props.i18n.t('gatewayMembers.address')} disabled={props.available === false || busy() || !props.gateway?.permissions?.manage_network} size="sm" class="w-full min-w-0 redeven-gateway-network-input" value={endpoint().address} placeholder={props.i18n.t('gatewayNetwork.addressPlaceholder')} autocomplete="off" spellcheck={false}
                  onInput={event => setEndpointDraft(current => current.map(item => item.endpoint_id === endpoint().endpoint_id ? { ...item, address: event.currentTarget.value.trim() } : item))} />
              </label>
              <DesktopTooltip content={props.i18n.t('gatewayMembers.removeAddress')}><Button class="cursor-pointer" size="icon" variant="ghost" aria-label={props.i18n.t('gatewayMembers.removeAddress')} disabled={props.available === false || busy() || Boolean(removingEndpointID()) || !props.gateway?.permissions?.manage_network} onClick={() => removeEndpoint(endpoint().endpoint_id)}><Trash class="h-3.5 w-3.5" /></Button></DesktopTooltip>
            </div>
            <Show when={props.gateway?.endpoint_last_used_at?.[endpoint().endpoint_id]}>{lastUsedAt => <span class="redeven-gateway-endpoint__meta">{props.i18n.t('gatewayMembers.usedByRuntime')} · {new Date(lastUsedAt()).toLocaleString(props.i18n.locale)}</span>}</Show>
            </div>
          </div>}</KeyedFor>
        </div>
        <div class="redeven-gateway-endpoint-actions">
          <Button ref={addAddressButton} size="sm" variant="ghost" icon={Plus} disabled={props.available === false || busy() || !props.gateway?.permissions?.manage_network || endpointDraft().length >= 16} onClick={addEndpoint}>{props.i18n.t('gatewayMembers.addAddress')}</Button>
          <Show when={!endpointDraft().length}><span class="redeven-gateway-inline-empty">{props.i18n.t('gatewayWorkspace.addressMissing')}</span></Show>
        </div>
        </div>
      </section>
      <section class="redeven-gateway-settings-section redeven-gateway-setting-row">
        <div class="redeven-gateway-setting-label"><Terminal aria-hidden="true" /><h3>{props.i18n.t('gatewayNetwork.listenTitle')}</h3><DesktopTooltip content={props.i18n.t('gatewayNetwork.listenHelp')}><button type="button" class="redeven-gateway-help-trigger" aria-label={props.i18n.t('gatewayNetwork.listenHelp')}><HelpIcon aria-hidden="true" /></button></DesktopTooltip></div>
        <div class="redeven-gateway-setting-value">
          <label class="redeven-gateway-field"><span class="sr-only">{props.i18n.t('gatewayNetwork.listenAddress')}</span><Input ref={listenInput} aria-invalid={networkFieldError() === 'listen' || undefined} id="gateway-listen-addresses" class="redeven-gateway-network-input" value={listenDraft()} placeholder={props.i18n.t('gatewayNetwork.listenAddressPlaceholder')} size="sm" spellcheck={false} disabled={props.available === false || busy() || !props.gateway?.permissions?.manage_network} onInput={event => { setListenDraft(event.currentTarget.value); setNetworkSaved(false); setNetworkFieldError(undefined); setError(''); }} /></label>
          <div class="redeven-gateway-listener-status"><Show when={props.gateway?.listener_running}><span>{props.i18n.t('gatewayNetwork.active')} <code>{(props.gateway?.active_listener_addresses ?? props.gateway?.listener_addresses ?? [props.gateway?.listener_address]).join(', ')}</code></span></Show><span>{props.i18n.t('gatewayNetwork.nextStart')}</span></div>
        </div>
      </section>
      <details ref={networkAdvanced} data-gateway-network-advanced class="redeven-gateway-disclosure redeven-gateway-network-advanced group">
        <summary class="redeven-gateway-network-summary"><span class="redeven-gateway-item-name"><Shield aria-hidden="true" />{props.i18n.t('gatewayNetwork.advanced')}</span><span class="redeven-gateway-network-summary-status">{props.i18n.t(entries(hostsDraft()).length ? 'gatewayNetwork.restrictedHosts' : 'gatewayNetwork.allHosts',{count:entries(hostsDraft()).length})}</span><ChevronDown aria-hidden="true" /></summary>
        <div class="redeven-gateway-network-advanced__content">
          <KeyedFor each={normalizedEndpoints().filter(endpoint => gatewayConnectionOrigin(endpoint.address))} by={endpoint => endpoint.endpoint_id}>{endpoint =>
            <GatewayPicker label={props.i18n.t('gatewayNetwork.forwardTo', {address:endpoint().address})} placeholder=""
              disabled={props.available === false || busy() || !props.gateway?.permissions?.manage_network}
              value={forwarding()[endpoint().address] ?? 'direct'} options={[{value:'direct',label:props.i18n.t('gatewayNetwork.noForwarding')},...forwardingBindings().map(binding => ({value:binding,label:binding}))]}
              onChange={value => { setForwardingDraft(current => ({...current,[endpoint().address]:value === 'direct' ? '' : value})); setNetworkSaved(false); }} />
          }</KeyedFor>
          <div class="redeven-gateway-setting-label"><label for="gateway-allowed-hosts">{props.i18n.t('gatewayNetwork.allowedHosts')}</label><DesktopTooltip content={props.i18n.t('gatewayNetwork.hostsHelp')}><button type="button" class="redeven-gateway-help-trigger" aria-label={props.i18n.t('gatewayNetwork.hostsHelp')}><HelpIcon aria-hidden="true" /></button></DesktopTooltip></div>
          <Input ref={hostsInput} aria-invalid={networkFieldError() === 'hosts' || undefined} id="gateway-allowed-hosts" class="redeven-gateway-network-input" value={hostsDraft()} placeholder={props.i18n.t('gatewayNetwork.allowedHostsPlaceholder')} size="sm" spellcheck={false} disabled={props.available === false || busy() || !props.gateway?.permissions?.manage_network} onInput={event => { setHostsDraft(event.currentTarget.value); setNetworkSaved(false); setNetworkFieldError(undefined); setError(''); }} />
        </div>
      </details>
      <Show when={networkConflict()}>
        <div class="redeven-gateway-review redeven-gateway-content-enter" role="alert">
          <p>{props.i18n.t('gatewayNetwork.conflict')}</p>
          <dl class="space-y-1 break-all text-xs text-muted-foreground">
            <dt>{props.i18n.t('gatewayNetwork.listenTitle')}</dt><dd>{props.gateway?.listener_addresses?.join(', ') || '—'}</dd>
            <dt>{props.i18n.t('gatewayNetwork.allowedHosts')}</dt><dd>{props.gateway?.allowed_hosts?.join(', ') || '—'}</dd>
            <dt>{props.i18n.t('gatewayJoin.address')}</dt>
            <For each={props.gateway?.endpoints} fallback={<dd>—</dd>}>{item => <dd>{item.address}
              <Show when={props.gateway?.forwarded_origins?.[item.address]}>{binding => <> → {binding()}</>}</Show>
            </dd>}</For>
          </dl>
          <Button variant="outline" size="sm" disabled={busy() || !props.gateway?.network_version || props.gateway.network_version === networkVersion()}
            onClick={() => props.gateway && mergeNetwork(props.gateway)}>{props.i18n.t('gatewayNetwork.merge')}</Button>
          <Button variant="outline" size="sm" disabled={busy()} onClick={() => props.gateway && loadNetwork(props.gateway)}>{props.i18n.t('gatewayNetwork.reload')}</Button>
        </div>
      </Show>
      <div class="redeven-gateway-network-actions">{feedback()}<Button class="ml-auto cursor-pointer whitespace-nowrap" size="sm" icon={Save} aria-label={props.i18n.t('gatewayNetwork.save')} disabled={mutationBlocked() || Boolean(removingEndpointID()) || !props.gateway?.permissions?.manage_network || networkConflict() || !networkDirty()} onClick={() => void saveEndpoints()}><StableText reserve={[props.i18n.t('common.save'),props.i18n.t('gatewayNetwork.saving')]}>{props.i18n.t(busy() ? 'gatewayNetwork.saving' : 'common.save')}</StableText></Button></div>
      </Show>
      <Show when={props.section === 'runtimes'}>
      <Dialog open={enrolling() && !props.suspended} onOpenChange={open => { if (!open) closeEnrollment(); }}
        onPresenceChange={present => {
          props.onPresenceChange?.(present);
          if (present) requestAnimationFrame(() => (enrollmentStep() === 'invite' ? invitationHeading : ownedRuntimeChoice)?.focus());
        }}
        title={props.i18n.t(enrollmentStep() === 'invite' ? 'gatewayMembers.invite' : 'gatewayExperience.connectRuntime')}
        closeLabel={props.i18n.t('common.close')} class="redeven-gateway-dialog redeven-gateway-task-dialog"
        contentClass="redeven-gateway-dialog__content"
        header={<div class="redeven-gateway-task-heading">
          <Show when={enrollmentStep() === 'invite'}>
            <Button ref={enrollmentBack} icon={ArrowLeft} variant="ghost" size="icon" onClick={leaveInvitation}
              aria-label={props.i18n.t('gatewayJoin.back')} title={props.i18n.t('gatewayJoin.back')} />
          </Show>
          <h3 ref={invitationHeading} tabIndex={-1}>{props.i18n.t(enrollmentStep() === 'invite' ? 'gatewayMembers.invite' : 'gatewayExperience.connectRuntime')}</h3>
          <Show when={enrollmentStep() === 'invite' && issuerName()}>
            <span class="redeven-gateway-task-owner" title={issuerName()}>{issuerName()}</span>
          </Show>
          {feedback(true)}
          <Button variant="ghost" size="icon" icon={X} aria-label={props.i18n.t('common.close')} onClick={closeEnrollment} />
        </div>}>
        <div data-gateway-runtime-enrollment>
        <div class="redeven-gateway-onboarding-choices" hidden={enrollmentStep() !== 'choice'}>
          <Button ref={ownedRuntimeChoice} variant="outline" aria-label={props.i18n.t('gatewayExperience.ownedRuntime')} disabled={!canEnroll() || busy()} onClick={() => props.onEnroll?.()}>
            <Terminal aria-hidden="true" />
            <span><strong>{props.i18n.t('gatewayExperience.ownedRuntime')}</strong>{props.i18n.t('gatewayExperience.ownedRuntimeHelp')}</span>
            <ChevronRight aria-hidden="true" />
          </Button>
          <Button ref={otherRuntimeChoice} variant="outline" aria-label={props.i18n.t('gatewayExperience.otherRuntime')} disabled={!canEnroll() || busy()} onClick={() => { setEnrollmentStep('invite'); queueMicrotask(() => invitationHeading?.focus()); }}>
            <Link aria-hidden="true" />
            <span><strong>{props.i18n.t('gatewayExperience.otherRuntime')}</strong>{props.i18n.t('gatewayExperience.otherRuntimeHelp')}</span>
            <ChevronRight aria-hidden="true" />
          </Button>
        </div>
      </div>
        <section data-gateway-invite-others hidden={enrollmentStep() !== 'invite'}>
          <Show when={!delivering()}>
            <p class="redeven-gateway-help">{props.i18n.t('gatewayMembers.inviteHelp')} {props.i18n.t('gatewayMembers.reissueWarning')}</p>
            <Show when={!savedEndpoints().length}>
              <p role="status" class="redeven-gateway-empty-state">{props.i18n.t('gatewayMembers.noConnectionAddresses')}</p>
            </Show>
            <div class="redeven-gateway-issue-footer">
              <Show when={!savedEndpoints().length && props.onNetwork}>
                <Button variant="outline" size="sm" onClick={() => props.onNetwork?.()}>{props.i18n.t('gatewayMembers.connectionAddresses')}</Button>
              </Show>
              <Button size="sm" icon={Plus} disabled={!canIssue()} onClick={() => void invite()}>{props.i18n.t('gatewayMembers.createInvitation')}</Button>
            </div>
          </Show>
          <Show when={delivering() && invitation()}>{delivery => (
            <div class="redeven-gateway-content-enter redeven-gateway-invitation-card">
              <span role="status" class="sr-only">{props.i18n.t(copied() ? 'gatewayJoin.copied' : 'gatewayMembers.invitationReady')}</span>
              <div class="redeven-gateway-delivery-row">
                <Show when={delivery().share_addresses.length > 1} fallback={
                  <div class="redeven-gateway-delivery-field">
                    <span>{props.i18n.t('gatewayJoin.address')}</span>
                    <span class="redeven-gateway-delivery-value">{shareAddress()}</span>
                  </div>
                }>
                  <GatewayPicker label={props.i18n.t('gatewayJoin.address')} placeholder="" disabled={busy()} value={shareAddress()}
                    options={delivery().share_addresses.map(value => ({ value, label: value }))}
                    onChange={setShareAddress} />
                </Show>
                <GatewayCopyButton label={props.i18n.t('gatewayJoin.copyAddress')} copiedLabel={props.i18n.t('gatewayJoin.copied')}
                  copied={copied() === 'address'} disabled={!canCopy()} onCopy={() => copyInvitation('address')} />
              </div>
              <div class="redeven-gateway-delivery-row">
                <div class="redeven-gateway-delivery-field">
                  <span>{props.i18n.t('gatewayJoin.code')}</span>
                  <code class="redeven-gateway-delivery-value font-mono">{delivery().code.match(/.{1,5}/g)?.join('-')}</code>
                </div>
                <GatewayCopyButton label={props.i18n.t('gatewayJoin.copyCode')} copiedLabel={props.i18n.t('gatewayJoin.copied')}
                  copied={copied() === 'code'} disabled={!canCopy()} onCopy={() => copyInvitation('code')} />
              </div>
              <div class="redeven-gateway-issue-footer">
                <p role="timer" class="redeven-gateway-expiry">{delivery().expires_at_unix_ms <= now()
                  ? props.i18n.t('gatewayJoin.expired')
                  : props.i18n.tn('gatewayJoin.expiresIn', Math.ceil((delivery().expires_at_unix_ms - now()) / 60000))}</p>
                <DesktopTooltip content={props.i18n.t('gatewayMembers.reissueWarning')}>
                  <Button variant="ghost" size="sm" icon={Refresh} disabled={!canIssue()} onClick={() => void invite()}>
                    {props.i18n.t(invitationInvalidated() ? 'gatewayMembers.createInvitation' : 'gatewayJoin.regenerate')}
                  </Button>
                </DesktopTooltip>
              </div>
            </div>
          )}</Show>
        </section>
      </Dialog>
      <div>
      <section class="redeven-gateway-settings-section">
        <div class="redeven-gateway-section-heading"><h3 ref={el => { sectionAnchor = el; }} tabIndex={-1} class="redeven-gateway-section-title">{props.i18n.t('gatewayMembers.members')}</h3><div class="flex items-center gap-2"><Show when={!enrolling()}>{feedback()}</Show><Show when={props.onEnroll}><Button ref={enrollmentTrigger} data-gateway-add-environment size="sm" icon={Plus} disabled={!canEnroll() || busy()} onClick={openEnrollment}>{props.i18n.t('gatewayExperience.connectRuntime')}</Button></Show></div></div>
        <Show when={members().length} fallback={<p class="redeven-gateway-empty-state redeven-gateway-member-empty">{props.i18n.t('gatewayMembers.empty')}</p>}>
          <ul class="redeven-gateway-member-list"><KeyedFor each={members()} by={member => member.attachment_id}>{member => <li class="redeven-gateway-member-row">
            <div class="redeven-gateway-member-heading">
              <Terminal aria-hidden="true" />
              <strong>{member().display_name}</strong>
              <DesktopTargetFeedback i18n={props.i18n} unavailable={!currentMember(member().attachment_id)}
                entries={memberResult(member().attachment_id)} restoreFocus={() => sectionAnchor} />
              <EnvironmentStatusIndicator tone={member().connected ? 'success' : 'neutral'}>
                {props.i18n.t(member().connected ? 'gatewayMembers.connected' : 'gatewayMembers.offline')}
              </EnvironmentStatusIndicator>
            </div>
            <div class="redeven-gateway-member-policy">
            <GatewayPicker label={props.i18n.t('gatewayMembers.egressPermission')} placeholder=""
              disabled={props.available === false || busy() || !currentMember(member().attachment_id) || !props.gateway?.permissions?.manage_network}
              value={overrides()[member().attachment_id]?.egress_permission ?? member().egress_permission}
              options={(['inherit', 'allow', 'deny'] as const).map(value => ({ value, label: props.i18n.t('gatewayMembers.' + value as 'gatewayMembers.inherit') }))}
              onChange={value => {
                const {attachment_id, attachment_version, egress_permission} = member();
                setResults(current => current?.filter(item => item.attachment_id !== attachment_id));
                setOverrides(current => ({...current, [attachment_id]: {
                  expected_attachment_version: current[attachment_id]?.expected_attachment_version ?? attachment_version,
                  expected_egress_permission: current[attachment_id]?.expected_egress_permission ?? egress_permission,
                  egress_permission: value as GatewayEgressPermission,
                }}));
              }} />
            <div class="redeven-gateway-member-effective">
              <p title={props.i18n.t('gatewayMembers.egressPolicyHelp')}>{props.i18n.t(member().effective_egress_allowed ? 'gatewayMembers.egressAllowed' : 'gatewayMembers.egressDenied')}</p>
            </div>
            </div>
            <div class="redeven-gateway-member-tools">
            <details class="redeven-gateway-disclosure"><summary>{props.i18n.t('gatewayJoin.technicalDetails')}<ChevronDown aria-hidden="true" /></summary>
              <code>{member().attachment_id}</code>
            </details>
            <Show when={overrides()[member().attachment_id]}>
              <Button variant="ghost" size="xs" disabled={busy()} onClick={() => {
                const id = member().attachment_id;
                setOverrides(current => Object.fromEntries(Object.entries(current).filter(([key]) => key !== id)));
                setResults(current => current?.filter(item => item.attachment_id !== id));
              }}>{props.i18n.t('common.cancel')}</Button>
            </Show>
            <Button size="xs" icon={Refresh} variant="ghost" disabled={mutationBlocked() || !currentMember(member().attachment_id) || !props.gateway?.permissions?.manage_network}
              onClick={() => props.gateway && void perform({ kind: 'reevaluate_gateway_egress', connection_id: props.gateway.connection_id,
                attachment_id: member().attachment_id, attachment_version: member().attachment_version })}>{props.i18n.t('gatewayMembers.reevaluate')}</Button>
            <Show when={removing() === member().attachment_id}><p role="alert" class="text-xs text-warning">{props.i18n.t('gatewayMembers.leaveImpact')}</p><Button variant="ghost" size="xs" onClick={() => setRemoving('')}>{props.i18n.t('common.cancel')}</Button></Show>
            <Button size="xs" icon={Trash} variant={removing() === member().attachment_id ? 'destructive' : 'ghost'} disabled={mutationBlocked() || !currentMember(member().attachment_id) || !props.gateway?.permissions?.manage_attachments}
              onClick={() => {
                if (removing() !== member().attachment_id) { setRemoving(member().attachment_id); return; }
                if (props.gateway) void perform({ kind: 'remove_gateway_member', connection_id: props.gateway.connection_id, attachment_id: member().attachment_id, attachment_version: member().attachment_version }).then(result => { if (result) setRemoving(''); });
              }}>{props.i18n.t(removing() === member().attachment_id ? 'gatewayMembers.confirmRemove' : 'gatewayMembers.remove')}</Button>
            </div>
          </li>}</KeyedFor></ul>
        </Show>
        <Show when={Object.keys(overrides()).length}><div class="redeven-gateway-content-enter redeven-gateway-review">
          <p class="text-xs text-warning">{props.i18n.t('gatewayMembers.egressImpact')}</p>
          <Button class="cursor-pointer" size="sm" disabled={mutationBlocked()} onClick={() => void saveMembers()}>{props.i18n.t('gatewayMembers.confirmSave')}</Button>
        </div></Show>
      </section>
      </div>

      </Show>
      <Show when={props.section === 'policy'}>
      <div class="relative"><div class="absolute right-8 top-0 z-10">{feedback()}</div>
      <Show when={policy()}>{current => <details class="redeven-gateway-disclosure redeven-gateway-policy group">
        <summary ref={el => { sectionAnchor = el; }} class="flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden"><span class="redeven-gateway-item-name pr-8"><Globe aria-hidden="true" />{props.i18n.t('gatewayMembers.policy')}</span><ChevronDown class="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" /></summary>
        <div class="redeven-gateway-policy-content">
        <Checkbox label={props.i18n.t('gatewayMembers.defaultAllow')} checked={current().default_egress_allowed}
          disabled={props.available === false || busy() || !props.gateway?.permissions?.manage_network}
          onChange={default_egress_allowed => { setDraftPolicy({ ...current(), default_egress_allowed }); setSavingPolicy(false); }} />
        <label class="space-y-2 text-sm"><span>{props.i18n.t('gatewayMembers.destinations')}</span>
          <textarea class="w-full rounded-md border border-border bg-background p-2 font-mono text-sm" rows={3}
            aria-label={props.i18n.t('gatewayMembers.destinations')}
            disabled={props.available === false || busy() || !props.gateway?.permissions?.manage_network}
            ref={destinationField} aria-invalid={!!invalidLine()}
            value={destinationText() ?? current().destinations.join('\n')}
            onInput={event => {
              setDestinationText(event.currentTarget.value);
              setDraftPolicy({...current()});
              setInvalidLine(undefined);
              setSavingPolicy(false);
            }} />
          <Show when={invalidLine()}>{line => <span role="alert" class="text-xs text-destructive">{props.i18n.t('gatewayMembers.invalidDestination', {line: String(line())})}</span>}</Show>
        </label>
        <details class="redeven-gateway-disclosure"><summary class="cursor-pointer text-xs text-muted-foreground">{props.i18n.t('gatewayJoin.technicalDetails')}</summary><p class="py-2 text-xs text-muted-foreground">{props.i18n.t('gatewayMembers.automaticHelp')}</p>
        <div class="space-y-1 text-xs text-muted-foreground"><For each={['attachment.admit', 'access.open', 'egress.open'] as const}>{action =>
          <p>{props.i18n.t(action === 'attachment.admit' ? 'gatewayMembers.hookMemberAdmission' : action === 'access.open' ? 'gatewayMembers.hookSessionAccess' : 'gatewayMembers.hookEgress')}: {props.i18n.t(props.gateway?.hook_status?.[action] === 'invalid' ? 'gatewayMembers.hookInvalid' : props.gateway?.hook_status?.[action] === 'configured' ? 'gatewayMembers.hookConfigured' : 'gatewayMembers.hookAbsent')} <code>({action})</code></p>}
        </For></div></details>
        <Show when={draftPolicy()}>
          <div class="redeven-gateway-content-enter space-y-2">
            <p class="text-xs">{props.i18n.t('gatewayMembers.affected')}: {affected().map(member => member.display_name).join(', ') || props.i18n.t('gatewayMembers.none')}</p>
            <Show when={savingPolicy()}><p class="text-xs">{props.i18n.t('gatewayMembers.destinations')} · {policy()?.destinations.length}</p><p role="alert" class="redeven-gateway-content-enter text-xs text-warning">{props.i18n.t('gatewayMembers.egressImpact')}</p></Show>
            <Button class="cursor-pointer" size="sm" disabled={mutationBlocked()} onClick={() => savingPolicy() ? void savePolicy() : reviewPolicy()}>{props.i18n.t(savingPolicy() ? 'gatewayMembers.confirmSave' : 'common.save')}</Button>
          </div>
        </Show>
        </div>
      </details>}</Show></div>
      </Show>
    </div>
  );
}

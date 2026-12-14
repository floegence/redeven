import { FlowerContextDialog as Dialog } from '../../../internal/flower_ui/src/FlowerContextDialog';
import { type DesktopRuntimeTargetID } from '../shared/desktopRuntimePlacement';
import { GatewayPicker } from './GatewayPicker';
import { DesktopTargetFeedback } from './DesktopTargetFeedback';
import type { DesktopGatewaySource } from '../shared/desktopGateway';
import { gatewayRuntimeAddress, savedGatewaySuggestions } from './savedGatewaySuggestions';
import { Check, Monitor, ArrowLeft, ArrowRight } from '@floegence/floe-webapp-core/icons';
import { Button, Input, StableText, Stepper, Tabs, TabPanel } from '@floegence/floe-webapp-core/ui';
import { createEffect, createMemo, createSignal, createUniqueId, on, onCleanup, onMount, Show, type JSX } from 'solid-js';

import type { GatewayJoinPreview, GatewayAttachmentOperation, GatewayEnrollmentPurpose, GatewayAttachmentStatus, GatewayAttachmentSnapshot } from '../shared/gatewayJoin';
import type { GatewayEndpoint } from '../shared/gatewayMembership';
import { gatewayInteractionIdentity } from './environmentInteractionIdentity';
import type { DesktopI18n } from '../shared/i18n';

let nextConnectionToken = Date.now();

export type RuntimeGatewayPreparationResult = Readonly<{ ok: boolean; authenticationRequired?: boolean }>;

/** Verification belongs to the selected Runtime; only a verified preview can be confirmed. */
export function RuntimeGatewayJoinPanel(props: Readonly<{
  targetID: DesktopRuntimeTargetID; targetLabel?: string; i18n: DesktopI18n; disabled?: boolean;
  gatewayID?: string;
  recoverGateway?: (gateway: DesktopGatewaySource) => Promise<boolean>;
  gateways?: readonly DesktopGatewaySource[]; address?: string; code?: string; focusOwner?: () => void;
  purpose?: GatewayEnrollmentPurpose; embedded?: boolean; onClose?: () => void; openRequest?: number; hideTrigger?: boolean;
  connectionRequest?: number; wizard?: boolean; canConnect?: boolean; submissionBlocked?: boolean; runtimeStartedAtUnixMS?: number;
  managementCoordinates?: string; settingsAction?: JSX.Element; preparation?: JSX.Element; preparationActions?: JSX.Element;
  targetUnavailable?: boolean; preparationError?: string;
  preparationAction?: Readonly<{ label: string; disabled: boolean; run: (sshPassword?: string) => Promise<RuntimeGatewayPreparationResult> }>;
  authorityKey?: string;
  suspended?: boolean;
  onPreparationRequired?: (failure: 'runtime_not_started' | 'SECURITY_RESTART_REQUIRED' | 'SETTINGS_RUNTIME_INCOMPATIBLE') => void;
}>) {
  const [open, setOpen] = createSignal(false);
  const [address, setAddress] = createSignal(props.address ?? '');
  const [code, setCode] = createSignal(props.code ?? '');
  const [joined, setJoined] = createSignal<GatewayAttachmentStatus>();
  const [uncertainGateway, setUncertainGateway] = createSignal<string>();
  const [pendingMember, setPendingMember] = createSignal<GatewayAttachmentStatus>();
  const [canceling, setCanceling] = createSignal(false);
  const [pendingRemovals, setPendingRemovals] = createSignal(0);
  let submitted: GatewayJoinPreview | undefined;
  let latestStatus: GatewayAttachmentSnapshot | undefined;
  const [preview, setPreview] = createSignal<GatewayJoinPreview>();
  const [previewInvalidated, setPreviewInvalidated] = createSignal(false);
  const [pending, setPending] = createSignal<'preparing' | 'connecting' | 'verifying' | 'joining' | 'saving-address' | 'retrying-removals' | 'creating-invitation' | 'starting-gateway' | null>(null);
  const busy = () => pending() !== null;
  const [error, setError] = createSignal('');
  const [statusError, setStatusError] = createSignal('');
  const [authenticationRequired, setAuthenticationRequired] = createSignal(false);
  const [password, setPassword] = createSignal('');
  const [connectionLost, setConnectionLost] = createSignal(false);
  let passwordInput: HTMLInputElement | undefined;
  let connection: { runtime_target_id: DesktopRuntimeTargetID; connection_token: number } | undefined;
  const connectionScope = () => connection ??= { runtime_target_id: props.targetID, connection_token: ++nextConnectionToken };
  const releaseConnection = () => {
    const previous = connection;
    connection = undefined;
    setPassword(''); setAuthenticationRequired(false); setConnectionLost(false);
    if (previous) void window.redevenDesktopLauncher?.performAction({ kind: 'close_runtime_gateway', ...previous }).catch(() => undefined);
  };
  const purpose = () => props.purpose ?? 'join';
  const canConnect = () => props.canConnect !== false;
  const blocked = () => props.suspended === true || props.submissionBlocked === true;
  const runtimeStart = createMemo(() => props.runtimeStartedAtUnixMS);
  const managementCoordinates = createMemo(() => props.managementCoordinates);
  const authorityKey = createMemo(() => props.authorityKey);
  const [step, setStep] = createSignal(0);
  const currentStep = createMemo(() => props.wizard ? step() : preview() ? 2 : 1);
  const [now, setNow] = createSignal(Date.now());
  let generation = 0, statusGeneration = 0;
  let trigger: HTMLButtonElement | undefined, addressInput: HTMLInputElement | undefined, savedGatewayInput: HTMLDivElement | undefined, codeInput: HTMLInputElement | undefined, confirmButton: HTMLButtonElement | undefined;
  let connectionHeading: HTMLHeadingElement | undefined, confirmationHeading: HTMLHeadingElement | undefined;
  const focusConfirmation = () => props.wizard ? confirmationHeading?.focus({ preventScroll: true }) : confirmButton?.focus();
  let scrollViewport: HTMLDivElement | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastConnectionRequest = 0;
  let lastOpenRequest = props.openRequest ?? 0;
  const expiryTimer = setInterval(() => setNow(Date.now()), 1000);
  const text = props.i18n.t;
  // Snapshot identity is observational; only changed enrollment coordinates reset a draft.
  const targetID = createMemo(() => props.targetID);
  const initialAddress = createMemo(() => props.address ?? '');
  const initialCode = createMemo(() => props.code ?? '');
  const initialPurpose = createMemo(purpose);
  const [endpointDelivery, setEndpointDelivery] = createSignal<{ gatewayID: string; baseline: string; endpoints: readonly GatewayEndpoint[] }>();
  createEffect(() => {
    const delivery = endpointDelivery();
    if (!delivery) return;
    const gateway = props.gateways?.find(value => value.connection_id === delivery.gatewayID);
    if (!gateway || JSON.stringify(gateway.endpoints ?? []) !== delivery.baseline) setEndpointDelivery(undefined);
  });
  const sources = createMemo(() => (props.gateways ?? []).map(gateway => {
    const delivery = endpointDelivery();
    return delivery?.gatewayID === gateway.connection_id && delivery.baseline === JSON.stringify(gateway.endpoints ?? [])
      ? { ...gateway, endpoints: delivery.endpoints } : gateway;
  }));
  const suggestions = createMemo(() => savedGatewaySuggestions(sources(), props.targetID));
  let addressInteracted = false;
  type AddressMode = 'saved' | 'new';
  const initialSavedGateway = () => suggestions().find(suggestion => props.gatewayID ? suggestion.gatewayID === props.gatewayID : suggestion.addresses.includes(initialAddress().trim()));
  const [addressMode, setAddressMode] = createSignal<AddressMode>(suggestions().length && (!initialAddress().trim() || initialSavedGateway()) ? 'saved' : 'new');
  const [savedGatewayID, setSavedGatewayID] = createSignal(initialSavedGateway()?.gatewayID ?? '');
  const [savedAddress, setSavedAddress] = createSignal(initialSavedGateway()?.addresses.find(value => value === initialAddress().trim()) ?? initialSavedGateway()?.addresses[0] ?? '');
  const [endpointDrafts, setEndpointDrafts] = createSignal<Record<string, string>>({});
  let endpointInput: HTMLInputElement | undefined;
  const addressTabsID = createUniqueId();
  const savedTabID = addressTabsID + '-saved-tab', newTabID = addressTabsID + '-new-tab';
  const savedPanelID = addressTabsID + '-saved-panel', newPanelID = addressTabsID + '-new-panel';
  const selectedSuggestion = createMemo(() => suggestions().find(suggestion => suggestion.gatewayID === savedGatewayID()));
  const selectedGateway = createMemo(() => selectedSuggestion() && sources().find(gateway => gateway.connection_id === savedGatewayID()));
  const selectedAddresses = () => selectedSuggestion()?.addresses ?? [];
  const selectedSavedAddress = createMemo(() => selectedAddresses().includes(savedAddress()) ? savedAddress() : '');
  const effectiveAddress = createMemo(() => addressMode() === 'saved' ? selectedSavedAddress() : address().trim());
  const canManageGateway = () => !!selectedGateway()?.permissions?.manage_attachments && selectedGateway()?.connection_kind !== 'url';
  const canManageNetwork = () => !!selectedGateway()?.permissions?.manage_network && selectedGateway()?.connection_kind !== 'url';
  const endpointDraft = () => endpointDrafts()[savedGatewayID()] ?? '';
  const draftAddress = () => selectedGateway() ? gatewayRuntimeAddress(endpointDraft(), selectedGateway()!, props.targetID) : null;
  const focusAddress = () => (addressMode() === 'saved' ? savedGatewayInput?.querySelector<HTMLElement>('[data-floe-dropdown-trigger]') : addressInput)?.focus();
  const changeAddressMode = (mode: AddressMode) => {
    addressInteracted = true;
    if (mode === addressMode()) return;
    setAddressMode(mode);
    invalidate();
  };
  const updateSavedGateway = (value: string) => {
    addressInteracted = true;
    if (savedGatewayID() === value) return;
    invalidate();
    if (savedGatewayID()) setCode('');
    setSavedGatewayID(value);
    setSavedAddress(selectedAddresses()[0] ?? '');
    queueMicrotask(() => selectedAddresses().length ? codeInput?.focus() : endpointInput?.focus());
  };
  const manualAddressField = () => <label class="redeven-gateway-join-field"><span>{text('gatewayJoin.address')}</span><Input ref={addressInput} value={address()} placeholder={text('gatewayNetwork.addressPlaceholder')} autocomplete="off" spellcheck={false} disabled={busy()}
    onInput={event => { addressInteracted = true; invalidate(); setAddress(event.currentTarget.value); }} /></label>;
  const invalidate = () => { if (pending() === 'joining' || uncertainGateway()) return; generation++; setPreview(undefined); setPending(null); setError(''); };
  const chooseInitialAddress = (value: string) => {
    addressInteracted = false;
    const matching = suggestions().find(suggestion => props.gatewayID ? suggestion.gatewayID === props.gatewayID : suggestion.addresses.includes(value.trim()));
    setAddress(value);
    setSavedGatewayID(matching?.gatewayID ?? '');
    setSavedAddress(matching?.addresses.find(address => address === value.trim()) ?? matching?.addresses[0] ?? '');
    setAddressMode(matching ? 'saved' : value.trim() || !suggestions().length ? 'new' : 'saved');
  };
  createEffect(on(suggestions, available => {
    const selected = savedGatewayID();
    const entry = available.find(suggestion => suggestion.gatewayID === selected);
    if (selected && (!entry || savedAddress() && !entry.addresses.includes(savedAddress()))) {
      if (!entry) setSavedGatewayID('');
      setSavedAddress(entry?.addresses[0] ?? '');
      if (addressMode() === 'saved') invalidate();
    }
    if (entry?.addresses.length && !savedAddress()) setSavedAddress(entry.addresses[0]!);
    if (!available.length && addressMode() === 'saved') {
      setAddressMode('new');
      invalidate();
    } else if (available.length && !addressInteracted && !address().trim() && addressMode() === 'new') {
      const restoreFocus = document.activeElement === addressInput;
      setAddressMode('saved');
      if (restoreFocus) queueMicrotask(focusAddress);
    }
  }, { defer: true }));
  const gatewayAuthority = createMemo(() => {
    const gateway = selectedGateway();
    return gateway ? JSON.stringify([gatewayInteractionIdentity(gateway), gateway.permissions]) : '';
  });
  createEffect(on(gatewayAuthority, () => { invalidate(); }, { defer: true }));
  async function saveGatewayAddress() {
    const gateway = selectedGateway(), origin = draftAddress();
    if (!gateway || !origin || !canManageNetwork() || blocked() || busy()) return;
    invalidate(); const current = generation;
    const baseline = JSON.stringify(gateway.endpoints ?? []);
    const endpoints = [...(gateway.endpoints ?? [])];
    if (!endpoints.some(endpoint => endpoint.address === origin)) endpoints.push({
      endpoint_id: 'endpoint_' + crypto.randomUUID().replaceAll('-', ''), address: origin, scope: 'lan', priority: endpoints.length,
    });
    setPending('saving-address');
    try {
      const result = await window.redevenDesktopLauncher?.performAction({ kind: 'update_gateway_endpoints', connection_id: gateway.connection_id, expected_network_version: gateway.network_version, endpoints });
      if (current !== generation) return;
      if (!result?.ok || !result.gateway_endpoints?.some(endpoint => endpoint.address === origin)) {
        if (result && !result.ok && result.gateway_error_code === 'NETWORK_VERSION_CONFLICT') {
          setError(text(gateway.network_version ? 'gatewayJoin.changed' : 'environmentCenter.gatewayPanelUpdateRequiredTitle'));
        } else {
          setError(text('gatewayMembers.failed'));
        }
        return;
      }
      setEndpointDelivery({ gatewayID: gateway.connection_id, baseline, endpoints: result.gateway_endpoints });
      setSavedAddress(origin); setCode('');
      queueMicrotask(() => codeInput?.focus());
    } catch { if (current === generation) setError(text('gatewayMembers.failed')); }
    finally { if (current === generation) setPending(null); }
  }
  async function startGateway() {
    const gateway = selectedGateway();
    if (!gateway || gateway.service_state?.status !== 'not_started' || !gateway.service_state.can_start || !props.recoverGateway || blocked() || busy()) return;
    invalidate(); const current = generation; setPending('starting-gateway');
    try { if (!await props.recoverGateway(gateway) && generation === current) setError(text('gatewayJoin.recoveryFailed')); }
    catch { if (generation === current) setError(text('gatewayJoin.recoveryFailed')); }
    finally { if (generation === current) setPending(null); }
  }
  async function createGatewayInvitation() {
    const gateway = selectedGateway();
    if (!gateway || !selectedSavedAddress() || !canManageGateway() || blocked() || busy()) return;
    invalidate(); const current = generation; setPending('creating-invitation');
    try {
      const result = await window.redevenDesktopLauncher?.performAction({ kind: 'invite_gateway_runtime', connection_id: gateway.connection_id });
      if (current !== generation) return;
      if (!result?.ok || !result.gateway_invitation_code?.share_addresses.includes(selectedSavedAddress())) { setError(text('gatewayMembers.failed')); return; }
      setCode(result.gateway_invitation_code.code);
      queueMicrotask(() => codeInput?.focus());
    } catch { if (current === generation) setError(text('gatewayMembers.failed')); }
    finally { if (current === generation) setPending(null); }
  }
  createEffect(on(currentStep, () => {
    if (props.wizard && scrollViewport) scrollViewport.scrollTop = 0;
  }, { defer: true }));
  createEffect(on([initialAddress, initialCode, initialPurpose, () => props.gatewayID], ([nextAddress, nextCode]) => {
    if (open()) return;
    invalidate(); chooseInitialAddress(nextAddress); setCode(nextCode);
  }));
  // IMPORTANT: Identity changes revoke verification, never the user's draft or current step.
  createEffect(on([targetID, managementCoordinates, authorityKey], () => {
    releaseConnection();
    generation++; statusGeneration++; clearTimeout(timer); setPending(null);
    latestStatus = undefined;
    setPendingRemovals(0);
    if (open()) { setPreviewInvalidated(true); setError(text('gatewayJoin.changed')); }
  }, { defer: true }));
  const close = () => { if (pending() === 'joining') return; submitted = undefined; latestStatus = undefined; setPendingMember(undefined); setCanceling(false); setUncertainGateway(undefined); invalidate(); statusGeneration++; clearTimeout(timer); releaseConnection(); setCode(''); setJoined(undefined); setStep(0); setOpen(false); props.onClose?.();
    queueMicrotask(() => trigger?.isConnected ? trigger.focus() : props.focusOwner?.()); };
  onCleanup(() => { generation++; statusGeneration++; clearTimeout(timer); clearInterval(expiryTimer); releaseConnection(); });
  const focusConnection = () => authenticationRequired() ? passwordInput?.focus() : connectionHeading?.focus({ preventScroll: true });
  const openDialog = () => { setOpen(true); if (!blocked() && !props.wizard) void refresh(); queueMicrotask(() => { if (props.wizard) focusConnection(); else if (!blocked()) focusAddress(); }); };
  createEffect(on(() => props.suspended === true, suspended => {
    if (suspended) {
      if (pending() === 'joining') { setPassword(''); return; }
      generation++; statusGeneration++; clearTimeout(timer); setPending(null); releaseConnection();
      setConnectionLost(true); setPreviewInvalidated(true);
    } else {
      setConnectionLost(true);
      queueMicrotask(() => { if (currentStep() === 0 || connectionLost()) focusConnection(); });
    }
  }, { defer: true }));
  let observedRuntimeStart = props.runtimeStartedAtUnixMS;
  createEffect(on(runtimeStart, value => {
    if (!value) return;
    if (observedRuntimeStart && value !== observedRuntimeStart) {
      generation++;
      if (pending() !== 'preparing') { statusGeneration++; setPending(null); }
      setPreviewInvalidated(true);
      setError(text('gatewayJoin.changed'));
    }
    observedRuntimeStart = value;
  }));
  createEffect(() => { const request = props.openRequest ?? 0; if (request > 0 && request !== lastOpenRequest) { lastOpenRequest = request; openDialog(); } });
  const errorText = (failure: string | undefined) => {
    switch (failure) {
      case 'GATEWAY_INVITATION_EXPIRED': case 'GATEWAY_PREVIEW_EXPIRED': return text('gatewayJoin.expired');
      case 'GATEWAY_INVITATION_USED': return text('gatewayJoin.used');
      case 'INVITATION_AUTHENTICATION_FAILED': case 'GATEWAY_INVITATION_INVALID': return text('gatewayJoin.invalid');
      case 'INVITATION_TLS_IDENTITY_FAILED': case 'GATEWAY_IDENTITY_FAILED': return text('gatewayJoin.identityFailed');
      case 'GATEWAY_PREVIEW_CHANGED': case 'GATEWAY_MEMBERSHIP_CONFLICT': return text('gatewayJoin.changed');
      default: return text('gatewayJoin.unreachable');
    }
  };
  const connectionFailure = (failure?: string) => {
    if (props.onPreparationRequired && (failure === 'runtime_not_started' || failure === 'SECURITY_RESTART_REQUIRED' || failure === 'SETTINGS_RUNTIME_INCOMPATIBLE')) {
      clearTimeout(timer); setConnectionLost(true); setAuthenticationRequired(false); setPassword(''); setStatusError('');
      if (preview()) setPreviewInvalidated(true);
      props.onPreparationRequired(failure);
      return true;
    }
    const needsPassword = failure === 'SSH_AUTHENTICATION_REQUIRED';
    const rejectedPassword = needsPassword && authenticationRequired() && password() !== '';
    const transportFailure = needsPassword || ['RUNTIME_CONTROL_UNREACHABLE', 'RUNTIME_CONTROL_TIMEOUT', 'GATEWAY_CONNECTION_CLOSED', 'runtime_not_started'].includes(failure ?? '');
    if (!transportFailure) return false;
    clearTimeout(timer);
    if (failure === 'GATEWAY_CONNECTION_CLOSED') releaseConnection();
    setConnectionLost(true); setAuthenticationRequired(needsPassword); setPassword('');
    setStatusError(text(rejectedPassword ? 'gatewayJoin.sshAuthenticationFailed' : needsPassword ? 'gatewayJoin.sshAuthenticationRequired' : 'gatewayJoin.connectFailed'));
    if (preview()) setPreviewInvalidated(true);
    if (needsPassword) queueMicrotask(() => passwordInput?.focus());
    return true;
  };
  const passwordHelpID = createUniqueId();
  const passwordField = () => <Show when={authenticationRequired()}>
    <label class="redeven-gateway-join-field"><span>{text('gatewayJoin.sshPassword')}</span>
      <Input ref={passwordInput} type="password" autocomplete="current-password" value={password()} disabled={busy()}
        aria-describedby={passwordHelpID} onInput={event => setPassword(event.currentTarget.value)}
        onKeyDown={event => { if (event.key === 'Enter' && password() && !busy()) { event.preventDefault(); void (canConnect() ? connect() : prepare()); } }} />
    </label>
    <p id={passwordHelpID} class="text-sm text-muted-foreground">{text('gatewayJoin.sshPasswordHelp')}</p>
  </Show>;
  async function prepare() {
    const action = props.preparationAction;
    if (!action || action.disabled || props.suspended || busy() || authenticationRequired() && !password()) return;
    const current = ++statusGeneration;
    setPending('preparing'); setStatusError('');
    try {
      const result = await action.run(authenticationRequired() ? password() : undefined);
      if (current !== statusGeneration) return;
      if (result.authenticationRequired) connectionFailure('SSH_AUTHENTICATION_REQUIRED');
      else {
        setAuthenticationRequired(false); setPassword('');
        if (result.ok) { generation++; setPreviewInvalidated(true); }
      }
    } finally { if (current === statusGeneration) { setPending(null); setPassword(''); } }
  }
  async function connect() {
    if (!canConnect() || blocked() || busy() || authenticationRequired() && !password()) return;
    const current = ++statusGeneration;
    setPending('connecting'); setStatusError('');
    try {
      const result = await window.redevenDesktopLauncher?.performAction({ kind: 'manage_runtime_gateway', ...connectionScope(), operation: 'status',
        ...(authenticationRequired() ? { ssh_password: password() } : {}) });
      if (current !== statusGeneration) return;
      if (!result?.ok || !result.gateway_membership) {
        if (!connectionFailure(result && !result.ok ? result.gateway_error_code ?? result.code : undefined)) setStatusError(text('gatewayJoin.connectFailed'));
        return;
      }
      setPassword(''); setAuthenticationRequired(false); setConnectionLost(false);
      if (!props.wizard && open()) { clearTimeout(timer); timer = setTimeout(() => void refresh(), 3000); }
      if (preview() && preview()!.expires_at_unix_ms <= Date.now()) { setPreview(undefined); setError(text('gatewayJoin.expired')); }
      latestStatus = result.gateway_membership;
      setPendingRemovals(result.gateway_membership.pending_removals ?? 0);
      if (joined() || uncertainGateway()) { reconcileMembership(result.gateway_membership); scheduleStatus(); }
      else { setStep(preview() ? 2 : 1); scheduleStatus(); }
      queueMicrotask(() => preview() ? focusConfirmation() : focusAddress());
    } catch { if (current === statusGeneration) connectionFailure('RUNTIME_CONTROL_UNREACHABLE'); }
    finally { if (current === statusGeneration) { setPending(null); setPassword(''); } }
  }
  createEffect(() => {
    const request = props.connectionRequest ?? 0;
    if (canConnect() && !blocked() && !busy() && request > lastConnectionRequest) { lastConnectionRequest = request; void connect(); }
  });
  function scheduleStatus() {
    clearTimeout(timer);
    if (open() && !connectionLost() && (!props.wizard || pendingRemovals() > 0 || uncertainGateway() || joined() && joined()?.phase !== 'joined')) {
      timer = setTimeout(() => void refresh(), 3000);
    }
  }
  function resetEnrollment() {
    submitted = undefined;
    setJoined(undefined); setPendingMember(undefined); setCanceling(false); setUncertainGateway(undefined);
    setPreview(undefined); setPreviewInvalidated(false); setError(''); setStep(1);
    queueMicrotask(() => codeInput?.focus());
  }
  function reconcileMembership(status: GatewayAttachmentSnapshot, initial = false) {
    latestStatus = status;
    setPendingRemovals(status.pending_removals ?? 0);
    const id = submitted?.gateway_id ?? uncertainGateway();
    if (!id) return;
    const member = status.attachments.find(value => value.gateway_id === id);
    if (!member) {
      if (!initial) {
        const canceled = canceling();
        resetEnrollment();
        if (!canceled) setError(text('gatewayJoin.failed'));
      }
      return;
    }
    const pending = pendingMember();
    if (pending && (member.attachment_id !== pending.attachment_id
      || pending.attachment_state === 'removal_pending' && member.attachment_state !== 'removal_pending'
      || !submitted && member.attachment_state === 'joined')) {
      resetEnrollment();
      setError(text('gatewayJoin.changed'));
      return;
    }
    if (canceling() && member.attachment_state !== 'removal_pending') setCanceling(false);
    const invitation = submitted?.invitation_id;
    const update = submitted?.purpose === 'update-endpoints';
    const exact = !!invitation && (update
      ? submitted?.attachment_id === member.attachment_id && member.confirmed_endpoint_invitation_id === invitation && !member.pending_endpoint_invitation_id
      : member.invitation_id === invitation);
    if (!canceling() && exact && member.attachment_state === 'joined') {
      setJoined(member); setPendingMember(undefined); setUncertainGateway(undefined); setPreview(undefined); setError(''); setStep(3);
      if (initial && !props.wizard && !pendingRemovals()) { setPending(null); close(); }
      return;
    }
    setJoined(undefined); setUncertainGateway(id);
    const waitingForUpdate = update && member.attachment_id === submitted?.attachment_id
      && member.pending_endpoint_invitation_id === invitation;
    const waitingForJoin = !update && member.attachment_state === 'joining';
    setPendingMember(waitingForJoin || waitingForUpdate || member.attachment_state === 'removal_pending' ? member : undefined);
  }
  async function cancelPendingJoin() {
    const target = pendingMember();
    if (!target || target.attachment_state !== 'joining' || busy() || blocked() || connectionLost()) return;
    const current = ++statusGeneration;
    clearTimeout(timer); setPending('joining'); setError(''); setCanceling(true);
    try {
      const result = await window.redevenDesktopLauncher?.performAction({kind:'manage_runtime_gateway', ...connectionScope(), operation:'leave',
        gateway_id:target.gateway_id, attachment_id:target.attachment_id, pending_only:true});
      if (current !== statusGeneration) return;
      if (result?.ok && result.gateway_membership) reconcileMembership(result.gateway_membership);
      else { setCanceling(false); setError(text('gatewayJoin.changed')); }
    } catch { if (current === statusGeneration) setError(text('gatewayJoin.failed')); }
    finally { if (current === statusGeneration) { setPending(null); scheduleStatus(); } }
  }
  async function retryRemovals() {
    if (!pendingRemovals() || busy() || blocked() || connectionLost()) return;
    const current = ++statusGeneration;
    clearTimeout(timer);
    setPending('retrying-removals');
    try {
      const result = await window.redevenDesktopLauncher?.performAction({
        kind: 'manage_runtime_gateway', ...connectionScope(), operation: 'retry-removals',
      });
      if (current !== statusGeneration) return;
      if (!result?.ok || !result.gateway_membership) { setStatusError(text('gatewayJoin.failed')); return; }
      setStatusError('');
      reconcileMembership(result.gateway_membership);
    } catch { if (current === statusGeneration) setStatusError(text('gatewayJoin.failed')); }
    finally { if (current === statusGeneration) { setPending(null); scheduleStatus(); } }
  }
  async function refresh() {
    if (blocked() || busy() || connectionLost()) return;
    const current = ++statusGeneration;
    clearTimeout(timer);
    try {
      const result = await window.redevenDesktopLauncher?.performAction({kind:'manage_runtime_gateway',...connectionScope(),operation:'status'});
      if (current !== statusGeneration) return;
      if (result?.ok && result.gateway_membership) { setStatusError(''); reconcileMembership(result.gateway_membership); }
      else if (!connectionFailure(result && !result.ok ? result.gateway_error_code ?? result.code : undefined)) setStatusError(text('gatewayJoin.failed'));
    } catch { if (current === statusGeneration) setStatusError(text('gatewayJoin.failed')); }
    finally { if (current === statusGeneration) scheduleStatus(); }
  }
  async function verify() {
    if (blocked() || busy() || connectionLost()) return;
    invalidate(); const current = generation; const start = runtimeStart(); setPending('verifying');
    try {
      const result = await window.redevenDesktopLauncher?.performAction({kind:'manage_runtime_gateway',...connectionScope(),operation:'preview',address:effectiveAddress(),code:code(),purpose:purpose()});
      if (current !== generation) return;
      if (start && runtimeStart() && start !== runtimeStart()) { setError(text('gatewayJoin.changed')); return; }
      if (!result?.ok || !result.gateway_preview) {
        const failure = result && !result.ok ? result.gateway_error_code ?? result.code : undefined;
        if (!connectionFailure(failure)) setError(errorText(failure));
        return;
      }
      if (!result.gateway_preview.invitation_id || purpose() === 'update-endpoints' && !result.gateway_preview.attachment_id) {
        setError(text('gatewayJoin.updateHelp'));
        return;
      }
      const previous = latestStatus?.attachments.find(item => item.gateway_id === result.gateway_preview?.gateway_id);
      if (purpose() === 'join' && previous?.attachment_state === 'joining' && previous.invitation_id !== result.gateway_preview.invitation_id) {
        setUncertainGateway(previous.gateway_id); setPendingMember(previous); scheduleStatus(); return;
      }
      setPreview(result.gateway_preview); setPreviewInvalidated(false); setNow(Date.now()); if (props.wizard) setStep(2);
      queueMicrotask(focusConfirmation);
    } catch { if (current === generation) setError(text('gatewayJoin.unreachable')); }
    finally { if (current === generation) setPending(null); }
  }
  async function act(operation: GatewayAttachmentOperation) {
    const consent = preview();
    if (uncertainGateway() || joined() || blocked() || connectionLost() || busy() || !consent || previewInvalidated() || consent.expires_at_unix_ms <= Date.now() || consent.purpose !== purpose() || operation !== purpose()) return;
    const current = generation; statusGeneration++; clearTimeout(timer); submitted = consent; setPending('joining'); setError('');
    try {
      const result = await window.redevenDesktopLauncher?.performAction({kind:'manage_runtime_gateway',...connectionScope(),operation,
        ...(['join','replace','update-endpoints'].includes(operation) ? {preview_id:preview()?.preview_id} : {})});
      if (current !== generation) return;
      if (!result?.ok || !result.gateway_membership) {
        const code = result && !result.ok ? result.gateway_error_code ?? result.code : undefined;
        if (!connectionFailure(code)) setError(errorText(code));
        if (!code || ['RUNTIME_CONTROL_UNREACHABLE', 'RUNTIME_CONTROL_TIMEOUT', 'GATEWAY_CONNECTION_CLOSED'].includes(code)) {
          setUncertainGateway(consent.gateway_id); setPreviewInvalidated(true); setCode('');
        } else {
          submitted = undefined;
        }
        if (code === 'GATEWAY_PREVIEW_CHANGED' || code === 'GATEWAY_PREVIEW_EXPIRED') {
          setPreviewInvalidated(true);
        }
        return;
      }
      setUncertainGateway(consent.gateway_id); setPreviewInvalidated(true); setCode('');
      reconcileMembership(result.gateway_membership, true);
    } catch { if (current === generation) { setUncertainGateway(consent.gateway_id); setPreviewInvalidated(true); setCode(''); setError(text('gatewayJoin.failed')); } }
    finally {
      if (current === generation) {
        setPending(null);
        scheduleStatus();
        if (props.wizard && !joined() && step() === 2 && !preview()) setStep(1);
      }
    }
  }
  onMount(() => { if (props.embedded) openDialog(); });
  let feedbackOwner: HTMLElement | undefined;
  const stalePreview = () => currentStep() === 2 && !joined() && !uncertainGateway() && preview() && (previewInvalidated() || preview()!.expires_at_unix_ms <= now());
  const feedbackError = () => error() || statusError() || (stalePreview() ? text(preview()!.expires_at_unix_ms <= now() ? 'gatewayJoin.expired' : 'gatewayJoin.changed') : '');
  const feedback = () => <DesktopTargetFeedback i18n={props.i18n} unavailable={props.targetUnavailable}
    error={feedbackError()} restoreFocus={() => feedbackOwner}
    errorActions={stalePreview() && <Button variant="outline" size="sm" disabled={busy() || blocked() || connectionLost()} onClick={() => void verify()}>{text('gatewayJoin.verify')}</Button>}
    entries={props.preparationError && props.preparationError !== error() && props.preparationError !== statusError() && !(props.targetUnavailable && props.preparationError === text('interactionContinuity.unavailable'))
      ? [{ id: 'preparation', severity: 'error', summary: props.preparationError }] : []} />;
  const removalNotice = () => <Show when={pendingRemovals() > 0}>
    <div class="flex flex-wrap items-center gap-2 text-sm text-warning" role="status">
      {text('gatewayJoin.pendingRemovals', { count: String(pendingRemovals()) })}
      <Button variant="outline" size="sm" disabled={busy() || blocked() || connectionLost()} onClick={() => void retryRemovals()}>{text('common.retry')}</Button>
    </div>
  </Show>;
  const formBody = () => <div class="redeven-gateway-join-layout" data-gateway-step={props.wizard ? currentStep() : undefined}>
    <Show when={currentStep() === 1}>{removalNotice()}</Show>
    <Show when={props.wizard}><div class="redeven-gateway-wizard-steps" aria-label={text('gatewayJoin.title')}>
      <Stepper orientation="horizontal" variant="minimal" size="sm" currentStep={currentStep()} allowClickCompleted={false}
        steps={[{ id: 'environment', label: text('gatewayJoin.connectEnvironment') },
          { id: 'invitation', label: text('gatewayJoin.gatewayInvitation') }, { id: 'confirmation', label: text('gatewayJoin.confirmAccess') }]} />
    </div></Show>
    <div ref={scrollViewport} class="redeven-gateway-join-scroll">
        <div class="redeven-gateway-join-target"><Monitor class="h-4 w-4 shrink-0" /><span class="shrink-0 text-muted-foreground">{text('gatewayJoin.targetRuntime')}</span><strong class="truncate font-medium" title={props.targetLabel ?? props.targetID}>{props.targetLabel ?? props.targetID}</strong></div>
        <Show when={currentStep() === 0}>
          <section class="redeven-gateway-join-section redeven-gateway-connect-stage" aria-busy={busy()}>
            <div class="redeven-gateway-connect-heading">
              <span class="redeven-gateway-connect-icon" aria-hidden="true"><Monitor class="h-5 w-5" /></span>
              <h3 ref={connectionHeading} tabIndex={-1}>{text('gatewayJoin.connectEnvironment')}</h3>
            </div>
            <Show when={canConnect()}><p class="text-sm text-muted-foreground">{text('gatewayJoin.connectHelp')}</p></Show>
            {props.preparation}
            {passwordField()}
            <div class="redeven-gateway-step-actions">
              <Show when={canConnect()} fallback={<>
                {props.preparationActions}
                <Show when={props.preparationAction}>{action => <Button class="cursor-pointer whitespace-nowrap"
                  disabled={busy() || action().disabled || authenticationRequired() && !password()} onClick={() => void prepare()}>
                  <StableText reserve={[action().label]}>{action().label}</StableText>
                </Button>}</Show>
              </>}>
                <Button class="cursor-pointer whitespace-nowrap" disabled={busy() || blocked() || authenticationRequired() && !password()}
                  onClick={() => void connect()}><StableText reserve={[text('gatewayJoin.connectAndContinue'), text('gatewayJoin.connecting'), text('common.retry')]}>{text(pending() === 'connecting' ? 'gatewayJoin.connecting' : statusError() ? 'common.retry' : 'gatewayJoin.connectAndContinue')}</StableText><ArrowRight class="h-4 w-4 shrink-0" aria-hidden="true" /></Button>
              </Show>
              {props.settingsAction}
            </div>
          </section>
        </Show>
        <section class="redeven-gateway-join-section" hidden={props.wizard && currentStep() !== 1}>
          <Show when={props.wizard}><h3>{text('gatewayJoin.gatewayInvitation')}</h3><p class="text-sm text-muted-foreground">{text('gatewayDiscovery.invitationIntro')}</p></Show>
          <Show when={selectedGateway()?.service_state?.status === 'not_started'}><div class="redeven-gateway-connection-notice" data-gateway-service-recovery>
            <p>{text('gatewayExperience.serviceStopped')}</p>
            <Show when={selectedGateway()?.service_state?.can_start && props.recoverGateway}><Button disabled={busy() || blocked()} onClick={() => void startGateway()}>{text('gatewayExperience.startGateway')}</Button></Show>
          </div></Show>
          <div class="redeven-gateway-join-address">
            <Show when={suggestions().length}>
              <Tabs items={[
                { id: 'saved', domId: savedTabID, panelId: savedPanelID, label: text('gatewayDiscovery.savedGateway') },
                { id: 'new', domId: newTabID, panelId: newPanelID, label: text('gatewayDiscovery.enterAddress') },
              ]} activeId={addressMode()} onChange={id => changeAddressMode(id as AddressMode)}
                features={{ indicator: { mode: 'pill' } }}
                slotClassNames={{ tab: 'redeven-gateway-source-tab', indicator: 'redeven-gateway-source-indicator' }}
                ariaLabel={text('gatewayJoin.address')} class="redeven-gateway-source-tabs" />
              <TabPanel id={savedPanelID} labelledBy={savedTabID} active={addressMode() === 'saved'} keepMounted class="redeven-gateway-source-panel">
                <div ref={savedGatewayInput} data-gateway-picker data-value={savedGatewayID()}>
                  <GatewayPicker label={text('gatewayDiscovery.savedGateway')} placeholder={text('gatewayDiscovery.chooseSavedGateway')}
                    value={savedGatewayID()} disabled={busy()} onChange={updateSavedGateway}
                    options={suggestions().map(suggestion => ({ value: suggestion.gatewayID, label: suggestion.name + ' · ' + (suggestion.addresses.length ? new URL(suggestion.addresses[0]!).host : text('gatewayDiscovery.setupNeeded')) }))} />
                </div>
                <Show when={selectedGateway()}>
                  <Show when={selectedAddresses().length} fallback={
                    <div class="redeven-gateway-address-setup" data-gateway-address-setup aria-busy={pending() === 'saving-address'}>
                      <strong class="text-sm">{text('gatewayDiscovery.setupNeeded')}</strong>
                      <p class="text-sm text-muted-foreground">{text(canManageNetwork() ? 'gatewayDiscovery.setupHelp' : 'gatewayDiscovery.cannotManage')}</p>
                      <Show when={canManageNetwork()}>
                        <label class="redeven-gateway-join-field"><span>{text('gatewayJoin.address')}</span>
                          <Input ref={endpointInput} data-gateway-endpoint-draft value={endpointDraft()} placeholder={text('gatewayNetwork.addressPlaceholder')}
                            autocomplete="off" spellcheck={false} disabled={busy()} aria-describedby={addressTabsID + '-setup-help'}
                            onInput={event => { invalidate(); setEndpointDrafts(current => ({ ...current, [savedGatewayID()]: event.currentTarget.value })); }} />
                        </label>
                        <p id={addressTabsID + '-setup-help'} class="text-xs text-muted-foreground">{text('gatewayDiscovery.addressRequirement')}</p>
                        <Show when={selectedGateway()?.allowed_hosts?.length}><p class="break-all text-xs text-muted-foreground">{text('gatewayNetwork.allowedHosts')}: {selectedGateway()?.allowed_hosts?.join(', ')}</p></Show>
                        <Button class="self-start cursor-pointer" variant="outline" disabled={busy() || blocked() || !draftAddress() || (selectedGateway()?.endpoints?.length ?? 0) >= 16}
                          onClick={() => void saveGatewayAddress()}><StableText reserve={[text('gatewayDiscovery.saveAddress'), text('gatewayNetwork.saving')]}>{text(pending() === 'saving-address' ? 'gatewayNetwork.saving' : 'gatewayDiscovery.saveAddress')}</StableText></Button>
                      </Show>
                    </div>
                  }>
                    <Show when={selectedAddresses().length > 1} fallback={<p class="redeven-gateway-selected-address" data-gateway-selected-address>{selectedSavedAddress()}</p>}>
                      <div data-gateway-address-picker data-value={selectedSavedAddress()}>
                        <GatewayPicker label={text('gatewayJoin.address')} placeholder={text('gatewayJoin.address')}
                          value={selectedSavedAddress()} disabled={busy()} options={selectedAddresses().map(value => ({ value, label: value }))}
                          onChange={value => { invalidate(); setSavedAddress(value); }} />
                      </div>
                    </Show>
                  </Show>
                </Show>
              </TabPanel>
            </Show>
            <TabPanel id={newPanelID} role={suggestions().length ? 'tabpanel' : undefined}
              labelledBy={suggestions().length ? newTabID : undefined} active={addressMode() === 'new'}
              keepMounted class="redeven-gateway-source-panel">
              {manualAddressField()}
            </TabPanel>
          </div>
          <Show when={addressMode() === 'saved' && canManageGateway() && selectedSavedAddress()}>
            <div class="redeven-gateway-invitation-create" aria-busy={pending() === 'creating-invitation'}><p class="text-sm text-muted-foreground">{text('gatewayDiscovery.invitationHelp')} {text('gatewayMembers.reissueWarning')}</p>
              <Button class="shrink-0 cursor-pointer" variant="outline" disabled={busy() || blocked()} onClick={() => void createGatewayInvitation()}>{text('gatewayMembers.createInvitation')}</Button>
            </div>
          </Show>
          <label class="redeven-gateway-join-field"><span>{text('gatewayJoin.code')}</span><Input ref={codeInput} value={code()} autocomplete="off" spellcheck={false} disabled={busy()}
            onInput={event => { invalidate(); setCode(event.currentTarget.value); }} onKeyDown={event => { if (event.key === 'Enter' && !blocked() && !busy() && effectiveAddress() && code().trim()) { event.preventDefault(); void verify(); } }} /></label>
        </section>
        <Show when={preview()}>{value => <section class="redeven-gateway-join-section" hidden={currentStep() !== 2}>
          <Show when={props.wizard}><h3 ref={confirmationHeading} tabIndex={-1}>{text('gatewayJoin.confirmAccess')}</h3></Show>
          <p role="status" class="font-medium" classList={{ 'text-primary': value().expires_at_unix_ms > now(), 'text-warning': value().expires_at_unix_ms <= now() }}>
            {text(value().expires_at_unix_ms <= now() ? 'gatewayJoin.expired' : 'gatewayJoin.verified')}
          </p>
          <dl class="redeven-gateway-join-summary"><div><span>{text('gatewayJoin.gateway')}</span><strong>{value().gateway_name}</strong></div><div><span>{text('gatewayJoin.targetRuntime')}</span><strong>{props.targetLabel ?? value().target_runtime_id}</strong></div><div><span>{text('gatewayJoin.expiry')}</span><strong>{new Date(value().expires_at_unix_ms).toLocaleTimeString(props.i18n.locale)}</strong></div></dl>
          <p class="text-sm text-muted-foreground">{text(purpose() === 'update-endpoints' ? 'gatewayJoin.endpointsHelp' : 'gatewayJoin.accessImpact')}</p>
          <Show when={purpose() === 'replace'}><p role="alert" class="text-sm text-warning">{text('gatewayJoin.replaceHelp')}</p></Show>
        </section>}</Show>
      <Show when={props.wizard && currentStep() > 0 && blocked()}><div class="redeven-gateway-connection-notice" data-gateway-connection-blocked>
        {props.preparation}
        <Button class="cursor-pointer whitespace-nowrap" variant="outline" disabled={busy()} onClick={() => { setStep(0); setStatusError(''); }}>{text('gatewayJoin.restoreConnection')}</Button>
      </div></Show>
      <Show when={currentStep() > 0 && connectionLost() && !blocked()}><section class="redeven-gateway-join-section">
        {passwordField()}
        <Button class="cursor-pointer whitespace-nowrap" disabled={busy() || blocked() || authenticationRequired() && !password()} onClick={() => void connect()}>{text('gatewayJoin.restoreConnection')}</Button>
      </section></Show>
      <Show when={!props.wizard || currentStep() > 0}><div class="redeven-gateway-step-actions">
        <Show when={preview() && (!props.wizard || currentStep() === 2)} fallback={<Button class="cursor-pointer whitespace-nowrap" disabled={busy() || blocked() || connectionLost() || !effectiveAddress() || !code().trim()} onClick={() => void verify()}><StableText reserve={[text('gatewayJoin.verify'),text('gatewayJoin.verifying')]}>{text(pending() === 'verifying' ? 'gatewayJoin.verifying' : 'gatewayJoin.verify')}</StableText></Button>}>
          <Button ref={confirmButton} class="cursor-pointer whitespace-nowrap" disabled={busy() || blocked() || connectionLost() || previewInvalidated() || preview()!.expires_at_unix_ms <= now()} onClick={() => void act(purpose())}>{text('gatewayJoin.confirmEnable')}</Button>
        </Show>
      </div></Show>
    </div>
    <div class="redeven-gateway-join-actions">
      {feedback()}
      <Show when={props.wizard && currentStep() > 0}><Button class="cursor-pointer whitespace-nowrap" icon={ArrowLeft} variant="outline" disabled={busy()}
        onClick={() => { setStep(currentStep() - 1); setError(''); setStatusError(''); queueMicrotask(() => { if (currentStep() === 1) focusAddress(); else connectionHeading?.focus({ preventScroll: true }); }); }}>{text('gatewayJoin.back')}</Button></Show>
      <Button ref={el => { feedbackOwner = el; }} class="cursor-pointer whitespace-nowrap" variant="ghost" onClick={close}>{text('common.cancel')}</Button>
    </div>
  </div>;
  function resultHelp() {
    if (pendingMember()?.attachment_state === 'removal_pending') return text('gatewayMembership.removal_pending');
    if (pendingMember()?.phase === 'reauthorization_required') {
      return text(purpose() === 'update-endpoints' ? 'gatewayJoin.codeHelp' : 'gatewayJoin.newCodeHelp');
    }
    if (uncertainGateway()) return text('gatewayExperience.confirmingHelp');
    if (purpose() === 'update-endpoints') return text(`gatewayMembership.${joined()?.phase ?? 'unknown'}`);
    return text('gatewayExperience.joinedHelp');
  }
  const body = () => <Show when={joined() || uncertainGateway()} fallback={formBody()}>
    <div class="redeven-gateway-settings-section redeven-gateway-content-enter" data-gateway-enrollment-result>
      <Show when={joined()?.phase === 'joined' && !uncertainGateway()} fallback={<Monitor class="redeven-gateway-result-icon" aria-hidden="true" />}>
        <Check class="redeven-gateway-result-icon text-success" aria-hidden="true" />
      </Show>
      <h3 ref={el => { feedbackOwner = el; }} tabindex="-1" role="status">{text(pendingMember()?.phase === 'reauthorization_required' ? 'gatewayMembership.reauthorization_required' : uncertainGateway() ? 'gatewayExperience.confirming' : purpose() === 'update-endpoints' ? 'gatewayNetwork.saved' : joined()?.phase === 'joined' ? 'gatewayExperience.joined' : `gatewayMembership.${joined()?.phase ?? 'unknown'}`)}</h3>
      <p class="redeven-gateway-help">{resultHelp()}</p>
      {removalNotice()}
      <p class="font-medium">{pendingMember()?.gateway_name ?? joined()?.gateway_name ?? preview()?.gateway_name ?? props.targetLabel}</p>
      {passwordField()}
      <Show when={!canConnect() || blocked()}>{props.preparation}</Show>
      <Show when={!canConnect()}>
        {props.preparationActions}
        <Show when={props.preparationAction}>{action => <Button variant="outline"
          disabled={busy() || action().disabled || authenticationRequired() && !password()} onClick={() => void prepare()}>{action().label}</Button>}</Show>
        {props.settingsAction}
      </Show>
      <div class="redeven-gateway-dialog-actions">
        {feedback()}
        <Show when={joined()?.phase !== 'joined' || connectionLost()}><Button variant="outline" disabled={busy() || blocked() || authenticationRequired() && !password()} onClick={() => void (connectionLost() ? connect() : refresh())}>{text('common.refresh')}</Button></Show>
        <Show when={pendingMember()?.attachment_state === 'joining' && !canceling()}>
          <Button variant="outline" disabled={busy() || blocked() || connectionLost()} onClick={() => void cancelPendingJoin()}>{text('gatewayJoin.cancelPending')}</Button>
        </Show>
        <Show when={uncertainGateway() && !canceling() && (!pendingMember() || pendingMember()?.attachment_state === 'joined' && pendingMember()?.phase === 'reauthorization_required')}>
          <Button variant="outline" disabled={busy()} onClick={resetEnrollment}>{text('gatewayJoin.back')}</Button>
        </Show>
        <Show when={uncertainGateway()}><Button variant="ghost" disabled={busy()} onClick={close}>{text('common.close')}</Button></Show>
        <Show when={!uncertainGateway()}><Button onClick={close}>{text('gatewayExperience.done')}</Button></Show>
      </div>
    </div>
  </Show>;
  return <Show when={props.embedded} fallback={<><Show when={!props.hideTrigger}><Button ref={trigger} class="mt-2 cursor-pointer" size="sm" variant="outline" disabled={props.disabled} onClick={openDialog}>{text('gatewayJoin.title')}</Button></Show>
    <Dialog open={open()} onOpenChange={value => { if (!value) close(); }} title={text(purpose() === 'update-endpoints' ? 'gatewayJoin.updateEndpoints' : 'gatewayJoin.title')} bodyDescription={text('gatewayDiscovery.invitationIntro')} closeLabel={text('common.close')} class="redeven-gateway-dialog redeven-gateway-join-dialog" contentClass="redeven-gateway-join-content">{body()}</Dialog>
  </>}>{body()}</Show>;
}

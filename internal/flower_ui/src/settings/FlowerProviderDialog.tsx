import { ManualModelCapabilities } from './ManualModelCapabilities';
import { applyModelOverride, flowerModelNeedsConfiguration, flowerProviderModelCatalog } from '../providerModelProjection';
import { WebSearchCapabilityBadge } from '../WebSearchCapabilityBadge';
import { flowerProviderAPIKeyOptional, missingFlowerProviderCredential } from '../providerCredentials';
import { FlowerProviderBrandIcon } from './FlowerProviderBrandIcon';
import { ModelCatalogControls } from './ModelCatalogControls';
import { applyFlowerModelDiscovery, cloneFlowerModel, filterFlowerModels, flowerProviderModelChoices, setFlowerModelsEnabled } from './modelSelection';
import { flowerModelSupportsImage, formatFlowerTokenCount } from '../flowerModelLabel';
import type { FlowerChatGPTAuth, FlowerChatGPTAccount, FlowerModelCatalogDiscovery } from '../contracts/flowerSurfaceContracts';
import { For, Show, batch, createEffect, createMemo, createSignal, createUniqueId, on, onCleanup, untrack, type JSX } from 'solid-js';
import { createStore, reconcile, unwrap } from 'solid-js/store';
import { cn } from '@floegence/floe-webapp-core';
import { AlertTriangle, Check, ChevronDown, ExternalLink, Info, Pencil, Save } from '@floegence/floe-webapp-core/icons';
import { Button, Checkbox, ConfirmDialog, Dialog, Dropdown, Input, Select, StableText, SurfaceAnchoredLayer, Tooltip } from '@floegence/floe-webapp-core/ui';

import { defaultFlowerProviderModels } from './modelSelection';
import type { FlowerProviderDialogCopy } from '../copy';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../copy';
import { createFlowerActivityDisclosureMotion } from '../activityDisclosure';
import type { FlowerProviderDraft, FlowerProviderModel, FlowerProviderType, FlowerWebSearchPolicy } from '../contracts/flowerSurfaceContracts';
import {
  FLOWER_PROVIDER_CHOICES,
  flowerProviderBrandType,
  isKimiProviderType,
  defaultBaseURLForFlowerProviderType,
  flowerProviderSupportsCustomModels,
  flowerProviderTypeRequiresBaseURL,
  flowerProviderDisplayName,
} from './providerCatalog';
import {
  FLOWER_STORED_SECRET_PLACEHOLDER,
  FlowerFieldLabel,
  FlowerSettingsPill,
} from './FlowerSettingsPrimitives';

export type FlowerProviderDialogMode = 'create' | 'edit';

function ModelEditorSection(props: { title: string; children: JSX.Element; layout: string }) {
  const id = createUniqueId();
  return <section aria-labelledby={id} class="grid min-w-0 items-start gap-2 py-3.5 not-first:border-t not-first:border-border/60 @[710px]/editor:grid-cols-[6.5rem_minmax(0,1fr)] @[710px]/editor:gap-4 @[710px]/editor:py-4">
    <h4 id={id} class="text-[13px] font-semibold">{props.title}</h4>
    <div class={cn('min-w-0', props.layout)}>{props.children}</div>
  </section>;
}

function ModelUnit(props: { children: string }) {
  return <span aria-hidden="true" class="font-mono text-[11px] text-muted-foreground">{props.children}</span>;
}

function LowContextHint(props: { id: string; text: string; focusInput: () => void }) {
  const [visible, setVisible] = createSignal(false);
  let trigger: HTMLButtonElement | undefined;
  return <div class="absolute inset-y-0 start-1 flex items-center">
    <button ref={trigger} type="button" id={props.id} aria-label={props.text}
      class="inline-flex size-7 items-center justify-center rounded text-warning focus-visible:outline focus-visible:outline-ring"
      onMouseEnter={() => setVisible(true)} onMouseLeave={event => setVisible(document.activeElement === event.currentTarget)}
      onFocus={() => setVisible(true)} onBlur={() => setVisible(false)} onClick={event => event.currentTarget.focus()}
      on:keydown={event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); props.focusInput(); }
      }}><AlertTriangle class="size-3.5" aria-hidden="true" /></button>
    <Show when={visible()}>
      <SurfaceAnchoredLayer anchor={trigger} portalScope="surface" gap={8} class="pointer-events-none z-50">
        <div role="tooltip" class="w-64 max-w-[75vw] rounded-panel border border-border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-md">{props.text}</div>
      </SurfaceAnchoredLayer>
    </Show>
  </div>;
}

export type FlowerProviderDialogProps = Readonly<{
  chatGPTAuth?: FlowerChatGPTAuth;
  loadChatGPTAccounts?: import('../contracts/flowerSurfaceContracts').FlowerSurfaceAdapter['loadChatGPTAccounts'];
  chatGPTAvailable?: boolean;
  chatGPTBindingID?: string;
  chatGPTAccount?: FlowerChatGPTAccount;
  chatGPTAccounts?: readonly FlowerChatGPTAccount[];
  onDiscoverModels?: FlowerModelCatalogDiscovery;
  open: boolean;
  /** Presentation may retire while the canonical provider draft stays open. */
  visible?: boolean;
  mode: FlowerProviderDialogMode;
  allowTypeChange?: boolean;
  provider: FlowerProviderDraft | null;
  catalogModels?: readonly FlowerProviderModel[];
  searchPolicies?: Readonly<Partial<Record<FlowerProviderType, FlowerWebSearchPolicy>>>;
  initialModelName?: string;
  providerDefaults?: Readonly<Partial<Record<FlowerProviderType, readonly FlowerProviderModel[]>>>;
  copy?: FlowerProviderDialogCopy;
  keyConfigured: boolean;
  webSearchKeyConfigured: boolean;
  error?: string;
  saving?: boolean;
  disabled?: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (draft: FlowerProviderDraft) => void | Promise<void>;
}>;

function cleanModelName(value: unknown): string {
  return String(value ?? '').trim();
}

const cloneModel = cloneFlowerModel;

function modelSelected(provider: FlowerProviderDraft, modelName: string): boolean {
  return provider.models.some((model) => cleanModelName(model.model_name) === cleanModelName(modelName));
}

export function FlowerProviderDialog(props: FlowerProviderDialogProps) {
  const copy = () => props.copy ?? DEFAULT_FLOWER_SURFACE_COPY.settings.dialog;
  const searchPolicy = () => store.draft?.type === props.provider?.type && store.draft?.search_policy
    ? store.draft.search_policy : props.searchPolicies?.[store.draft?.type ?? 'openai'];
  const providerSearch = () => store.draft?.web_search ?? (searchPolicy() ? { enabled: searchPolicy()!.enabled, source: searchPolicy()!.source } : undefined);
  const providerFetchSource = () => store.draft?.web_fetch?.source ?? searchPolicy()?.default_fetch_source ?? 'direct';
  const recommended = (enabled: boolean) => enabled ? copy().catalog.searchRecommendedOn : copy().catalog.searchRecommendedOff;
  const FieldInfo = (info: { label: string; text: string | readonly string[]; alignEnd?: boolean; children?: JSX.Element }) => (
    <span class="relative inline-flex min-w-0 items-center gap-1 [&>div]:static">
      {info.children}
      <Tooltip content={<div><For each={typeof info.text === 'string' ? [info.text] : info.text}>{text => <p>{text}</p>}</For></div>}
        placement="bottom" delay={0} class={cn('!whitespace-normal w-64 max-w-[75vw] !translate-x-0', info.alignEnd ? '!left-auto !right-0' : '!left-0')}>
        <button type="button" class="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          aria-label={info.label} onClick={event => event.currentTarget.focus()} on:keydown={event => {
            if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); event.currentTarget.blur(); }
          }}><Info class="h-3.5 w-3.5" aria-hidden="true" /></button>
      </Tooltip>
    </span>
  );
  const canChangeType = () => props.mode === 'create' || props.allowTypeChange === true && !isKimiProviderType(props.provider?.type);
  const brandDrafts = new Map<FlowerProviderType, { provider: FlowerProviderDraft; query: string; customModel: string; editingModel: string }>();
  let kimiAccess: 'moonshot' | 'kimi_code' = 'moonshot';
  const keyConfigured = () => props.keyConfigured && (!(isKimiProviderType(store.draft?.type) || isKimiProviderType(props.provider?.type)) || store.draft?.type === props.provider?.type);
  const [query, setQuery] = createSignal('');
  const [loading, setLoading] = createSignal(false);
  const [discoveryError, setDiscoveryError] = createSignal('');
  const discoveryIdentity = (draft: FlowerProviderDraft) => JSON.stringify([draft.id, draft.type, draft.base_url, draft.provider_api_key, draft.auth_method, draft.account_id, draft.web_search, draft.web_search_api_key, props.webSearchKeyConfigured]);
  let discoverySequence = 0;
  let lastDiscoveryIdentity: string | undefined;
  const invalidateDiscovery = () => {
    discoverySequence++;
    setLoading(false); setDiscoveryError('');
  };
  onCleanup(invalidateDiscovery);
  const discover = async () => {
    const draft = store.draft;
    if (!props.open || props.disabled || !draft || !props.onDiscoverModels || loading()) return;
    const sequence = ++discoverySequence;
    const identity = discoveryIdentity(draft);
    lastDiscoveryIdentity = identity;
    const currentRequest = () => sequence === discoverySequence && props.open && store.draft && identity === discoveryIdentity(store.draft);
    setLoading(true); setDiscoveryError('');
    try {
      const result = await props.onDiscoverModels({ provider_id: draft.id, type: draft.type, base_url: draft.base_url, api_key: draft.auth_method === 'chatgpt' ? undefined : draft.provider_api_key ?? undefined, auth_method: draft.auth_method, account_id: draft.account_id });
      const current = store.draft;
      if (currentRequest() && current) setStore('draft', reconcile(applyFlowerModelDiscovery(current, result.models.map(cloneModel))));
    } catch (error) { if (currentRequest()) setDiscoveryError(error instanceof Error ? error.message : String(error)); }
    finally { if (sequence === discoverySequence) setLoading(false); }
  };
  const setupDiscovery = () => props.mode === 'create' && (selectedProviderType() === 'openrouter' || selectedProviderType() === 'ollama') && Boolean(props.onDiscoverModels);
  const discoverNewConnection = () => {
    const draft = store.draft;
    if (!setupDiscovery() || !draft || !providerID() || loading() || lastDiscoveryIdentity === discoveryIdentity(draft)) return;
    if (draft.type === 'openrouter' && !draft.provider_api_key?.trim() && !keyConfigured()) return;
    try {
      const endpoint = new URL(draft.base_url?.trim() || defaultBaseURLForFlowerProviderType(draft.type));
      if (!['http:', 'https:'].includes(endpoint.protocol) || !endpoint.hostname || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) return;
    } catch { return; }
    void discover();
  };
  const finishConnectionInput = (event: FocusEvent) => {
    if (event.relatedTarget instanceof Element && event.relatedTarget.closest('[data-flower-skip-discovery], [data-floe-dialog-header]')) return;
    discoverNewConnection();
  };
  const [customModelName, setCustomModelName] = createSignal('');
  const [editingModelName, setEditingModelName] = createSignal('');
  const [editingProviderName, setEditingProviderName] = createSignal(false);
  let originalProviderName: string | undefined;
  let providerNameInput: HTMLInputElement | undefined;
  let providerNameButton: HTMLButtonElement | undefined;
  const beginProviderNameEdit = () => {
    if (!store.draft || props.disabled || props.saving) return;
    originalProviderName = store.draft.name;
    setEditingProviderName(true);
    queueMicrotask(() => {
      if (props.open && editingProviderName()) { providerNameInput?.focus(); providerNameInput?.select(); }
    });
  };
  const finishProviderNameEdit = (commit: boolean, restoreFocus = false) => {
    if (!editingProviderName()) return;
    updateProvider({ name: commit ? store.draft?.name?.trim() ?? '' : originalProviderName });
    setEditingProviderName(false);
    if (restoreFocus) queueMicrotask(() => { if (props.open) providerNameButton?.focus({ preventScroll: true }); });
  };
  const [selectedProviderType, setSelectedProviderType] = createSignal<FlowerProviderType | null>(null);
  const [store, setStore] = createStore<{ draft: FlowerProviderDraft | null }>({ draft: null });
  const keyHint = () => {
    if (keyConfigured()) return store.draft?.provider_api_key?.trim() ? copy().replaceStoredKeyHint : copy().storedKeyKept;
    return store.draft && flowerProviderAPIKeyOptional(store.draft.type) ? copy().catalog.optionalKey : copy().requiredBeforeUse;
  };
  const braveKeyHint = () => {
    if (props.webSearchKeyConfigured) return store.draft?.web_search_api_key?.trim() ? copy().replaceStoredKeyHint : copy().storedKeyKept;
    return copy().requiredForBraveSearch;
  };
  const catalog = createMemo(() => store.draft ? flowerProviderModelChoices(store.draft) : []);
  const catalogByName = createMemo(() => new Map(catalog().map((model) => [model.model_name, model])));
  // Selection and discovery replace metadata objects; model names keep rows and focus stable.
  const matches = createMemo(() => filterFlowerModels(catalog(), query()));
  const visibleModelNames = createMemo(() => matches().map(model => model.model_name));
  const bulkSelection = createMemo(() => {
    const selected = new Set(store.draft?.models.map(model => model.model_name));
    return {
      selectable: matches().filter(model => !model.unavailable && !selected.has(model.model_name)),
      clearable: matches().filter(model => selected.has(model.model_name)),
    };
  });
  const [authorizing, setAuthorizing] = createSignal(false);
  const [authProgress, setAuthProgress] = createSignal<'preparing' | 'waiting' | 'verifying'>('preparing');
  const [authFailure, setAuthFailure] = createSignal<{ message: string; cleanupUnconfirmed: boolean }>();
  const authError = () => authFailure()?.message ?? '';
  const setAuthError = (message: string, cleanupUnconfirmed = false) => setAuthFailure(message ? { message, cleanupUnconfirmed } : undefined);
  let authPrimary: HTMLButtonElement | undefined;
  let authCancel: HTMLButtonElement | undefined;
  let authActions: HTMLDivElement | undefined;
  const finishAuthorization = () => {
    const restoreFocus = document.activeElement === authCancel;
    setAuthorizing(false);
    if (restoreFocus && props.open) authPrimary?.focus({ preventScroll: true });
  };
  let authSequence = 0;
  let pendingAttempt: { id: string; scope: string; auth: FlowerChatGPTAuth; newRegistration: boolean; accountID?: string; failed?: boolean } | null = null;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  const cancelAuthorization = () => {
    authSequence++; clearTimeout(pollTimer); finishAuthorization();
    const pending = pendingAttempt; pendingAttempt = null;
    if (pending) void pending.auth('cancel', { scope_id: pending.scope, attempt_id: pending.id }).catch(() => undefined);
  };
  onCleanup(cancelAuthorization);
  const chatGPTEnabled = () => props.chatGPTAvailable === true && Boolean(props.chatGPTAuth);
  const chatGPTSelected = () => store.draft?.auth_method === 'chatgpt';
  const [savedAccounts, setSavedAccounts] = createSignal<readonly FlowerChatGPTAccount[]>([]);
  const [accountsLoading, setAccountsLoading] = createSignal(false);
  const [accountsError, setAccountsError] = createSignal('');
  const [accountsKnown, setAccountsKnown] = createSignal(false);
  const needsSignIn = (item: FlowerChatGPTAccount) => item.state === 'signed_out' || item.state === 'authorization_required';
  const signedInAccounts = createMemo(() => savedAccounts().filter(item => !needsSignIn(item) && item.state !== 'signing_out'));
  const signedOutAccounts = createMemo(() => savedAccounts().filter(needsSignIn));
  const showAccountPicker = () => signedInAccounts().length > 0 || !accountsKnown() && accountsLoading();
  const accountPickerMotion = createFlowerActivityDisclosureMotion(showAccountPicker);
  let accountsSequence = 0;
  const performSavedAccountsRefresh = async () => {
    const load = props.loadChatGPTAccounts;
    if (!props.open || !chatGPTEnabled()) return;
    if (!load) { setAccountsError(copy().chatGPT.accountsUnavailable); return; }
    const sequence = ++accountsSequence;
    const binding = props.chatGPTBindingID;
    setAccountsLoading(true); setAccountsError('');
    try {
      const result = await load();
      if (sequence !== accountsSequence || !props.open || binding !== props.chatGPTBindingID) return;
      setSavedAccounts(result.saved_accounts);
      setAccountsKnown(true);
      const selected = result.saved_accounts.find(item => item.account_id === store.draft?.account_id);
      if (selected) updateProvider({ chatgpt_account: selected });
      else if (account()?.state === 'authorization_required' && !account()?.email) updateProvider({ account_id: undefined, chatgpt_account: undefined });
    } catch {
      if (sequence === accountsSequence && props.open) setAccountsError(copy().chatGPT.accountsUnavailable);
    } finally { if (sequence === accountsSequence) setAccountsLoading(false); }
  };
  let accountsRequest: Promise<void> | undefined;
  const refreshSavedAccounts = (): Promise<void> => {
    if (accountsRequest) return accountsRequest;
    const request = performSavedAccountsRefresh().finally(() => { if (accountsRequest === request) accountsRequest = undefined; });
    accountsRequest = request;
    return request;
  };
  createEffect(on(() => [props.open, props.chatGPTBindingID, chatGPTEnabled()] as const, () => {
    accountsSequence++; accountsRequest = undefined; setSavedAccounts([]); setAccountsError(''); setAccountsLoading(false); setAccountsKnown(false);
    if (props.open && chatGPTEnabled()) void refreshSavedAccounts();
  }));
  createEffect(on(() => props.chatGPTAccounts, next => {
    if (!props.open || !next || !chatGPTEnabled()) return;
    setSavedAccounts(next);
    const selected = next.find(item => item.account_id === store.draft?.account_id);
    if (selected) updateProvider({ chatgpt_account: selected });
  }));
  const selectAccount = (id: string) => {
    const selected = savedAccounts().find(item => item.account_id === id);
    if (!selected || accountBusy() || authorizing()) return;
    cancelAuthorization(); setAuthError('');
    invalidateDiscovery();
    updateProvider({ account_id: selected.account_id, chatgpt_account: selected });
    if (selected.state === 'ready') void discover();
  };
  const savedAccountLabel = (item: FlowerChatGPTAccount, entries: readonly FlowerChatGPTAccount[]) => {
    const identity = item.email || copy().chatGPT.account;
    const peers = entries.filter(other => other.email === item.email);
    const shortID = item.account_id.slice(-8);
    const registration = peers.some(other => other.account_id !== item.account_id && other.account_id.endsWith(shortID)) ? item.account_id : shortID;
    const label = peers.length > 1 ? `${identity} · ${copy().chatGPT.registrationLabel(registration)}` : identity;
    return label;
  };
  const selectedSavedAccountLabel = createMemo(() => {
    const selected = signedInAccounts().find(item => item.account_id === store.draft?.account_id);
    return selected ? savedAccountLabel(selected, signedInAccounts()) : copy().chatGPT.chooseAccount;
  });
  const [signingOut, setSigningOut] = createSignal(false);
  const [removingAccount, setRemovingAccount] = createSignal(false);
  const [accountToRemove, setAccountToRemove] = createSignal<FlowerChatGPTAccount>();
  const [confirmSignOut, setConfirmSignOut] = createSignal(false);
  const [confirmNewRegistration, setConfirmNewRegistration] = createSignal(false);
  const [confirmReauthorization, setConfirmReauthorization] = createSignal(false);
  const [reauthorizationAccountID, setReauthorizationAccountID] = createSignal('');
  const reauthorizationAccount = createMemo(() => signedOutAccounts().find(item => item.account_id === reauthorizationAccountID()));
  const [retrying, setRetrying] = createSignal(false);
  const account = () => store.draft?.chatgpt_account;
  const accountBusy = () => signingOut() || removingAccount() || account()?.state === 'signing_out';
  const accountSummary = () => Boolean(account()) && !authorizing();
  const accountListReady = () => accountsKnown() && !accountsLoading() && !accountsError();
  const needsAccountSelection = () => savedAccounts().length > 0 && !store.draft?.account_id;
  const canStartAuthorization = () => accountListReady() && (!needsAccountSelection() || pendingAttempt?.failed);
  const canContinueAuthorization = () => canStartAuthorization() || accountListReady() && !store.draft?.account_id && signedInAccounts().length === 0 && signedOutAccounts().length > 0;
  createEffect(on(() => [props.open, selectedProviderType(), chatGPTSelected(), accountListReady(), signedInAccounts()] as const, () => {
    untrack(() => {
      if (props.open && props.mode === 'create' && selectedProviderType() === 'openai' && chatGPTSelected()
        && !store.draft?.account_id && !authorizing() && accountListReady() && signedInAccounts().length === 1) selectAccount(signedInAccounts()[0].account_id);
    });
  }));
  const accountDescription = () => {
    const current = account();
    if (!current && accountsLoading()) return copy().chatGPT.loadingAccounts;
    if (!current && needsAccountSelection()) return signedInAccounts().length ? copy().chatGPT.chooseAccountHint : signedOutAccounts().length ? copy().chatGPT.signInAgainHint : copy().chatGPT.signingOut;
    if (accountBusy()) return copy().chatGPT.signingOut;
    if (current?.error_code === 'logout_cleanup_failed') return copy().chatGPT.cleanupFailed;
    if (current?.error_code === 'subscription_sharing_usage_limit_exceeded') return copy().chatGPT.usageUnavailable;
    if (current?.error_code === 'subscription_sharing_user_not_eligible') return copy().chatGPT.eligibilityRequired;
    if (current?.error_code === 'unsupported_country_region_territory') return copy().chatGPT.regionUnavailable;
    switch (current?.state) {
      case 'ready': return copy().chatGPT.planSource;
      case 'renewing': return copy().chatGPT.renewing;
      case 'temporarily_unavailable': return copy().chatGPT.temporarilyUnavailable;
      case 'review_required': return copy().chatGPT.reviewRequired;
      case 'storage_unavailable': return copy().chatGPT.storageUnavailable;
      case 'signed_out': return copy().chatGPT.signedOut;
      case 'authorization_required': return copy().chatGPT.authorizationRequired;
      default: return copy().chatGPT.planPermission;
    }
  };
  const accountError = () => authError() !== accountDescription() ? authError() : '';
  const needsAccessReview = () => account()?.revocation_confirmed === false || authFailure()?.cleanupUnconfirmed === true;
  const ConnectionBadge = () => <span class="flower-provider-account-connected" tabIndex={connected() ? 0 : -1}><Check class="h-3 w-3" aria-hidden="true" /><span class="flower-provider-account-connected-label">{copy().chatGPT.connected}</span></span>;
  const AccessReviewLink = () => <a class="flower-provider-account-review" href="https://chatgpt.com/#settings" target="_blank" rel="noopener noreferrer" tabIndex={needsAccessReview() ? 0 : -1}><Info class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{copy().chatGPT.disconnectApps}<ExternalLink class="h-3 w-3 shrink-0" aria-hidden="true" /></a>;
  const signOut = async () => {
    const id = store.draft?.account_id;
    const auth = props.chatGPTAuth;
    if (!id || !auth || props.disabled || accountBusy()) return;
    const binding = props.chatGPTBindingID;
    const focusOwner = document.activeElement;
    const restoreFocus = Boolean(authActions?.contains(focusOwner) || confirmSignOut());
    cancelAuthorization(); setSigningOut(true); setAuthError(''); setConfirmSignOut(false);
    try {
      const result = await auth('sign-out', { scope_id: crypto.randomUUID(), account_id: id });
      if (props.open && binding === props.chatGPTBindingID && store.draft?.account_id === id) {
        const updated = account() ? { ...account()!, state: result.local_cleanup_complete === false ? 'storage_unavailable' as const : 'signed_out' as const, error_code: result.error_code, revocation_confirmed: result.revocation_confirmed } : undefined;
        batch(() => {
          updateProvider({ chatgpt_account: updated });
          if (updated) setSavedAccounts(entries => entries.map(item => item.account_id === id ? updated : item));
        });
        if (result.local_cleanup_complete === false) setAuthError(copy().chatGPT.cleanupFailed);
      }
    } catch { if (props.open && binding === props.chatGPTBindingID && store.draft?.account_id === id) setAuthError(copy().chatGPT.signOutStatusUnavailable); }
    finally {
      setSigningOut(false);
      if (props.open && binding === props.chatGPTBindingID) {
        await refreshSavedAccounts();
        if (restoreFocus && props.open && binding === props.chatGPTBindingID && (document.activeElement === focusOwner || document.activeElement === document.body)) authPrimary?.focus({ preventScroll: true });
      }
    }
  };
  const removeAccount = async () => {
    const selected = accountToRemove();
    const auth = props.chatGPTAuth;
    if (!selected || selected.state !== 'signed_out' || !auth || props.disabled || accountBusy() || !accountListReady()) return;
    const binding = props.chatGPTBindingID;
    setRemovingAccount(true); setAuthError('');
    try {
      await auth('remove', { scope_id: crypto.randomUUID(), account_id: selected.account_id });
      if (!props.open || binding !== props.chatGPTBindingID) return;
      batch(() => {
        setSavedAccounts(entries => entries.filter(item => item.account_id !== selected.account_id));
        if (store.draft?.account_id === selected.account_id) updateProvider({ account_id: undefined, chatgpt_account: undefined });
        setAccountToRemove(undefined);
        setConfirmReauthorization(false);
      });
      queueMicrotask(() => authPrimary?.focus({ preventScroll: true }));
    } catch {
      if (props.open && binding === props.chatGPTBindingID) setAuthError(copy().chatGPT.removeFailed);
    } finally { setRemovingAccount(false); }
  };
  const retryAccount = async () => {
    if (account()?.error_code === 'logout_cleanup_failed') { await signOut(); return; }
    const id = store.draft?.account_id;
    if (!id || retrying() || !props.chatGPTAuth) return;
    setRetrying(true); setAuthError('');
    try { await props.chatGPTAuth('retry', { scope_id: crypto.randomUUID(), account_id: id }); }
    catch { if (props.open && store.draft?.account_id === id) setAuthError(accountDescription()); }
    finally { setRetrying(false); }
  };
  const connected = () => !authorizing() && account()?.state === 'ready';
  const showWelcome = () => props.open && chatGPTSelected() && chatGPTEnabled() && connected() && !account()!.welcome_acknowledged;
  const welcomeMotion = createFlowerActivityDisclosureMotion(showWelcome);
  const startAuthorization = async (newAccount = false, returningAccountID?: string) => {
    const auth = props.chatGPTAuth;
    const returningAccount = signedOutAccounts().find(item => item.account_id === returningAccountID);
    if (!auth || !chatGPTEnabled() || props.disabled || !props.open || accountBusy() || authorizing() || !accountListReady()
      || returningAccountID && !returningAccount || !newAccount && !returningAccount && !canStartAuthorization()) return;
    const prior = pendingAttempt;
    const retry = !newAccount && !returningAccount && prior?.failed ? prior : undefined;
    const accountID = newAccount || retry?.newRegistration ? undefined : returningAccount?.account_id ?? retry?.accountID ?? store.draft?.account_id;
    authSequence++; clearTimeout(pollTimer); setAuthError('');
    const sequence = authSequence;
    const scope = prior?.scope ?? crypto.randomUUID();
    const focusedAction = document.activeElement;
    const focusFromAction = focusedAction && authActions?.contains(focusedAction);
    setAuthProgress('preparing'); setAuthorizing(true);
    queueMicrotask(() => {
      if (focusFromAction && sequence === authSequence && authorizing() && props.open
        && (document.activeElement === focusedAction || document.activeElement === document.body)) authCancel?.focus({ preventScroll: true });
    });
    try {
      const initial = await auth('start', { scope_id: scope, previous_attempt_id: retry?.id, new_registration: newAccount || undefined, account_id: accountID, reconsent: !newAccount && !retry?.newRegistration && !returningAccount && account()?.state === 'plan_permission_required' });
      if (!initial.id) throw new Error('missing attempt');
      if (sequence !== authSequence || !props.open || !chatGPTEnabled()) {
        void auth('cancel', { scope_id: scope, attempt_id: initial.id }).catch(() => undefined); return;
      }
      pendingAttempt = { id: initial.id, scope, auth, newRegistration: newAccount || Boolean(retry?.newRegistration), accountID };
      if (initial.state === 'waiting' || initial.state === 'verifying') setAuthProgress(initial.state);
      const id = initial.id;
      const poll = async () => {
        try {
          const result = await auth('status', { scope_id: scope, attempt_id: id });
          if (sequence !== authSequence || !props.open || !chatGPTEnabled()) return;
          if (result.state === 'ready' && result.account) {
            finishAuthorization();
            void refreshSavedAccounts();
            updateProvider({ account_id: result.account.account_id, chatgpt_account: result.account });
            if (result.account.state !== 'ready') setAuthError(copy().chatGPT.planPermission);
            else void discover();
            return;
          }
          if (result.state === 'failed') { if (pendingAttempt?.id === id) pendingAttempt.failed = true; finishAuthorization(); setAuthError(result.error_code === 'revocation_unconfirmed' ? copy().chatGPT.signInCleanupUnconfirmed : copy().chatGPT.signInFailed, result.error_code === 'revocation_unconfirmed'); return; }
          if (result.state === 'preparing' || result.state === 'waiting' || result.state === 'verifying') setAuthProgress(result.state);
          pollTimer = setTimeout(() => { void poll(); }, 800);
        } catch {
          if (sequence === authSequence) { finishAuthorization(); setAuthError(copy().chatGPT.signInFailed); }
        }
      };
      void poll();
    } catch {
      if (sequence === authSequence) { cancelAuthorization(); setAuthError(copy().chatGPT.signInFailed); void refreshSavedAccounts(); }
    }
  };
  const openReauthorization = () => {
    setReauthorizationAccountID(signedOutAccounts().length === 1 ? signedOutAccounts()[0].account_id : '');
    setConfirmReauthorization(true);
  };
  const continueAuthorization = () => {
    if (canStartAuthorization()) { void startAuthorization(); return; }
    if (!canContinueAuthorization()) return;
    if (signedOutAccounts().length === 1) void startAuthorization(false, signedOutAccounts()[0].account_id);
    else openReauthorization();
  };
  const changeAuthentication = (method: 'api_key' | 'chatgpt') => {
    if ((store.draft?.auth_method ?? 'api_key') === method) return;
    if (method === 'chatgpt' && !chatGPTEnabled()) return;
    cancelAuthorization(); setAuthError('');
    invalidateDiscovery();
    updateProvider({ auth_method: method, account_id: undefined, chatgpt_account: undefined, catalog_models: undefined, responses_continuation: undefined });
  };
  let currentAuth: FlowerChatGPTAuth | undefined;
  let currentBinding: string | undefined;
  let bindingObserved = false;
  createEffect(() => {
    const auth = props.chatGPTAuth, binding = props.chatGPTBindingID;
    const open = props.open, enabled = chatGPTEnabled();
    if (auth !== currentAuth || binding !== currentBinding || !open || !enabled || props.disabled) {
      cancelAuthorization(); setConfirmNewRegistration(false); setConfirmSignOut(false); setConfirmReauthorization(false); setAccountToRemove(undefined);
    }
    if (!open || bindingObserved && binding !== currentBinding) {
      invalidateDiscovery();
    }
    if (bindingObserved && binding !== currentBinding && open) {
      setStore('draft', null);
      props.onOpenChange(false);
    }
    bindingObserved = true;
    currentAuth = auth; currentBinding = binding;
  });
  const providerID = () => String(store.draft?.id ?? '').trim();
  const missingCredential = () => store.draft
    ? missingFlowerProviderCredential(store.draft, keyConfigured(), props.webSearchKeyConfigured)
    : null;
  const connectionReady = () => Boolean(store.draft
    && (chatGPTSelected() && Boolean(store.draft.account_id) && (store.draft.models.length > 0 || (store.draft.catalog_models?.length ?? 0) > 0)
      || !missingFlowerProviderCredential({ ...store.draft, enabled: true }, keyConfigured(), props.webSearchKeyConfigured))
    && (!flowerProviderTypeRequiresBaseURL(store.draft.type) || store.draft.base_url?.trim() || defaultBaseURLForFlowerProviderType(store.draft.type)));
  const incompleteModel = () => store.draft?.models.find(flowerModelNeedsConfiguration);
  let providerForm: HTMLFieldSetElement | undefined;
  const configureModel = (name: string) => {
    setQuery('');
    setEditingModelName(name);
    queueMicrotask(() => {
      if (!props.open || props.disabled || props.saving || editingModelName() !== name) return;
      const editor = providerForm?.querySelector<HTMLElement>('[data-flower-model-editor]');
      const input = editor?.querySelector<HTMLElement>('[aria-invalid="true"]') ?? editor?.querySelector<HTMLElement>('input');
      input?.scrollIntoView({ block: 'center' });
      input?.focus({ preventScroll: true });
    });
  };
  const providerTypeLabel = (type: FlowerProviderType): string => copy().providerTypeLabels[type] ?? type;

  createEffect(on(() => [props.open, props.provider?.id] as const, () => {
    brandDrafts.clear();
    kimiAccess = 'moonshot';
    if (!props.open) {
      setStore('draft', null);
      return;
    }
    cancelAuthorization();
    invalidateDiscovery(); lastDiscoveryIdentity = undefined;
    const initial = untrack(() => props.provider ? { ...props.provider, model_defaults: props.providerDefaults?.[props.provider.type] ?? props.provider.model_defaults, chatgpt_account: props.chatGPTAccount ?? props.provider.chatgpt_account } : null);
    if (initial?.chatgpt_account) initial.chatgpt_account = { ...initial.chatgpt_account };
    if (initial && props.mode === 'create' && initial.type === 'openai' && !initial.auth_method) initial.auth_method = untrack(chatGPTEnabled) ? 'chatgpt' : 'api_key';
    setStore('draft', reconcile(initial ? structuredClone(unwrap(initial)) : null));
    setAuthError('');
    setCustomModelName(''); setQuery(''); setDiscoveryError('');
    setEditingModelName(props.initialModelName ?? '');
    setEditingProviderName(false);
    setSelectedProviderType(initial && (props.mode === 'edit' || initial.auth_method === 'chatgpt' && initial.account_id) ? initial.type : null);
    if (props.mode === 'create' && initial?.auth_method === 'chatgpt' && initial.chatgpt_account?.state === 'ready') {
      queueMicrotask(() => { if (props.open && store.draft?.id === initial.id) void discover(); });
    }
  }));


  createEffect(() => {
    const catalog = props.catalogModels;
    if (!props.open || !catalog) return;
    untrack(() => {
      const draft = store.draft;
      if (draft && draft.id === props.provider?.id && draft.type === props.provider.type && draft.base_url === props.provider.base_url
        && draft.auth_method === props.provider.auth_method && draft.account_id === props.provider.account_id
        && draft.provider_api_key === undefined) {
        setStore('draft', reconcile(applyFlowerModelDiscovery(draft, catalog.map(cloneModel))));
      }
    });
  });

  createEffect(on(() => [props.open, props.providerDefaults, store.draft?.id, store.draft?.type] as const, () => {
    untrack(() => {
      const defaults = props.providerDefaults?.[store.draft?.type ?? 'openai'];
      if (props.open && store.draft && defaults) setStore('draft', draft => draft ? { ...draft, model_defaults: defaults.map(cloneModel) } : draft);
    });
  }));
  createEffect(() => {
    const next = props.chatGPTAccount;
    if (!props.open || !next) return;
    untrack(() => {
      if (store.draft?.account_id === next.account_id) {
        if (next.state === 'authorization_required' && !next.email && accountsKnown() && !savedAccounts().some(item => item.account_id === next.account_id)) {
          updateProvider({ account_id: undefined, chatgpt_account: undefined });
        } else updateProvider({ chatgpt_account: next });
      }
    });
  });

  const updateProvider = (patch: Partial<FlowerProviderDraft>) => {
    setStore('draft', (draft) => {
      if (!draft) return draft;
      // Reconciliation may mutate nested objects; draft inputs must never share
      // ownership with host snapshots, provider defaults or saved access drafts.
      const next = { ...draft, ...structuredClone(unwrap(patch)) };
      if ('base_url' in patch) {
        next.catalog_models = undefined;
      }
      if (discoveryIdentity(next) !== discoveryIdentity(draft)) invalidateDiscovery();
      return next;
    });
  };

  const changeProviderType = (type: FlowerProviderType) => {
    if (!store.draft) return;
    cancelAuthorization();
    invalidateDiscovery(); setAuthError('');
    setQuery(''); setCustomModelName(''); setEditingModelName('');
    setEditingProviderName(false);
    const nextModels = defaultFlowerProviderModels(type);
    updateProvider({
      type,
      auth_method: type === 'openai' ? chatGPTEnabled() ? 'chatgpt' : 'api_key' : undefined,
      responses_continuation: undefined,
      account_id: undefined, chatgpt_account: undefined,
      name: providerTypeLabel(type),
      base_url: defaultBaseURLForFlowerProviderType(type),
      web_search: props.searchPolicies?.[type] ? { enabled: props.searchPolicies[type]!.default_enabled, source: props.searchPolicies[type]!.source } : undefined,
      web_fetch: undefined,
      web_search_api_key: undefined,
      provider_api_key: props.mode === 'edit' && isKimiProviderType(type) && type !== props.provider?.type ? null : undefined,
      models: nextModels,
      model_selection: undefined,
      catalog_models: undefined,
      catalog_error: undefined,
      search_policy: props.searchPolicies?.[type],
      model_defaults: props.providerDefaults?.[type],
    });
  };

  const switchProviderDraft = (type: FlowerProviderType) => {
    const current = store.draft;
    if (!current || props.disabled || props.saving || !canChangeType()) return;
    if (current.type === type) {
      setSelectedProviderType(type);
      return;
    }
    if (props.mode === 'create' && selectedProviderType()) {
      brandDrafts.set(current.type, { provider: structuredClone(unwrap(current)), query: query(),
        customModel: customModelName(), editingModel: editingModelName() });
    }
    batch(() => {
      const saved = brandDrafts.get(type);
      if (saved) {
        cancelAuthorization();
        invalidateDiscovery();
        setAuthError('');
        setEditingProviderName(false);
        setQuery(saved.query);
        setCustomModelName(saved.customModel);
        setEditingModelName(saved.editingModel);
        setStore('draft', reconcile(saved.provider));
        brandDrafts.delete(type);
      } else changeProviderType(type);
      setSelectedProviderType(type);
    });
  };

  const selectProviderType = (type: FlowerProviderType) => {
    if (props.disabled || props.saving || !canChangeType()) return;
    switchProviderDraft(isKimiProviderType(type) ? kimiAccess : type);
    discoverNewConnection();
  };

  const selectKimiAccess = (type: 'moonshot' | 'kimi_code') => {
    if (!canChangeType() || props.disabled || props.saving || !isKimiProviderType(store.draft?.type)) return;
    kimiAccess = type;
    switchProviderDraft(type);
  };

  const setModels = (models: readonly FlowerProviderModel[]) => {
    setStore('draft', (draft) => (draft ? { ...draft, models: models.map(cloneModel) } : draft));
  };

  const setEnabled = (models: readonly FlowerProviderModel[], enabled: boolean) => {
    if (store.draft) setStore('draft', reconcile(setFlowerModelsEnabled(store.draft, models, enabled)));
  };
  const addPreset = (model: FlowerProviderModel) => setEnabled([model], true);
  const removePreset = (modelName: string) => setEnabled((store.draft?.models ?? []).filter((model) => model.model_name === modelName), false);

  const addCustomModel = () => {
    const name = cleanModelName(customModelName());
    if (!store.draft || chatGPTSelected() || !name || modelSelected(store.draft, name)) return;
    setModels([
      ...store.draft.models,
      {
        model_name: name,
        status: 'needs_configuration',
        input_modalities: ['text'],
      },
    ]);
    setEditingModelName(name);
    setCustomModelName('');
  };

  const updateModel = (index: number, patch: Partial<FlowerProviderModel>) => {
    if (!store.draft) return;
    setModels(store.draft.models.map((model, modelIndex) => {
      if (modelIndex !== index) return model;
      const edited = { ...model, ...patch };
      const listed = store.draft?.catalog_models?.find((entry) => (entry.wire_model_name || entry.model_name) === (edited.wire_model_name || edited.model_name));
      return applyModelOverride(listed ?? { model_name: edited.model_name, status: model.status }, edited);
    }));
  };

  const resetModelToPreset = (index: number, preset: FlowerProviderModel) => {
    if (!store.draft) return;
    const rawCatalog = flowerProviderModelCatalog(store.draft);
    const raw = rawCatalog.find(entry => entry.model_name === preset.model_name || (entry.wire_model_name || entry.model_name) === (preset.wire_model_name || preset.model_name)) ?? preset;
    const selected = store.draft.models[index];
    setModels(store.draft.models.map((model, modelIndex) => modelIndex === index ? cloneModel({ ...raw, web_search_enabled: undefined, model_name: selected.model_name, wire_model_name: selected.wire_model_name || raw.wire_model_name }) : model));
  };

  return (
    <>
    <Dialog
      open={props.open && props.visible !== false}
      onOpenChange={props.onOpenChange}
      escapeKeyPhase="bubble"
      title={props.mode === 'create' ? copy().addTitle : !canChangeType() && props.provider
        ? `${copy().editTitle} · ${providerTypeLabel(props.provider.type)}` : copy().editTitle}
      class="flower-provider-dialog w-[min(72rem,96vw)] max-w-[96vw]"
      contentClass="flower-provider-dialog-body"
      footer={(
        <div class="flower-provider-footer">
          <Show when={props.error}>
            {(error) => <div role="alert" aria-atomic="true" class="flower-provider-save-error">{error()}</div>}
          </Show>
          <div class="flex flex-wrap items-center justify-end gap-2">
            <Show when={props.saving}><span role="status" class="mr-auto text-sm text-muted-foreground">{copy().catalog.settingsSavePending}</span></Show>
            <Show when={selectedProviderType() && missingCredential() && !chatGPTSelected()}>
              <span role="status" class="mr-auto text-sm text-muted-foreground">
                {missingCredential() === 'provider' ? copy().needsKey : copy().needsBraveKey}
              </span>
            </Show>
            <Show when={incompleteModel()}>{model => <div class="mr-auto flex min-w-0 flex-wrap items-center gap-2">
              <span role="status" class="max-w-48 truncate text-sm text-muted-foreground" title={model().display_name || model().model_name}>{model().display_name || model().model_name}</span>
              <Button size="sm" variant="outline" disabled={props.disabled || props.saving} onClick={() => configureModel(model().model_name)}>{copy().catalog.configure}</Button>
            </div>}</Show>
            <Button size="sm" variant="outline" data-flower-skip-discovery onClick={() => props.onOpenChange(false)}>
              {props.saving ? copy().catalog.settingsCloseSaving : copy().discard}
            </Button>
            <Button
              size="sm"
              variant="default"
              icon={Save}
              loading={props.saving}
              disabled={props.disabled || !selectedProviderType() || props.saving || Boolean(missingCredential()) || Boolean(store.draft?.model_selection && !store.draft.model_selection.selected_models)}
              onClick={() => {
                if (props.disabled || props.saving || !selectedProviderType() || !store.draft || missingCredential()) return;
                const model = incompleteModel();
                if (model) configureModel(model.model_name);
                else void props.onConfirm(store.draft);
              }}
            >
              {copy().saveProvider}
            </Button>
          </div>
        </div>
      )}
    >
      <Show when={props.open && store.draft} fallback={props.open && <div class="flower-body-copy text-muted-foreground">{copy().providerRemoved}</div>}>
        <fieldset ref={providerForm} class="flower-provider-workspace" data-locked-brand={!canChangeType() || undefined} disabled={props.disabled || props.saving}>
          <Show when={canChangeType()}><nav class="flower-provider-picker" aria-label={copy().providerTypeTitle} data-flower-skip-discovery>
            <h3 class="flower-provider-picker-title">{copy().providerTypeTitle}</h3>
            <div class="flower-provider-picker-options">
              <For each={FLOWER_PROVIDER_CHOICES}>
                {(item) => (
                  <button
                    type="button"
                    class="flower-provider-choice"
                    aria-label={providerTypeLabel(item.value)}
                    classList={{ 'flower-provider-choice--active': flowerProviderBrandType(selectedProviderType()) === item.value }}
                    onClick={() => selectProviderType(item.value)}
                    aria-current={flowerProviderBrandType(selectedProviderType()) === item.value ? 'true' : undefined}
                    aria-controls={`flower-provider-type-${item.value}`}
                    title={isKimiProviderType(item.value) ? copy().kimiCode.access : copy().providerTypeHints[item.value] ?? item.hint}
                  >
                    <span class="flower-provider-choice-icon"><FlowerProviderBrandIcon type={item.value} class="h-5 w-5" /></span>
                    <span class="flower-provider-choice-label">{providerTypeLabel(item.value)}</span>
                    <span class="flower-provider-choice-check" aria-hidden="true"><Show when={flowerProviderBrandType(selectedProviderType()) === item.value}><Check class="h-3.5 w-3.5" /></Show></span>
                  </button>
                )}
              </For>
            </div>
          </nav></Show>
          <div class="flower-provider-detail">
            <Show when={selectedProviderType()} fallback={<div class="flower-provider-introduction"><p>{copy().providerTypeDescription}</p></div>}>
              <div id={`flower-provider-type-${flowerProviderBrandType(store.draft!.type)}`} class="flower-provider-editor">
                <div class="flower-provider-identity">
                  <span class="flower-provider-identity-mark" title={providerTypeLabel(store.draft!.type)}>
                    <FlowerProviderBrandIcon type={store.draft!.type} class="h-6 w-6" />
                  </span>
                  <div class="flower-provider-identity-name" classList={{ 'flower-provider-identity-name--editing': editingProviderName() }}>
                    <Show when={editingProviderName()} fallback={<h2 title={flowerProviderDisplayName(store.draft!, providerTypeLabel(store.draft!.type))}>{flowerProviderDisplayName(store.draft!, providerTypeLabel(store.draft!.type))}</h2>}>
                      <Input ref={providerNameInput} value={store.draft!.name ?? ''}
                        onInput={event => updateProvider({ name: event.currentTarget.value })}
                        onBlur={() => finishProviderNameEdit(true)}
                        onKeyDown={event => {
                          if (event.isComposing) return;
                          if (event.key === 'Enter' || event.key === 'Escape') {
                            event.preventDefault(); event.stopPropagation();
                            finishProviderNameEdit(event.key === 'Enter', true);
                          }
                        }}
                        aria-label={copy().connectionName} placeholder={providerTypeLabel(store.draft!.type)} maxLength={80} size="md" class="flower-provider-name-input w-full" disabled={props.disabled || props.saving} />
                    </Show>
                  </div>
                  <Show when={!editingProviderName()}>
                    <Button ref={providerNameButton} size="icon" variant="ghost" class="flower-provider-name-edit h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
                      aria-label={copy().connectionName} title={copy().connectionName} onClick={beginProviderNameEdit} disabled={props.disabled || props.saving}>
                      <Pencil class="h-3.5 w-3.5" />
                    </Button>
                  </Show>
                </div>
                <section class="flower-provider-connection">
                  <div class="flower-provider-section-heading"><h3>{copy().connectionTitle}</h3></div>
                  <Show when={isKimiProviderType(store.draft!.type)}>
                    <div class="flower-provider-authentication flower-provider-kimi-access">
                      <FieldInfo label={copy().kimiCode.access} text={[
                        copy().kimiCode.separate,
                        ...(store.draft!.type === 'kimi_code' ? [copy().kimiCode.notice] : []),
                        ...(!canChangeType() ? [copy().kimiCode.saved] : []),
                      ]}><span class="text-xs font-medium text-muted-foreground">{copy().kimiCode.access}</span></FieldInfo>
                      <div role="group" aria-label={copy().kimiCode.access} class="flower-provider-auth-method">
                        <button type="button" disabled={!canChangeType()} aria-pressed={store.draft!.type === 'moonshot'} onClick={() => selectKimiAccess('moonshot')}>{copy().kimiCode.platform}</button>
                        <button type="button" disabled={!canChangeType()} aria-pressed={store.draft!.type === 'kimi_code'} onClick={() => selectKimiAccess('kimi_code')}>{copy().kimiCode.code}</button>
                      </div>
                    </div>
                  </Show>
                  <Show when={store.draft!.type === 'openai'}>
                    <div class="flower-provider-authentication">
                      <div role="group" aria-label={copy().chatGPT.authentication} class="flower-provider-auth-method">
                        <button type="button" disabled={!chatGPTEnabled()} aria-pressed={chatGPTSelected()} onClick={() => changeAuthentication('chatgpt')}>{copy().chatGPT.account}</button>
                        <button type="button" aria-pressed={!chatGPTSelected()} onClick={() => changeAuthentication('api_key')}>{copy().apiKey}</button>
                      </div>
                      <Show when={!chatGPTEnabled()}><p class="flower-body-copy text-muted-foreground">{copy().chatGPT.localOnly}</p></Show>
                    </div>
                  </Show>
                  <Show when={chatGPTSelected() && chatGPTEnabled()}>
                    <div class="flower-provider-account-group">
                      <Show when={accountPickerMotion.mounted()}>
                        <div class="flower-provider-account-picker" ref={accountPickerMotion.bindViewport} aria-hidden={!showAccountPicker()} inert={!showAccountPicker()} style={{ height: accountPickerMotion.height() }}>
                        <div class="pb-3 min-w-0" ref={accountPickerMotion.bindContent}>
                          <FlowerFieldLabel>{copy().chatGPT.savedAccounts}</FlowerFieldLabel>
                          <Dropdown triggerAriaLabel={copy().chatGPT.savedAccounts} triggerInputSurface
                            trigger={<><span class="truncate" title={selectedSavedAccountLabel()}>{accountsLoading() && !accountsKnown() ? copy().chatGPT.loadingAccounts : selectedSavedAccountLabel()}</span><ChevronDown class="h-3.5 w-3.5 shrink-0 text-muted-foreground" /></>}
                            triggerClass="flex h-8 w-full items-center justify-between gap-2 rounded border border-input bg-background px-2.5 text-sm shadow-sm" class="w-full"
                            value={store.draft?.account_id ?? ''} items={signedInAccounts().map(item => ({ id: item.account_id, label: savedAccountLabel(item, signedInAccounts()) }))}
                            disabled={authorizing() || accountBusy() || accountsLoading()} onSelect={selectAccount} />
                        </div></div>
                      </Show>
                      <Show when={accountsError()}><div role="alert" class="flower-provider-account-error flex flex-wrap items-center gap-3"><p>{accountsError()}</p><Button size="sm" variant="ghost" onClick={() => void refreshSavedAccounts()}>{copy().chatGPT.retry}</Button></div></Show>
                      <div class="flower-provider-account" data-summary={accountSummary() || undefined} data-connected={connected() || undefined} aria-busy={accountBusy()} data-state={authorizing() ? authProgress() : authError() ? 'failed' : account()?.state === 'ready' ? 'connected' : 'idle'}>
                        <div class="flower-provider-account-heading">
                          <div class="flower-provider-account-symbol" aria-hidden="true">
                            <Show when={!authorizing()} fallback={<span class="flower-provider-account-spinner" />}>
                              <FlowerProviderBrandIcon type="openai" class="h-6 w-6" />
                            </Show>
                          </div>
                          <div class="flower-provider-account-identity" aria-live="polite" aria-atomic="true">
                            <Show when={authorizing()} fallback={<><h4 title={account()?.email || copy().chatGPT.connectTitle}>{account()?.email || copy().chatGPT.connectTitle}</h4><p class="flower-provider-account-description flower-provider-account-status">
                              <Show when={accountSummary()}><For each={[copy().chatGPT.planSource, copy().chatGPT.signingOut, copy().chatGPT.signedOut]}>{text => <span aria-hidden="true" class="flower-provider-account-status-reserve" data-text={text} />}</For></Show>
                              <span role={authError() && authError() === accountDescription() ? 'alert' : undefined}>{accountDescription()}</span>
                            </p></>}>
                              <div class="flower-provider-auth-progress">
                                <For each={['preparing', 'waiting', 'verifying'] as const}>{phase => <div aria-hidden={authProgress() !== phase} style={{ visibility: authProgress() === phase ? 'visible' : 'hidden' }}>
                                  <h4>{copy().chatGPT[phase]}</h4>
                                  <p class="flower-provider-account-description">{phase === 'waiting' ? copy().chatGPT.waitingDescription : copy().chatGPT.progressDescription}</p>
                                </div>}</For>
                              </div>
                            </Show>
                          </div>
                          <Show when={accountSummary()}><span class="flower-provider-account-badge" aria-hidden={!connected()} style={{ visibility: connected() ? 'visible' : 'hidden' }}><Show when={connected()} fallback={<ConnectionBadge />}><Tooltip content={copy().chatGPT.savedSignIn} placement="bottom" class="!whitespace-normal w-64 max-w-[75vw] !right-0 !left-auto !translate-x-0">
                            <ConnectionBadge />
                          </Tooltip></Show></span></Show>
                        </div>
                        <Show when={accountError()}><div role="alert" class="flower-provider-account-error">{accountError()}</div></Show>
                        <Show when={account()?.state === 'temporarily_unavailable' || account()?.state === 'storage_unavailable'}>
                          <Button size="sm" variant="outline" disabled={retrying() || accountBusy()} onClick={() => void retryAccount()}>{copy().chatGPT.retry}</Button>
                        </Show>
                        <div class="flower-provider-account-actions" ref={authActions}>
                          <Show when={accountSummary() || authFailure()?.cleanupUnconfirmed}><div class="flower-provider-account-access">
                            <a href="https://chatgpt.com/settings/usage" target="_blank" rel="noopener noreferrer" class="flower-provider-account-usage" aria-hidden={!connected() || needsAccessReview()} tabIndex={connected() && !needsAccessReview() ? 0 : -1} style={{ visibility: connected() && !needsAccessReview() ? 'visible' : 'hidden' }}>{copy().chatGPT.manageUsage}<ExternalLink class="h-3 w-3" aria-hidden="true" /></a>
                            <span aria-hidden={!needsAccessReview()} style={{ visibility: needsAccessReview() ? 'visible' : 'hidden' }}><Show when={needsAccessReview()} fallback={<AccessReviewLink />}><Tooltip content={authFailure()?.cleanupUnconfirmed ? copy().chatGPT.signInCleanupUnconfirmed : copy().chatGPT.revocationUnconfirmed} placement="bottom" delay={0} class="!whitespace-normal w-64 max-w-[75vw] !left-0 !translate-x-0">
                              <AccessReviewLink />
                            </Tooltip></Show></span>
                          </div></Show>
                          <Button ref={authPrimary} size="sm" variant={connected() ? 'ghost' : 'default'} class="flower-provider-account-primary" disabled={authorizing() || accountBusy() || !canContinueAuthorization()} onClick={continueAuthorization}>
                            <StableText reserve={accountSummary() ? [copy().chatGPT.continue] : [copy().chatGPT.preparing, copy().chatGPT.verifying, copy().chatGPT.waiting, copy().chatGPT.continue]}>{authorizing() ? copy().chatGPT[authProgress()] : copy().chatGPT.continue}</StableText>
                            <ExternalLink class="h-3.5 w-3.5 shrink-0" aria-hidden="true" style={{ visibility: !authorizing() && account()?.state !== 'ready' ? 'visible' : 'hidden' }} />
                          </Button>
                          <Show when={authorizing()}><Button ref={authCancel} size="sm" variant="ghost" onClick={cancelAuthorization}>{copy().chatGPT.cancel}</Button></Show>
                          <Show when={!authorizing() && (savedAccounts().length > 0 || account())}><div class="flower-provider-account-secondary">
                            <Show when={signedOutAccounts().some(item => item.account_id !== store.draft?.account_id)}><Button size="sm" variant="ghost" disabled={accountBusy() || !accountListReady()} onClick={openReauthorization}>{copy().chatGPT.signInAgain}</Button></Show>
                            <Button size="sm" variant="ghost" disabled={accountBusy() || !accountListReady()} onClick={() => setConfirmNewRegistration(true)}>{copy().chatGPT.changeAccount}</Button>
                            <Show when={account() && account()?.state !== 'authorization_required'}>
                              <Button size="sm" variant="ghost" class="whitespace-nowrap" disabled={accountBusy() || !accountListReady()} onClick={() => {
                                if (account()?.state === 'signed_out') { setAccountToRemove(account()); return; }
                                if ((account()?.binding_count ?? 1) > 1 || (account()?.active_task_count ?? 0) > 0) setConfirmSignOut(true);
                                else void signOut();
                              }}><StableText reserve={[copy().chatGPT.signOut, copy().chatGPT.signingOut, copy().chatGPT.removeAccount]}>{account()?.state === 'signed_out' ? copy().chatGPT.removeAccount : accountBusy() ? copy().chatGPT.signingOut : copy().chatGPT.signOut}</StableText></Button>
                            </Show>
                          </div></Show>
                        </div>
                      </div>
                      <Show when={welcomeMotion.mounted()}>
                        <div class="flower-provider-account-notice" ref={welcomeMotion.bindViewport} data-state={welcomeMotion.state()}
                          aria-hidden={!showWelcome()} inert={!showWelcome()} style={{ height: welcomeMotion.height() }}>
                          <div class="flower-provider-account-notice-body" ref={welcomeMotion.bindContent}>
                            <div class="flower-provider-account-welcome" role="note" aria-label={copy().chatGPT.welcomeTitle}>
                              <Info class="flower-provider-account-welcome-icon" aria-hidden="true" />
                              <p>{copy().chatGPT.welcome}</p>
                              <Button size="sm" variant="outline" class="flower-provider-account-confirm" onClick={() => {
                                const id = account()!.account_id;
                                void props.chatGPTAuth?.('acknowledge', { scope_id: crypto.randomUUID(), account_id: id }).then(() => {
                                  if (props.open && account()?.account_id === id) updateProvider({ chatgpt_account: { ...account()!, welcome_acknowledged: true } });
                                }).catch(() => { if (props.open) setAuthError(copy().chatGPT.storageUnavailable); });
                                authPrimary?.focus({ preventScroll: true });
                              }}>{copy().chatGPT.welcomeConfirm}</Button>
                            </div>
                          </div>
                        </div>
                      </Show>
                    </div>
                  </Show>
                  <div class="flower-provider-connection-fields">
                    <Show when={!chatGPTSelected()}>
                      <div>
                        <FlowerFieldLabel hint={keyHint()}>
                          <span class="inline-flex items-center gap-1">{copy().apiKey}<Show when={store.draft!.type === 'kimi_code'}>
                            <a class="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" href="https://www.kimi.com/code/console" target="_blank" rel="noopener noreferrer" aria-label={copy().kimiCode.console} title={copy().kimiCode.console}><ExternalLink class="h-3 w-3" aria-hidden="true" /></a>
                          </Show></span>
                        </FlowerFieldLabel>
                        <Input
                          type="password"
                          value={store.draft!.provider_api_key ?? ''}
                          onInput={(event) => updateProvider({
                            provider_api_key: event.currentTarget.value,
                          })}
                          onBlur={finishConnectionInput}
                          placeholder={keyConfigured() ? FLOWER_STORED_SECRET_PLACEHOLDER : copy().pasteAPIKey}
                          aria-label={copy().apiKey}
                          aria-description={keyHint()}
                          autocomplete="new-password"
                          data-stored-secret={keyConfigured() ? 'true' : undefined}
                          size="sm"
                          class="flower-provider-secret-input w-full"
                          disabled={!providerID()}
                        />
                      </div>
                      <div>
                        <FlowerFieldLabel hint={flowerProviderTypeRequiresBaseURL(store.draft!.type) ? copy().required : undefined}>{copy().baseURL}</FlowerFieldLabel>
                        <Show when={store.draft!.type === 'kimi_code'} fallback={<Input
                          value={store.draft!.base_url ?? ''}
                          onInput={(event) => updateProvider({ base_url: event.currentTarget.value })}
                          onBlur={finishConnectionInput}
                          placeholder={defaultBaseURLForFlowerProviderType(store.draft!.type)}
                          aria-label={copy().baseURL}
                          size="sm"
                          class="w-full"
                        />}>
                          <Select value={store.draft!.base_url?.replace(/\/+$/, '') || defaultBaseURLForFlowerProviderType('kimi_code')}
                            class="h-8" ariaLabel={copy().baseURL} disabled={props.disabled || props.saving}
                            onChange={value => updateProvider({ base_url: value })}
                            options={[{ value: 'https://api.kimi.com/coding/v1', label: copy().kimiCode.china },
                              { value: 'https://api.kimi.ai/coding/v1', label: copy().kimiCode.global }]} />
                        </Show>
                      </div>
                      <Show when={store.draft!.type === 'openai'}>
                        <div class="space-y-1.5">
                          <Checkbox
                            checked={store.draft!.responses_continuation === true}
                            onChange={(enabled) => updateProvider({ responses_continuation: enabled ? true : undefined })}
                            label={copy().responsesContinuation}
                            aria-description={copy().responsesContinuationDescription}
                            size="sm"
                          />
                          <p class="flower-body-copy text-xs text-muted-foreground">{copy().responsesContinuationDescription}</p>
                        </div>
                      </Show>
                    </Show>
                  </div>
                  <div class="flower-provider-web-controls">
                    <div data-flower-provider-search>
                      <FieldInfo label={copy().webSearch} text={store.draft!.type === 'deepseek'
                        ? [copy().catalog.deepSeekSearchHint, copy().catalog.deepSeekCostHint]
                        : copy().catalog.searchProviderHint + ' ' + recommended(searchPolicy()?.default_enabled ?? false)}>
                        <Checkbox checked={providerSearch()?.enabled ?? false} disabled={!searchPolicy()?.editable} label={copy().webSearch} size="sm" onChange={enabled => updateProvider({ web_search: { enabled, source: providerSearch()?.source ?? 'native' } })} />
                      </FieldInfo>
                      <Show when={!searchPolicy()?.editable}><p class="flower-body-copy text-muted-foreground">{copy().catalog.searchNotIntegrated}</p></Show>
                      <Show when={searchPolicy()?.supported_sources?.length && searchPolicy()!.supported_sources.length > 1}>
                        <Select ariaLabel={copy().webSearch} value={providerSearch()?.source ?? 'native'} onChange={value => updateProvider({ web_search: { enabled: providerSearch()?.enabled ?? false, source: value as 'native' | 'brave' } })}
                          options={[{ value: 'native', label: copy().openAIBuiltIn }, { value: 'brave', label: copy().braveSearch }]} class="mt-2 w-full" />
                      </Show>
                    </div>
                    <Show when={store.draft!.type === 'deepseek'}>
                      <div class="flower-provider-fetch-control" data-flower-provider-fetch role="group" aria-label={copy().catalog.fetchLabel}>
                        <FieldInfo label={copy().catalog.fetchLabel} text={[copy().catalog.deepSeekFetchHint, copy().catalog.deepSeekCostHint]}>
                          <span class="text-xs font-medium text-muted-foreground">{copy().catalog.fetchLabel}</span>
                        </FieldInfo>
                        <Select ariaLabel={copy().catalog.fetchLabel} value={providerFetchSource()}
                          onChange={value => updateProvider({ web_fetch: { source: value as 'direct' | 'deepseek' } })}
                          options={[{ value: 'direct', label: copy().catalog.fetchDirect }, { value: 'deepseek', label: copy().catalog.fetchDeepSeek }]} />
                      </div>
                    </Show>
                    <Show when={providerSearch()?.source === 'brave'}>
                      <div class="flower-provider-brave-key">
                        <FlowerFieldLabel hint={braveKeyHint()}>
                          {copy().braveAPIKey}
                        </FlowerFieldLabel>
                        <Input
                          type="password"
                          value={store.draft!.web_search_api_key ?? ''}
                          onInput={(event) => updateProvider({
                            web_search_api_key: event.currentTarget.value,
                          })}
                          placeholder={props.webSearchKeyConfigured ? FLOWER_STORED_SECRET_PLACEHOLDER : copy().pasteBraveAPIKey}
                          aria-label={copy().braveAPIKey}
                          aria-description={braveKeyHint()}
                          autocomplete="new-password"
                          data-stored-secret={props.webSearchKeyConfigured ? 'true' : undefined}
                          size="sm"
                          class="flower-provider-secret-input w-full"
                          disabled={!providerID()}
                        />
                      </div>
                    </Show>
                  </div>
                  <Show when={setupDiscovery()}>
                    <p role="note" class="flower-body-copy text-muted-foreground">{store.draft!.type === 'openrouter' ? copy().openRouterDiscovery : copy().ollamaDiscovery}</p>
                  </Show>
                </section>

                <Show when={connectionReady()}><section class="flower-provider-models">
                  <div class="flower-provider-section-heading">
                    <h3>{copy().recommendedModelsTitle}</h3>
                    <div class="flex items-center gap-1">
                      <Show when={store.draft!.type === 'kimi_code'}><a class="inline-flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring" href="https://www.kimi.com/code/docs/kimi-code/models.html" target="_blank" rel="noopener noreferrer" aria-label={copy().kimiCode.guide} title={copy().kimiCode.guide}><ExternalLink class="h-3 w-3" aria-hidden="true" /></a></Show>
                      <FieldInfo label={copy().recommendedModelsTitle} text={[copy().catalog.selectionHint, ...(store.draft!.type === 'kimi_code' ? [copy().kimiCode.context] : [])]} alignEnd />
                    </div>
                  </div>
                  <Show when={store.draft?.model_selection && !store.draft.model_selection.selected_models}><p role="status" class="flower-body-copy text-muted-foreground">{copy().catalog.selectionReview}</p></Show>
                  <ModelCatalogControls hasContent={catalog().length > 0} copy={copy().catalog} query={query()} count={store.draft!.models.length} onQuery={setQuery}
                    selectableCount={bulkSelection().selectable.length} clearableCount={bulkSelection().clearable.length}
                    onSelectAll={() => setEnabled(bulkSelection().selectable, true)} onClear={() => setEnabled(bulkSelection().clearable, false)}
                    loading={loading()} error={discoveryError()} onRefresh={props.onDiscoverModels ? discover : undefined} />
                  <Show
                    when={visibleModelNames().length > 0}
                    fallback={<div class="flower-provider-model-empty" role="status">{loading() ? copy().catalog.loading : !query() && chatGPTSelected() && account()?.state !== 'ready' ? copy().chatGPT.planPermission : copy().catalog.empty}</div>}
                  >
                    <div class="flower-provider-model-list">
                      <For each={visibleModelNames()}>
                        {(name) => <Show when={catalogByName().get(name)}>{(preset) => {
                          const selectionID = createUniqueId();
                          const modelName = () => cleanModelName(name);
                          const enabled = () => modelSelected(store.draft!, modelName());
                          const selectionDisabled = createMemo(() => Boolean(preset().unavailable && !enabled()));
                          const model = createMemo(() => store.draft?.models.find((m) => cleanModelName(m.model_name) === modelName()) ?? preset());
                          const effectivePercent = () => model().effective_context_window_percent || 95;
                          const lowContextWindow = () => {
                            const tokens = model().context_window ?? 0;
                            return tokens > 0 && tokens < 50_000;
                          };
                          const contextHintID = createUniqueId();
                          let contextInput: HTMLInputElement | undefined;
                          const declaredModel = () => flowerProviderModelCatalog(store.draft!).find(entry => entry.model_name === modelName() || (entry.wire_model_name || entry.model_name) === (model().wire_model_name || modelName()));
                          const modelNote = () => {
                            const value = preset();
                            return copy().modelNote('note_key' in value ? value.note_key as Parameters<FlowerProviderDialogCopy['modelNote']>[0] : undefined);
                          };
                          const editOpen = () => editingModelName() === modelName();
                          const modelIndex = () => store.draft!.models.findIndex((m) => cleanModelName(m.model_name) === modelName());
                          return (
                            <div class="flower-provider-model-row">
                              <div class="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-2 px-3 py-2.5 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                                <Checkbox
                                  id={selectionID}
                                  class="flower-provider-model-choice"
                                  checked={enabled()}
                                  disabled={selectionDisabled()}
                                  aria-label={preset().display_name || modelName()}
                                  onChange={(on) => { if (on) addPreset(preset()); else removePreset(modelName()); }}
                                  size="sm"
                                />
                                <div class="min-w-0 flex-1">
                                  <div class="flex flex-wrap items-center gap-2">
                                    <label for={selectionID} class={cn('flower-provider-model-name break-all flower-body-copy font-medium', selectionDisabled() ? 'cursor-not-allowed' : 'cursor-pointer', enabled() ? 'text-foreground' : 'text-muted-foreground')}>{preset().display_name || modelName()}</label>
                                    <WebSearchCapabilityBadge availability={JSON.stringify([store.draft?.web_search, model().web_search_enabled]) === JSON.stringify([props.provider?.web_search, props.provider?.models.find(saved => saved.model_name === modelName())?.web_search_enabled]) ? model().web_search : undefined} copy={copy().catalog} />
                                    <Show when={preset().unavailable}><FlowerSettingsPill>{copy().catalog.unavailableModel}</FlowerSettingsPill></Show>
                                    <Show when={preset().quantization}><FlowerSettingsPill>{preset().quantization}</FlowerSettingsPill></Show>
                                    <Show when={model().status}><FlowerSettingsPill>{model().status === 'needs_configuration' ? copy().catalog.needsConfiguration : model().status === 'unsupported' ? copy().catalog.unavailableModel : model().status === 'experimental' ? copy().catalog.experimental : copy().catalog.preview}</FlowerSettingsPill></Show>
                                    <Show when={preset().wire_model_name}>
                                      <span class="font-mono text-[11px] text-muted-foreground">{preset().wire_model_name!}</span>
                                    </Show>
                                  </div>
                                  <Show when={preset().model_digest && catalog().some((other) => other.model_name !== preset().model_name && other.model_digest === preset().model_digest)}><p class="text-xs text-muted-foreground">{copy().catalog.aliases}: {catalog().filter((other) => other.model_name !== preset().model_name && other.model_digest === preset().model_digest).map((other) => other.wire_model_name || other.model_name).join(', ')}</p></Show>
                                  <div class="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                                    <Show when={model().context_window}>
                                      <span class="flower-provider-model-meta">{formatFlowerTokenCount(model().context_window)} {copy().contextSuffix}</span>
                                    </Show>
                                    <Show when={model().max_output_tokens}>
                                      <span class="flower-provider-model-meta">{formatFlowerTokenCount(model().max_output_tokens)} {copy().outputSuffix}</span>
                                    </Show>
                                    <Show when={flowerModelSupportsImage(model().input_modalities)}>
                                      <span class="flower-provider-model-meta">{copy().imageInput}</span>
                                    </Show>
                                    <Show when={!flowerModelSupportsImage(model().input_modalities)}>
                                      <span class="flower-provider-model-meta">{model().input_modalities ? copy().text : copy().catalog.inputUnknown}</span>
                                    </Show>
                                  </div>
                                  <Show when={modelNote()}>
                                    {(note) => <div class="mt-0.5 text-[11px] text-muted-foreground">{note()}</div>}
                                  </Show>
                                </div>
                                <div class={cn('col-start-2 flex items-center justify-end gap-1 sm:col-start-3 sm:row-start-1', !enabled() && 'invisible')} aria-hidden={!enabled()}>
                                  <Button disabled={!enabled()} size="sm" variant="ghost" class={cn('h-6 text-muted-foreground hover:text-foreground', enabled() && flowerModelNeedsConfiguration(model()) ? 'px-2' : 'w-6 p-0')} onClick={() => setEditingModelName(editOpen() ? '' : modelName())} aria-label={flowerModelNeedsConfiguration(model()) ? copy().catalog.configure : copy().catalog.edit}>
                                    <Show when={enabled() && flowerModelNeedsConfiguration(model())} fallback={<Pencil class="h-3 w-3" />}><span class="text-xs">{copy().catalog.configure}</span></Show>
                                  </Button>
                                  <Button disabled={!enabled()} size="sm" variant="ghost" class="h-6 px-2 text-muted-foreground hover:text-foreground" onClick={() => {
                                    if (modelIndex() >= 0) {
                                      resetModelToPreset(modelIndex(), preset());
                                    }
                                  }} aria-label={copy().catalog.reset}>
                                    <span class="text-[10px]">{copy().catalog.reset}</span>
                                  </Button>
                                </div>
                              </div>
                              <Show when={enabled() && editOpen()}>
                                <div data-flower-model-editor class="@container/editor border-t border-border/60 px-3">
                                  <Show when={flowerModelNeedsConfiguration(model())}><p role="status" class="pt-3 flower-body-copy text-muted-foreground">{copy().catalog.configurationHint}</p></Show>
                                  <ModelEditorSection title={copy().catalog.editor.identity} layout="grid gap-3 @[500px]/editor:grid-cols-2">
                                    <div>
                                      <FlowerFieldLabel for={`${selectionID}-name`}>{copy().modelName}</FlowerFieldLabel>
                                      <Input id={`${selectionID}-name`} disabled={store.draft?.type === 'kimi_code'} value={model().model_name} onInput={(event) => { if (modelIndex() >= 0) updateModel(modelIndex(), { model_name: event.currentTarget.value }); }} placeholder="model-name" size="sm" class="w-full font-mono" />
                                    </div>
                                    <div>
                                      <FlowerFieldLabel for={`${selectionID}-wire`}>{copy().providerModelID}</FlowerFieldLabel>
                                      <Input id={`${selectionID}-wire`} disabled={chatGPTSelected() || store.draft?.type === 'ollama' || store.draft?.type === 'kimi_code'} value={model().wire_model_name ?? ''} onInput={(event) => { if (modelIndex() >= 0) updateModel(modelIndex(), { wire_model_name: event.currentTarget.value || undefined }); }} placeholder={modelName()} size="sm" class="w-full font-mono" />
                                    </div>
                                  </ModelEditorSection>
                                  <ModelEditorSection title={copy().catalog.editor.limits} layout="grid grid-cols-2 gap-x-3 gap-y-2 @[500px]/editor:grid-cols-3">
                                    <div>
                                      <FlowerFieldLabel for={`${selectionID}-context`} hint={flowerModelNeedsConfiguration(model()) ? copy().required : undefined}>{copy().contextWindow}</FlowerFieldLabel>
                                      <div class="relative">
                                        <Input id={`${selectionID}-context`} type="number" ref={contextInput} aria-label={copy().contextWindow} aria-describedby={lowContextWindow() ? contextHintID : undefined} aria-invalid={flowerModelNeedsConfiguration(model()) && !((model().context_window ?? 0) > 0)} min="1" value={model().context_window ?? ''} onInput={(event) => { if (modelIndex() >= 0) updateModel(modelIndex(), { context_window: Number(event.currentTarget.value) || undefined }); }} placeholder="—" size="sm" class="w-full pe-14 font-mono" rightIcon={<ModelUnit>{copy().catalog.editor.tokenUnit}</ModelUnit>} style={{ 'padding-inline-start': lowContextWindow() ? '2.25rem' : undefined }} />
                                        <Show when={lowContextWindow()}>
                                          <LowContextHint id={contextHintID} text={copy().catalog.lowContextWarning} focusInput={() => contextInput?.focus()} />
                                        </Show>
                                      </div>
                                      <Show when={declaredModel()?.capability_source === 'openai_models' && declaredModel()?.context_window && (model().context_window ?? 0) > declaredModel()!.context_window!}>
                                        <p role="status" class="mt-1 text-xs text-warning" data-flower-capacity-warning>{copy().catalog.contextOverrideWarning.replace('{count}', formatFlowerTokenCount(declaredModel()?.context_window))}</p>
                                      </Show>
                                    </div>
                                    <div>
                                      <FlowerFieldLabel for={`${selectionID}-output`} hint={flowerModelNeedsConfiguration(model()) ? copy().required : undefined}>{copy().maxOutput}</FlowerFieldLabel>
                                      <Input id={`${selectionID}-output`} type="number" aria-label={copy().maxOutput} aria-invalid={flowerModelNeedsConfiguration(model()) && !((model().max_output_tokens ?? 0) > 0)} min="1" value={model().max_output_tokens ?? ''} onInput={(event) => { if (modelIndex() >= 0) updateModel(modelIndex(), { max_output_tokens: Number(event.currentTarget.value) || undefined }); }} placeholder="—" size="sm" class="w-full pe-14 font-mono" rightIcon={<ModelUnit>{copy().catalog.editor.tokenUnit}</ModelUnit>} />
                                    </div>
                                    <div class="col-span-full grid grid-cols-[auto_6rem] items-baseline justify-start gap-x-3 @[500px]/editor:col-span-1 @[500px]/editor:block">
                                      <FlowerFieldLabel for={`${selectionID}-ratio`}>{copy().catalog.editor.ratio}</FlowerFieldLabel>
                                      <Input id={`${selectionID}-ratio`} type="number" value={model().effective_context_window_percent ?? ''} onInput={(event) => { if (modelIndex() >= 0) updateModel(modelIndex(), { effective_context_window_percent: Number(event.currentTarget.value) || undefined }); }} placeholder="—" size="sm" class="w-full font-mono" rightIcon={<ModelUnit>%</ModelUnit>} />
                                    </div>
                                    <Show when={model().context_window}>{tokens => <div class="col-span-full flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded bg-muted/60 px-2.5 py-1 text-xs" data-flower-input-budget>
                                      <output for={`${selectionID}-context ${selectionID}-ratio`} class="font-medium tabular-nums">{copy().catalog.usableInput.replace('{count}', formatFlowerTokenCount(Math.max(1, Math.floor(tokens() * effectivePercent() / 100))))}</output>
                                      <span aria-hidden="true" class="font-mono text-[11px] text-muted-foreground">{formatFlowerTokenCount(tokens())} × {effectivePercent()}%</span>
                                    </div>}</Show>
                                  </ModelEditorSection>
                                  <ModelEditorSection title={copy().catalog.editor.capabilities} layout="grid gap-3">
                                    <Show when={preset().status === 'needs_configuration' || model().status === 'needs_configuration' || model().supports_tools !== undefined || model().reasoning_capability?.fixture === 'manual_provider_capability'}>
                                      <ManualModelCapabilities model={model()} type={store.draft!.type} baseURL={store.draft!.base_url || defaultBaseURLForFlowerProviderType(store.draft!.type)} copy={copy().catalog} onChange={patch => { if (modelIndex() >= 0) updateModel(modelIndex(), patch); }} />
                                    </Show>
                                    <div class="flex flex-wrap items-start gap-x-6 gap-y-2">
                                      <div data-flower-model-search>
                                        <FieldInfo label={copy().webSearch} text={copy().catalog.searchModelHint + ' ' + recommended(model().web_search?.recommended_enabled ?? searchPolicy()?.default_model_enabled ?? false)}>
                                          <Checkbox label={copy().webSearch} size="sm" disabled={!searchPolicy()?.editable}
                                            checked={model().web_search_enabled ?? model().web_search?.recommended_enabled ?? searchPolicy()?.default_model_enabled ?? false}
                                            onChange={web_search_enabled => { if (modelIndex() >= 0) updateModel(modelIndex(), { web_search_enabled }); }} />
                                        </FieldInfo>
                                        <Show when={!searchPolicy()?.editable} fallback={<Show when={!providerSearch()?.enabled}><p class="flower-body-copy text-muted-foreground">{copy().catalog.searchProviderOff}</p></Show>}><p class="flower-body-copy text-muted-foreground">{copy().catalog.searchNotIntegrated}</p></Show>
                                      </div>
                                      <Checkbox checked={flowerModelSupportsImage(model().input_modalities)} onChange={(enabled) => { if (modelIndex() >= 0) updateModel(modelIndex(), { input_modalities: enabled ? ['text', 'image'] : ['text'] }); }} label={copy().imageInput} size="sm" />
                                    </div>
                                  </ModelEditorSection>
                                </div>
                              </Show>
                            </div>
                          );
                        }}</Show>}
                      </For>
                    </div>
                  </Show>

                  <Show when={!chatGPTSelected() && flowerProviderSupportsCustomModels(store.draft!.type)}><div class="flower-provider-custom-model">
                    <Input
                      value={customModelName()}
                      onInput={(event) => setCustomModelName(event.currentTarget.value)}
                      placeholder={flowerProviderSupportsCustomModels(store.draft!.type) ? copy().customModelPlaceholder : copy().curatedPresetsOnly}
                      size="sm"
                      class="w-full font-mono"
                      disabled={!flowerProviderSupportsCustomModels(store.draft!.type)}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={addCustomModel}
                      disabled={!flowerProviderSupportsCustomModels(store.draft!.type) || !customModelName().trim()}
                    >
                      {copy().addCustomModel}
                    </Button>
                  </div></Show>
                </section></Show>
              </div>
            </Show>
          </div>
        </fieldset>
      </Show>
    </Dialog>
    <Dialog open={confirmReauthorization() && props.open && props.visible !== false && chatGPTEnabled()} onOpenChange={setConfirmReauthorization} title={copy().chatGPT.signInAgain}
      bodyDescription={copy().chatGPT.signInAgainDescription} class="w-[min(28rem,96vw)] max-w-[96vw]"
      footer={<div class="flex flex-wrap justify-end gap-2">
        <Show when={reauthorizationAccount()?.state === 'signed_out'}><Button size="sm" variant="ghost" class="text-destructive mr-auto" disabled={accountBusy() || !accountListReady()} onClick={() => setAccountToRemove(reauthorizationAccount())}>{copy().chatGPT.removeAccount}</Button></Show>
        <Button size="sm" variant="outline" onClick={() => setConfirmReauthorization(false)}>{copy().chatGPT.cancel}</Button>
        <Button size="sm" disabled={!reauthorizationAccount() || !accountListReady() || accountBusy() || authorizing()} onClick={() => {
          const id = reauthorizationAccount()?.account_id;
          if (!id) return;
          setConfirmReauthorization(false); authPrimary?.focus({ preventScroll: true }); void startAuthorization(false, id);
        }}>{copy().chatGPT.continue}</Button>
      </div>}>
      <Dropdown triggerAriaLabel={copy().chatGPT.chooseAccount} triggerInputSurface
        trigger={<><span class="truncate">{reauthorizationAccount() ? savedAccountLabel(reauthorizationAccount()!, signedOutAccounts()) : copy().chatGPT.chooseAccount}</span><ChevronDown class="h-3.5 w-3.5 shrink-0 text-muted-foreground" /></>}
        triggerClass="flex h-8 w-full items-center justify-between gap-2 rounded border border-input bg-background px-2.5 text-sm shadow-sm" class="w-full"
        value={reauthorizationAccountID()} items={signedOutAccounts().map(item => ({ id: item.account_id, label: savedAccountLabel(item, signedOutAccounts()) }))}
        disabled={!accountListReady() || accountBusy() || authorizing()} onSelect={setReauthorizationAccountID} />
      <Show when={reauthorizationAccount()?.revocation_confirmed === false}><p class="mt-3 text-sm text-muted-foreground">{copy().chatGPT.revocationUnconfirmed}</p>
        <a class="text-sm text-primary hover:underline" href="https://chatgpt.com/#settings" target="_blank" rel="noopener noreferrer">{copy().chatGPT.disconnectApps}<ExternalLink class="inline h-3 w-3" aria-hidden="true" /></a>
      </Show>
    </Dialog>
    <ConfirmDialog open={Boolean(accountToRemove()) && props.open && props.visible !== false && chatGPTEnabled()} onOpenChange={open => { if (!open && !removingAccount()) setAccountToRemove(undefined); }} title={copy().chatGPT.removeAccount}
      confirmText={copy().chatGPT.removeAccount} cancelText={copy().chatGPT.cancel} variant="destructive" loading={removingAccount()} onConfirm={() => void removeAccount()}>
      <p class="font-medium break-all">{accountToRemove()?.email}</p>
      <p>{copy().chatGPT.removeDescription}</p>
      <Show when={accountToRemove()?.revocation_confirmed === false}><p>{copy().chatGPT.revocationUnconfirmed}</p><a class="text-sm text-primary hover:underline" href="https://chatgpt.com/#settings" target="_blank" rel="noopener noreferrer">{copy().chatGPT.disconnectApps}<ExternalLink class="inline h-3 w-3" aria-hidden="true" /></a></Show>
      <Show when={authError()}><p role="alert" class="text-destructive">{authError()}</p></Show>
    </ConfirmDialog>
    <ConfirmDialog open={confirmNewRegistration() && props.open && props.visible !== false && chatGPTEnabled()} onOpenChange={setConfirmNewRegistration} title={copy().chatGPT.changeAccount}
      confirmText={copy().chatGPT.continue} cancelText={copy().chatGPT.useSavedAccounts} onConfirm={() => { setConfirmNewRegistration(false); void startAuthorization(true); }}>
      <p>{copy().chatGPT.newRegistrationDescription}</p>
    </ConfirmDialog>
    <ConfirmDialog open={confirmSignOut() && props.open && props.visible !== false} onOpenChange={setConfirmSignOut} title={copy().chatGPT.signOut}
      confirmText={copy().chatGPT.signOut} cancelText={copy().chatGPT.cancelSignOut} variant="destructive" onConfirm={() => void signOut()}>
      <p>{copy().chatGPT.signOutImpact(account()?.binding_count ?? 1, account()?.active_task_count ?? 0)}</p>
    </ConfirmDialog>
    </>
  );
}

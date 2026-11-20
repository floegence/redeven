import { computerUseEnUS, type FlowerComputerCopy } from '../computerUseCopy';
import { flowerProviderAPIKeyOptional, missingFlowerProviderCredential } from '../providerCredentials';
import { secureRandomUUID } from '@floegence/floe-webapp-core';
import { FlowerIcon } from '../icons/FlowerIcon';
import type { FlowerModelCatalogDiscovery } from '../contracts/flowerSurfaceContracts';
import { Button, ConfirmDialog } from '@floegence/floe-webapp-core/ui';
import type { Component, JSX } from 'solid-js';
import { For, Show, createEffect, createMemo, createSignal, createUniqueId, onCleanup, untrack } from 'solid-js';
import { cn } from '@floegence/floe-webapp-core';
import { Check, ChevronDown, ChevronLeft } from '@floegence/floe-webapp-core/icons';

import type { FlowerSettingsCopy } from '../copy';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../copy';
import type {
  FlowerProviderDraft,
  FlowerPermissionType,
  FlowerReasoningSelection,
  FlowerSettingsDraft,
  FlowerSettingsSnapshot,
} from '../contracts/flowerSurfaceContracts';
import {
  defaultBaseURLForFlowerProviderType,
  flowerModelID,
  flowerProviderPresetForType,
  flowerProviderTypeLabel,
  flowerProviderTypeRequiresBaseURL,
  flowerProviderDisplayName,
  normalizeFlowerEffectiveContextPercent,
  normalizeFlowerInputModalities,
  normalizeFlowerPositiveInteger,
} from './providerCatalog';
import { applyFlowerModelDiscovery, defaultFlowerProviderModels, resolveFlowerProviderModels } from './modelSelection';
import { FlowerModelSettings } from './FlowerModelSettings';
import { FlowerProviderDialog, type FlowerProviderDialogMode } from './FlowerProviderDialog';
import { FlowerAutoSaveIndicator, FlowerSubSectionHeader } from './FlowerSettingsPrimitives';
import type { FlowerProviderTypeLabels } from './providerTypeLabels';

type FlowerSettingsDraftBuildResult =
  | Readonly<{ ok: true; draft: FlowerSettingsDraft; current_model_id: string; providers: readonly FlowerProviderDraft[] }>
  | Readonly<{ ok: false; error: string }>;

const AUTO_SAVE_DELAY_MS = 700;
const PERMISSION_TYPE_ORDER: readonly FlowerPermissionType[] = ['readonly', 'approval_required', 'full_access'];

function trim(value: unknown): string {
  return String(value ?? '').trim();
}


function newProviderID(): string {
  return `prov_${secureRandomUUID()}`;
}

function cloneProviderForForm(provider: NonNullable<FlowerSettingsSnapshot['model_profile']>['providers'][number]): FlowerProviderDraft {
  return {
    ...provider,
    models: resolveFlowerProviderModels(provider, provider.catalog_models).map((model) => ({
      ...model,
      input_modalities: model.input_modalities ? [...model.input_modalities] : undefined,
    })),
  };
}

function newProviderDraft(): FlowerProviderDraft {
  const type: FlowerProviderDraft['type'] = 'openai';
  const preset = flowerProviderPresetForType(type);

  return {
    id: newProviderID(),
    name: preset.name,
    type,
    base_url: defaultBaseURLForFlowerProviderType(type),
    models: defaultFlowerProviderModels(type),
  };
}

function providerDisplayName(
  provider: Pick<FlowerProviderDraft, 'id' | 'name' | 'type'>,
  labels?: FlowerProviderTypeLabels,
): string {
  return flowerProviderDisplayName(provider, labels?.[provider.type] || flowerProviderTypeLabel(provider.type));
}

function providerSecretConfigured(snapshot: FlowerSettingsSnapshot | null, providerID: string): boolean {
  return snapshot?.provider_secrets.some((secret) => secret.provider_id === providerID && secret.provider_api_key_configured) ?? false;
}

function providerWebSearchSecretConfigured(snapshot: FlowerSettingsSnapshot | null, providerID: string): boolean {
  return snapshot?.provider_secrets.some((secret) => secret.provider_id === providerID && secret.web_search_api_key_configured) ?? false;
}


function normalizeSecretPatch(value: string | null | undefined): string | null | undefined {
  if (value === null) return null;
  const text = trim(value);
  return text ? text : undefined;
}

function normalizeProviderForSave(provider: FlowerProviderDraft): FlowerProviderDraft {
  const providerKey = normalizeSecretPatch(provider.provider_api_key);
  const webSearchKey = normalizeSecretPatch(provider.web_search_api_key);
  return {
    enabled: provider.enabled,
    auth_method: provider.auth_method, account_id: provider.account_id,
    chatgpt_account: provider.chatgpt_account,
    model_selection: provider.model_selection,
    catalog_models: provider.catalog_models,
    model_defaults: provider.model_defaults,
    search_policy: provider.search_policy,
    id: trim(provider.id),
    name: trim(provider.name),
    type: provider.type,
    base_url: trim(provider.base_url),
    ...(provider.type === 'openai' && provider.auth_method !== 'chatgpt' && provider.responses_continuation === true
      ? { responses_continuation: true } : {}),
    web_search: provider.web_search,
    web_fetch: provider.web_fetch,
    ...(providerKey !== undefined ? { provider_api_key: providerKey } : {}),
    ...(webSearchKey !== undefined ? { web_search_api_key: webSearchKey } : {}),
    models: provider.models.map((model) => ({
      unavailable: model.unavailable,
      model_name: trim(model.model_name),
      wire_model_name: model.wire_model_name, display_name: model.display_name, status: model.status,
      capability_source: model.capability_source,
      supports_tools: model.supports_tools,
      web_search_enabled: model.web_search_enabled,
      ...(normalizeFlowerPositiveInteger(model.context_window) ? { context_window: normalizeFlowerPositiveInteger(model.context_window) } : {}),
      ...(normalizeFlowerPositiveInteger(model.max_output_tokens) ? { max_output_tokens: normalizeFlowerPositiveInteger(model.max_output_tokens) } : {}),
      ...(normalizeFlowerEffectiveContextPercent(model.effective_context_window_percent) ? { effective_context_window_percent: normalizeFlowerEffectiveContextPercent(model.effective_context_window_percent) } : {}),
      input_modalities: model.input_modalities == null ? undefined : normalizeFlowerInputModalities(model.input_modalities),
      ...(model.reasoning_capability ? { reasoning_capability: model.reasoning_capability } : {}),
      ...(model.default_reasoning_selection ? { default_reasoning_selection: model.default_reasoning_selection } : {}),
    })),
  };
}

export type FlowerSettingsSurfaceProps = Readonly<{
  active?: boolean;
  chatGPTAuth?: import('../contracts/flowerSurfaceContracts').FlowerChatGPTAuth;
  loadChatGPTAccounts?: import('../contracts/flowerSurfaceContracts').FlowerSurfaceAdapter['loadChatGPTAccounts'];
  onDiscoverModels?: FlowerModelCatalogDiscovery;
  snapshot: FlowerSettingsSnapshot | null;
  providerFocusRequest?: Readonly<{ providerID: string; modelName: string; sequence: number }>;
  onProviderRecoveryFinished?: () => void;
  onSaveDefaultPermission: (permissionType: FlowerPermissionType) => Promise<FlowerSettingsSnapshot>;
  onSaveComputerUseEnabled?: (enabled: boolean) => Promise<FlowerSettingsSnapshot>;
  onSaveAutoUpdateModelCatalog?: (enabled: boolean) => Promise<FlowerSettingsSnapshot>;
  onOpenComputerSettings?: () => void;
  computerCopy?: FlowerComputerCopy;
  onSaveModelProfile: (draft: FlowerSettingsDraft) => Promise<FlowerSettingsSnapshot>;
  saveError?: string;
  savedAt?: number | null;
  saving?: boolean;
  copy?: FlowerSettingsCopy;
  onBackToChat?: () => void;
  dialog?: boolean;
  headerTrailingActions?: JSX.Element;
}>;

export const FlowerSettingsSurface: Component<FlowerSettingsSurfaceProps> = (props) => {
  const copy = () => props.copy ?? DEFAULT_FLOWER_SURFACE_COPY.settings;
  const [providers, setProviders] = createSignal<readonly FlowerProviderDraft[]>([]);
  const [currentModelID, setCurrentModelID] = createSignal('');
  const [providerToggleSaving, setProviderToggleSaving] = createSignal(false);
  const [permissionType, setPermissionType] = createSignal<FlowerPermissionType>('approval_required');
  const [confirmedPermissionType, setConfirmedPermissionType] = createSignal<FlowerPermissionType>('approval_required');
  const [permissionDirty, setPermissionDirty] = createSignal(false);
  const [permissionSaving, setPermissionSaving] = createSignal(false);
  const [permissionError, setPermissionError] = createSignal('');
  const [permissionSavedAt, setPermissionSavedAt] = createSignal<number | null>(null);
  const [computerUseEnabled, setComputerUseEnabled] = createSignal(true);
  const [computerUseSaving, setComputerUseSaving] = createSignal(false);
  const [computerUseError, setComputerUseError] = createSignal('');
  const [computerUseSavedAt, setComputerUseSavedAt] = createSignal<number | null>(null);
  const [autoUpdateModelCatalog, setAutoUpdateModelCatalog] = createSignal(false);
  const [autoUpdateModelCatalogSaving, setAutoUpdateModelCatalogSaving] = createSignal(false);
  const [autoUpdateModelCatalogError, setAutoUpdateModelCatalogError] = createSignal('');
  const [autoUpdateModelCatalogSavedAt, setAutoUpdateModelCatalogSavedAt] = createSignal<number | null>(null);
  const [localError, setLocalError] = createSignal('');
  const [orphanRetrying, setOrphanRetrying] = createSignal('');
  const [dirty, setDirty] = createSignal(false);
  const [providerDialogOpen, setProviderDialogOpen] = createSignal(false);
  const [providerDialogIndex, setProviderDialogIndex] = createSignal<number | null>(null);
  const [providerDialogMode, setProviderDialogMode] = createSignal<FlowerProviderDialogMode>('create');
  const [providerDialogProvider, setProviderDialogProvider] = createSignal<FlowerProviderDraft | null>(null);
  const [providerDialogError, setProviderDialogError] = createSignal('');
  const [providerDialogSaving, setProviderDialogSaving] = createSignal(false);
  let providerDialogIdentity = 0;
  const permissionDescriptionID = createUniqueId();
  const modelCatalogDisclosureID = createUniqueId();
  const permissionButtonRefs = new Map<FlowerPermissionType, HTMLButtonElement>();

  createEffect(() => {
    const snapshot = props.snapshot;
    if (!snapshot) return;
    const rows = (snapshot.model_profile?.providers ?? []).map(provider => ({ ...cloneProviderForForm(provider), chatgpt_account: snapshot.chatgpt_accounts?.[provider.id] }));
    if (!untrack(dirty)) {
      setProviders(rows);
      setCurrentModelID(trim(snapshot.model_profile?.current_model_id));
    } else {
      setProviders(previous => previous.map(provider => {
        const catalog = rows.find(row => row.id === provider.id)?.catalog_models;
        const account = snapshot.chatgpt_accounts?.[provider.id];
        const updated = catalog ? applyFlowerModelDiscovery(provider, catalog) : provider;
        return account && account.account_id === provider.account_id ? { ...updated, chatgpt_account: account } : updated;
      }));
    }
    const savedPermission = snapshot.defaults.permission_type ?? 'approval_required';
    setConfirmedPermissionType(savedPermission);
    if (!permissionDirty() && !permissionSaving()) setPermissionType(savedPermission);
    if (!computerUseSaving()) setComputerUseEnabled(snapshot.defaults.computer_use_enabled !== false);
    if (!autoUpdateModelCatalogSaving()) setAutoUpdateModelCatalog(snapshot.defaults.auto_update_model_catalog === true);
    if (!untrack(dirty)) setLocalError('');
  });

  const normalizedProviders = createMemo(() => providers().map(normalizeProviderForSave));
  const markDirty = () => setDirty(true);
  const focusPermissionType = (kind: FlowerPermissionType) => {
    queueMicrotask(() => permissionButtonRefs.get(kind)?.focus());
  };
  const choosePermissionType = (kind: FlowerPermissionType, focus = false) => {
    setPermissionType(kind);
    setPermissionDirty(kind !== confirmedPermissionType());
    setPermissionError('');
    if (focus) focusPermissionType(kind);
  };
  const saveComputerUseEnabled = async (enabled: boolean) => {
    if (!props.onSaveComputerUseEnabled || computerUseSaving()) return;
    const previous = computerUseEnabled();
    setComputerUseEnabled(enabled);
    setComputerUseSaving(true);
    setComputerUseError('');
    try {
      await props.onSaveComputerUseEnabled(enabled);
      setComputerUseSavedAt(Date.now());
    } catch (error) {
      setComputerUseEnabled(previous);
      setComputerUseError(error instanceof Error ? error.message : String(error));
    } finally {
      setComputerUseSaving(false);
    }
  };
  const persistAutoUpdateModelCatalog = async (enabled: boolean) => {
    if (!props.onSaveAutoUpdateModelCatalog || autoUpdateModelCatalogSaving()) return;
    const previous = autoUpdateModelCatalog();
    setAutoUpdateModelCatalog(enabled);
    setAutoUpdateModelCatalogSaving(true);
    setAutoUpdateModelCatalogError('');
    try {
      await props.onSaveAutoUpdateModelCatalog(enabled);
      setAutoUpdateModelCatalogSavedAt(Date.now());
    } catch (error) {
      setAutoUpdateModelCatalog(previous);
      setAutoUpdateModelCatalogError(error instanceof Error ? error.message : String(error));
    } finally {
      setAutoUpdateModelCatalogSaving(false);
    }
  };
  const movePermissionType = (delta: number) => {
    const currentIndex = Math.max(0, PERMISSION_TYPE_ORDER.indexOf(permissionType()));
    const nextIndex = (currentIndex + delta + PERMISSION_TYPE_ORDER.length) % PERMISSION_TYPE_ORDER.length;
    choosePermissionType(PERMISSION_TYPE_ORDER[nextIndex], true);
  };
  const onPermissionTypeKeyDown = (event: KeyboardEvent) => {
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        event.preventDefault();
        movePermissionType(1);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        event.preventDefault();
        movePermissionType(-1);
        break;
      default:
        break;
    }
  };

  const updateProviders = (next: readonly FlowerProviderDraft[]) => {
    setProviders(next);
    setDirty(true);
  };

  const updateCurrentModelReasoning = (selection: FlowerReasoningSelection | undefined) => {
    const current = trim(currentModelID());
    const [providerID, ...modelParts] = current.split('/');
    const modelName = modelParts.join('/');
    if (!providerID || !modelName) return;
    updateProviders(providers().map((provider) => {
      if (trim(provider.id) !== providerID) return provider;
      return {
        ...provider,
        models: provider.models.map((model) => (
          trim(model.model_name) === modelName
            ? { ...model, default_reasoning_selection: selection }
            : model
        )),
      };
    }));
  };

  const openAddProviderDialog = () => {
    providerDialogIdentity++;
    setRecoveryModelName(''); setRecoveryProviderID('');
    setProviderDialogMode('create');
    setProviderDialogIndex(null);
    setProviderDialogProvider(newProviderDraft());
    setProviderDialogError('');
    setProviderDialogOpen(true);
  };

  const openEditProviderDialog = (index: number, recovery = false) => {
    if (!recovery) { setRecoveryModelName(''); setRecoveryProviderID(''); }
    const provider = providers()[index];
    if (!provider) return;
    providerDialogIdentity++;
    setProviderDialogMode('edit');
    setProviderDialogIndex(index);
    setProviderDialogProvider({
      ...provider,
      models: provider.models.map((model) => ({ ...model, input_modalities: model.input_modalities ? [...model.input_modalities] : undefined })),
    });
    setProviderDialogError('');
    setProviderDialogOpen(true);
  };

  let consumedProviderFocus = 0;
  const [recoveryModelName, setRecoveryModelName] = createSignal('');
  const [recoveryProviderID, setRecoveryProviderID] = createSignal('');
  createEffect(() => {
    const request = props.providerFocusRequest;
    if (!request || request.sequence <= consumedProviderFocus || !props.snapshot) return;
    const index = providers().findIndex(provider => provider.id === request.providerID);
    consumedProviderFocus = request.sequence;
    if (index < 0) return;
    untrack(() => {
      setRecoveryModelName(request.modelName);
      setRecoveryProviderID(request.providerID);
      openEditProviderDialog(index, true);
    });
  });

  createEffect(() => {
    // Hosted navigation hides presentation while retaining the recovery draft.
    if (props.active !== undefined || !recoveryProviderID() || props.providerFocusRequest) return;
    providerDialogIdentity++;
    setProviderDialogOpen(false);
    setRecoveryProviderID(''); setRecoveryModelName('');
  });

  const settingsError = () => {
    const request = props.providerFocusRequest;
    if (request && props.snapshot && !providers().some(provider => provider.id === request.providerID)) return copy().dialog.providerRemoved;
    return localError() || props.saveError;
  };

  const buildSettingsDraft = (
    sourceProviders: readonly FlowerProviderDraft[] = providers(),
    sourceCurrentModelID = currentModelID(),
  ): FlowerSettingsDraftBuildResult => {
    const cleanProviders = sourceProviders.map(normalizeProviderForSave);
    const providerIDs = new Set<string>();
    const availableModelIDs = new Set<string>();
    for (const provider of cleanProviders) {
      if (!provider.id) {
        return { ok: false, error: copy().validation.providerIDRequired };
      }
      if (provider.id.includes('/')) {
        return { ok: false, error: copy().validation.providerIDNoSlash };
      }
      if (providerIDs.has(provider.id)) {
        return { ok: false, error: copy().validation.duplicateProviderID(provider.id) };
      }
      providerIDs.add(provider.id);
      const missingCredential = missingFlowerProviderCredential(provider,
        providerSecretConfigured(props.snapshot, provider.id), providerWebSearchSecretConfigured(props.snapshot, provider.id),
        props.snapshot?.model_profile?.providers.find(saved => saved.id === provider.id));
      if (missingCredential) {
        return { ok: false, error: missingCredential === 'provider' ? provider.auth_method === 'chatgpt' ? copy().dialog.chatGPT.planPermission : copy().needsKey : copy().needsBraveKey };
      }
      if (flowerProviderTypeRequiresBaseURL(provider.type) && !trim(provider.base_url)) {
        return { ok: false, error: copy().validation.providerRequiresBaseURL(providerDisplayName(provider, copy().providerTypeLabels)) };
      }
      if (trim(provider.base_url)) {
        let parsedURL: URL;
        try {
          parsedURL = new URL(trim(provider.base_url));
        } catch {
          return { ok: false, error: copy().validation.providerInvalidBaseURL(providerDisplayName(provider, copy().providerTypeLabels)) };
        }
        if (parsedURL.protocol !== 'http:' && parsedURL.protocol !== 'https:') {
          return { ok: false, error: copy().validation.providerBaseURLProtocol(providerDisplayName(provider, copy().providerTypeLabels)) };
        }
      }
      const modelNames = new Set<string>();
      for (const model of provider.models) {
        const modelName = trim(model.model_name);
        if (!modelName) {
          return { ok: false, error: copy().validation.providerUnnamedModel(providerDisplayName(provider, copy().providerTypeLabels)) };
        }
        if (modelName.includes('/')) {
          return { ok: false, error: copy().validation.modelNameNoSlash };
        }
        if (modelNames.has(modelName)) {
          return { ok: false, error: copy().validation.duplicateModel(providerDisplayName(provider, copy().providerTypeLabels), modelName) };
        }
        if (!model.unavailable && (provider.type === 'openai_compatible' || provider.type === 'openrouter' || provider.type === 'xai' || provider.type === 'groq' || provider.type === 'ollama') && !model.context_window) {
          return { ok: false, error: copy().validation.modelNeedsContextWindow(model.model_name) };
        }
        modelNames.add(modelName);
        availableModelIDs.add(flowerModelID(provider.id, modelName));
      }
    }
    const current = trim(sourceCurrentModelID);
    if (current && !availableModelIDs.has(current) && !cleanProviders.some((provider) => provider.model_selection && current.startsWith(`${provider.id}/`))) {
      return { ok: false, error: copy().validation.currentModelUnavailable(current) };
    }
    return {
      ok: true,
      current_model_id: current,
      providers: cleanProviders,
      draft: {
        model_profile: {
          schema_version: 1,
          current_model_id: current,
          providers: cleanProviders,
        },
      },
    };
  };

  const saveBuiltDraft = async (result: FlowerSettingsDraftBuildResult): Promise<FlowerSettingsSnapshot | null> => {
    if (!result.ok) {
      setLocalError(result.error);
      return null;
    }
    setLocalError('');
    const saved = await props.onSaveModelProfile(result.draft);
    setDirty(false);
    return saved;
  };

  const confirmProviderDialog = async (draft: FlowerProviderDraft) => {
    if (props.saving || providerDialogSaving()) return;
    setProviderDialogError('');
    const normalized = normalizeProviderForSave(draft);
    const index = providerDialogIndex();
    const next = index == null
      ? [...providers(), normalized]
      : providers().map((provider, itemIndex) => (itemIndex === index ? normalized : provider));
    const current = trim(currentModelID());
    const nextCurrent = current || (index == null && normalized.models.length > 0 ? flowerModelID(normalized.id, normalized.models[0].model_name) : '');
    const result = buildSettingsDraft(next, nextCurrent);
    if (!result.ok) {
      setProviderDialogError(result.error);
      return;
    }
    const dialogIdentity = providerDialogIdentity;
    setProviderDialogSaving(true);
    try {
      const saved = await saveBuiltDraft(result);
      if (!saved || dialogIdentity !== providerDialogIdentity) return;
      const savedProviders = (saved.model_profile?.providers ?? []).map(provider => ({ ...cloneProviderForForm(provider), chatgpt_account: saved.chatgpt_accounts?.[provider.id] }));
      setProviders(savedProviders);
      setCurrentModelID(trim(saved.model_profile?.current_model_id));
      setProviderDialogOpen(false);
      setProviderDialogProvider(null);
      setProviderDialogIndex(null);
      if (recoveryProviderID() === draft.id) { setRecoveryProviderID(''); props.onProviderRecoveryFinished?.(); }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (dialogIdentity === providerDialogIdentity) setProviderDialogError(message);
    } finally {
      setProviderDialogSaving(false);
    }
  };

  const [pendingRemoval, setPendingRemoval] = createSignal<number | null>(null);
  const removeProvider = (index: number, confirmed = false) => {
    const provider = providers()[index];
    if (!confirmed && provider?.auth_method === 'chatgpt' && !providers().some((other, i) => i !== index && other.auth_method === 'chatgpt' && other.account_id === provider.account_id)) { setPendingRemoval(index); return; }
    const next = providers().filter((_, itemIndex) => itemIndex !== index);
    if (currentModelID().startsWith(`${provider?.id}/`)) setCurrentModelID('');
    updateProviders(next);
  };

  const toggleProvider = async (index: number, enabled: boolean) => {
    if (props.saving || providerToggleSaving()) return;
    const previous = providers();
    const previousDirty = dirty();
    const next = previous.map((provider, i) => i === index ? { ...provider, enabled } : provider);
    const result = buildSettingsDraft(next);
    if (!result.ok) { setLocalError(result.error); return; }
    setProviderToggleSaving(true);
    setProviders(next);
    try {
      const saved = await saveBuiltDraft(result);
      if (saved) setProviders((saved.model_profile?.providers ?? []).map(provider => ({ ...cloneProviderForForm(provider), chatgpt_account: saved.chatgpt_accounts?.[provider.id] })));
    } catch (error) {
      setProviders(previous);
      setDirty(previousDirty);
      setLocalError(error instanceof Error ? error.message : String(error));
    } finally {
      setProviderToggleSaving(false);
    }
  };

  const autosaveFingerprint = createMemo(() => JSON.stringify({
    current_model_id: currentModelID(),
    providers: normalizedProviders(),
  }));
  let autosaveTimer: number | undefined;
  const clearAutosaveTimer = () => {
    if (autosaveTimer == null) return;
    window.clearTimeout(autosaveTimer);
    autosaveTimer = undefined;
  };
  createEffect(() => {
    autosaveFingerprint();
    if (!dirty() || props.saving || providerToggleSaving() || providerDialogOpen()) {
      clearAutosaveTimer();
      return;
    }
    clearAutosaveTimer();
    autosaveTimer = window.setTimeout(() => {
      autosaveTimer = undefined;
      void saveBuiltDraft(buildSettingsDraft(normalizedProviders())).catch((error: unknown) => {
        setLocalError(error instanceof Error ? error.message : String(error));
      });
    }, AUTO_SAVE_DELAY_MS);
  });

  let permissionAutosaveTimer: number | undefined;
  const clearPermissionAutosaveTimer = () => {
    if (permissionAutosaveTimer == null) return;
    window.clearTimeout(permissionAutosaveTimer);
    permissionAutosaveTimer = undefined;
  };
  const savePendingPermission = async () => {
    if (permissionSaving()) return;
    const target = permissionType();
    if (target === confirmedPermissionType()) {
      setPermissionDirty(false);
      return;
    }
    setPermissionSaving(true);
    setPermissionError('');
    try {
      const saved = await props.onSaveDefaultPermission(target);
      const confirmed = saved.defaults.permission_type;
      setConfirmedPermissionType(confirmed);
      setPermissionSavedAt(Date.now());
      if (permissionType() === target) {
        setPermissionType(confirmed);
        setPermissionDirty(false);
      } else {
        setPermissionDirty(permissionType() !== confirmed);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setPermissionError(message);
      if (permissionType() === target) {
        setPermissionType(confirmedPermissionType());
        setPermissionDirty(false);
      }
    } finally {
      setPermissionSaving(false);
      if (permissionType() !== confirmedPermissionType()) {
        permissionAutosaveTimer = window.setTimeout(() => {
          permissionAutosaveTimer = undefined;
          void savePendingPermission();
        }, 0);
      }
    }
  };
  createEffect(() => {
    permissionType();
    clearPermissionAutosaveTimer();
    if (!permissionDirty() || permissionSaving()) return;
    permissionAutosaveTimer = window.setTimeout(() => {
      permissionAutosaveTimer = undefined;
      void savePendingPermission();
    }, AUTO_SAVE_DELAY_MS);
  });
  onCleanup(() => {
    clearAutosaveTimer();
    clearPermissionAutosaveTimer();
  });

  // IMPORTANT: Embedded settings put feedback beside Models, never in an
  // empty page header. Pending and error feedback retain their existing owner.
  const SaveFeedback = () => (
    <div class="flower-settings-title-actions">
      <div class="flower-settings-title-feedback" aria-live="polite">
        <FlowerAutoSaveIndicator
          dirty={dirty() || permissionDirty()}
          copy={copy().autoSave}
          saving={props.saving || providerToggleSaving() || permissionSaving()}
          error={settingsError() || permissionError()}
          savedAt={Math.max(props.savedAt ?? 0, permissionSavedAt() ?? 0) || null}
        />
      </div>
      {props.headerTrailingActions}
    </div>
  );

  return (
    <>
      <div class="flower-panel flower-scroll flower-settings-surface" data-settings-embedded={props.dialog || undefined}>
        <div class="flower-settings-frame">
          <Show when={!props.dialog}><header class="flower-settings-title-row">
              <div class="flex min-w-0 items-start gap-2.5">
                <Show when={props.onBackToChat}>
                  <button
                    type="button"
                    class="flower-header-icon-button flower-settings-back-button mt-0.5"
                    aria-label={copy().backToChat}
                    title={copy().backToChat}
                    onClick={() => props.onBackToChat?.()}
                  >
                    <ChevronLeft class="h-4 w-4" />
                  </button>
                </Show>
                <div class="min-w-0">
                  <div class="flex min-w-0 items-center gap-2">
                    <FlowerIcon class="h-5 w-5" />
                    <h2 class="flower-settings-title">{copy().title}</h2>
                  </div>
                  <p class="mt-1 text-xs text-muted-foreground">
                    {copy().description}
                  </p>
                </div>
              </div>
            <SaveFeedback />
          </header></Show>

          <FlowerModelSettings actions={props.dialog ? <SaveFeedback /> : undefined} copy={copy()} providers={providers()} currentModelID={currentModelID()}
            disabled={props.saving || providerToggleSaving()}
            providerReady={provider => provider.auth_method === 'chatgpt'
              ? props.snapshot?.chatgpt_accounts?.[provider.id]?.state === 'ready'
              : (flowerProviderAPIKeyOptional(provider.type) || providerSecretConfigured(props.snapshot, provider.id)) && (!provider.web_search?.enabled || provider.web_search.source !== 'brave' || providerWebSearchSecretConfigured(props.snapshot, provider.id))}
            onChooseModel={id => { setCurrentModelID(id); markDirty(); }} onChangeReasoning={updateCurrentModelReasoning}
            onAddProvider={openAddProviderDialog} onEditProvider={index => openEditProviderDialog(index)} onRemoveProvider={index => removeProvider(index)}
            onToggleProvider={toggleProvider} />
          <Show when={settingsError()}>
            <p role="alert" class="flower-settings-model-notice text-destructive">{settingsError()}</p>
          </Show>

          <For each={props.snapshot?.account_sign_outs?.filter(result => !result.local_cleanup_complete || !result.revocation_confirmed)}>{result => (
            <div role="status" class="flower-settings-model-notice flex flex-wrap items-center gap-2">
              <p>{result.local_cleanup_complete ? copy().dialog.chatGPT.revocationUnconfirmed : copy().dialog.chatGPT.cleanupFailed}</p>
              <Show when={!result.local_cleanup_complete}>
                <Button size="sm" variant="outline" disabled={orphanRetrying() === result.account_id} onClick={async () => {
                  if (!props.chatGPTAuth || orphanRetrying()) return;
                  setOrphanRetrying(result.account_id);
                  try { await props.chatGPTAuth('sign-out', { scope_id: crypto.randomUUID(), account_id: result.account_id }); }
                  catch { /* Canonical account status remains available for another attempt. */ }
                  finally { setOrphanRetrying(''); }
                }}>{copy().dialog.chatGPT.retry}</Button>
              </Show>
              <Show when={result.local_cleanup_complete && !result.revocation_confirmed}><a class="cursor-pointer text-primary hover:underline" href="https://chatgpt.com/#settings" target="_blank" rel="noopener noreferrer">{copy().dialog.chatGPT.disconnectApps}</a></Show>
            </div>
          )}</For>
          <section class="flower-settings-section flower-settings-policy-section" aria-label={copy().defaultPermissionTitle}>
            <FlowerSubSectionHeader
              title={copy().defaultPermissionTitle}
              description={copy().defaultPermissionDescription}
              actions={<FlowerAutoSaveIndicator dirty={permissionDirty()} copy={copy().autoSave} saving={permissionSaving()} error={permissionError()} savedAt={permissionSavedAt()} />}
            />
            <div class="flower-settings-section-content">
              <div class="flower-settings-permission-grid" role="radiogroup" aria-label={copy().defaultPermissionTitle} aria-orientation="vertical">
                <For each={PERMISSION_TYPE_ORDER}>
                  {kind => {
                    const item = () => copy().permissionTypes[kind];
                    const active = () => permissionType() === kind;
                    return (
                      <div class="flower-settings-policy-option">
                        <button
                          ref={el => { permissionButtonRefs.set(kind, el); }}
                          type="button"
                          class={cn('flower-settings-policy-card', active() && 'flower-settings-policy-card-active')}
                          role="radio"
                          aria-checked={active()}
                          aria-describedby={`${permissionDescriptionID}-${kind}`}
                          tabIndex={active() ? 0 : -1}
                          onKeyDown={onPermissionTypeKeyDown}
                          onClick={() => choosePermissionType(kind)}
                        >
                          <span class="flower-settings-policy-radio" aria-hidden="true"><Show when={active()}><Check class="h-3 w-3" /></Show></span>
                          <span class="flower-settings-policy-card-label">{item().label}</span>
                        </button>
                        <p id={`${permissionDescriptionID}-${kind}`} class="flower-settings-policy-card-desc">{item().description}</p>
                      </div>
                    );
                  }}
                </For>
              </div>
              <Show when={permissionError()}><p role="alert" class="mt-3 text-xs text-destructive">{permissionError()}</p></Show>
            </div>
          </section>

          <Show when={props.onSaveComputerUseEnabled || (computerUseEnabled() && props.onOpenComputerSettings)}>
            <section class="flower-settings-section flower-settings-computer-use-section" aria-label={copy().computerUseTitle}>
              <FlowerSubSectionHeader
                title={copy().computerUseTitle}
                actions={<FlowerAutoSaveIndicator dirty={computerUseSaving()} copy={copy().autoSave} saving={computerUseSaving()} error={computerUseError()} savedAt={computerUseSavedAt()} />}
              />
              <div class="flower-settings-section-content flower-settings-computer-group">
                <Show when={props.onSaveComputerUseEnabled}>
                  <button type="button" class="flower-settings-toggle-card" role="switch" aria-checked={computerUseEnabled()}
                    disabled={computerUseSaving()} onClick={() => void saveComputerUseEnabled(!computerUseEnabled())}>
                    <span class="flower-settings-toggle-label">{copy().computerUseLabel}</span>
                    <span class={cn('flower-settings-toggle-track', computerUseEnabled() && 'flower-settings-toggle-track-on')} aria-hidden="true">
                      <span class="flower-settings-toggle-thumb" />
                    </span>
                  </button>
                  <Show when={computerUseError()}><p role="alert" class="mt-3 text-xs text-destructive">{computerUseError()}</p></Show>
                </Show>
                <Show when={computerUseEnabled() && props.onOpenComputerSettings}>
                  <button type="button" class="flower-settings-computer-action" onClick={() => props.onOpenComputerSettings?.()}><span>{(props.computerCopy ?? computerUseEnUS).title}</span><ChevronDown class="h-4 w-4 -rotate-90" aria-hidden="true" /></button>
                </Show>
              </div>
            </section>
          </Show>

          <Show when={props.onSaveAutoUpdateModelCatalog}>
            <section class="flower-settings-section flower-settings-model-catalog-update-section" aria-label={copy().modelCatalogAutoUpdateTitle}>
              <FlowerSubSectionHeader
                title={copy().modelCatalogAutoUpdateTitle}
                description={copy().modelCatalogAutoUpdateDescription}
                actions={<FlowerAutoSaveIndicator dirty={autoUpdateModelCatalogSaving()} copy={copy().autoSave} saving={autoUpdateModelCatalogSaving()} error={autoUpdateModelCatalogError()} savedAt={autoUpdateModelCatalogSavedAt()} />}
              />
              <div class="flower-settings-section-content flower-settings-computer-group">
                <button type="button" class="flower-settings-toggle-card" role="switch" aria-checked={autoUpdateModelCatalog()}
                  aria-describedby={modelCatalogDisclosureID}
                  disabled={autoUpdateModelCatalogSaving()} onClick={() => void persistAutoUpdateModelCatalog(!autoUpdateModelCatalog())}>
                  <span class="flower-settings-toggle-label min-w-0 flex-1 truncate" title={copy().modelCatalogAutoUpdateLabel}>{copy().modelCatalogAutoUpdateLabel}</span>
                  <span class={cn('flower-settings-toggle-track', autoUpdateModelCatalog() && 'flower-settings-toggle-track-on')} aria-hidden="true"><span class="flower-settings-toggle-thumb" /></span>
                </button>
                <p id={modelCatalogDisclosureID} class="flower-body-copy text-muted-foreground">{copy().modelCatalogAutoUpdateDisclosure}</p>
                <Show when={autoUpdateModelCatalogError()}><p role="alert" class="mt-2 text-xs text-destructive">{autoUpdateModelCatalogError()}</p></Show>
              </div>
            </section>
          </Show>

        </div>
      </div>

      <ConfirmDialog open={props.active !== false && pendingRemoval() !== null} onOpenChange={open => { if (!open) setPendingRemoval(null); }}
        title={copy().removeProvider} confirmText={copy().removeProvider} cancelText={copy().dialog.chatGPT.cancelSignOut}
        variant="destructive" onConfirm={() => { const index = pendingRemoval(); setPendingRemoval(null); if (index !== null) removeProvider(index,true); }}>
        <p>{copy().dialog.chatGPT.removeAccountOnSaveImpact(pendingRemoval() !== null ? props.snapshot?.chatgpt_accounts?.[providers()[pendingRemoval()!]?.id ?? '']?.active_task_count ?? 0 : 0)}</p>
      </ConfirmDialog>

      <FlowerProviderDialog
        providerDefaults={props.snapshot?.model_directory?.provider_defaults}
        searchPolicies={props.snapshot?.model_directory?.search_policies}
        initialModelName={recoveryModelName()}
        onDiscoverModels={props.onDiscoverModels}
        chatGPTAuth={props.chatGPTAuth}
        loadChatGPTAccounts={props.loadChatGPTAccounts}
        chatGPTAccounts={props.snapshot?.saved_chatgpt_accounts}
        chatGPTAvailable={props.snapshot?.auth_capabilities?.openai_chatgpt.available === true}
        chatGPTBindingID={props.snapshot?.auth_capabilities?.openai_chatgpt.binding_id}
        chatGPTAccount={props.snapshot?.chatgpt_accounts?.[providerDialogProvider()?.id ?? '']}
        open={providerDialogOpen()} visible={props.active !== false}
        mode={providerDialogMode()}
        provider={providerDialogProvider()}
        copy={copy().dialog}
        keyConfigured={providerSecretConfigured(props.snapshot, providerDialogProvider()?.id ?? '')}
        webSearchKeyConfigured={providerWebSearchSecretConfigured(props.snapshot, providerDialogProvider()?.id ?? '')}
        error={providerDialogError()}
        saving={props.saving || providerDialogSaving()}
        onOpenChange={open => {
          if (!open) providerDialogIdentity++;
          setProviderDialogOpen(open);
          if (!open && recoveryProviderID()) {
            setRecoveryProviderID(''); setRecoveryModelName('');
            props.onProviderRecoveryFinished?.();
          }
        }}
        catalogModels={props.snapshot?.model_profile?.providers.find(provider => provider.id === providerDialogProvider()?.id)?.catalog_models}
        onConfirm={(draft) => void confirmProviderDialog(draft)}
      />
    </>
  );
};

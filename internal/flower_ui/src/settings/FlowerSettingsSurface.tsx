import type { FlowerSettingsPage } from '../../../settings_ui/src/settingsSession';
import { flowerPermissionTypes, seenPermissionNotice } from '../sandboxPermissions';
import { flowerProviderAPIKeyOptional, missingFlowerProviderCredential } from '../providerCredentials';
import { secureRandomUUID } from '@floegence/floe-webapp-core';
import { FlowerIcon } from '../icons/FlowerIcon';
import type { FlowerModelCatalogDiscovery } from '../contracts/flowerSurfaceContracts';
import { Button, ConfirmDialog } from '@floegence/floe-webapp-core/ui';
import type { Component, JSX } from 'solid-js';
import { For, Show, createEffect, createMemo, createSignal, createUniqueId, onCleanup, untrack } from 'solid-js';
import { cn } from '@floegence/floe-webapp-core';
import { Check, ChevronLeft } from '@floegence/floe-webapp-core/icons';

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
import { useSettingsSearchTarget } from '../../../settings_ui/src/settingsSearch';
import { FlowerNetworkSettings } from './FlowerNetworkSettings';
import { FlowerModelSettings, FlowerProviderSettings } from './FlowerModelSettings';
import { FlowerModelFiles } from './FlowerModelFiles';
import { FlowerProviderDialog, type FlowerProviderDialogMode } from './FlowerProviderDialog';
import { FlowerPredictionSetting } from './FlowerPredictionSetting';
import { FlowerAutoSaveIndicator, FlowerSubSectionHeader } from './FlowerSettingsPrimitives';
import type { FlowerProviderTypeLabels } from './providerTypeLabels';

type FlowerSettingsDraftBuildResult =
  | Readonly<{ ok: true; draft: FlowerSettingsDraft; current_model_id: string; providers: readonly FlowerProviderDraft[] }>
  | Readonly<{ ok: false; error: string }>;

const AUTO_SAVE_DELAY_MS = 700;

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

function providersFromSnapshot(snapshot: FlowerSettingsSnapshot) {
  return (snapshot.model_profile?.providers ?? []).map(provider => ({
    ...cloneProviderForForm(provider),
    chatgpt_account: snapshot.chatgpt_accounts?.[provider.id],
  }));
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
    require_api_key: provider.require_api_key, strict_tool_schema: provider.strict_tool_schema,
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
  page: FlowerSettingsPage;
  sandboxNetwork?: import('../contracts/flowerSurfaceContracts').FlowerNetworkAccess;
  adminNotice?: boolean;
  permissionOptions?: readonly FlowerPermissionType[];
  modelFile?: import('../contracts/flowerSurfaceContracts').FlowerSurfaceAdapter['modelFile'];
  active?: boolean;
  chatGPTAuth?: import('../contracts/flowerSurfaceContracts').FlowerChatGPTAuth;
  loadChatGPTAccounts?: import('../contracts/flowerSurfaceContracts').FlowerSurfaceAdapter['loadChatGPTAccounts'];
  onDiscoverModels?: FlowerModelCatalogDiscovery;
  snapshot: FlowerSettingsSnapshot | null;
  providerFocusRequest?: Readonly<{ providerID: string; modelName: string; sequence: number }>;
  onProviderRecoveryFinished?: () => void;
  onSaveDefaultPermission: (permissionType: FlowerPermissionType) => Promise<FlowerSettingsSnapshot>;
  onSaveComposerPredictions?: (enabled: boolean) => Promise<void>;
  onSaveAutoUpdateModelCatalog?: (enabled: boolean) => Promise<FlowerSettingsSnapshot>;
  onSaveModelProfile: (draft: FlowerSettingsDraft) => Promise<FlowerSettingsSnapshot>;
  readOnly?: boolean;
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
  const permissionOptions = () => props.permissionOptions ?? flowerPermissionTypes;
  const [permissionType, setPermissionType] = createSignal<FlowerPermissionType>('approval_required');
  const [confirmedPermissionType, setConfirmedPermissionType] = createSignal<FlowerPermissionType>('approval_required');
  const [permissionDirty, setPermissionDirty] = createSignal(false);
  const [permissionSaving, setPermissionSaving] = createSignal(false);
  const [permissionError, setPermissionError] = createSignal('');
  const [permissionSavedAt, setPermissionSavedAt] = createSignal<number | null>(null);
  const [autoUpdateModelCatalog, setAutoUpdateModelCatalog] = createSignal(false);
  const [autoUpdateModelCatalogSaving, setAutoUpdateModelCatalogSaving] = createSignal(false);
  const [autoUpdateModelCatalogError, setAutoUpdateModelCatalogError] = createSignal('');
  const [autoUpdateModelCatalogSavedAt, setAutoUpdateModelCatalogSavedAt] = createSignal<number | null>(null);
  const [localError, setLocalError] = createSignal('');
  const [orphanRetrying, setOrphanRetrying] = createSignal('');
  const [dirty, setDirty] = createSignal(false);
  const [modelSaving, setModelSaving] = createSignal(false);
  const [modelSavedAt, setModelSavedAt] = createSignal<number | null>(null);
  const [paused, setPaused] = createSignal(false);
  const modelBusy = () => props.saving || modelSaving() || providerToggleSaving();
  const networkActive = () => props.active !== false && props.page === 'permissions';
  const networkVisited = createMemo<boolean>(visited => visited || networkActive(), false);
  const modelsActive = () => props.active !== false && props.page === 'models';
  const modelsVisited = createMemo<boolean>(visited => visited || modelsActive(), false);
  const providersActive = () => props.active !== false && props.page === 'providers';
  const providersVisited = createMemo<boolean>(visited => visited || providersActive(), false);
  const profileBusy = () => props.readOnly || modelBusy() || paused();
  const modelDisabled = () => !modelsActive() || profileBusy() || providerDialogOpen();
  const providerDisabled = () => !providersActive() || profileBusy();
  const [providerDialogOpen, setProviderDialogOpen] = createSignal(false);
  const [providerDialogMode, setProviderDialogMode] = createSignal<FlowerProviderDialogMode>('create');
  const [providerDialogProvider, setProviderDialogProvider] = createSignal<FlowerProviderDraft | null>(null);
  const [providerDialogError, setProviderDialogError] = createSignal('');
  const [providerDialogSaving, setProviderDialogSaving] = createSignal(false);
  const modelFilesDisabled = () => providerDisabled() || dirty() || providerDialogOpen();
  const providerBusy = () => props.saving || providerDialogSaving();
  let providerDialogIdentity = 0;
  const permissionDescriptionID = createUniqueId();
  const [permissionGroup, setPermissionGroup] = createSignal<HTMLDivElement>();
  useSettingsSearchTarget('flower_permissions', 'permissions', () => {
    const group = permissionGroup();
    return group?.querySelector<HTMLButtonElement>('[aria-checked=true]:enabled') ?? group;
  });
  const modelCatalogDisclosureID = createUniqueId();
  const permissionButtonRefs = new Map<FlowerPermissionType, HTMLButtonElement>();

  const applyModelProfile = (snapshot: FlowerSettingsSnapshot) => {
    setProviders(providersFromSnapshot(snapshot));
    setCurrentModelID(trim(snapshot.model_profile?.current_model_id));
  };

  createEffect(() => {
    const snapshot = props.snapshot;
    if (!snapshot) return;
    if (!untrack(dirty)) {
      applyModelProfile(snapshot);
    } else {
      const rows = snapshot.model_profile?.providers ?? [];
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
    if (!autoUpdateModelCatalogSaving()) setAutoUpdateModelCatalog(snapshot.defaults.auto_update_model_catalog === true);
    if (!untrack(dirty)) setLocalError('');
  });

  const normalizedProviders = createMemo(() => providers().map(normalizeProviderForSave));
  const markDirty = () => setDirty(true);
  const focusPermissionType = (kind: FlowerPermissionType) => {
    queueMicrotask(() => permissionButtonRefs.get(kind)?.focus());
  };
  const [confirmAuto, setConfirmAuto] = createSignal(false);
  const choosePermissionType = (kind: FlowerPermissionType, focus = false) => {
    if (kind === 'auto_approval' && kind !== permissionType() && !seenPermissionNotice(kind)) {
      setConfirmAuto(true);
      return;
    }
    setPermissionType(kind);
    setPermissionDirty(kind !== confirmedPermissionType());
    setPermissionError('');
    if (focus) focusPermissionType(kind);
  };
  const persistAutoUpdateModelCatalog = async (enabled: boolean) => {
    if (!props.onSaveAutoUpdateModelCatalog || props.readOnly || props.saving || autoUpdateModelCatalogSaving()) return;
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
    const currentIndex = Math.max(0, permissionOptions().indexOf(permissionType()));
    const nextIndex = (currentIndex + delta + permissionOptions().length) % permissionOptions().length;
    choosePermissionType(permissionOptions()[nextIndex], true);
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
    if (!request || request.sequence <= consumedProviderFocus || !props.snapshot || props.readOnly || !providersActive() || paused()) return;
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
    return localError();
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
    setModelSaving(true);
    try {
      const saved = await props.onSaveModelProfile(result.draft);
      setDirty(false);
      setModelSavedAt(Date.now());
      return saved;
    } finally {
      setModelSaving(false);
    }
  };

  const confirmProviderDialog = async (draft: FlowerProviderDraft) => {
    if (providerDisabled() || providerDialogSaving()) return;
    setProviderDialogError('');
    const normalized = normalizeProviderForSave(draft);
    const index = providerDialogMode() === 'create' ? null : providers().findIndex(provider => provider.id === draft.id);
    if (index === -1) {
      setProviderDialogError(copy().dialog.providerRemoved);
      return;
    }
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
      applyModelProfile(saved);
      setProviderDialogOpen(false);
      setProviderDialogProvider(null);
      if (recoveryProviderID() === draft.id) { setRecoveryProviderID(''); props.onProviderRecoveryFinished?.(); }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (dialogIdentity === providerDialogIdentity) setProviderDialogError(message);
    } finally {
      setProviderDialogSaving(false);
    }
  };

  const [removalID, setRemovalID] = createSignal<string>();
  const pendingRemoval = createMemo(() => providers().find(provider => provider.id === removalID()));
  const clearsDefault = () => !!pendingRemoval() && currentModelID().startsWith(`${removalID()}/`);
  const removedDefaultLabel = () => {
    const name = currentModelID().slice((removalID()?.length ?? 0) + 1);
    const model = pendingRemoval()?.models.find(item => item.model_name === name);
    return model?.display_name || model?.wire_model_name || name;
  };
  const removesAccount = () => pendingRemoval()?.auth_method === 'chatgpt' && !providers().some(other =>
    other.id !== removalID() && other.auth_method === 'chatgpt' && other.account_id === pendingRemoval()?.account_id);
  createEffect(() => {
    if (!providersActive() || props.readOnly || !pendingRemoval()) setRemovalID(undefined);
  });
  const confirmRemoval = () => {
    const provider = pendingRemoval();
    if (providerDisabled() || !provider) return;
    if (clearsDefault()) setCurrentModelID('');
    updateProviders(providers().filter(other => other.id !== provider.id));
    setRemovalID(undefined);
  };

  const toggleProvider = async (index: number, enabled: boolean) => {
    if (providerDisabled()) return;
    const previous = providers();
    const previousDirty = dirty();
    const next = previous.map((provider, i) => i === index ? { ...provider, enabled } : provider);
    const result = buildSettingsDraft(next);
    if (!result.ok) { setLocalError(result.error); return; }
    setProviderToggleSaving(true);
    setProviders(next);
    try {
      const saved = await saveBuiltDraft(result);
      if (saved) applyModelProfile(saved);
    } catch (error) {
      setProviders(previous);
      setDirty(previousDirty);
      setPaused(previousDirty);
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
  const persistModelChanges = async () => {
    if (!dirty() || props.readOnly || modelBusy() || providerDialogOpen()) return;
    // A failed or uncertain write stays paused through host refreshes and
    // unrelated saves. Only the explicit retry action can submit it again.
    setPaused(true);
    try {
      const saved = await saveBuiltDraft(buildSettingsDraft(normalizedProviders()));
      if (saved) {
        applyModelProfile(saved);
        setPaused(false);
      }
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error));
    }
  };
  const revertChanges = () => {
    if (modelBusy() || !props.snapshot) return;
    applyModelProfile(props.snapshot);
    setDirty(false);
    setPaused(false);
    setLocalError('');
  };
  createEffect(() => {
    autosaveFingerprint();
    clearAutosaveTimer();
    if (!dirty() || paused() || props.readOnly || modelBusy() || providerDialogOpen() || removalID()) return;
    autosaveTimer = window.setTimeout(() => {
      autosaveTimer = undefined;
      void persistModelChanges();
    }, AUTO_SAVE_DELAY_MS);
  });

  let permissionAutosaveTimer: number | undefined;
  const clearPermissionAutosaveTimer = () => {
    if (permissionAutosaveTimer == null) return;
    window.clearTimeout(permissionAutosaveTimer);
    permissionAutosaveTimer = undefined;
  };
  const savePendingPermission = async () => {
    if (permissionSaving() || props.readOnly) return;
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
    if (!permissionDirty() || permissionSaving() || props.readOnly || props.saving) return;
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
          dirty={dirty()}
          copy={copy().autoSave}
          saving={modelSaving()}
          error={settingsError()}
          savedAt={modelSavedAt()}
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

          <Show when={props.page === 'permissions'}>
            <section class="flower-settings-section flower-settings-policy-section" aria-label={copy().defaultPermissionTitle}>
              <FlowerSubSectionHeader
                title={copy().defaultPermissionTitle}
                description={props.adminNotice ? [copy().defaultPermissionDescription, copy().read.adminOnly].join(' ') : copy().defaultPermissionDescription}
                actions={<FlowerAutoSaveIndicator dirty={permissionDirty()} copy={copy().autoSave} saving={permissionSaving()} error={permissionError()} savedAt={permissionSavedAt()} />}
              />
              <div class="flower-settings-section-content">
                <div ref={setPermissionGroup} class="flower-settings-permission-grid" role="radiogroup" aria-label={copy().defaultPermissionTitle} aria-orientation="vertical">
                  <For each={permissionOptions()}>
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
                            disabled={props.readOnly || props.active === false}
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
          </Show>
          <Show when={networkVisited() && !props.readOnly && props.sandboxNetwork} keyed>{access => (
            <FlowerNetworkSettings access={access} copy={copy()} active={networkActive()} />
          )}</Show>
          <Show when={modelsVisited()}>
            <div class="flower-settings-model-sections" hidden={!modelsActive()} inert={!modelsActive()}>
              <FlowerModelSettings adminNotice={props.adminNotice} actions={props.dialog && modelsActive() ? <SaveFeedback /> : undefined}
                copy={copy()} providers={providers()} currentModelID={currentModelID()} disabled={modelDisabled()}
                onChooseModel={id => { setCurrentModelID(id); markDirty(); }} onChangeReasoning={updateCurrentModelReasoning} />
              <Show when={props.onSaveComposerPredictions && props.snapshot?.conversation_preferences}>
                <FlowerPredictionSetting copy={copy()} enabled={props.snapshot?.conversation_preferences?.composer_predictions === true}
                  disabled={!modelsActive()} save={enabled => props.onSaveComposerPredictions!(enabled)} />
              </Show>
            </div>
          </Show>
          <Show when={providersVisited()}>
            <div class="flower-settings-model-sections" hidden={!providersActive()} inert={!providersActive()}>
              <FlowerProviderSettings adminNotice={props.adminNotice} actions={props.dialog && providersActive() ? <SaveFeedback /> : undefined}
                copy={copy()} providers={providers()} currentModelID={currentModelID()} disabled={providerDisabled()}
                providerReady={provider => provider.auth_method === 'chatgpt'
                  ? props.snapshot?.chatgpt_accounts?.[provider.id]?.state === 'ready'
                  : ((!provider.require_api_key && flowerProviderAPIKeyOptional(provider.type)) || providerSecretConfigured(props.snapshot, provider.id)) && (!provider.web_search?.enabled || provider.web_search.source !== 'brave' || providerWebSearchSecretConfigured(props.snapshot, provider.id))}
                onAddProvider={openAddProviderDialog} onEditProvider={index => openEditProviderDialog(index)} onRemoveProvider={index => setRemovalID(providers()[index]?.id)}
                onToggleProvider={toggleProvider} />
              <For each={props.snapshot?.account_sign_outs?.filter(result => !result.local_cleanup_complete || !result.revocation_confirmed)}>{result => (
                <div role="status" class="flower-settings-model-notice flex flex-wrap items-center gap-2">
                  <p>{result.local_cleanup_complete ? copy().dialog.chatGPT.revocationUnconfirmed : copy().dialog.chatGPT.cleanupFailed}</p>
                  <Show when={!result.local_cleanup_complete}>
                    <Button size="sm" variant="outline" disabled={props.readOnly || orphanRetrying() === result.account_id} onClick={async () => {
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
              <Show when={props.onSaveAutoUpdateModelCatalog}>
                <section class="flower-settings-section flower-settings-model-catalog-update-section" aria-label={copy().modelCatalogAutoUpdateTitle}>
                  <FlowerSubSectionHeader
                    title={copy().modelCatalogAutoUpdateTitle}
                    description={copy().modelCatalogAutoUpdateDescription}
                    actions={<FlowerAutoSaveIndicator dirty={autoUpdateModelCatalogSaving()} copy={copy().autoSave} saving={autoUpdateModelCatalogSaving()} error={autoUpdateModelCatalogError()} savedAt={autoUpdateModelCatalogSavedAt()} />}
                  />
                  <div class="flower-settings-section-content flower-settings-toggle-group">
                    <button type="button" class="flower-settings-toggle-card" role="switch" aria-checked={autoUpdateModelCatalog()}
                      aria-describedby={modelCatalogDisclosureID}
                      disabled={!providersActive() || props.readOnly || props.saving || autoUpdateModelCatalogSaving()} onClick={() => void persistAutoUpdateModelCatalog(!autoUpdateModelCatalog())}>
                      <span class="flower-settings-toggle-label min-w-0 flex-1" title={copy().modelCatalogAutoUpdateLabel}>{copy().modelCatalogAutoUpdateLabel}</span>
                      <span class={cn('flower-settings-toggle-track', autoUpdateModelCatalog() && 'flower-settings-toggle-track-on')} aria-hidden="true"><span class="flower-settings-toggle-thumb" /></span>
                    </button>
                    <p id={modelCatalogDisclosureID} class="flower-body-copy text-muted-foreground">{copy().modelCatalogAutoUpdateDisclosure}</p>
                    <Show when={autoUpdateModelCatalogError()}><p role="alert" class="mt-2 text-xs text-destructive">{autoUpdateModelCatalogError()}</p></Show>
                  </div>
                </section>
              </Show>

              <Show when={props.modelFile}>{operation => <FlowerModelFiles copy={copy()} providers={providers()} command={operation()} disabled={modelFilesDisabled()} />}</Show>
            </div>
          </Show>
          <Show when={(modelsActive() || providersActive()) && settingsError()}>
            <div class="flower-settings-model-error">
              <p role="alert" class="min-w-0 flex-1 break-words text-destructive">{settingsError()}</p>
              <Show when={paused() && dirty()}>
                <Button size="sm" variant="ghost" disabled={modelBusy()} onClick={revertChanges}>{copy().read.revert}</Button>
                <Button size="sm" variant="outline" disabled={modelBusy() || props.readOnly} onClick={() => void persistModelChanges()}>{copy().dialog.chatGPT.retry}</Button>
              </Show>
            </div>
          </Show>
        </div>
      </div>

      <ConfirmDialog
        open={confirmAuto() && props.page === 'permissions' && !props.readOnly && props.active !== false}
        onOpenChange={setConfirmAuto}
        title={copy().permissionTypes.auto_approval.label}
        bodyDescription={copy().permissionTypes.auto_approval.description}
        confirmText={copy().sandboxSwitch}
        cancelText={copy().files.cancel}
        onConfirm={() => {
          setConfirmAuto(false);
          seenPermissionNotice('auto_approval', true);
          choosePermissionType('auto_approval', true);
        }}
      />
      <ConfirmDialog open={!!pendingRemoval() && !props.readOnly && providersActive()} onOpenChange={open => { if (!open) setRemovalID(undefined); }}
        title={copy().removeProvider} confirmText={copy().removeProvider} cancelText={copy().files.cancel}
        variant="destructive" onConfirm={confirmRemoval}>
        <Show when={pendingRemoval()}>{provider => <div class="space-y-2 break-words">
          <p><strong>{providerDisplayName(provider(), copy().providerTypeLabels)}</strong> · {copy().models} ({provider().models.length})</p>
          <Show when={clearsDefault()}><p>{copy().read.clearDefault} <strong>{removedDefaultLabel()}</strong></p></Show>
          <Show when={removesAccount()}><p>{copy().dialog.chatGPT.removeAccountOnSaveImpact(props.snapshot?.chatgpt_accounts?.[provider().id]?.active_task_count ?? 0)}</p></Show>
        </div>}</Show>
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
        open={providerDialogOpen()} visible={providersActive() && !props.readOnly} disabled={props.readOnly}
        mode={providerDialogMode()}
        provider={providerDialogProvider()}
        copy={copy().dialog}
        keyConfigured={providerSecretConfigured(props.snapshot, providerDialogProvider()?.id ?? '')}
        webSearchKeyConfigured={providerWebSearchSecretConfigured(props.snapshot, providerDialogProvider()?.id ?? '')}
        error={providerDialogError()}
        saving={providerBusy()}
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

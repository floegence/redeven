import type { FlowerSettingsPage } from '../../../settings_ui/src/settingsSession';
import { Show, createMemo, createResource, createSignal, createEffect, on, onCleanup, type Accessor, type JSX } from 'solid-js';
import { withFlowerModelDirectory } from '../modelDirectory';
import { FlowerPredictionSetting } from './FlowerPredictionSetting';
import { FlowerSettingsSurface } from './FlowerSettingsSurface';
import { FlowerGlobalRules } from './FlowerGlobalRules';
import { FlowerSettingsNotice } from './FlowerSettingsPrimitives';
import type { FlowerConversationPreferences, FlowerSurfaceAdapter, FlowerSettingsSnapshot } from '../contracts/flowerSurfaceContracts';
import type { FlowerSurfaceCopy } from '../copy';

/** One provider/default editor, shared by every product carrier. */
export function FlowerSettingsPanel(props: {
  active?: boolean;
  page: FlowerSettingsPage;
  adapter: FlowerSurfaceAdapter; copy: FlowerSurfaceCopy; canEdit: boolean;
  onChanged?: () => void;
  revision?: string | number;
  personalDefaults?: (snapshot: Accessor<FlowerSettingsSnapshot>, accept: (saved: FlowerConversationPreferences) => void, reload: () => void) => JSX.Element;
  providerFocusRequest?: { providerID: string; modelName: string; sequence: number };
}) {
  const lifetime = new AbortController();
  onCleanup(() => lifetime.abort());
  const [snapshot, { mutate, refetch }] = createResource(() => props.adapter.loadSettings(true, lifetime.signal));
  const snapshotData = createMemo<FlowerSettingsSnapshot | undefined>(previous => {
    const next = snapshot.error ? undefined : snapshot();
    if (!next) return previous;
    const preferences = previous?.conversation_preferences;
    return preferences && preferences.revision > (next.conversation_preferences?.revision ?? -1) ? { ...next, conversation_preferences: preferences } : next;
  });
  const acceptPreferences = (saved: FlowerConversationPreferences) => mutate(previous => previous && (previous.conversation_preferences?.revision ?? -1) <= saved.revision ? { ...previous, conversation_preferences: saved } : previous);
  const [saving, setSaving] = createSignal(false);
  const readOnly = () => !props.canEdit || props.adapter.canMutate === false || !!snapshot.error;
  const assertCurrent = () => {
    lifetime.signal.throwIfAborted();
    if (readOnly()) throw new DOMException('Settings authority is unavailable.', 'NotAllowedError');
  };
  createEffect(on(() => props.revision, () => { if (!lifetime.signal.aborted) void refetch(); }, { defer: true }));
  const unsubscribe = props.adapter.subscribeModelDirectory?.(directory => { if (!lifetime.signal.aborted) mutate(previous => previous ? withFlowerModelDirectory(previous, directory) : previous); });
  onCleanup(() => unsubscribe?.());
  const accountAction: NonNullable<FlowerSurfaceAdapter['chatGPTAuth']> = async (action, input) => {
    assertCurrent();
    const result = await props.adapter.chatGPTAuth!(action, input);
    assertCurrent();
    if (action !== 'status' && action !== 'start') { await refetch(); assertCurrent(); props.onChanged?.(); }
    return result;
  };
  const save = async (operation: () => Promise<FlowerSettingsSnapshot>) => {
    // IMPORTANT: Retained forms are not authority. Check the current host grant
    // on every mutation, and discard late results from a retired host lifetime.
    assertCurrent();
    setSaving(true);
    try {
      const result = await operation();
      assertCurrent();
      mutate(result); props.onChanged?.();
      return result;
    } finally { if (!lifetime.signal.aborted) setSaving(false); }
  };
  const modelsActive = () => props.active !== false && props.page === 'models';
  const personalEditable = () => modelsActive() && props.adapter.canMutate !== false;
  const predictionsDisabled = () => !personalEditable() || !!snapshot.error;
  const modelsVisited = createMemo<boolean>(visited => visited || modelsActive(), false);
  let root!: HTMLDivElement;
  // The profile editor retains drafts across destinations. Its host also
  // retains the scroll container, so start each selected page at its heading.
  createEffect(on(() => props.active !== false && props.page, page => {
    if (!page) return;
    const viewport = root.closest<HTMLElement>('.overflow-auto');
    if (viewport) viewport.scrollTop = 0;
  }));
  return <div ref={root} class="flower-settings-stack">
    <Show when={snapshot.error}><FlowerSettingsNotice message={snapshotData() ? props.copy.settings.read.stale : props.copy.settings.read.failed} retryLabel={props.copy.settings.read.retry} busy={snapshot.loading} onRetry={() => void refetch()} /></Show>
    <Show when={!snapshotData() && !snapshot.error}><p role="status">{props.copy.chat.loadingSettings}</p></Show>
    <Show when={modelsVisited()}>
      <div class="flower-settings-stack" hidden={!modelsActive()} inert={!modelsActive()}>
        <Show when={snapshotData()}>{data => props.personalDefaults?.(data, acceptPreferences, () => void refetch())}</Show>
        <Show when={props.adapter.predictComposer && props.adapter.saveConversationPreferences && snapshotData()?.conversation_preferences}>
          <FlowerPredictionSetting copy={props.copy.settings} enabled={snapshotData()?.conversation_preferences?.composer_predictions === true}
            disabled={predictionsDisabled()}
            save={async enabled => {
              lifetime.signal.throwIfAborted();
              const adapter = props.adapter;
              if (!adapter.saveConversationPreferences || adapter.canMutate === false) return;
              const saved = await adapter.saveConversationPreferences({ composer_predictions: enabled });
              if (!lifetime.signal.aborted && props.adapter === adapter) acceptPreferences(saved);
            }} />
        </Show>
        <Show when={props.adapter.globalRules} keyed>{store => <FlowerGlobalRules store={store} copy={props.copy.settings} editable={personalEditable()} />}</Show>
      </div>
    </Show>
    <Show when={snapshotData()}>
      <section class="flower-settings-environment" aria-label={props.page === 'permissions' ? props.copy.settings.read.permissions : props.page === 'providers' ? props.copy.settings.providersTitle : props.copy.settings.read.environmentTitle}>
        <FlowerSettingsSurface page={props.page} adminNotice={readOnly() && !snapshot.error} active={props.active} snapshot={snapshotData() ?? null} copy={props.copy.settings} dialog
          providerFocusRequest={props.providerFocusRequest}
          sandboxNetwork={props.adapter.sandboxNetwork}
          modelFile={props.adapter.modelFile ? async command => { assertCurrent(); const result = await props.adapter.modelFile!(command); assertCurrent(); if (command.action === 'apply') await refetch(); return result; } : undefined}
          onDiscoverModels={props.adapter.discoverProviderModels ? async input => { assertCurrent(); const result = await props.adapter.discoverProviderModels!(input); assertCurrent(); return result; } : undefined}
          chatGPTAuth={props.adapter.chatGPTAuth ? accountAction : undefined} loadChatGPTAccounts={props.adapter.loadChatGPTAccounts ? async () => { assertCurrent(); const result = await props.adapter.loadChatGPTAccounts!(); assertCurrent(); return result; } : undefined}
          onSaveDefaultPermission={value => save(() => props.adapter.saveDefaultPermission(value))}
          onSaveAutoUpdateModelCatalog={props.adapter.saveAutoUpdateModelCatalog ? value => save(() => props.adapter.saveAutoUpdateModelCatalog!(value)) : undefined}
          onSaveModelProfile={draft => save(() => props.adapter.saveModelProfile(draft))}
          saving={saving()} readOnly={readOnly()} />
      </section>
    </Show>
  </div>;
}

import { SettingsSelect as Select } from './SettingsSelect';
import { createEffect, createMemo, createSignal, onCleanup, Show } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import type { FlowerModelDirectoryModel, FlowerSettingsSnapshot, FlowerSurfaceAdapter, FlowerConversationPreferences, FlowerConversationPreferencePatch } from '../../../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { FlowerAutoSaveIndicator, FlowerSettingsNotice } from '../../../../../../flower_ui/src/settings/FlowerSettingsPrimitives';
import type { FlowerSurfaceCopy } from '../../../../../../flower_ui/src/copy';
import { flowerProviderDisplayName } from '../../../../../../flower_ui/src/settings/providerCatalog';
import { reasoningCapabilityHasPresentation } from '../../../../../../flower_ui/src/reasoning';
import { FlowerReasoningControl } from '../../../../../../flower_ui/src/ReasoningControl';
import { FlowerWorkingDirPickerDialog } from '../../../../../../flower_ui/src/filePicker/FlowerWorkingDirPickerDialog';
import { mapFilesystemPickerContext, mapFilesystemPickerEntries, formatFilesystemPickerError } from '../../../../../../flower_ui/src/filePicker/filesystemPicker';
import { useI18n } from '../../i18n';

import { SettingsSection, SettingsList, SettingRow } from './SettingsPrimitives';

/** Personal defaults use the same authenticated CAS owner as the composer. */
export function ConversationDefaultsSettings(props: {
  adapter: FlowerSurfaceAdapter; copy: FlowerSurfaceCopy; canEdit: boolean;
  active: boolean; snapshot: FlowerSettingsSnapshot; scope: string; generation: number; onSaved: (saved: FlowerConversationPreferences) => void; reload: () => void;
}) {
  const i18n = useI18n();
  const lifetime = new AbortController(); onCleanup(() => lifetime.abort());
  const data = () => props.snapshot;
  const [pending, setPending] = createSignal(false), [error, setError] = createSignal(''), [directoryOpen, setDirectoryOpen] = createSignal(false);
  const [savedAt, setSavedAt] = createSignal<number>();
  const labels = () => props.copy.settings.read;
  const preferences = () => data().conversation_preferences;
  const editable = () => props.canEdit && props.adapter.canMutate !== false && !lifetime.signal.aborted && !!props.adapter.saveConversationPreferences;
  const environmentModel = () => data().model_directory?.current_model_id || data().model_profile?.current_model_id || '';
  const modelID = () => preferences()?.model_id || environmentModel();
  const models = createMemo(() => data()?.model_directory?.models ?? []);
  const model = () => models().find(value => value.id === modelID());
  const modelLabel = (id: string, item?: FlowerModelDirectoryModel) => {
    const provider = data().model_profile?.providers.find(choice => id.startsWith(`${choice.id}/`));
    const config = provider?.models?.find(choice => `${provider.id}/${choice.model_name}` === id);
    const brand = provider ? flowerProviderDisplayName(provider, props.copy.settings.providerTypeLabels[provider.type]) : item?.provider_name;
    const name = config?.display_name || config?.wire_model_name || config?.model_name || item?.model_name;
    return name && brand ? `${brand} / ${name}` : item?.label || id;
  };
  const options = createMemo(() => {
    const values = models().map(value => ({ value: value.id, label: modelLabel(value.id, value), disabled: value.state !== 'ready' }));
    if (preferences()?.model_id) values.unshift({ value: '', label: labels().restoreDefault, disabled: false });
    if (modelID() && !values.some(value => value.value === modelID())) values.push({ value: modelID(), label: modelLabel(modelID()), disabled: true });
    return values;
  });
  createEffect(() => { if (!props.active || !editable()) setDirectoryOpen(false); });
  async function save(patch: FlowerConversationPreferencePatch) {
    if (!props.active || !editable() || pending()) return;
    const adapter = props.adapter, scope = props.scope, generation = props.generation;
    const current = () => editable() && props.adapter === adapter && props.scope === scope && props.generation === generation;
    setPending(true); setError('');
    try {
      // IMPORTANT: Patch only the explicit choice. Never persist effective runtime
      // defaults, replay a failed write, or modify an existing conversation here.
      const saved = await adapter.saveConversationPreferences!(patch);
      if (!current()) return;
      props.onSaved(saved);
      setSavedAt(Date.now());
    } catch { if (current()) setError(props.copy.settings.read.preferencesNotSaved); }
    finally { if (!lifetime.signal.aborted) setPending(false); }
  }
  const chooseModel = (id: string) => {
    if (id === '' ? preferences()?.model_id : models().some(value => value.id === id && value.state === 'ready')) {
      void save({ model_id: id });
    }
  };
  return <section class="flower-conversation-defaults" data-testid="conversation-defaults-settings">
    <SettingsSection title={i18n.t('settings.conversationDefaults.title')} description={i18n.t('settings.conversationDefaults.description')}
      actions={<FlowerAutoSaveIndicator dirty={false} copy={props.copy.settings.autoSave} saving={pending()} savedAt={savedAt()} error={error()} />}>
      <Show when={error()}><FlowerSettingsNotice message={error()} retryLabel={labels().retry} onRetry={() => { setError(''); props.reload(); }} /></Show>
      <fieldset disabled={!editable() || pending()} class="min-w-0 space-y-3"><SettingsList>
        <SettingRow title={props.copy.chat.modelLabel} description={preferences()?.model_id ? labels().personal : labels().inherited}
          control={<Select section="ai" active={props.active && editable() && !pending()} ariaLabel={props.copy.chat.modelLabel}
            value={modelID()} options={options()} placeholder={props.copy.settings.selectModelPlaceholder} onChange={chooseModel} />} />
        <Show when={model()}>{selected => <Show when={reasoningCapabilityHasPresentation(selected().reasoning_capability)}>
          <SettingRow title={props.copy.chat.reasoningLabel} control={<FlowerReasoningControl variant="segment" copy={props.copy.settings.reasoningControl}
            capability={selected().reasoning_capability} label={props.copy.chat.reasoningLabel}
            selection={preferences()?.reasoning_by_model[selected().id] ?? { level: 'default' }} readOnly={!editable() || !props.active || pending()}
            onChange={selection => void save({ reasoning: { model_id: selected().id, selection: selection ?? { level: 'default' } } })} />} />
        </Show>}</Show>
        <SettingRow title={props.copy.chat.projectDirectoryLabel} description={preferences()?.working_dir || i18n.t('settings.conversationDefaults.environmentDirectory')}
          control={<div class="flex min-w-0 flex-wrap items-center justify-end gap-2">
            <Show when={preferences()?.working_dir}>
              <Button size="sm" variant="ghost" disabled={!editable() || pending()} onClick={() => void save({ working_dir: '' })}>{labels().restoreDefault}</Button>
            </Show>
            <Button size="sm" variant="outline" disabled={!editable() || pending() || !props.adapter.getWorkingDirectoryPathContext || !props.adapter.listWorkingDirectoryEntries}
              onClick={() => setDirectoryOpen(true)}>{props.copy.chat.workingDirPickerTitle}</Button>
          </div>} />
      </SettingsList></fieldset>
    </SettingsSection><FlowerWorkingDirPickerDialog open={directoryOpen()} onOpenChange={setDirectoryOpen} scopeKey={props.scope}
      initialPath={data()?.conversation_preferences?.working_dir} directoryFavorites={props.adapter.directoryFavorites?.(() => props.copy.filesystemPicker.favoritesLoadFailed)}
      loadPathContext={async () => mapFilesystemPickerContext(await props.adapter.getWorkingDirectoryPathContext!(), () => props.copy.filesystemPicker)}
      loadDirectory={async (path, options) => mapFilesystemPickerEntries(await props.adapter.listWorkingDirectoryEntries!({ path, showHidden: options.showHidden }))}
      copy={props.copy.filesystemPicker} formatError={failure => formatFilesystemPickerError(failure, props.copy.filesystemPicker)}
      title={props.copy.chat.workingDirPickerTitle} confirmText={props.copy.chat.workingDirPickerConfirm}
      onSelect={path => { if (!path || !editable() || pending()) return; setDirectoryOpen(false); void save({ working_dir: path }); }} />
  </section>;
}

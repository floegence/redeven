import { batch, createEffect, createMemo, createResource, createSignal, on, onCleanup, Show, type JSX } from 'solid-js';
import { Button, CircularProgress, FeedbackIndicator, Select, type FeedbackIndicatorEntry } from '@floegence/floe-webapp-core/ui';
import { useI18n } from '../../i18n';
import { useEnvContext } from '../EnvContext';
import { fetchLocalApiJSON } from '../../services/localApi';
import { createEnvResourceCollection } from '../../services/envResourceCache';

import { SettingsList, SettingRow } from './SettingsPrimitives';
import { useSettingsPresentation } from '../../../../../../settings_ui/src/SettingsPanelHost';

type Picture = { mode: 'auto' | 'clarity' | 'smooth' | 'data'; max_dimension: number; frame_rate: number };
const endpoint = '/_redeven_proxy/api/host-applications/picture';
export function ApplicationPictureSettings(props: { allowed: boolean; macOS: boolean; active?: boolean; onErrorChange?: (message: string) => void }) {
  const i18n = useI18n(), env = useEnvContext();
  const resources = createEnvResourceCollection(env);
  let disposed = false; onCleanup(() => { disposed = true; });
  const categoryPresented = useSettingsPresentation('applications');
  const presented = () => categoryPresented() && props.active !== false;
  const authority = createMemo(() => ({ generation: resources.access().generation, ready: resources.ready(), allowed: props.allowed }));
  const [saved, { refetch, mutate }] = createResource(() => resources.ready() ? resources.access().generation + 1 : false, async () => {
    const generation = resources.access().generation;
    const value = await fetchLocalApiJSON<Picture>(endpoint, { method: 'GET' });
    if (disposed || generation !== resources.access().generation || !resources.ready()) throw new DOMException('Settings authority changed', 'AbortError');
    return { generation, value };
  });
  const canonical = () => !saved.error && resources.ready() && saved()?.generation === resources.access().generation ? saved()?.value : undefined;
  const [choices, setChoices] = createSignal<Partial<Picture>>({});
  const draft = createMemo<Picture>(() => ({ mode: 'auto', max_dimension: 0, frame_rate: 0, ...canonical(), ...choices() }));
  const [busy, setBusy] = createSignal(false), [error, setError] = createSignal('');
  const hasChoices = () => Object.keys(choices()).length > 0;
  const editable = () => !disposed && presented() && props.allowed && resources.ready() && !!canonical();
  const [openField, setOpenField] = createSignal<keyof Picture>();
  // IMPORTANT: Retained categories do not own visible portals. Resolve this
  // under the component owner; Select may read controlled props on events.
  const presentedField = createMemo(() => editable() ? openField() : undefined);
  createEffect(() => { if (!editable()) setOpenField(undefined); });
  const open = (field: keyof Picture, value: boolean) => setOpenField(value && editable() ? field : undefined);
  let queued = false;
  // IMPORTANT: Reads, permission recovery and navigation never submit retained
  // choices. Every write comes from a current explicit choice or Retry; losing
  // authority cancels admission without trusting any late acknowledgement.
  createEffect(on(authority, () => {
    queued = false;
    if (hasChoices()) setError(i18n.t('settings.autoSave.unsavedChanges'));
  }, { defer: true }));
  createEffect(on(presented, visible => {
    if (!visible && queued) { queued = false; if (hasChoices()) setError(i18n.t('settings.autoSave.unsavedChanges')); }
  }, { defer: true }));
  const [feedbackField, setFeedbackField] = createSignal<keyof Picture>('mode');
  let latestChoice: keyof Picture = 'mode';
  const save = async () => {
    if (!editable() || busy() || !queued || !hasChoices()) return;
    const admitted = authority(), submitted = { ...draft() };
    const current = () => !disposed && authority() === admitted;
    setFeedbackField(latestChoice);
    queued = false; setBusy(true); setError('');
    try {
      // IMPORTANT: The owner API assigns a complete record. Serialize explicit
      // choices, preserve untouched platform fields, and never auto-retry an
      // uncertain failure. Retry is safe only as a new explicit assignment.
      const value = await fetchLocalApiJSON<Picture>(endpoint, { method: 'PUT', body: JSON.stringify(submitted) });
      if (current()) batch(() => {
        mutate({ generation: admitted.generation, value });
        setChoices(previous => Object.fromEntries(Object.entries(previous).filter(([key, selected]) => selected !== submitted[key as keyof Picture])) as Partial<Picture>);
        queued = queued && hasChoices();
        if (!hasChoices()) setError('');
      });
    } catch {
      if (current()) { queued = false; setError(i18n.t('hostAccess.pictureSaveFailed')); }
    } finally {
      if (!disposed) { setBusy(false); if (queued && !error()) void save(); }
    }
  };
  const change = <K extends keyof Picture>(field: K, value: Picture[K]) => {
    if (!editable() || draft()[field] === value) return;
    latestChoice = field;
    setChoices(previous => ({ ...previous, [field]: value }));
    if (error()) return;
    queued = true; void save();
  };
  const retry = () => { if (!editable() || busy()) return; setError(''); queued = true; void save(); };
  const refresh = () => { if (disposed || !presented() || !resources.ready() || saved.loading || busy()) return; void refetch(); };
  const failure = () => error() || (saved.error ? i18n.t('hostApplications.errors.failed') : '');
  createEffect(() => props.onErrorChange?.(failure()));
  // IMPORTANT: Feedback belongs to this presentation, not the retained draft.
  // Resolve action JSX under this owner, and retire its popup while hidden.
  const feedback = createMemo<readonly FeedbackIndicatorEntry[]>(() => {
    const message = failure();
    if (!presented() || !message) return [];
    return [{ id: 'picture', severity: 'error', summary: message, actions: saved.error
      ? <Button size="sm" variant="ghost" disabled={!resources.ready() || saved.loading || busy()} onClick={refresh}>{i18n.t('common.actions.refresh')}</Button>
      : <Button size="sm" variant="ghost" disabled={!editable() || busy()} onClick={retry}>{i18n.t('common.actions.retry')}</Button> }];
  });
  function PictureRow(row: { field: keyof Picture; title: string; children: JSX.Element }) {
    let control: HTMLDivElement | undefined;
    const ownsFeedback = createMemo(() => row.field === (saved.error ? 'mode' : feedbackField()));
    const entries = createMemo(() => ownsFeedback() ? feedback() : []);
    createEffect(() => {
      if (editable() && control && document.activeElement === control) control.querySelector<HTMLElement>('button[role="combobox"]')?.focus();
    });
    return <SettingRow class="application-picture-row" title={row.title} control={<div ref={control} tabIndex={-1} class="application-picture-control">
      <div class="application-picture-feedback">
        <FeedbackIndicator entries={entries()} label={row.title} closeLabel={i18n.t('common.actions.close')}
          restoreFocus={() => control?.querySelector<HTMLElement>('button[role="combobox"]:not(:disabled)') ?? control} />
        <Show when={ownsFeedback() && presented() && busy() && !error()}><span role="status" class="application-picture-progress"><CircularProgress size={16} indeterminate aria-hidden="true" /><span class="sr-only">{i18n.t('settings.autoSave.saving')}</span></span></Show>
      </div>
      {row.children}
    </div>} />;
  }
  return <section data-testid="application-picture-settings">
    {/* IMPORTANT: Disable each setting, not the feedback recovery action. A failed
        initial read must still expose Refresh; every action rechecks admission. */}
    <fieldset class="min-w-0"><SettingsList class="application-picture-fields">
      <PictureRow field="mode" title={i18n.t('hostApplications.macPicture')}>
        <Select ariaLabel={i18n.t('hostApplications.macPicture')} disabled={!editable()} open={presentedField() === 'mode'} onOpenChange={value => open('mode', value)} value={draft().mode} options={[
        { value: 'auto', label: i18n.t('hostApplications.macPictureAuto') }, { value: 'clarity', label: i18n.t('hostApplications.macPictureClarity') },
        { value: 'smooth', label: i18n.t('hostApplications.macPictureSmooth') }, { value: 'data', label: i18n.t('hostApplications.macPictureData') },
      ]} onChange={mode => change('mode', mode as Picture['mode'])} />
      </PictureRow>
      <Show when={props.macOS}>
        <PictureRow field="max_dimension" title={i18n.t('hostApplications.macPictureResolution')}>
          <Select ariaLabel={i18n.t('hostApplications.macPictureResolution')} disabled={!editable()} open={presentedField() === 'max_dimension'} onOpenChange={value => open('max_dimension', value)} value={String(draft().max_dimension)} options={[0, 1600, 1920, 2560, 3840, 4096].map(value => ({ value: String(value), label: value ? `${value} px` : i18n.t('hostApplications.macPictureAuto') }))} onChange={value => change('max_dimension', Number(value))} />
        </PictureRow>
        <PictureRow field="frame_rate" title={i18n.t('hostApplications.macPictureFrameRate')}>
          <Select ariaLabel={i18n.t('hostApplications.macPictureFrameRate')} disabled={!editable()} open={presentedField() === 'frame_rate'} onOpenChange={value => open('frame_rate', value)} value={String(draft().frame_rate)} options={[0, 15, 24, 30, 60].map(value => ({ value: String(value), label: value ? `${value} FPS` : i18n.t('hostApplications.macPictureAuto') }))} onChange={value => change('frame_rate', Number(value))} />
        </PictureRow>
      </Show>
    </SettingsList>
    </fieldset>
  </section>;
}

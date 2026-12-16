import { Show, createSignal, createUniqueId, onMount, onCleanup } from 'solid-js';
import { Button, SettingsDisclosure } from '@floegence/floe-webapp-core/ui';
import type { FlowerSurfaceAdapter } from '../contracts/flowerSurfaceContracts';
import type { FlowerSettingsCopy } from '../copy';

export function FlowerGlobalRules(props: { store: NonNullable<FlowerSurfaceAdapter['globalRules']>; editable: boolean; copy: FlowerSettingsCopy }) {
  const lifetime = new AbortController();
  onCleanup(() => lifetime.abort());
  const id = createUniqueId();
  const [base, setBase] = createSignal<{text: string; revision: string}>();
  const [draft, setDraft] = createSignal('');
  const [open, setOpen] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const [compare, setCompare] = createSignal(false);
  const [saved, setSaved] = createSignal(false);
  const dirty = () => base() !== undefined && draft() !== base()?.text;
  const bytes = () => new TextEncoder().encode(draft()).length;
  const canSave = () => props.editable && !busy() && dirty() && bytes() <= 16384;
  const load = async () => {
    if (busy()) return;
    const preserve = dirty();
    setBusy(true);
    try {
      const result = await props.store.load(lifetime.signal);
      if (lifetime.signal.aborted) return;
      setCompare(preserve && result.revision !== base()?.revision);
      setBase(result); if (!preserve) setDraft(result.text); setError('');
    } catch (cause) { if (!lifetime.signal.aborted) setError(String(cause)); }
    finally { if (!lifetime.signal.aborted) setBusy(false); }
  };
  const save = async () => {
    const original = base();
    if (!original || !canSave()) return;
    setBusy(true);
    try {
      const result = await props.store.save({ text: draft(), revision: original.revision }, lifetime.signal);
      if (lifetime.signal.aborted) return;
      setBase(result); setDraft(result.text); setCompare(false); setSaved(true); setError('');
    } catch (cause) { if (!lifetime.signal.aborted) setError(String(cause)); }
    finally { if (!lifetime.signal.aborted) setBusy(false); }
  };
  onMount(() => void load());
  const summary = () => {
    if (!open() && dirty()) return props.copy.autoSave.unsaved;
    if (!open() && error()) return props.copy.globalRules.unreadable;
    return props.copy.globalRules.description;
  };
  return <SettingsDisclosure class="flower-settings-rules" title={props.copy.globalRules.title}
    description={summary()} open={open()} onOpenChange={setOpen}>
    <div class="flower-settings-section-content space-y-2">
      <label id={id} for={`${id}-text`} class="break-words text-xs text-muted-foreground">AGENTS.md<Show when={props.store.environment}>{name => <> · {name()}</>}</Show></label>
      <textarea id={`${id}-text`} class="block w-full resize-y rounded-md border bg-background p-3 font-mono text-sm" rows={6} spellcheck={false}
        aria-label={`${props.copy.globalRules.title} (AGENTS.md)`} aria-invalid={bytes() > 16384} readOnly={!props.editable || busy() || !base()} value={draft()}
        onInput={event => {setDraft(event.currentTarget.value); setSaved(false);}}
        onKeyDown={event => {if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); void save(); }}} />
      <Show when={compare()}><details open><summary>{props.copy.globalRules.current}</summary><pre class="whitespace-pre-wrap break-words">{base()?.text}</pre></details></Show>
      <Show when={error()}><p role="alert" class="text-sm text-destructive">{error()}</p><Button variant="ghost" disabled={busy()} onClick={() => void load()}>{props.copy.globalRules.reload}</Button></Show>
      <div class="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={!canSave()} onClick={() => void save()}>{props.copy.globalRules.save}</Button>
        <Button size="sm" variant="ghost" disabled={!dirty() || busy()} onClick={() => {setDraft(base()?.text ?? ''); setCompare(false); setSaved(false);}}>{props.copy.globalRules.discard}</Button>
        <span class="text-xs text-muted-foreground" role="status">{dirty() ? props.copy.autoSave.unsaved : saved() ? props.copy.autoSave.saved : ''}</span>
        <span class="ml-auto text-xs text-muted-foreground" classList={{'text-destructive': bytes() > 16384}}>{bytes()} / 16384 B</span>
      </div>
    </div>
  </SettingsDisclosure>;
}

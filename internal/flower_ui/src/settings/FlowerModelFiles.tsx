import { For, Show, createSignal, onCleanup } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import { Download, Upload } from '@floegence/floe-webapp-core/icons';
import type { FlowerModelFileCommand, FlowerModelPreview, FlowerSurfaceAdapter } from '../contracts/flowerSurfaceContracts';
import type { FlowerSettingsCopy } from '../copy';

export function FlowerModelFiles(props: { copy: FlowerSettingsCopy; command: NonNullable<FlowerSurfaceAdapter['modelFile']>; disabled?: boolean; providers?: readonly { id: string; name?: string }[] }) {
  const copy = () => props.copy.files;
  const [mode, setMode] = createSignal<'add' | 'replace' | 'restore'>('add');
  const [source, setSource] = createSignal<File>();
  const [exportProvider, setExportProvider] = createSignal('');
  const [preview, setPreview] = createSignal<{ input: FlowerModelFileCommand; result: FlowerModelPreview }>();
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  const [saved, setSaved] = createSignal(false);
  let picker!: HTMLInputElement;
  let disposed = false;
  onCleanup(() => { disposed = true; });
  const run = async (operation: () => Promise<void>) => {
    if (busy() || props.disabled) return;
    setBusy(true); setError(''); setSaved(false);
    try { await operation(); } catch (reason) { if (!disposed) { setPreview(undefined); setError(reason instanceof Error ? reason.message : copy().invalid); } }
    finally { if (!disposed) setBusy(false); }
  };
  const review = () => run(async () => {
    setPreview(undefined);
    const file = source();
    let text: string | undefined;
    if (mode() !== 'restore') {
      if (!file) return;
      if (file.size > 1024 * 1024) throw new Error(copy().invalid);
      text = await file.text();
      try { JSON.parse(text); } catch { throw new Error(copy().invalid); }
    }
    if (disposed || props.disabled) return;
    const input = { action: 'diff', mode: mode(), file_text: text } as const;
    const result = await props.command(input);
    if (!disposed && 'revision' in result) setPreview({ input, result });
  });
  const download = () => run(async () => {
    const file = await props.command({ action: 'export', provider: exportProvider() || undefined });
    if (disposed || !('version' in file)) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2) + '\n'], { type: 'application/json' }));
    const link = document.createElement('a'); link.download = 'flower-model-profile.json'; link.href = url; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  return <section class="flower-settings-section" aria-label={copy().title}>
    <h3 class="flower-settings-subsection-title">{copy().title}</h3>
    <fieldset disabled={busy() || props.disabled} class="flex min-w-0 flex-wrap items-center gap-2">
      <select class="max-w-full rounded border bg-background p-1 text-sm" aria-label={copy().title} value={mode()} onChange={event => { setMode(event.currentTarget.value as ReturnType<typeof mode>); void review(); }}>
        <option value="add">{copy().add}</option><option value="replace">{copy().replace}</option><option value="restore">{copy().restore}</option>
      </select>
      <input hidden type="file" accept="application/json,.json" ref={picker} onChange={event => { setSource(event.currentTarget.files?.[0]); event.currentTarget.value = ''; void review(); }} />
      <Show when={mode() !== 'restore'}><Button size="sm" icon={Upload} variant="outline" onClick={() => picker.click()}>{copy().load}</Button></Show>
      <Show when={props.providers?.length}><select class="max-w-full rounded border bg-background p-1 text-sm" aria-label={props.copy.providersTitle} value={exportProvider()} onChange={event => setExportProvider(event.currentTarget.value)}>
        <option value="">{copy().all}</option><For each={props.providers}>{provider => <option value={provider.id}>{provider.name || provider.id}</option>}</For>
      </select></Show>
      <Button size="sm" icon={Download} variant="ghost" onClick={download}>{copy().download}</Button>
      <Show when={preview()}>{item => <div class="w-full min-w-0 space-y-2 break-words text-sm">
        <dl><dt>{props.copy.currentModel}</dt><dd>{item().result.default || '—'}</dd>
          <dt>{props.copy.models}</dt><dd>{item().result.selected.join(', ') || '—'}</dd>
          <dt>{copy().removed}</dt><dd>{item().result.removed.join(', ') || '—'}</dd></dl>
        <p>{item().result.endpoints.join(' · ')}</p>
        <Button size="sm" disabled={!item().result.changed} onClick={() => void run(async () => {
          await props.command({ ...item().input, action: 'apply', revision: item().result.revision });
          if (!disposed) { setPreview(undefined); setSource(undefined); setSaved(true); }
        })}>{copy().apply}</Button>
        <Button size="sm" variant="ghost" onClick={() => { setPreview(undefined); setSource(undefined); setMode('add'); }}>{copy().cancel}</Button>
      </div>}</Show>
    </fieldset><Show when={error()}><p role="alert" class="text-destructive">{error()}</p></Show>
    <Show when={saved()}><p role="status">{copy().applied}</p></Show>
  </section>;
}

import { For, Show, createResource, createSignal, onCleanup } from 'solid-js';
import { Dialog, Select } from '@floegence/floe-webapp-core/ui';
import type { PluginFlowerTransport } from '../flower_ui/host/pluginFlowerSurfaceAdapter';

import { readMCPDraftContent, type MCPDraftContent } from './mcpContent';

type Connection = { slot: string; name: string; resources: boolean; prompts: boolean; available: boolean };
type Prompt = { name: string; description?: string; arguments?: { name: string; description?: string; required?: boolean }[] };
type Resource = { name: string; uri?: string; uriTemplate?: string; parameters?: string[]; description?: string };
export function MCPContentDialog(props: {
  transport: PluginFlowerTransport;
  t: (key: string) => string;
  onClose: () => void;
  onInsert: (input: MCPDraftContent) => void;
}) {
  const controller = new AbortController();
  onCleanup(() => controller.abort());
  const [slot, setSlot] = createSignal('');
  const [kind, setKind] = createSignal<'resources' | 'prompts'>('resources');
  const [selected, setSelected] = createSignal('');
  const [arguments_, setArguments] = createSignal<Record<string, string>>({});
  const [preview, setPreview] = createSignal<MCPDraftContent>();
  const [error, setError] = createSignal('');
  const [loading, setLoading] = createSignal(false);
  let sequence = 0;
  const reset = () => { sequence++; setLoading(false); setPreview(); setSelected(''); setArguments({}); setError(''); };
  const [connections] = createResource(async () => {
    const result = await props.transport.request<Connection[]>('read', 'mcp.connections', {}, controller.signal);
    const first = result.find(item => item.available && (item.resources || item.prompts));
    if (first) { setSlot(first.slot); setKind(first.resources ? 'resources' : 'prompts'); }
    return result;
  });
  const content = <T,>(request: unknown) => props.transport.request<T>('execute', 'mcp.content', { slot: slot(), request }, controller.signal);
  const [catalog] = createResource(() => slot() ? `${slot()}/${kind()}` : undefined, async () => {
    const selectedSlot = slot(), selectedKind = kind();
    const items: (Prompt | Resource)[] = [];
    const operations = selectedKind === 'resources' ? ['resources/list', 'resources/templates/list'] : ['prompts/list'];
    for (const operation of operations) {
      const seen = new Set<string>();
      let cursor = '';
      do {
        if (seen.has(cursor) || seen.size >= 32) throw new Error(props.t('uiCopy.pluginFlower.catalogLimit'));
        seen.add(cursor);
        const page = await props.transport.request<{ resources?: Resource[]; resourceTemplates?: Resource[]; prompts?: Prompt[]; nextCursor?: string }>('execute', 'mcp.content', { slot: selectedSlot, request: { operation, ...(cursor ? { cursor } : {}) } }, controller.signal);
        items.push(...(operation === 'resources/list' ? page.resources ?? [] : operation === 'resources/templates/list' ? page.resourceTemplates ?? [] : page.prompts ?? []));
        if (items.length > 512) throw new Error(props.t('uiCopy.pluginFlower.catalogLimit'));
        cursor = page.nextCursor ?? '';
      } while (cursor);
    }
    return items;
  });
  const prompt = () => kind() === 'prompts' ? catalog()?.find(item => item.name === selected()) as Prompt | undefined : undefined;
  const resource = () => kind() === 'resources' ? catalog()?.find(item => ('uri' in item && item.uri === selected()) || ('uriTemplate' in item && item.uriTemplate === selected())) as Resource | undefined : undefined;
  const parameters = () => prompt()?.arguments ?? resource()?.parameters?.map(name => ({ name, required: true, description: '' })) ?? [];
  const canPreview = () => !!selected() && !loading() && parameters().every(arg => !arg.required || arguments_()[arg.name]?.trim());
  const loadPreview = async () => {
    if (!canPreview()) return;
    const attempt = ++sequence;
    setLoading(true); setError(''); setPreview();
    const source = `${slot()} / ${selected()}`;
    const selectedKind = kind(), selectedParameters = { ...arguments_() };
    try {
      const response = await content<unknown>(kind() === 'resources'
        ? resource()?.uriTemplate ? { operation: 'resources/read', template: resource()!.uriTemplate, arguments: arguments_() } : { operation: 'resources/read', uri: selected() }
        : { operation: 'prompts/get', name: selected(), arguments: arguments_() });
      if (attempt !== sequence || controller.signal.aborted) return;
      const value = readMCPDraftContent(response, { title: `MCP: ${source}`, kind: selectedKind, parameters: selectedParameters }, props.t('uiCopy.pluginFlower.contentLimit'));
      setPreview(value);
    } catch (cause) { if (attempt === sequence && !controller.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { if (attempt === sequence) setLoading(false); }
  };
  return <Dialog open onOpenChange={open => { if (!open) props.onClose(); }} title={props.t('uiCopy.pluginFlower.mcpContent')}
    class="w-[min(42rem,calc(100%-1rem))]" footer={<div class="flex justify-end gap-2">
      <button class="rounded-md border px-3 py-2" onClick={props.onClose}>{props.t('common.actions.cancel')}</button>
      <button class="rounded-md border px-3 py-2 disabled:opacity-50" disabled={!canPreview()} onClick={() => void loadPreview()}>{props.t('uiCopy.pluginFlower.preview')}</button>
      <button class="rounded-md bg-primary px-3 py-2 text-primary-foreground disabled:opacity-50" disabled={!preview()} onClick={() => { if (preview()) { try { props.onInsert(preview()!); } catch (cause) { setError(String(cause)); } } }}>{props.t('uiCopy.pluginFlower.insertContext')}</button>
    </div>}>
    <div class="space-y-3" data-plugin-flower-mcp-content>
      <Select value={slot()} ariaLabel={props.t('uiCopy.pluginFlower.mcp')} options={(connections() ?? []).filter(item => item.resources || item.prompts).map(item => ({ value: item.slot, label: item.name || item.slot, disabled: !item.available }))} onOptionSelect={option => { reset(); setSlot(option.value); const connection = connections()?.find(item => item.slot === option.value); if (!connection?.[kind()]) setKind(connection?.resources ? 'resources' : 'prompts'); }} />
      <Select value={kind()} ariaLabel={props.t('uiCopy.pluginFlower.mcpContent')} options={(['resources', 'prompts'] as const).map(value => ({ value, label: props.t(`uiCopy.pluginFlower.${value}`), disabled: !connections()?.find(item => item.slot === slot())?.[value] }))} onOptionSelect={option => { reset(); setKind(option.value as 'resources' | 'prompts'); }} />
      <Select value={selected()} ariaLabel={props.t(`uiCopy.pluginFlower.${kind()}`)} options={(catalog() ?? []).map(item => ({ value: 'uriTemplate' in item && item.uriTemplate ? item.uriTemplate : 'uri' in item && item.uri ? item.uri : item.name, label: item.name }))} onOptionSelect={option => { reset(); setSelected(option.value); }} />
      <For each={parameters()}>{argument => <label class="block text-sm"><span>{argument.name}{argument.required ? ' *' : ''}</span><input class="mt-1 w-full rounded-md border bg-background px-3 py-2" required={argument.required} value={arguments_()[argument.name] ?? ''} onInput={event => { sequence++; setLoading(false); setPreview(); setArguments(values => ({ ...values, [argument.name]: event.currentTarget.value })); }} /><Show when={argument.description}><span class="text-xs text-muted-foreground">{argument.description}</span></Show></label>}</For>
      <Show when={loading() || connections.loading || catalog.loading}><p role="status">{props.t('common.status.loading')}</p></Show>
      <Show when={error() || connections.error || catalog.error}><p role="alert" class="break-words text-sm text-destructive">{error() || String(connections.error || catalog.error)}</p></Show>
      <Show when={preview()}>{value => <pre class="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-md border p-3 text-sm">{value().content}</pre>}</Show>
    </div>
  </Dialog>;
}

import { For, Show, createMemo } from 'solid-js';
import { Button } from '@floegence/floe-webapp-core/ui';
import { Plus, X } from 'lucide-solid';
import { AutomationChoice } from './AutomationChoice';
import { inspectorCopy } from './automationInspectorMessages';
import { useI18n } from '../i18n';

const formats = ['auto', 'text', 'record', 'list', 'custom'] as const;
function describe(schema: unknown): typeof formats[number] {
  if (schema === undefined) return 'auto';
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return 'custom';
  const keys = Object.keys(schema);
  if (!keys.length) return 'auto';
  const { type, required } = schema as Record<string, unknown>;
  if (type === 'object' && keys.every(key => key === 'type' || key === 'required') &&
      (required === undefined || (Array.isArray(required) && required.every(name => typeof name === 'string')))) return 'record';
  if (keys.length === 1 && type === 'string') return 'text';
  if (keys.length === 1 && type === 'array') return 'list';
  return 'custom';
}

export function AutomationTaskResult(props: {
  schema: unknown; disabled: boolean; invalidMessage: string; removeLabel: string;
  draftValue: (key: string) => string | undefined; onDraft: (key: string, value: string) => void;
  discard: (key: string) => void; onValidity: (key: string, invalid: boolean) => void;
  onChange: (schema: unknown) => void;
}) {
  const i18n = useI18n();
  const copy = () => inspectorCopy[i18n.locale()];
  const raw = () => props.draftValue('output_schema');
  const mode = () => raw() === undefined ? describe(props.schema) : 'custom';
  const names = (): string[] => (props.schema as {required?: string[]})?.required ?? [];
  const fieldName = () => props.draftValue('requiredName')?.trim() ?? '';
  const canAdd = () => !!fieldName() && !names().includes(fieldName());
  const updateNames = (required: string[]) => props.onChange(required.length ? { type: 'object', required } : { type: 'object' });
  function addField() {
    if (props.disabled || !canAdd()) return;
    updateNames([...names(), fieldName()]);
    props.discard('requiredName');
  }
  const parsed = createMemo(() => {
    try { return { value: JSON.parse(raw() ?? '{}') as unknown }; } catch { return undefined; }
  });
  const changeFormat = (id: string) => {
    if (id === mode()) return;
    props.discard('requiredName');
    if (id === 'custom') {
      props.onDraft('output_schema', JSON.stringify(props.schema ?? { type: 'object' }, null, 2));
    } else {
      props.discard('output_schema');
      props.onChange(id === 'auto' ? undefined : { type: id === 'list' ? 'array' : id === 'text' ? 'string' : 'object' });
    }
  };
  return <div class="automation-task-setting">
    <span>{copy().format}</span>
    <AutomationChoice label={copy().format} value={mode()} items={formats.map(id => ({ id, label: copy()[id] }))} disabled={props.disabled} onChange={changeFormat} />
    <Show when={mode() === 'record'}>
      <div class="automation-result-field-entry">
        <input aria-label={copy().field} placeholder={copy().field} disabled={props.disabled} value={props.draftValue('requiredName') ?? ''}
          onInput={event => props.onDraft('requiredName', event.currentTarget.value)}
          onKeyDown={event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); addField(); } }} />
        <Button variant="ghost" size="icon" disabled={props.disabled || !canAdd()} aria-label={copy().addField} title={copy().addField} onClick={addField}><Plus size={15} /></Button>
      </div>
      <Show when={names().length}><div class="automation-dependency-chips"><For each={names()}>{name => <span class="automation-dependency-chip"><span title={name}>{name}</span>
        <button disabled={props.disabled} aria-label={`${props.removeLabel}: ${name}`} title={props.removeLabel} onClick={() => updateNames(names().filter(item => item !== name))}><X size={13} /></button>
      </span>}</For></div></Show>
    </Show>
    <Show when={mode() === 'custom'}><details class="automation-custom-schema" open={raw() !== undefined}>
      <summary>JSON Schema</summary>
      <label class="automation-control-input"><textarea aria-label="JSON Schema" rows={5} spellcheck={false} disabled={props.disabled}
        value={raw() ?? JSON.stringify(props.schema, null, 2)} aria-invalid={!parsed() || undefined}
        onInput={event => {
          props.onDraft('output_schema', event.currentTarget.value);
          const result = parsed();
          props.onValidity('output_schema', !result);
          if (result) props.onChange(result.value);
        }} /></label>
      <Show when={!parsed()}><small role="alert">{props.invalidMessage}</small></Show>
    </details></Show>
  </div>;
}

import { For, Show, createMemo, createSignal, createUniqueId } from 'solid-js';
import { Dropdown } from '@floegence/floe-webapp-core/ui';
import { Link2, Plus, X } from 'lucide-solid';
import { useI18n } from '../i18n';
import { dependencies, descendants, type FlowNode } from './api';
import { inspectorCopy } from './automationInspectorMessages';
import { NodeIcon } from './AutomationNodeIcon';

export function AutomationDependencies(props: {
  node: FlowNode; nodes: FlowNode[]; disabled: boolean; label: string; onChange: (patch: Partial<FlowNode>) => void;
}) {
  const i18n = useI18n();
  const copy = () => inspectorCopy[i18n.locale()];
  const current = () => dependencies(props.node);
  const choices = createMemo(() => {
    const excluded = descendants(props.nodes, props.node.id);
    for (const id of current()) excluded.add(id);
    return props.nodes.filter(node => !excluded.has(node.id));
  });
  function update(id: string, add: boolean) {
    if (props.disabled || props.node.kind === 'trigger') return;
    const source = choices().find(node => node.id === id);
    if (add ? !source : !current().includes(id)) return;
    const branches = { ...props.node.branches };
    if (!add) delete branches[id];
    else if (source?.kind === 'condition') branches[id] = 'true';
    props.onChange({ depends_on: add ? [...current(), id] : current().filter(value => value !== id), branches });
  }
  return <Show when={props.node.kind !== 'trigger'}><section class="automation-step-connections">
    <Show when={choices().length} fallback={<Show when={props.node.id} keyed>{nodeID => {
      const [open, setOpen] = createSignal(false);
      const messageID = `prerequisites-${nodeID}-${createUniqueId()}`;
      return <><button type="button" class="automation-inspector-row automation-dependency-add" disabled={props.disabled}
        aria-label={copy().add} aria-expanded={open()} aria-controls={messageID} onClick={() => setOpen(value => !value)}
        onKeyDown={event => { if (open() && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); } }}>
        <Link2 size={15} />{props.label}<Plus size={15} class="automation-row-action" />
      </button><p class="automation-dependency-empty" role="status" id={messageID} hidden={!open()}>{copy().empty}</p></>;
    }}</Show>}>
    <Dropdown triggerClass="automation-inspector-row automation-dependency-add" triggerAriaLabel={copy().add} disabled={props.disabled}
      trigger={<><Link2 size={15} />{props.label}<Plus size={15} class="automation-row-action" /></>}
      items={() => choices().map(node => ({ id: node.id, label: node.title, icon: () => <NodeIcon kind={node.kind} size={14} /> }))} onSelect={id => update(id, true)} />
    </Show>
    <Show when={current().length}><div class="automation-dependency-chips"><For each={current()}>{id => {
      const source = () => props.nodes.find(node => node.id === id);
      return <span class="automation-dependency-chip"><NodeIcon kind={source()?.kind ?? 'task'} size={13} /><span title={source()?.title}>{source()?.title ?? id}</span>
        <Show when={!props.disabled}><button aria-label={`${copy().remove}: ${source()?.title ?? id}`} title={copy().remove} onClick={() => update(id, false)}><X size={13} /></button></Show>
      </span>;
    }}</For></div></Show>
  </section></Show>;
}

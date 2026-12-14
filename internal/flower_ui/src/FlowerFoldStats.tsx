import { For, createMemo, onMount, type Accessor } from 'solid-js';
import { bindFlowerFoldLabel } from './flowerFoldMotion';

export type FlowerFoldFields = Readonly<Record<string, string | number | undefined>>;

export function flowerFoldText(fields: FlowerFoldFields) {
  return Object.values(fields).filter(Boolean).join(' · ');
}

export function FlowerFoldStats(props: { fields: FlowerFoldFields; enabled: Accessor<boolean>; expanded: Accessor<boolean>; turn?: boolean }) {
  let mounted = false;
  onMount(() => { mounted = true; });
  const keys = createMemo(() => Object.keys(props.fields).filter(name => props.fields[name]));
  return <For each={keys()}>{(name, index) => {
    const value = createMemo(() => String(props.fields[name] ?? ''));
    const number = createMemo(() => /\p{Decimal_Number}+/u.exec(value()));
    const added = mounted;
    return <span data-flower-stat={name} classList={{
      'flower-tool-sequence-failures': !props.turn && (name === 'failed' || name === 'uncertain'),
      'flower-tool-sequence-running': name === 'running',
      'flower-tool-sequence-subagent-failures': name === 'failedUpdates',
    }} ref={node => bindFlowerFoldLabel(node, () => number() ? name : value(), props.enabled, props.expanded, added)}>
      {props.turn && index() > 0 ? ' · ' : ''}{number() ? value().slice(0, number()!.index) : value()}
      <span ref={node => bindFlowerFoldLabel(node, () => number()?.[0] ?? '', props.enabled, props.expanded, false, 140)}>{number()?.[0]}</span>
      {number() ? value().slice(number()!.index + number()![0].length) : ''}
    </span>;
  }}</For>;
}

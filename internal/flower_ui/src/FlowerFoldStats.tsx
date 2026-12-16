import { For, createMemo } from 'solid-js';

export type FlowerFoldFields = Readonly<Record<string, string | number | undefined>>;

export function flowerFoldText(fields: FlowerFoldFields) {
  return Object.values(fields).filter(Boolean).join(' · ');
}

export function FlowerFoldStats(props: { fields: FlowerFoldFields; turn?: boolean }) {
  const keys = createMemo(() => Object.keys(props.fields).filter(name => props.fields[name]));
  return <For each={keys()}>{(name, index) => {
    const value = createMemo(() => String(props.fields[name] ?? ''));
    const number = createMemo(() => /\p{Decimal_Number}+/u.exec(value()));
    return <span data-flower-stat={name} classList={{
      'flower-tool-sequence-failures': !props.turn && (name === 'failed' || name === 'uncertain'),
      'flower-tool-sequence-running': name === 'running',
      'flower-tool-sequence-subagent-failures': name === 'failedUpdates',
    }}>
      {props.turn && index() > 0 ? ' · ' : ''}{number() ? value().slice(0, number()!.index) : value()}
      <span>{number()?.[0]}</span>
      {number() ? value().slice(number()!.index + number()![0].length) : ''}
    </span>;
  }}</For>;
}

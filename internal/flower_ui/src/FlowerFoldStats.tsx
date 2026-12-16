import { For, Show, createContext, createMemo, onCleanup, useContext, type Accessor } from 'solid-js';
import type { FlowerSubagentsCopy } from './copy';
import { AlertCircle } from '@floegence/floe-webapp-core/icons';

export const FlowerSubagentReading = createContext<Accessor<FlowerSubagentsCopy>>();

// A process can contain a second, independently folded tool sequence. Open
// only the branch with failures, using its normal disclosure and lazy reads.
const revealFailure = new WeakMap<HTMLElement, () => void>();

export function FlowerFailureShortcut(props: {
  label: string | number | undefined;
  controls: string;
  expanded: boolean;
  expand: () => void;
}) {
  const copy = useContext(FlowerSubagentReading);
  if (!copy) return null;
  let button!: HTMLButtonElement;
  let observer: MutationObserver | undefined;
  const cancel = () => { observer?.disconnect(); observer = undefined; };
  onCleanup(cancel);
  const reveal = () => {
    cancel();
    if (!props.expanded) props.expand();
    button.focus({ preventScroll: true });
    const roots = props.controls.split(' ').map(id => document.getElementById(id)).filter((node): node is HTMLElement => !!node);
    const locate = () => {
      if (!props.expanded || document.activeElement !== button) return cancel();
      for (const root of roots) {
        const target = root.querySelector<HTMLElement>('.flower-activity-inline-row-error .flower-activity-inline-button, .flower-failure-shortcut');
        if (!target || target.closest('[inert], [data-state="opening"], [data-motion="opening"]')) continue;
        cancel();
        const nested = revealFailure.get(target);
        if (nested) nested();
        else {
          target.focus({ preventScroll: true });
          target.scrollIntoView({ block: 'nearest' });
        }
        return;
      }
    };
    observer = new MutationObserver(locate);
    for (const root of roots) observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['inert', 'data-state', 'data-motion'] });
    queueMicrotask(locate);
  };
  return <Show when={props.label}>{label =>
    <button type="button" ref={node => { button = node; revealFailure.set(node, reveal); }}
      class="flower-failure-shortcut" aria-controls={props.controls} aria-label={copy().detailFailures + ' · ' + label()}
      title={copy().detailFailures} onClick={reveal} onBlur={cancel}>
      <AlertCircle class="size-3.5" aria-hidden="true" />{label()}
    </button>
  }</Show>;
}

export type FlowerFoldFields = Readonly<Record<string, string | number | undefined>>;

export function flowerFoldText(fields: FlowerFoldFields) {
  return Object.values(fields).filter(Boolean).join(' · ');
}

export function FlowerFoldStats(props: { fields: FlowerFoldFields; turn?: boolean }) {
  const child = useContext(FlowerSubagentReading);
  const keys = createMemo(() => Object.keys(props.fields).filter(name => props.fields[name] && !(child && name === 'failed')));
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

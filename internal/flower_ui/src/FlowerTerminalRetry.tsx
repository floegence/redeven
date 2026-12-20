import { createSignal, createUniqueId, For, Show } from 'solid-js';
import { Button, Dialog } from '@floegence/floe-webapp-core/ui';
import { Terminal } from '@floegence/floe-webapp-core/icons';
import type { FlowerRetryTarget } from './contracts/flowerSurfaceContracts';
import type { FlowerSurfaceCopy } from './copy';

type Target = { terminal_ref: string; title: string; input: boolean; original: boolean };
export type TerminalRetryPrompt = {
  threadID: string; turn_id: string; run_id: string;
  reason: 'available' | 'unavailable' | 'busy' | 'permission'; targets: Target[];
};

export function terminalRetryPrompt(error: unknown, threadID: string, execution?: FlowerRetryTarget): TerminalRetryPrompt | undefined {
  const e = error as { code?: string; data?: Omit<TerminalRetryPrompt, 'threadID'> } | null;
  const d = e?.data;
  if (e?.code !== 'TERMINAL_RETRY_REQUIRED' || !d || !execution?.turn_id || !execution.run_id
    || d.turn_id !== execution.turn_id || d.run_id !== execution.run_id
    || !['available', 'unavailable', 'busy', 'permission'].includes(d.reason)
    || !Array.isArray(d.targets) || !d.targets.every(t => typeof t?.terminal_ref === 'string' && t.terminal_ref.trim()
      && typeof t.title === 'string' && typeof t.input === 'boolean' && typeof t.original === 'boolean')) return;
  return { ...d, threadID };
}

export function FlowerTerminalRetry(props: {
  prompt: TerminalRetryPrompt; copy: FlowerSurfaceCopy; disabled: boolean;
  close: () => void; submit: (target: FlowerRetryTarget) => void;
}) {
  const name = createUniqueId();
  const words = () => props.copy.terminalRetry;
  // A different shell must always be deliberately selected, even if it is the only one left.
  const [selected, select] = createSignal(props.prompt.targets.find(t => t.original));
  const titles = new Set<string>();
  const duplicates = new Set<string>();
  for (const t of props.prompt.targets) {
    if (titles.has(t.title)) duplicates.add(t.title);
    titles.add(t.title);
  }
  const submit = (terminal: NonNullable<FlowerRetryTarget['terminal']>) => {
    if (!props.disabled) props.submit({ turn_id: props.prompt.turn_id, run_id: props.prompt.run_id, terminal });
  };
  return <Dialog open onOpenChange={open => { if (!open) props.close(); }} presentation="dialog"
    class="flower-terminal-retry" title={words().ended} closeLabel={props.copy.computer.close}
    footer={<div class="flower-terminal-retry-actions">
      <Button variant="secondary" disabled={props.disabled} onClick={() => submit({ mode: 'without' })}>{words().without}</Button>
      <Show when={props.prompt.targets.length > 0}>
        <Button variant="primary" disabled={!selected() || props.disabled} onClick={() => {
          const t = selected();
          if (t) submit({ mode: 'share', terminal_ref: t.terminal_ref, input: t.input });
        }}>{words().share}</Button>
      </Show>
    </div>}>
    <p class="flower-turn-error-summary">{words()[props.prompt.reason]}</p>
    <Show when={props.prompt.targets.length > 0}>
      <div class="flower-terminal-retry-targets" role="radiogroup" aria-label={words().choose}>
        <For each={props.prompt.targets}>{t => <label>
          <input type="radio" name={name} checked={selected() === t} disabled={props.disabled} onChange={() => select(t)} />
          <Terminal size={16} aria-hidden="true" />
          <span><bdi>{t.title || t.terminal_ref}</bdi>
            <Show when={t.title && duplicates.has(t.title)}> · <bdi>{t.terminal_ref.slice(-8)}</bdi></Show>
            <small>{t.original ? words().original + ' · ' : ''}{t.input ? words().input : words().view}</small>
          </span>
        </label>}</For>
      </div>
    </Show>
  </Dialog>;
}

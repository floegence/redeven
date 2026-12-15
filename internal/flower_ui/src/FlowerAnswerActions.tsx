import { createSignal, onCleanup, Show, type Component, type JSX } from 'solid-js';
import { Check, Download, GitBranchPlus } from 'lucide-solid';
import { FlowerMessageTime } from './FlowerMessageTime';

export const FlowerAnswerActions: Component<{
  copyButton: JSX.Element;
  originalButton?: JSX.Element;
  timestamp: number;
  exportLabel: string;
  exportedLabel: string;
  forkLabel: string;
  forkBusyLabel: string;
  settled: boolean;
  bodyPending?: boolean;
  forkBusy: boolean;
  onExport: () => boolean | Promise<boolean>;
  onFork?: () => void;
}> = props => {
  const [exporting, setExporting] = createSignal(false);
  let disposed = false;
  const [exported, setExported] = createSignal(false);
  let reset: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => { disposed = true; if (reset !== undefined) clearTimeout(reset); });
  return <div class="flower-answer-actions">
    <div class="flower-answer-action-buttons">
      {props.copyButton}
      {props.originalButton}
      <button type="button" class="flower-answer-action" aria-label={exported() ? props.exportedLabel : props.exportLabel} title={exported() ? props.exportedLabel : props.exportLabel}
        disabled={!props.settled || props.bodyPending || exporting()} aria-busy={exporting()} data-exported={exported()} onClick={async () => {
          if (exporting()) return;
          setExporting(true);
          try {
            if (!await props.onExport() || disposed) return;
            setExported(true);
            if (reset !== undefined) clearTimeout(reset);
            reset = setTimeout(() => setExported(false), 1600);
          } finally { if (!disposed) setExporting(false); }
        }}>
        <Show when={exported()} fallback={<Download size={14} strokeWidth={1.75} aria-hidden="true" />}><Check size={14} strokeWidth={1.75} aria-hidden="true" /></Show>
      </button>
      <Show when={props.onFork}>
        <button type="button" class="flower-answer-action" aria-label={props.forkBusy ? props.forkBusyLabel : props.forkLabel} title={props.forkBusy ? props.forkBusyLabel : props.forkLabel}
          disabled={!props.settled || props.forkBusy} aria-busy={props.forkBusy} onClick={() => props.onFork?.()}>
          <GitBranchPlus size={14} strokeWidth={1.75} aria-hidden="true" />
        </button>
      </Show>
    </div>
    <FlowerMessageTime class="flower-answer-time" timestamp={props.timestamp} />
  </div>;
};

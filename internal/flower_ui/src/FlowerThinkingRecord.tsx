import { Show, createContext, type Accessor } from 'solid-js';
import type { FlowerSurfaceCopy } from './copy';
import type { ThinkingRecords, ThinkingRecord } from './flowerThinkingRecords';
import { flowerDurationParts } from './flowerTurnPresentation';

type Copy = Pick<FlowerSurfaceCopy['chat'], 'thinkingRecord' | 'thinkingTimingDescription' | 'turnProcess'>;
export const ThinkingRecordsContext = createContext<{
  records: Accessor<ThinkingRecords>;
  copy: Accessor<Copy>;
}>();

function durationLabel(ms: number, copy: Copy['turnProcess']) {
  if (ms < 100) return String(ms) + 'ms';
  const tenths = Math.round(ms / 100);
  if (tenths < 600) return copy.second(tenths / 10);
  return flowerDurationParts(tenths * 100).map(part => copy[part.unit](part.count)).join(' ');
}

export function FlowerThinkingRecord(props: { record?: ThinkingRecord; copy: Copy }) {
  return <Show when={props.record}>{record => <div class="flower-thinking-record">
    <svg class="flower-activity-inline-icon" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round">
      <path d="M5 10.1a3 3 0 0 1-.7-5.8 3.5 3.5 0 0 1 6.5-.5 3.25 3.25 0 1 1 .6 6.4 4.2 4.2 0 0 1-4.9 1.1" />
      <circle cx="4" cy="12.5" r=".65" /><path d="M1.8 14.5h.1" />
    </svg>
    <span>{props.copy.thinkingRecord}</span>
    <Show when={record().duration}>{ms => <time dateTime={`PT${ms() / 1000}S`} title={props.copy.thinkingTimingDescription} aria-description={props.copy.thinkingTimingDescription}>
      <span aria-hidden="true">· </span>{durationLabel(ms(), props.copy.turnProcess)}
    </time>}</Show>
  </div>}</Show>;
}

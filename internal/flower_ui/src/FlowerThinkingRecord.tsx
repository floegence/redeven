import { Show, createContext, createEffect, createMemo, createSignal, createUniqueId, onCleanup, untrack, useContext, type Accessor } from 'solid-js';
import { ChevronRight } from '@floegence/floe-webapp-core/icons';
import { createFlowerActivityDisclosureMotion, trackActivityInspection } from './activityDisclosure';
import { FlowerFailureRetry } from './FlowerInlineFailure';
import type { FlowerSurfaceCopy } from './copy';
import type { createFlowerHistoryBodies } from './flowerHistoryBodies';
import type { FlowerScrollTailController } from './flowerScrollTail';
import type { ThinkingRecords, ThinkingRecord } from './flowerThinkingRecords';
import { flowerDurationParts } from './flowerTurnPresentation';

type Copy = Pick<FlowerSurfaceCopy['chat'], 'thinkingRecord' | 'thinkingTimingDescription' | 'turnProcess' | 'expandThinking' | 'collapseThinking' | 'history' | 'handlerRetry'>;
type Owner = {
  records: Accessor<ThinkingRecords>;
  copy: Accessor<Copy>;
  scroll: FlowerScrollTailController;
  thread: Accessor<string | undefined>;
  visible: Accessor<boolean>;
  connection: Accessor<number>;
  read: ReturnType<typeof createFlowerHistoryBodies>['readThinking'];
};
export const ThinkingRecordsContext = createContext<Owner>();

function durationLabel(ms: number, copy: Copy['turnProcess']) {
  if (ms < 100) return String(ms) + 'ms';
  const tenths = Math.round(ms / 100);
  if (tenths < 600) return copy.second(tenths / 10);
  return flowerDurationParts(tenths * 100).map(part => copy[part.unit](part.count)).join(' ');
}

function Label(props: { record: ThinkingRecord; copy: Copy }) {
  return <>
    <svg class="flower-activity-inline-icon" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round">
      <path d="M5 10.1a3 3 0 0 1-.7-5.8 3.5 3.5 0 0 1 6.5-.5 3.25 3.25 0 1 1 .6 6.4 4.2 4.2 0 0 1-4.9 1.1" />
      <circle cx="4" cy="12.5" r=".65" /><path d="M1.8 14.5h.1" />
    </svg>
    <span>{props.copy.thinkingRecord}</span>
    <Show when={props.record.duration}>{ms => <time dateTime={`PT${ms() / 1000}S`} title={props.copy.thinkingTimingDescription} aria-description={props.copy.thinkingTimingDescription}>
      <span aria-hidden="true">· </span>{durationLabel(ms(), props.copy.turnProcess)}
    </time>}</Show>
  </>;
}

type Target = { key: string; thread: string; sources: NonNullable<ThinkingRecord['sources']> };

function Detail(props: { record: ThinkingRecord; copy: Copy; owner: Owner; target: Target }) {
  const { owner } = props;
  const id = createUniqueId();
  const [open, setOpen] = createSignal(false);
  const [text, setText] = createSignal<string>();
  const [failed, setFailed] = createSignal(false);
  const [retry, setRetry] = createSignal(0);
  let button!: HTMLButtonElement;
  let content: HTMLDivElement | undefined;
  let readingTop = 0;
  const motion = createFlowerActivityDisclosureMotion(open, {
    adaptive: true,
    resizeKey: () => failed() ? 'failed' : text() === undefined ? 'loading' : 'ready',
    reducedMotion: owner.scroll.reducedMotionPreferred,
    onLayoutFrame: owner.scroll.measureAfterLayout,
    onMotionEnd: () => owner.scroll.finishDisclosure(button),
  });
  trackActivityInspection(() => open() || motion.state() === 'closing');
  onCleanup(() => owner.scroll.releaseDisclosure(button));
  const toggle = () => {
    owner.scroll.activateDisclosure(button);
    if (open() && content) {
      if (text() !== undefined) readingTop = content.scrollTop;
      if (content.contains(document.activeElement)) button.focus({ preventScroll: true });
    }
    setOpen(value => !value);
  };
  createEffect(() => {
    if (!open()) return;
    // Revalidate every open. A reversed close still has its pinned body
    // mounted, so a successful read must not reset an ongoing scroll.
    const restoring = untrack(text) === undefined;
    retry();
    const controller = new AbortController();
    onCleanup(() => controller.abort());
    setFailed(false);
    const fail = () => {
      if (controller.signal.aborted) return;
      setText(undefined);
      setFailed(true);
    };
    void owner.read(props.target.thread, props.target.sources, controller.signal).then(result => {
      if (controller.signal.aborted) return;
      if (!result) return fail();
      setText(result);
      // Restore after the body replaces the short loading label, before paint.
      if (restoring && content && readingTop) content.scrollTop = readingTop;
    }, fail);
  });
  createEffect(() => {
    if (motion.state() !== 'closed') return;
    content = undefined;
    setText(undefined);
  });
  return <div class="flower-thinking-disclosure" data-state={open() ? 'open' : 'closed'}>
    <button ref={button} type="button" class="flower-activity-inline-button flower-thinking-toggle" data-flower-disclosure-trigger
      aria-expanded={open()} aria-controls={id} data-flower-manual-open={String(open())}
      title={open() ? props.copy.collapseThinking : props.copy.expandThinking} onClick={toggle}>
      <Label record={props.record} copy={props.copy} />
      <ChevronRight class="flower-thinking-toggle-icon" aria-hidden="true" />
    </button>
    <div id={id} ref={motion.bindViewport} class="flower-thinking-viewport" data-state={motion.state()}
      style={{ height: motion.height(), display: motion.state() === 'closed' ? 'none' : undefined, overflow: 'hidden' }}
      aria-hidden={!open()} inert={!open()}>
      <div ref={motion.bindContent} style={{ display: 'flow-root' }}>
        <Show when={open() || motion.state() !== 'closed'}>
          <div ref={content} class="flower-thinking-content" data-flower-thinking-view="expanded" role="region" tabIndex={0}
            aria-label={props.copy.thinkingRecord} aria-busy={text() === undefined && !failed()}>
            <Show when={!failed()} fallback={<div role="alert">{props.copy.history.failed}
              <FlowerFailureRetry onClick={() => { button.focus({ preventScroll: true }); setRetry(n => n + 1); }}>{props.copy.handlerRetry}</FlowerFailureRetry>
            </div>}>
              <div class="flower-message-plain-text" dir="auto">{text() ?? props.copy.history.loading}</div>
            </Show>
          </div>
        </Show>
      </div>
    </div>
  </div>;
}

export function FlowerThinkingRecord(props: { record?: ThinkingRecord; copy: Copy; hidden?: boolean }) {
  const owner = useContext(ThinkingRecordsContext);
  // Ordinary live updates replace record objects. Only a change of authority,
  // source membership or pinned version retires the inspected detail.
  const identity = createMemo<Target | undefined>(() => {
    const sources = props.record?.sources;
    const thread = sources?.length && owner?.thread();
    if (!thread || !sources || !owner?.visible() || props.hidden) return;
    return { key: JSON.stringify([thread, owner.connection(), sources]), thread, sources };
  }, undefined, { equals: (a, b) => a?.key === b?.key });
  return <Show when={props.record}>{record => <div class="flower-thinking-record">
    <Show when={identity()} keyed fallback={<Label record={record()} copy={props.copy} />}>
      {target => <Detail target={target} record={record()} copy={props.copy} owner={owner!} />}
    </Show>
  </div>}</Show>;
}

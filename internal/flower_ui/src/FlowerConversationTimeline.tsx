import { Show, createMemo, onMount, splitProps, untrack, type ComponentProps } from 'solid-js';
import { AnswerPublication, createAnswerPublication } from './AnswerMarkdown';
import { ThinkingRecordsContext } from './FlowerThinkingRecord';
import { currentThinkingRecords, type ThinkingRecords } from './flowerThinkingRecords';
import type { FlowerSurfaceCopy } from './copy';
import { FlowerContextCompactionDivider } from './chat/FlowerContextCompactionDivider';
import { readingCompactionDisplayFacts } from './chat/flowerContextPresentation';
import type { ReadingNode } from './flowerReadingDocument';
import type { createFlowerReadingProcess } from './createFlowerReadingProcess';
import type { createFlowerHistoryBodies } from './flowerHistoryBodies';
import type { createFlowerReadingSession } from './flowerReadingSession';
import { FlowerReadingTimeline } from './FlowerReadingTimeline';
import { FlowerTurnTimeline } from './FlowerTurnTimeline';

type Session = ReturnType<typeof createFlowerReadingSession>;
type Process = ReturnType<typeof createFlowerReadingProcess>;
type Published = ComponentProps<typeof FlowerReadingTimeline>;
type Tail = ComponentProps<typeof FlowerTurnTimeline>;

// The authorized reading document and its unpublished tail share one presentation
// contract. Hosts supply renderers for their own tools, receipts and actions.
export function FlowerConversationTimeline(props: Omit<Tail, 'copy' | 'errorStatusLabel' | 'publishedRuns' | 'reducedMotion'> & {
  session: Session;
  process: Process;
  openDocument?: Published['openDocument'];
  bodies: ReturnType<typeof createFlowerHistoryBodies>;
  surfaceCopy: FlowerSurfaceCopy;
  compactionRecovery?: (node: ReadingNode) => Pick<ComponentProps<typeof FlowerContextCompactionDivider>, 'onRetry' | 'retrying' | 'retryDisabled'>;
  currentFailure?: Published['currentFailure'];
  activeExecution?: Published['activeExecution'];
  published: (owner: NonNullable<ReturnType<Session['current']>>) => {
    activity: ReturnType<Process['timelineProps']>;
    renderNode: Published['renderNode'];
  };
}) {
  const [reading, tail] = splitProps(props, ['session', 'process', 'openDocument', 'bodies', 'surfaceCopy', 'compactionRecovery', 'currentFailure', 'activeExecution', 'published']);
  const chat = () => reading.surfaceCopy.chat;
  const { session, process, bodies } = reading;
  const { scroll, visible } = tail;
  const records = createMemo<ThinkingRecords>(() => {
    const thread = tail.thread;
    if (!thread) return new Map();
    const breaks = tail.readingBreaks;
    const gaps = breaks?.size ? new Set(tail.entries.flatMap(entry =>
      entry.type === 'message' && breaks.has(entry.key) ? [entry.message.id] : [])) : undefined;
    return currentThinkingRecords(thread, gaps);
  });
  const detailThread = () => {
    const thread = tail.thread;
    if (!thread || thread.read_only_reason === 'workspace_history_only' || !bodies.canReadThinking()) return;
    return thread.thread_id;
  };
  const publish = createAnswerPublication(() => session.current()?.document, (element, message) => {
    const active = untrack(() => reading.activeExecution);
    if (!active || active.turn_id !== message.turn_id || active.run_id !== message.run_id) return;
    const { turn_id, run_id } = active;
    onMount(() => scroll.followAnswer(element, () => {
      const current = reading.activeExecution;
      return !current || current.turn_id === turn_id && current.run_id === run_id;
    }));
  });
  return <AnswerPublication.Provider value={publish}><ThinkingRecordsContext.Provider value={{ records, copy: chat, scroll, thread: detailThread,
    read: bodies.readThinking, connection: bodies.connection, visible }}><div class="flower-transcript-flow">
    <Show when={session.current()} keyed>{owner => {
      const { activity, renderNode } = reading.published(owner);
      const renderPublished: Published['renderNode'] = (parent, node) => {
        if (!node().compaction) return renderNode(parent, node);
        return <FlowerContextCompactionDivider decoration={{ decoration_id: node().key.id, compaction: readingCompactionDisplayFacts(node().compaction!) }}
          copy={reading.surfaceCopy} visible={visible()} {...reading.compactionRecovery?.(node())} />;
      };
      const bodyBoundary: NonNullable<Published['renderBodyBoundary']> = (parent, node, direction) => {
        return bodies.readingBoundary({
          threadID: owner.threadID, parent, node, document: owner.document, presentedText: () => process.presentedText(node),
        }, scroll, direction, visible);
      };
      return <FlowerReadingTimeline openDocument={reading.openDocument} document={owner.document} revision={session.revision}
        renderTurnAttachment={tail.renderTurnAttachment && ((turn, run) => tail.renderTurnAttachment?.(owner.threadID, turn, run))}
        liveReceipt={visible() && tail.liveConfirmed?.() && tail.receipt?.live} activeExecution={reading.activeExecution}
        currentFailure={reading.currentFailure} {...activity} renderNode={renderPublished} renderBodyBoundary={bodyBoundary}
        renderFailure={tail.renderError} scroll={scroll} copy={chat()} />;
    }}</Show>
    <FlowerTurnTimeline {...tail} publishedRuns={process.publishedRuns()} reducedMotion={scroll.reducedMotionPreferred}
      copy={chat().turnProcess} errorStatusLabel={chat().toolStatuses.error} />
  </div></ThinkingRecordsContext.Provider></AnswerPublication.Provider>;
}

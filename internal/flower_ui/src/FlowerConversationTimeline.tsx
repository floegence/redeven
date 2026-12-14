import { Show, splitProps, type ComponentProps, type JSX } from 'solid-js';
import type { FlowerSurfaceCopy } from './copy';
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
  bodies: ReturnType<typeof createFlowerHistoryBodies>;
  chat: FlowerSurfaceCopy['chat'];
  before?: JSX.Element;
  currentFailure?: Published['currentFailure'];
  activeExecution?: Published['activeExecution'];
  published: (owner: NonNullable<ReturnType<Session['current']>>) => {
    activity: ReturnType<Process['timelineProps']>;
    renderNode: Published['renderNode'];
  };
}) {
  const [reading, tail] = splitProps(props, ['session', 'process', 'bodies', 'chat', 'before', 'currentFailure', 'activeExecution', 'published']);
  const { session, process, bodies } = reading;
  const { scroll, visible } = tail;
  return <div class="flower-transcript-flow">
    {reading.before}
    <Show when={session.failure()}>
      <button type="button" class="flower-history-gap-button" onClick={() => void session.open()}>{reading.chat.history.failed}</button>
    </Show>
    <Show when={session.current()} keyed>{owner => {
      const { activity, renderNode } = reading.published(owner);
      const bodyBoundary: NonNullable<Published['renderBodyBoundary']> = (parent, node, direction) => {
        return bodies.readingBoundary({
          threadID: owner.threadID, parent, node, document: owner.document, presentedText: () => process.presentedText(node),
        }, scroll, direction, visible);
      };
      return <FlowerReadingTimeline document={owner.document} revision={session.revision}
        liveReceipt={visible() && tail.liveConfirmed?.() && tail.receipt?.live} activeExecution={reading.activeExecution}
        currentFailure={reading.currentFailure} {...activity} renderNode={renderNode} renderBodyBoundary={bodyBoundary}
        renderFailure={tail.renderError} scroll={scroll} copy={reading.chat} />;
    }}</Show>
    <FlowerTurnTimeline {...tail} publishedRuns={process.publishedRuns()} reducedMotion={scroll.reducedMotionPreferred}
      copy={reading.chat.turnProcess} errorStatusLabel={reading.chat.toolStatuses.error} />
  </div>;
}

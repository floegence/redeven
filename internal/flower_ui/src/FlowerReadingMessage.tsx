import { For, Show, createContext, createEffect, createMemo, createSignal, on, onCleanup, useContext, type Accessor, type JSX } from 'solid-js';
import type { FlowerReadingTransport, ReadingKey, ReadingNode, createFlowerReadingDocument } from './flowerReadingDocument';
import type { FlowerScrollTailController } from './flowerScrollTail';
import type { FlowerTimelineEntry } from './flowerTimelineProjection';
import { readingMessage } from './flowerReadingMessageProjection';
import type { FlowerSurfaceCopy } from './copy';

type Message = Extract<FlowerTimelineEntry, { type: 'message' }>;
export type ReadingMessageOwner = Readonly<{
  document: ReturnType<typeof createFlowerReadingDocument>; parent: ReadingKey; node: ReadingNode; threadID: string; transport: FlowerReadingTransport;
  presentedText?: Accessor<string | undefined>;
}>;
const ReadingOwner = createContext<ReadingMessageOwner>();
export const useReadingMessageOwner = () => useContext(ReadingOwner);

export function FlowerReadingBody(props: {
  markdown: boolean; formatLabel: string; boundary: (direction: 'before' | 'after') => JSX.Element; footer?: JSX.Element; children: JSX.Element;
}) {
  const reading = useReadingMessageOwner();
  if (!reading) return props.children;
  const range = () => reading.node.textRange;
  const presentedText = () => reading.presentedText?.();
  return <Show when={range()} fallback={<>{props.children}<Show when={presentedText() !== undefined}>{props.boundary('after')}</Show></>}>
    {passage => <div class="flower-reading-text-range">
      <Show when={passage().start} keyed>{_offset => props.boundary('before')}</Show>
      <span data-flower-passage-text="">{presentedText() !== undefined
        ? <span class="flower-message-plain-text" data-flower-text-offset="0">{presentedText()}</span>
        : <For each={passage().parts}>{part => <span class="flower-message-plain-text" data-flower-text-offset={part.start}>{part.text}</span>}</For>}</span>
      <Show when={passage().end < passage().extent}>{props.boundary('after')}</Show>
      <Show when={props.markdown && passage().start === 0 && passage().end === passage().extent}>
        <button type="button" class="flower-history-body-control" onClick={() => reading.document.formatText(reading.parent, reading.node)}>{props.formatLabel}</button>
      </Show>
      {props.footer}
    </div>}
  </Show>;
}

export function FlowerReadingMessage(props: {
  threadID: string; document: ReturnType<typeof createFlowerReadingDocument>; parent: ReadingKey; node: ReadingNode;
  transport: FlowerReadingTransport; scroll: FlowerScrollTailController; copy: FlowerSurfaceCopy['chat']; presentedText?: Accessor<string | undefined>;
  render: (entry: Accessor<Message>) => JSX.Element;
}) {
  const entry = createMemo(() => readingMessage(props.threadID, props.node));
  const [opening, setOpening] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const revision = createMemo(() => props.node.revision);
  const detailsHash = createMemo(() => props.node.item?.deferred?.sha256 ?? props.node.hydratedDetailsHash);
  let pending: AbortController | undefined;
  const details = async (button?: HTMLElement) => {
    if (!props.node.item?.deferred || pending) return;
    const owner = new AbortController(); pending = owner;
    setFailed(false); setOpening(true);
    if (button) props.scroll.activateDisclosure(button);
    try { await props.document.hydrateDetails(props.parent, props.node, props.transport.details, owner.signal); }
    catch { if (!owner.signal.aborted) setFailed(true); }
    finally {
      if (pending === owner) {
        pending = undefined; setOpening(false);
        props.scroll.flushLayout(false);
        if (button?.isConnected) props.scroll.finishDisclosure(button);
      }
    }
  };
  createEffect(on([revision, detailsHash], () => {
    setOpening(false); setFailed(false);
    onCleanup(() => { pending?.abort(); pending = undefined; });
    if (props.node.item?.deferred?.steering && !props.node.item.steering) void details();
  }));
  const expandable = () => {
    const ref = props.node.item?.deferred;
    return ref && (!ref.steering || ref.context || ref.attachments || ref.references || ref.sources || ref.interaction || ref.goal || failed());
  };
  return <Show when={entry() || expandable()}><div class="flower-reading-message" data-flower-reading-item={props.node.key.id}>
    <ReadingOwner.Provider value={props}><Show when={entry()}>{value => props.render(value)}</Show></ReadingOwner.Provider>
    <Show when={expandable()}>
      <button type="button" class="flower-history-gap-button" aria-busy={opening()} onClick={event => void details(event.currentTarget)}>
        {failed() ? props.copy.history.failed : props.copy.history.expand}
      </button>
    </Show>
  </div></Show>;
}

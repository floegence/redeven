import type { createFlowerSendMotion } from './flowerSendMotion';
import { flowerLatestUserMessageID } from './composer/flowerInputHistory';
import { createFlowerToolHeadings } from './flowerToolHeadings';
import { For, Show, createEffect, createMemo, createSignal, onCleanup, type Accessor } from 'solid-js';
import { FileText } from '@floegence/floe-webapp-core/icons';
import { FlowerReadingBody, FlowerReadingMessage, useReadingMessageOwner } from './FlowerReadingMessage';
import { FlowerFinalAnswerFooter, resolveFinalAnswer } from './FlowerFinalAnswerFooter';
import { createFlowerFinalAnswerActionSubscriptions, createFlowerTurnEndSubscriptions } from './flowerPresentationSubscriptions';
import { FlowerConversationTimeline } from './FlowerConversationTimeline';
import { FlowerKeyedList } from './FlowerKeyedList';
import { belongsInReadingTail } from './flowerReadingTail';
import { createFlowerReadingProcess } from './createFlowerReadingProcess';
import { createFlowerTimelineProjection, type FlowerTimelineEntry } from './flowerTimelineProjection';
import type { FlowerTimelineReceipt } from './flowerTimelineReceipt';
import { createFlowerTurnDisclosureStore } from './flowerTurnDisclosure';
import { FlowerSequenceHeadingPart, FlowerToolSequenceNode } from './FlowerToolSequenceNode';
import { flowerActivityIdentity } from './flowerActivityIdentity';
import { flowerToolCallPreviewIdentity } from './toolCallPreview';
import { FlowerUserMessageActions, type UserMessageEditScope } from './chat/FlowerUserMessageActions';
import { FlowerQueuedMessage } from './chat/FlowerQueuedMessage';
import type { createFlowerReadingSession } from './flowerReadingSession';
import { readingRoot, type ReadingExecution, type ReadingKey, type ReadingNode } from './flowerReadingDocument';
import { createActivityFieldReader, pinnedActivityReader } from './activityFieldReader';
import type { PrivateActivityRow } from './privateActivityScope';
import { readingToolBlock } from './flowerReadingTool';
import { presentFlowerActivityItem } from './flowerActivityPresentation';
import type { FlowerScrollTailController } from './flowerScrollTail';
import type { FlowerActivityItem, FlowerSurfaceAdapter } from './contracts/flowerSurfaceContracts';
import type { FlowerSurfaceCopy } from './copy';
import { FlowerMarkdownBlock } from './chat/markdown/FlowerMarkdownBlock';
import { FlowerMessageBubble } from './chat/FlowerConversationPresentation';
import { isSettledPassage } from './chat/transcriptPassage';
import type { SideConversationAdapter } from './sideConversation';
import type { SideDetail } from './sideConversationObservation';
import { admittedMessageRequestKey } from './transportOutbox';

import type { createActivityReadQueue } from './activityReadQueue';
import { createFlowerHistoryBodies } from './flowerHistoryBodies';

export function FlowerSideReading(props: {
  activityReads: ReturnType<typeof createActivityReadQueue>;
  visible: Accessor<boolean>;
  renderTool?: (row: PrivateActivityRow) => import('solid-js').JSX.Element;
  renderImage: (src: string, name: string, messageID: string) => import('solid-js').JSX.Element;
  child: string; api: ReturnType<SideConversationAdapter['reading']>; session: ReturnType<typeof createFlowerReadingSession>; execution: Accessor<ReadingExecution | undefined>; view: SideDetail; copy: FlowerSurfaceCopy;
  editScope?: UserMessageEditScope;
  exportFile?: FlowerSurfaceAdapter['exportFile'];
  onError: (error: unknown) => void;
  runtimeID: string; clock: Accessor<number>;
  receipt: FlowerTimelineReceipt;
  sendMotion: ReturnType<typeof createFlowerSendMotion>;
  scroll: FlowerScrollTailController; tail:(marker:HTMLElement|undefined)=>void; published:(requestKey:string)=>void;
}) {
  const { session, execution } = props;
  const api = () => props.api;
  const queue = props.activityReads.scoped();
  const fields = createMemo(() => {
    const reader = createActivityFieldReader(api(), undefined, queue);
    onCleanup(reader.dispose);
    return reader;
  });
  const connection = () => props.view.observation.epoch;
  const bodies = createFlowerHistoryBodies({
    cache: () => props.view.cache, lifetime: () => props.view.lifetime,
    queue, connection, copy: () => props.copy, scroll: () => props.scroll, load: () => api().loadHistoryBody,
  });
  const project = createFlowerTimelineProjection();
  const liveEntries = createMemo(() => project(props.view.thread).filter(entry => entry.type !== 'input_request' && belongsInReadingTail(entry)));
  const process = createFlowerReadingProcess(session, () => props.view.thread, liveEntries);
  const choices = createFlowerTurnDisclosureStore();
  const reducedMotion = props.scroll.reducedMotionPreferred;
  const headings = createFlowerToolHeadings(() => props.copy, () => props.visible() && Boolean(execution()), reducedMotion, props.clock);
  const present = (item: FlowerActivityItem) => {
    const chat = props.copy.chat;
    return presentFlowerActivityItem(item, { tools: chat.toolActivity, webSearch: chat.webSearch, statuses: chat.toolStatuses,
      subagents: props.copy.subagents, goal: chat, terminal: { runCommand: chat.toolActivityRunCommand, readCommandOutput: chat.toolActivityReadCommandOutput,
        writeCommandInput: chat.toolActivityWriteCommandInput, terminateCommand: chat.toolActivityTerminateCommand } });
  };
  const heading = (item: Accessor<FlowerActivityItem>, confirmed: Accessor<boolean>) => headings.renderToolHeading(item, present, confirmed);
  const matchesExecution = (turn?: string, run?: string) => !!run && turn === execution()?.turn_id && run === execution()?.run_id;
  const toolRow = (item: Accessor<FlowerActivityItem>, confirmed: Accessor<boolean>) => (
    <div class={`flower-activity-inline-row flower-activity-inline-row-${item().status}`} data-flower-activity-status={item().status}>
      <div class="flower-activity-inline-line"><div class="flower-activity-inline-button flower-activity-inline-button-static">
        <FlowerSequenceHeadingPart>{heading(item, confirmed)}</FlowerSequenceHeadingPart>
      </div></div>
    </div>
  );
  const owner = () => { session.revision(); const o = session.current(); return o?.prepared && o.document.ready() ? o : undefined; };
  const latestUser = createMemo(() => flowerLatestUserMessageID(props.view.thread.messages) ?? owner()?.document.latestUserAtTail());
  const tailNode = createMemo(() => {
    const o = owner(), v = props.view;
    if (!o || session.failure() || execution() || v.current.activity === 'active' || !v.leaf || o.document.leaf() !== v.leaf || o.document.hasMore(readingRoot,'after') || v.openingActivityRevision !== v.thread.read_status.snapshot.activity_revision || v.opening.leaf_id !== v.leaf) return;
    const last = o.document.rows(readingRoot).at(-1);
    return last?.item && !last.item.deferred && (last.item.kind === 'user' || last.item.kind === 'assistant') ? last : undefined;
  });
  const liveFinalItems = createFlowerFinalAnswerActionSubscriptions(() => props.view.thread);
  const liveTurnEnds = createFlowerTurnEndSubscriptions(() => props.view.thread);
  const tailRef = (marker:HTMLElement) => { props.tail(marker); onCleanup(() => props.tail(undefined)); };
  const renderMessage = (entry:Accessor<MessageEntry>, parent?:ReadingKey, node?:Accessor<ReadingNode>) => {
    const message = () => entry().message;
    let shell!: HTMLDivElement;
    const [formatted, setFormatted] = createSignal(false);
    const reading = useReadingMessageOwner();
    bodies.observeMessageBody({threadID: () => props.child, message, element: () => shell, scroll: props.scroll, reading, enabled: props.visible});
    const finalItem = createMemo(() => {
      const m = message();
      if (m.role !== 'assistant') return () => false;
      if (reading) return () => reading.node.item?.final === true && reading.document.isLastFinalResponseItem(reading.parent, reading.node);
      return liveFinalItems(props.child, m.turn_id, m.run_id, m.id);
    });
    const Footer = () => <Show when={finalItem()()}>
      <FlowerFinalAnswerFooter answer={resolveFinalAnswer(message(), reading ? undefined : props.view.thread, reading, api().loadHistoryBody)} message={message()}
      title={props.view.thread.title} copy={props.copy} exportFile={props.exportFile} loadBody={api().loadHistoryBody} onError={props.onError}
      endedAt={reading ? reading.document.turn(reading.parent, reading.node.turn_id ?? '')?.ended_at
        : liveTurnEnds(props.child, message().turn_id)()} /></Show>;
    const range = () => node?.().textRange;
    const presented = () => node && process.presentedText(node());
    const complete = () => !node?.().item?.body || range()?.start === 0 && range()?.end === range()?.extent;
    const settled = () => isSettledPassage(message(), node?.());
    const edge = (direction: 'before' | 'after') => reading && bodies.readingBoundary(reading, props.scroll, direction, props.visible);
    return <div class={`flower-side-message flower-message-row flower-message-row-${message().role}`} data-role={message().role} data-flower-message-id={message().id}
      ref={element => {
        shell = element;
        if (message().role === 'user') props.sendMotion.bind(element, message().id);
        if (node) createEffect(() => {
          const item = node(), key = admittedMessageRequestKey(item.item?.kind, item.key.id);
          if (key && (message().content || message().blocks?.some(block => block.type === 'image' || block.type === 'file') || range()?.parts.some(part => part.text))) props.published(key);
        });
      }}>
      <Show when={message().role === 'user' && props.editScope?.editing(message().id)} fallback={
      <div class={`flower-message-block-stack flower-message-block-stack-${message().role}`}>
      <For each={message().blocks?.filter(block => block.type === 'image')}>{block => props.renderImage(block.src, block.alt || props.copy.attachments.preview, message().id)}</For>
      <FlowerMessageBubble user={message().role === 'user'} streaming={message().live} data-flower-selectable-passage={settled() ? '' : undefined}>
      <Show when={message().blocks?.some(block => block.type === 'file')}>
        <ul class="flower-side-files" aria-label={props.copy.attachments.listLabel}><For each={message().blocks}>{block => block.type === 'file' && <li><FileText class="h-3.5 w-3.5" aria-hidden="true"/>{block.name}</li>}</For></ul>
      </Show>
      <FlowerReadingBody boundary={edge}>
        <Show when={message().role === 'user' && !formatted()} fallback={<FlowerMarkdownBlock userLineBreaks={message().role === 'user'} content={presented() ?? message().content} streaming={message().live || presented() !== undefined}
          textSource={presented() === undefined ? message().text_source : undefined}
          footer={<Footer/>} codePreviews mediaLabels={props.copy.chat.media} mediaEnabled={false} diagramLabels={props.copy.chat.diagram}
          copyCodeLabel={props.copy.chat.copyCode} codeCopiedLabel={props.copy.chat.codeCopied}/>}><span class="flower-message-plain-text">{message().content}</span></Show>
      </FlowerReadingBody>
      <Show when={!reading && message().body_pending?.kind === 'text' && bodies.historyBodyState(props.child, message().id) === 'failed'}>
        {bodies.historyBodyControl(() => props.child, () => message().id)}
      </Show>
      <For each={message().references}>{ref => ref.kind === 'text' && ref.text && <blockquote>{ref.text}</blockquote>}</For>
      </FlowerMessageBubble>
      <Show when={message().role === 'user'}>
        <FlowerUserMessageActions id={message().id} createdAt={message().created_at_ms} labels={props.copy.chat}
          original={parent && node && node().item?.body ? signal => owner()!.document.textForAction(parent,node(),api().loadHistoryBody,signal)
            : !message().body_pending && message().content ? () => message().content : undefined} copyPending={Boolean(message().body_pending)}
          formatted={formatted()} toggle={message().content || node?.().item?.body ? () => {
            if (parent && node && range()) owner()!.document.formatText(parent,node());
            setFormatted(value => !value);
          } : undefined} formatPending={!complete()} editing={props.editScope?.actions(entry(), latestUser() === message().id)} onError={props.onError}/>
      </Show>
      <Show when={node && node() === tailNode() && settled() && complete() && (message().content || range()?.extent)}><div ref={tailRef} aria-hidden="true" style={{height:'1px'}}/></Show>
      </div>
      }>{props.editScope!.editor()}</Show>
    </div>;
  };
  type MessageEntry = Extract<FlowerTimelineEntry, {type: 'message'}>;
  const activityBody = (entry: Accessor<MessageEntry>) => <FlowerKeyedList each={entry().blocks} identity={block => block.key}>{block => {
    const tools = () => { const value = block(); return value.type === 'activity' ? value.block.items : []; };
    const preview = () => { const value = block(); return value.type === 'tool_preview' ? value.block : undefined; };
    return <><FlowerKeyedList each={tools()} identity={item => item.item_id}>{item => <FlowerToolSequenceNode tool nodeKey={flowerActivityIdentity({
        threadID: props.child, turnID: entry().message.turn_id, runID: entry().message.run_id, itemID: item().item_id,
      })}>{props.renderTool ? props.renderTool({threadID: props.child, connection, item, messageID: () => entry().message.id,
        timeline: () => { const row = block(); if (row.type !== 'activity') throw new Error('Tool owner changed.'); return row.block; },
        confirmed: () => matchesExecution(entry().message.turn_id, entry().message.run_id), reader: fields(), scroll: props.scroll, renderImage: props.renderImage})
        : toolRow(item, () => matchesExecution(entry().message.turn_id, entry().message.run_id))}</FlowerToolSequenceNode>}</FlowerKeyedList>
      <Show when={preview()}>{value => <FlowerToolSequenceNode tool nodeKey={flowerToolCallPreviewIdentity(value().call)}>
        {headings.argumentPreviewRow(value, () => matchesExecution(value().call.turn_id, value().call.run_id))}
      </FlowerToolSequenceNode>}</Show></>;
  }}</FlowerKeyedList>;
  const renderEntry = (entry: Accessor<MessageEntry>, parent?: ReadingKey, node?: Accessor<ReadingNode>) => {
    const onlyActivity = () => entry().blocks.length > 0 && entry().blocks.every(block => block.type === 'activity' || block.type === 'tool_preview');
    return <Show when={onlyActivity()} fallback={renderMessage(entry, parent, node)}>{activityBody(entry)}</Show>;
  };
  const activity = process.timelineProps({entry: renderEntry,
    tool: item => heading(item, () => Boolean(execution())), preview: headings.argumentPreviewHeading});
  return <FlowerConversationTimeline session={session} process={process} bodies={bodies} chat={props.copy.chat}
    activeExecution={execution()} published={o => ({activity, renderNode: (parent, node) => {
        if (!node().tool) return <FlowerReadingMessage threadID={props.child} document={o.document} parent={parent} node={node()} scroll={props.scroll} transport={o.api} copy={props.copy.chat} presentedText={() => process.presentedText(node())} render={entry => renderEntry(entry,parent,node)}/>;
        const item = createMemo(() => process.toolTitle(node()));
        const confirmed = () => matchesExecution(node().turn_id, node().run_id);
        if (!props.renderTool || !api().loadActivityStructure) return toolRow(item, confirmed);
        const revision = createMemo(() => node().revision);
        const reader = createMemo(() => pinnedActivityReader(fields(), { parent, generation: o.document.generation(), revision: revision() }));
        return props.renderTool({threadID: props.child, connection, messageID: () => node().key.id,
          timeline: () => readingToolBlock(props.child, node(), item()), item, node, confirmed, scroll: props.scroll, renderImage: props.renderImage,
          get reader() { return reader(); }});
    }})}
    entries={process.remainingTail()} thread={props.view.thread} scope="private" receipt={props.receipt}
    runtimeID={props.runtimeID} liveConfirmed={() => Boolean(execution())} choices={choices} scroll={props.scroll} clock={props.clock}
    failureNoticeVisible={Boolean(props.view.thread.error)} visible={props.visible} renderEntry={entry => {
      const message = () => { const row = entry(); return row.type === 'message' ? row : undefined; };
      const queued = () => { const row = entry(); return row.type === 'queued_turn' ? row : undefined; };
      createEffect(() => {
        const key = queued()?.turn.request_key;
        if (key) props.published(key);
      });
      return <><Show when={message()}>{value => renderEntry(value)}</Show>
        <Show when={queued()}>{value => <FlowerQueuedMessage entry={value()} label={props.copy.chat.pendingQueued} />}</Show></>;
    }} />;
}

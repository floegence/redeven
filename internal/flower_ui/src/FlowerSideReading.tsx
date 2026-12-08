import { createFlowerToolHeadings, formatActivityDuration } from './flowerToolHeadings';
import { createFlowerMotionPreference } from './flowerMotionPreference';
import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount, untrack, type Accessor } from 'solid-js';
import { FileText } from '@floegence/floe-webapp-core/icons';
import { FlowerReadingMessage, FlowerReadingRangeBody, useReadingMessageOwner } from './FlowerReadingMessage';
import { FlowerReadingTimeline } from './FlowerReadingTimeline';
import { FlowerKeyedList } from './FlowerKeyedList';
import { belongsInReadingTail } from './flowerReadingTail';
import { createFlowerReadingProcess } from './createFlowerReadingProcess';
import { createFlowerTimelineProjection, type FlowerTimelineEntry } from './flowerTimelineProjection';
import { FlowerThinkingDisclosure } from './FlowerThinkingDisclosure';
import { FlowerTurnTimeline } from './FlowerTurnTimeline';
import { createFlowerTurnDisclosureStore } from './flowerTurnDisclosure';
import { FlowerSequenceHeadingPart, FlowerToolSequenceNode } from './FlowerToolSequenceNode';
import { flowerActivityIdentity } from './flowerActivityIdentity';
import { flowerToolCallPreviewIdentity } from './toolCallPreview';
import { FlowerQueuedMessage } from './chat/FlowerQueuedMessage';
import { createFlowerReadingSession } from './flowerReadingSession';
import { readingRoot, type ReadingKey, type ReadingNode } from './flowerReadingDocument';
import { createActivityFieldReader, pinnedActivityReader } from './activityFieldReader';
import type { PrivateActivityRow } from './privateActivityScope';
import { readingToolBlock, readingToolHeading, readingToolTitle } from './flowerReadingTool';
import { presentFlowerActivityItem } from './flowerActivityPresentation';
import type { FlowerScrollTailController } from './flowerScrollTail';
import type { FlowerActivityItem, FlowerChatMessage } from './contracts/flowerSurfaceContracts';
import type { FlowerSurfaceCopy } from './copy';
import { FlowerMarkdownBlock } from './chat/markdown/FlowerMarkdownBlock';
import { FlowerMessageBubble } from './chat/FlowerConversationPresentation';
import { isSettledPassage } from './chat/transcriptPassage';
import type { SideConversationAdapter } from './sideConversation';
import type { SideDetail } from './sideConversationObservation';
import { admittedMessageRequestKey } from './transportOutbox';

function BodyEdge(props: {direction:'before'|'after'; scroll:FlowerScrollTailController; copy:FlowerSurfaceCopy; load:(signal:AbortSignal)=>Promise<void>}) {
  let marker!: HTMLButtonElement;
  const controller = new AbortController();
  const [failed, setFailed] = createSignal(false);
  let busy = false;
  const read = async () => {
    if (busy) return;
    busy = true; setFailed(false);
    try { await props.load(controller.signal); }
    catch { if (!controller.signal.aborted) setFailed(true); }
    finally { busy = false; }
  };
  onMount(() => {
    const observer = new IntersectionObserver(records => {
      if (!failed() && records.some(record => record.isIntersecting)) void read();
    }, {root:props.scroll.viewport(),rootMargin:'160px 0px'});
    observer.observe(marker); onCleanup(() => observer.disconnect());
  });
  onCleanup(() => controller.abort());
  return <button ref={marker} type="button" class="flower-history-gap-button" onClick={() => void read()}>
    {failed() ? props.copy.chat.history.failed : props.direction === 'before' ? props.copy.chat.history.older : props.copy.chat.history.newer}
  </button>;
}

export function FlowerSideReading(props: {
  renderTool?: (row: PrivateActivityRow) => import('solid-js').JSX.Element;
  renderImage: (src: string, name: string, messageID: string) => import('solid-js').JSX.Element;
  parent: string; child: string; api: SideConversationAdapter; view: SideDetail; copy: FlowerSurfaceCopy;
  runtimeID: string; clock: Accessor<number>;
  scroll: FlowerScrollTailController; tail:(marker:HTMLElement|undefined)=>void; published:(requestKey:string)=>void;
}) {
  // Observer frames replace the detail snapshot, not the identity of its reader.
  const child = createMemo(() => props.child);
  const api = createMemo(() => props.api.reading(props.parent,child()));
  const fields = createMemo(() => {
    const reader = createActivityFieldReader(api());
    onCleanup(reader.dispose);
    return reader;
  });
  const connection = () => props.view.observation.epoch;
  const execution = () => {
    const v = props.view.current;
    return v.activity === 'active' && v.run_id && v.turn_id ? {turn_id:v.turn_id,run_id:v.run_id,status:props.view.thread.status} : undefined;
  };
  const session = createFlowerReadingSession(child, api, props.scroll, () => props.api, execution);
  const project = createFlowerTimelineProjection();
  const liveEntries = createMemo(() => project(props.view.thread).filter(belongsInReadingTail));
  const process = createFlowerReadingProcess(session, () => props.view.thread, liveEntries, execution);
  const choices = createFlowerTurnDisclosureStore();
  const reducedMotion = createFlowerMotionPreference();
  const headings = createFlowerToolHeadings(() => props.copy, () => Boolean(execution()), reducedMotion, props.clock);
  const present = (item: FlowerActivityItem) => {
    const chat = props.copy.chat;
    return presentFlowerActivityItem(item, { tools: chat.toolActivity, webSearch: chat.webSearch, statuses: chat.toolStatuses,
      subagents: props.copy.subagents, goal: chat, terminal: { runCommand: chat.toolActivityRunCommand, readCommandOutput: chat.toolActivityReadCommandOutput,
        writeCommandInput: chat.toolActivityWriteCommandInput, terminateCommand: chat.toolActivityTerminateCommand } });
  };
  const heading = (item: Accessor<FlowerActivityItem>, confirmed: Accessor<boolean>) => headings.renderToolHeading(item, present, undefined, confirmed);
  const matchesExecution = (turn?: string, run?: string) => !!run && turn === execution()?.turn_id && run === execution()?.run_id;
  const toolRow = (item: Accessor<FlowerActivityItem>, confirmed: Accessor<boolean>) => (
    <div class={`flower-activity-inline-row flower-activity-inline-row-${item().status}`} data-flower-activity-status={item().status}>
      <div class="flower-activity-inline-line"><div class="flower-activity-inline-button flower-activity-inline-button-static">
        <FlowerSequenceHeadingPart>{heading(item, confirmed)}</FlowerSequenceHeadingPart>
      </div></div>
    </div>
  );
  const opening = createMemo(() => props.view.opening);
  createEffect(() => { const page = opening(); untrack(() => session.acceptOpening(page,props.view.current)); });
  createEffect(() => session.observe(props.child,props.view.leaf,Boolean(execution())));
  const owner = () => { session.revision(); const o = session.current(); return o?.prepared && o.document.ready() ? o : undefined; };
  const tailNode = createMemo(() => {
    const o = owner(), v = props.view;
    if (!o || session.failure() || execution() || v.current.activity === 'active' || !v.leaf || o.document.leaf() !== v.leaf || o.document.hasMore(readingRoot,'after') || v.openingActivityRevision !== v.thread.read_status.snapshot.activity_revision || v.opening.leaf_id !== v.leaf) return;
    const last = o.document.rows(readingRoot).at(-1);
    return last?.item && !last.item.deferred && (last.item.kind === 'user' || last.item.kind === 'assistant') ? last : undefined;
  });
  const tailRef = (marker:HTMLElement) => { props.tail(marker); onCleanup(() => props.tail(undefined)); };
  const renderMessage = (message:Accessor<FlowerChatMessage>, parent?:ReadingKey, node?:Accessor<ReadingNode>) => {
    const range = () => node?.().textRange;
    const complete = () => !node?.().item?.body || range()?.start === 0 && range()?.end === range()?.extent;
    const settled = () => isSettledPassage(message(), node?.());
    const edge = (direction:'before'|'after') => parent && node && <BodyEdge direction={direction} scroll={props.scroll} copy={props.copy} load={signal => owner()!.document.hydrateText(parent,node(),api().loadHistoryBody,signal,direction)}/>;
    return <div class={`flower-side-message flower-message-row flower-message-row-${message().role}`} data-role={message().role}
      ref={() => { if (node) createEffect(() => {
        const item = node(), key = admittedMessageRequestKey(item.item?.kind,item.key.id);
        if (key && (message().content || message().blocks?.some(block => block.type === 'image' || block.type === 'file') || range()?.parts.some(part => part.text))) props.published(key);
      }); }}>
      <div class={`flower-message-block-stack flower-message-block-stack-${message().role}`}>
      <For each={message().blocks?.filter(block => block.type === 'image')}>{block => props.renderImage(block.src, block.alt || props.copy.attachments.preview, message().id)}</For>
      <FlowerMessageBubble user={message().role === 'user'} streaming={message().live} data-flower-selectable-passage={settled() ? '' : undefined}>
      <Show when={message().blocks?.some(block => block.type === 'file')}>
        <ul class="flower-side-files" aria-label={props.copy.attachments.listLabel}><For each={message().blocks}>{block => block.type === 'file' && <li><FileText class="h-3.5 w-3.5" aria-hidden="true"/>{block.name}</li>}</For></ul>
      </Show>
      <Show when={range()} fallback={<Show when={message().role === 'user'} fallback={<FlowerMarkdownBlock content={message().content} streaming={message().live} htmlPreviews={false} mediaEnabled={false} diagramLabels={props.copy.chat.diagram} copyCodeLabel={props.copy.chat.copyCode} codeCopiedLabel={props.copy.chat.codeCopied}/>}><span class="flower-message-plain-text">{message().content}</span></Show>}>
        <FlowerReadingRangeBody markdown={message().role !== 'user'} formatLabel={props.copy.chat.history.expand} boundary={edge} />
      </Show>
      <For each={message().references}>{ref => ref.kind === 'text' && ref.text && <blockquote>{ref.text}</blockquote>}</For>
      </FlowerMessageBubble>
      <Show when={node && node() === tailNode() && settled() && complete() && (message().content || range()?.extent)}><div ref={tailRef} aria-hidden="true" style={{height:'1px'}}/></Show>
      </div>
    </div>;
  };
  const thoughtLabel = (message: FlowerChatMessage) => message.live && matchesExecution(message.turn_id, message.run_id) ? props.copy.chat.thinkingActiveLabel : props.copy.chat.thinkingLabel;
  type MessageEntry = Extract<FlowerTimelineEntry, {type: 'message'}>;
  const thinkingBody = (content: Accessor<string>) => {
    const reading = useReadingMessageOwner();
    if (!reading) return <span class="flower-message-plain-text">{content()}</span>;
    const readBody = api().loadHistoryBody;
    const boundary = (direction: 'before' | 'after') => <BodyEdge direction={direction} scroll={props.scroll} copy={props.copy}
      load={signal => reading.document.hydrateText(reading.parent, reading.node, readBody, signal, direction)} />;
    return <Show when={reading.node.item?.body} fallback={<span class="flower-message-plain-text">{content()}</span>}>
      <Show when={reading.node.textRange} fallback={boundary('after')}>
        <FlowerReadingRangeBody markdown={false} formatLabel={props.copy.chat.history.expand} boundary={boundary} />
      </Show>
    </Show>;
  };
  const activityBody = (entry: Accessor<MessageEntry>) => <FlowerKeyedList each={entry().blocks} identity={block => block.key}>{block => {
    const thought = () => { const value = block(); return value.type === 'content' && value.block_type === 'thinking' ? value : undefined; };
    const tools = () => { const value = block(); return value.type === 'activity' ? value.block.items : []; };
    const preview = () => { const value = block(); return value.type === 'tool_preview' ? value.block : undefined; };
    return <><Show when={thought()}>{value => <FlowerToolSequenceNode nodeKey={value().key}><FlowerThinkingDisclosure contentID={value().key} content={() => value().content}
      live={() => Boolean(entry().message.live)} liveConfirmed={() => matchesExecution(entry().message.turn_id, entry().message.run_id)} scroll={props.scroll}
      elapsed={() => {
        const message = entry().message, timing = message.thinking_timing;
        if (!timing) return message.live ? '' : props.copy.chat.thinkingTimingUnavailable;
        const end = timing.ended_at_ms ?? (message.live && matchesExecution(message.turn_id, message.run_id) ? props.clock() : undefined);
        return end === undefined ? props.copy.chat.thinkingTimingUnavailable : end <= timing.started_at_ms ? '<1ms' : formatActivityDuration(end - timing.started_at_ms);
      }}
      reducedMotion={reducedMotion}
      label={() => thoughtLabel(entry().message)} expandLabel={() => props.copy.chat.expandThinking} collapseLabel={() => props.copy.chat.collapseThinking}
      contentBody={() => thinkingBody(() => value().content)} /></FlowerToolSequenceNode>}</Show>
      <FlowerKeyedList each={tools()} identity={item => item.item_id}>{item => <FlowerToolSequenceNode tool nodeKey={flowerActivityIdentity({
        threadID: props.child, turnID: entry().message.turn_id, runID: entry().message.run_id, itemID: item().kind === 'tool' && item().tool_id || item().item_id,
      })}>{props.renderTool ? props.renderTool({threadID: props.child, connection, item, messageID: () => entry().message.id,
        timeline: () => { const row = block(); if (row.type !== 'activity') throw new Error('Tool owner changed.'); return row.block; },
        confirmed: () => matchesExecution(entry().message.turn_id, entry().message.run_id), reader: fields(), scroll: props.scroll, renderImage: props.renderImage})
        : toolRow(item, () => matchesExecution(entry().message.turn_id, entry().message.run_id))}</FlowerToolSequenceNode>}</FlowerKeyedList>
      <Show when={preview()}>{value => <FlowerToolSequenceNode tool nodeKey={flowerToolCallPreviewIdentity(value().call)}>
        {headings.argumentPreviewRow(value, () => matchesExecution(value().call.turn_id, value().call.run_id))}
      </FlowerToolSequenceNode>}</Show></>;
  }}</FlowerKeyedList>;
  const activity = process.timelineProps({entry: activityBody, thought: message => headings.thinkingHeading(message, () => matchesExecution(message().turn_id, message().run_id)),
    tool: item => heading(item, () => Boolean(execution())), preview: headings.argumentPreviewHeading});
  const renderEntry = (entry: Accessor<MessageEntry>, parent?: ReadingKey, node?: Accessor<ReadingNode>) => {
    const onlyActivity = () => entry().blocks.length > 0 && entry().blocks.every(block => block.type === 'activity' || block.type === 'tool_preview'
      || block.type === 'content' && block.block_type === 'thinking');
    return <Show when={onlyActivity()} fallback={renderMessage(() => entry().message, parent, node)}>{activityBody(entry)}</Show>;
  };
  return <div class="flower-transcript-flow" data-flower-process-continuation={process.followsEmptyProcess() || undefined}>
    <Show when={session.failure()}><p role="alert" class="flower-side-notice">{props.copy.chat.history.failed}</p></Show>
    <Show when={owner()} keyed>{o => <FlowerReadingTimeline document={o.document} revision={session.revision} scroll={props.scroll} copy={props.copy.chat} activeExecution={execution()} {...activity}
      renderBodyBoundary={(parent,node,direction) => <BodyEdge direction={direction} scroll={props.scroll} copy={props.copy} load={signal => o.document.hydrateText(parent,node,api().loadHistoryBody,signal,direction)}/>}
      renderToolPreview={(preview, owner) => heading(() => ({ ...readingToolHeading(preview().item_id, preview()), started_at_unix_ms: preview().started_at_unix_ms, ended_at_unix_ms: preview().ended_at_unix_ms }), () => matchesExecution(owner().turn_id, owner().run_id))}
      renderNode={(parent,node) => {
        if (!node().tool) return <FlowerReadingMessage threadID={props.child} document={o.document} parent={parent} node={node()} scroll={props.scroll} transport={o.api} copy={props.copy.chat} render={entry => renderEntry(entry,parent,node)}/>;
        const item = createMemo(() => readingToolTitle(node()));
        const confirmed = () => matchesExecution(node().turn_id, node().run_id);
        if (!props.renderTool || !api().loadActivityStructure) return toolRow(item, confirmed);
        return <Show when={node().revision} keyed>{revision => props.renderTool!({threadID: props.child, connection, messageID: () => node().key.id,
          timeline: () => readingToolBlock(props.child, node(), item()), item, node, confirmed, scroll: props.scroll, renderImage: props.renderImage,
          reader: pinnedActivityReader(fields(), {parent, generation: o.document.generation(), revision})})}</Show>;
      }}/>}</Show>
    <FlowerTurnTimeline entries={process.remainingTail()} thread={props.view.thread} publishedRuns={process.publishedRuns()} scope="private"
      runtimeID={props.runtimeID} liveConfirmed={() => Boolean(execution())} choices={choices} scroll={props.scroll} reducedMotion={reducedMotion} clock={props.clock}
      copy={props.copy.chat.turnProcess} errorStatusLabel={props.copy.chat.toolStatuses.error} failureNoticeVisible={Boolean(props.view.thread.error)}
      visible={() => !document.hidden} renderEntry={entry => {
      const message = () => { const row = entry(); return row.type === 'message' ? row : undefined; };
      const queued = () => { const row = entry(); return row.type === 'queued_turn' ? row : undefined; };
      createEffect(() => {
        const key = queued()?.turn.request_key;
        if (key) props.published(key);
      });
      return <><Show when={message()}>{value => renderEntry(value)}</Show>
        <Show when={queued()}>{value => <FlowerQueuedMessage entry={value()} label={props.copy.chat.pendingQueued} />}</Show></>;
    }} />
  </div>;
}

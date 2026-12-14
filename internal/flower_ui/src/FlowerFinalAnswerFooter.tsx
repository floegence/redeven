import { Show, createSignal, onCleanup } from 'solid-js';
import { Button, Dialog } from '@floegence/floe-webapp-core/ui';
import { Check, Code, Copy } from '@floegence/floe-webapp-core/icons';
import type { FlowerChatMessage, FlowerSurfaceAdapter, FlowerThreadSnapshot } from './contracts/flowerSurfaceContracts';
import type { FlowerSurfaceCopy } from './copy';
import type { ReadingMessageOwner } from './FlowerReadingMessage';
import { readingMessage } from './flowerReadingMessageProjection';
import { contentBlocksFromMessage, type FlowerRenderableMessageBlock } from './flowerTimelineProjection';
import { inputResponseVisibleText } from './inputResponse';
import { flowerMessageTextForCopy } from './chat/markdown/flowerCitations';
import { downloadFlowerAnswer, flowerAnswerHTML } from './chat/markdown/flowerAnswerExport';
import { writeTextToClipboard } from './clipboard';
import { FlowerAnswerActions } from './FlowerAnswerActions';

type FinalAnswerActionPart = Readonly<{
  message: FlowerChatMessage;
  blocks: readonly FlowerRenderableMessageBlock[];
  reading?: ReadingMessageOwner;
}>;
export type FinalAnswerAction = Readonly<{
  parts: readonly FinalAnswerActionPart[];
  complete: boolean;
  bodyPending: boolean;
}>;

export const flowerMessageCopyText = (message: FlowerChatMessage, blocks: readonly FlowerRenderableMessageBlock[], hidden?: string): string => {
  if (message.role === 'user' && message.content && !blocks.some(block => block.type === 'input_response')) return message.content;
  const blockText = blocks
    .flatMap((block) => (
      block.type === 'content' && block.block_type !== 'thinking'
        ? [message.role === 'user' ? block.content : block.content.trim()]
        : block.type === 'input_response'
          ? [inputResponseVisibleText(block.block, hidden)]
        : []
    ))
    .filter(Boolean)
    .join('\n\n');
  const text = blockText || message.content;
  return message.role === 'assistant' ? flowerMessageTextForCopy(text).trim() : text;
};

export const readActionMessage = async (owner: ReadingMessageOwner, signal: AbortSignal, includeSources: boolean, loadBody: FlowerSurfaceAdapter['loadHistoryBody']) => {
  const { parent, node, threadID, document, transport } = owner;
  const item = node.item;
  if (!item || item.body && !loadBody) throw new Error('Reading source is unavailable.');
  const generation = document.generation();
  const text = item.body && loadBody
    ? await document.textForAction(parent, node, loadBody, signal)
    : node.textRange && node.textRange.start === 0 && node.textRange.end === node.textRange.extent
      ? node.textRange.parts.map(part => part.text).join('')
      : item.text ?? '';
  const details = includeSources && item.deferred?.sources ? await transport.details(threadID, {
    parent, item_id: node.key.id, revision: node.revision, generation, sha256: item.deferred.sha256,
  }, signal) : undefined;
  signal.throwIfAborted();
  if (owner.node.revision !== node.revision || owner.document !== document || document.generation() !== generation) throw new Error('Reading source changed.');
  const result = readingMessage(threadID, { ...node, item: { ...item, ...details, text, body: undefined } });
  if (!result) throw new Error('Reading message is unavailable.');
  return result;
};

// Resolve only the canonical final boundary, never the last visible prose row.
export function resolveFinalAnswer(current: FlowerChatMessage, currentThread: FlowerThreadSnapshot | null | undefined,
  reading: ReadingMessageOwner | undefined, loadBody: FlowerSurfaceAdapter['loadHistoryBody']): FinalAnswerAction {
  if (reading) {
    const response = reading.document.finalResponseItems(reading.parent, current.turn_id ?? '', current.run_id ?? '');
    if (!response) return { parts: [], complete: false, bodyPending: true };
    const parts = response.items.flatMap(node => {
      const entry = readingMessage(reading.threadID, node);
      return entry ? [{ message: entry.message, blocks: entry.blocks, reading: { ...reading, node } }] : [];
    });
    const complete = response.complete && parts.length === response.items.length;
    const bodyPending = !complete || parts.some(part => part.message.body_pending?.kind === 'text'
      && (!part.reading.node.item?.body || !loadBody));
    return { parts, complete, bodyPending };
  }
  const turn = currentThread?.turns?.find(value => value.turn_id === current.turn_id && value.run_id === current.run_id);
  const itemIDs = turn?.final_item_ids ?? [];
  const parts = itemIDs.flatMap(id => {
    const item = currentThread?.messages.find(value => value.id === id);
    return item ? [{ message: item, blocks: contentBlocksFromMessage(currentThread?.thread_id ?? '', item) }] : [];
  });
  const complete = Boolean(turn?.final_boundary_complete && itemIDs.length && parts.length === itemIDs.length);
  const bodyPending = !complete || parts.some(part => part.message.body_pending?.kind === 'text');
  return { parts, complete, bodyPending };
}

export function FlowerFinalAnswerFooter(props: {
  answer?: FinalAnswerAction; message: FlowerChatMessage; title?: string; endedAt?: string; copy: FlowerSurfaceCopy;
  loadBody: FlowerSurfaceAdapter['loadHistoryBody']; exportFile?: FlowerSurfaceAdapter['exportFile']; onError: (error: unknown) => void;
  forkBusy?: boolean; onFork?: () => void;
}) {
  const timestamp = () => {
    const end = Date.parse(props.endedAt ?? '');
    return Number.isFinite(end) ? end : props.message.created_at_ms;
  };
  const lifetime = new AbortController();
  type CopyTarget = 'message' | 'markdown';
  const [copying, setCopying] = createSignal<CopyTarget>();
  const [copied, setCopied] = createSignal<CopyTarget>();
  const [original, setOriginal] = createSignal<string>();
  const [opening, setOpening] = createSignal(false);
  let timer: number | undefined;
  onCleanup(() => { lifetime.abort(); clearTimeout(timer); });
  const readFinalAnswer = async (signal: AbortSignal, includeSources: boolean) => {
    const answer = props.answer;
    if (!answer?.complete || answer.bodyPending) throw new Error('The complete answer is not available.');
    const parts: FinalAnswerActionPart[] = [];
    for (const part of answer.parts) {
      const item = part.reading?.node.item;
      const full = part.reading && (item?.body || includeSources && item?.deferred?.sources)
        ? await readActionMessage(part.reading, signal, includeSources, props.loadBody) : undefined;
      parts.push(full ? { ...part, message: full.message, blocks: full.blocks } : part);
    }
    signal.throwIfAborted();
    return parts;
  };
  const answerBlocks = (parts: FinalAnswerActionPart[]) => parts.flatMap(part => {
    const current = (part.message.blocks ?? []).flatMap(value => value.type === 'markdown' || value.type === 'text' ? [value] : []);
    if (current.length) return current;
    return part.message.content ? [{ type: 'markdown' as const, content: part.message.content, sources: part.message.sources }] : [];
  });
  const copyText = (parts: FinalAnswerActionPart[]) => parts
    .map(part => flowerMessageCopyText(part.message, part.blocks, props.copy.chat.inputRequestAnswerHidden))
    .filter(Boolean).join('\n\n');
  const showOriginal = async () => {
    if (opening() || props.answer?.bodyPending) return;
    setOpening(true);
    try {
      const parts = await readFinalAnswer(lifetime.signal, false);
      lifetime.signal.throwIfAborted();
      setOriginal(answerBlocks(parts).map(block => block.content ?? '').join('\n\n'));
    } catch (error) { if (!lifetime.signal.aborted) props.onError(error); }
    finally { if (!lifetime.signal.aborted) setOpening(false); }
  };
  const copy = async (target: CopyTarget) => {
    if (copying() || props.answer?.bodyPending) return;
    setCopying(target);
    try {
      const content = target === 'markdown' ? original() : copyText(await readFinalAnswer(lifetime.signal, false));
      lifetime.signal.throwIfAborted();
      if (!content) return;
      await writeTextToClipboard(content);
      if (lifetime.signal.aborted) return;
      setCopied(target);
      clearTimeout(timer);
      timer = window.setTimeout(() => setCopied(undefined), 1600);
    } catch (error) { if (!lifetime.signal.aborted) props.onError(error); }
    finally { if (!lifetime.signal.aborted) setCopying(undefined); }
  };
  const exportAnswer = async () => {
    try {
      const parts = await readFinalAnswer(lifetime.signal, true);
      lifetime.signal.throwIfAborted();
      const blocks = answerBlocks(parts);
      const html = flowerAnswerHTML({
        content: blocks.length ? '' : copyText(parts), blocks, sources: parts.flatMap(part => part.message.sources ?? []),
        title: props.title || 'Flower', timestamp: timestamp(), sourcesLabel: props.copy.chat.citationSources,
        unavailableLabel: props.copy.chat.citationUnavailable,
      });
      await downloadFlowerAnswer(html, timestamp(), props.exportFile);
      return true;
    } catch (error) {
      if (!lifetime.signal.aborted) props.onError(error);
      return false;
    }
  };
  const copyLabel = () => copied() === 'message' ? props.copy.chat.messageCopied : props.copy.chat.copyMessage;
  return <>
    <Show when={original() !== undefined}>
      <Dialog open onOpenChange={open => { if (!open) setOriginal(undefined); }} title={props.copy.chat.viewOriginal}
        closeLabel={props.copy.computer.close} presentation="dialog" class="flower-answer-original-dialog"
        footer={<Button variant="outline" size="sm" loading={copying() === 'markdown'} onClick={() => void copy('markdown')}>
          {copied() === 'markdown' ? props.copy.chat.messageCopied : props.copy.chat.copyMarkdown}
        </Button>}>
        <pre class="flower-answer-original" tabindex="0">{original()}</pre>
      </Dialog>
    </Show>
    <FlowerAnswerActions timestamp={timestamp()} settled={props.message.status === 'complete' && !props.message.live}
      originalButton={<button type="button" class="flower-answer-action" aria-haspopup="dialog" aria-expanded={original() !== undefined}
        title={props.copy.chat.viewOriginal} aria-label={props.copy.chat.viewOriginal} aria-busy={opening()} aria-disabled={opening() || undefined}
        disabled={!props.answer?.complete || props.answer.bodyPending} onClick={() => void showOriginal()}>
        <Code aria-hidden="true" />
      </button>}
      copyButton={<button type="button" class="flower-message-action flower-message-copy-button flower-message-copy-button-assistant"
        aria-label={copyLabel()} title={copyLabel()} data-copied={copied() === 'message'} aria-busy={copying() === 'message'} disabled={copying() === 'message'}
        aria-disabled={(props.answer?.bodyPending ?? true) || undefined} onClick={event => {
          event.preventDefault(); event.stopPropagation(); void copy('message');
        }}>
        <Copy class="flower-message-copy-icon flower-message-copy-icon-idle h-3.5 w-3.5"/>
        <Check class="flower-message-copy-icon flower-message-copy-icon-copied h-3.5 w-3.5"/>
      </button>}
      bodyPending={props.answer?.bodyPending ?? true} exportLabel={props.copy.chat.exportAnswerHTML} exportedLabel={props.copy.chat.answerExported}
      forkLabel={props.copy.chat.forkFromAnswer} forkBusyLabel={props.copy.threadList.forkCreating} forkBusy={Boolean(props.forkBusy)}
      onFork={props.onFork} onExport={exportAnswer} />
  </>;
}

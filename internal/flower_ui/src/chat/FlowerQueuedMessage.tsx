import { Show, type Accessor, type JSX } from 'solid-js';
import type { FlowerRenderableMessageBlock, FlowerTimelineEntry } from '../flowerTimelineProjection';
import { FlowerMessageTime } from '../FlowerMessageTime';
import { FlowerUserMessageBody } from './FlowerUserMessageBody';

type Attachment = Extract<FlowerRenderableMessageBlock, { type: 'image' | 'file' }>;

export function FlowerQueuedMessage(props: {
  entry: Extract<FlowerTimelineEntry, { type: 'queued_turn' }>;
  label: string;
  renderAttachment?: (block: Accessor<Attachment>) => JSX.Element;
  references?: JSX.Element;
  hasReferences?: boolean;
}) {
  const turn = () => props.entry.turn;
  const renderBlock = (block: Accessor<FlowerRenderableMessageBlock>) => {
    const content = () => { const part = block(); return part.type === 'content' ? part : undefined; };
    const attachment = () => { const part = block(); return part.type === 'image' || part.type === 'file' ? part : undefined; };
    return <Show when={content()} fallback={<Show when={attachment()}>{part => props.renderAttachment
      ? props.renderAttachment(part) : <span class="flower-message-plain-text">{attachmentName(part())}</span>}</Show>}>
      {part => <div class="flower-message-bubble flower-message-bubble-framed flower-message-bubble-user flower-queued-turn-bubble">
        <span class="flower-message-plain-text">{part().content}</span>
      </div>}
    </Show>;
  };
  return <div class="flower-message-row flower-message-row-user flower-queued-turn-row"
    data-flower-queued-turn-id={turn().queue_id} data-flower-queued-turn-state="queued">
    <div class="flower-message-block-stack flower-message-block-stack-user">
      <FlowerUserMessageBody blocks={props.entry.blocks} renderBlock={renderBlock} references={props.references} hasReferences={Boolean(props.hasReferences)} />
      <div class="flower-message-action-row flower-message-action-row-user flower-queued-turn-meta">
        <span class="flower-queued-turn-state">{props.label}</span>
        <FlowerMessageTime class="flower-message-time" timestamp={turn().created_at_ms} />
      </div>
    </div>
  </div>;
}

function attachmentName(block: Attachment) {
  return block.type === 'file' ? block.name : block.alt;
}

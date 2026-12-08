import { createMemo, For, Show, type Accessor, type JSX } from 'solid-js';
import type { FlowerRenderableMessageBlock } from '../flowerTimelineProjection';
import { hasVisibleFlowerText } from '../authoredText';

type Props = Readonly<{
  blocks: readonly FlowerRenderableMessageBlock[];
  renderBlock: (block: Accessor<FlowerRenderableMessageBlock>) => JSX.Element;
  references: JSX.Element;
  hasReferences: boolean;
  pendingText?: boolean;
  originalImageName?: string;
  originalImageLabel?: string;
}>;

/** Presentation only: canonical block and reference order stay unchanged. */
export function FlowerUserMessageBody(props: Props) {
  const blocksByKey = createMemo(() => new Map(props.blocks.map(block => [block.key, block])));
  const originalKeys = createMemo(() => props.originalImageName ? props.blocks.filter(block => block.type === 'image' && block.alt === props.originalImageName).map(block => block.key) : []);
  const imageKeys = createMemo(() => props.blocks.filter(block => block.type === 'image' && !originalKeys().includes(block.key)).map(block => block.key));
  const fileKeys = createMemo(() => props.blocks.filter(block => block.type === 'file').map(block => block.key));
  const bodyKeys = createMemo(() => props.blocks.filter(block => block.type !== 'image' && block.type !== 'file'
    && (block.type !== 'content' || props.pendingText || hasVisibleFlowerText(block.content))).map(block => block.key));
  const render = (key: string) => {
    const block = createMemo(() => blocksByKey().get(key));
    return <Show when={block()}>{props.renderBlock}</Show>;
  };
  return <>
    <Show when={imageKeys().length > 0}>
      <div class="flower-message-images"><For each={imageKeys()}>{render}</For></div>
    </Show>
    <Show when={originalKeys().length > 0}>
      <details class="flower-comment-original"><summary>{props.originalImageLabel}</summary><div class="flower-message-images"><For each={originalKeys()}>{render}</For></div></details>
    </Show>
    <Show when={fileKeys().length > 0 || props.hasReferences}>
      <div class="flower-message-resources">
        <For each={fileKeys()}>{render}</For>
        {props.references}
      </div>
    </Show>
    <For each={bodyKeys()}>{render}</For>
  </>;
}

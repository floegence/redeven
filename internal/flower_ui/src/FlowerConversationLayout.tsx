import { Show, type JSX } from 'solid-js';
import type { FlowerConversationParts } from './FlowerSurface';

/** Keep the original transcript and editor mounted across host layout changes.
 * Hosts may place business feedback above the entire input area. */
export function FlowerConversationLayout(props: {
  parts: FlowerConversationParts;
  transcriptClass: string;
  composerClass: string;
  children?: JSX.Element;
  starter?: boolean;
  composerElsewhere?: boolean;
}) {
  return <div class="flower-chat-main flower-embedded-layout" data-flower-action-layout={props.parts.actionLayout()}
    data-flower-starter={props.starter ? '' : undefined}>
    <div class={`flower-embedded-transcript ${props.transcriptClass}`}>{props.parts.conversation}</div>
    <div class="flower-embedded-feedback">{props.children}</div>
    <Show when={!props.composerElsewhere}>
      <div class={`flower-embedded-composer ${props.composerClass}`}>{props.parts.composer}</div>
    </Show>
  </div>;
}

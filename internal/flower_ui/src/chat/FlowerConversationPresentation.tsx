import { splitProps, type JSX } from 'solid-js';

export function FlowerComposerEntry(props: { children: JSX.Element; goal?: boolean }) {
  return <div class="flower-composer-entry" data-flower-goal-mode={props.goal ? 'true' : undefined}>{props.children}</div>;
}

export function FlowerComposerFooter(props: { children: JSX.Element }) {
  return <div class="flower-composer-footer">{props.children}</div>;
}

export function FlowerMessageBubble(props: JSX.HTMLAttributes<HTMLDivElement> & {
  user: boolean;
  streaming?: boolean;
}) {
  const [local, attrs] = splitProps(props, ['user', 'streaming', 'children']);
  return <div {...attrs} class={`flower-message-bubble ${local.user
    ? 'flower-message-bubble-framed flower-message-bubble-user'
    : 'flower-message-bubble-plain flower-message-bubble-assistant'}${local.streaming ? ' flower-message-bubble-streaming' : ''}`}>
    {local.children}
  </div>;
}

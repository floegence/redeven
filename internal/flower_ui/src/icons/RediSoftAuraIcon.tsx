import type { Component, JSX } from 'solid-js';
import { cn } from '@floegence/floe-webapp-core';

import type { RediScene } from './rediScene';
import { RediIcon } from './RediIcon';

export interface RediSoftAuraIconProps {
  class?: string;
  scene?: RediScene;
  size?: number;
  iconClass?: string;
  tone?: 'primary' | 'current';
  style?: JSX.CSSProperties;
}

export const RediSoftAuraIcon: Component<RediSoftAuraIconProps> = (props) => (
  <span
    class={cn(
      'redeven-redi-soft-aura',
      props.tone === 'current' ? 'redeven-redi-soft-aura-current' : 'redeven-redi-soft-aura-primary',
      props.class,
    )}
    style={props.style}
  >
    <RediIcon size={props.size} scene={props.scene} class={cn('redeven-redi-soft-aura-svg', props.iconClass)} />
  </span>
);

export function RediNavigationIcon(props: { class?: string }) {
  return (
    <RediSoftAuraIcon
      size={24}
      class={props.class}
      tone="primary"
      iconClass="redeven-redi-soft-aura-nav-svg"
      style={{
        width: '1.5rem',
        height: '1.5rem',
      }}
    />
  );
}

export function RediWorkbenchIcon(props: { class?: string }) {
  return (
    <RediSoftAuraIcon
      size={24}
      class={props.class}
      tone="primary"
      iconClass="redeven-redi-soft-aura-workbench-svg"
    />
  );
}

export function RediContextMenuIcon(props: { class?: string }) {
  return <RediWorkbenchIcon class={cn('h-3.5 w-3.5 shrink-0', props.class)} />;
}

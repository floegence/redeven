import { createEffect, createMemo, on, onCleanup, type JSX } from 'solid-js';
import { cn } from '@floegence/floe-webapp-core';
import { ChevronRight } from '@floegence/floe-webapp-core/icons';
import type { EnvironmentCardFactActionModel } from './viewModel';

/** Only change the ink. The live text, accessible name and trigger update immediately. */
export function EnvironmentValue(props: Readonly<{ value: string; class?: string; announce?: boolean }>) {
  let label!: HTMLSpanElement;
  createEffect(on(createMemo(() => props.value), () => {
    if (!label.animate || document.hidden || label.closest('[aria-hidden="true"], [hidden]')
      || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const fade = label.animate([{ opacity: .5 }, { opacity: 1 }], { duration: 140, easing: 'ease-out' });
    onCleanup(() => fade.cancel());
  }, { defer: true }));
  return <span ref={label} class={props.class} role={props.announce ? 'status' : undefined}
    aria-live={props.announce ? 'polite' : undefined}>{props.value}</span>;
}

export function EnvironmentFactAction(props: Readonly<{
  action: EnvironmentCardFactActionModel;
  value: string;
  children?: JSX.Element;
  onAction: (action: EnvironmentCardFactActionModel) => void;
}>) {
  return (
    <button type="button" class="redeven-card-fact-value redeven-card-fact-value--action"
      title={props.action.label} aria-label={props.action.aria_label} onClick={() => props.onAction(props.action)}>
      {props.children}
      <EnvironmentValue class="redeven-card-fact-value__text" value={props.value} />
      <ChevronRight class="redeven-card-fact-value__icon h-3 w-3" aria-hidden="true" />
    </button>
  );
}

export function EnvironmentStatusIndicator(props: Readonly<{
  tone: 'neutral' | 'primary' | 'success' | 'warning';
  title?: string;
  children: JSX.Element;
}>) {
  return (
    <span class="redeven-status-indicator" data-tone={props.tone} title={props.title}>
      <span class="redeven-status-indicator__dot" aria-hidden="true" />
      <span class="redeven-control-label">{props.children}</span>
    </span>
  );
}

export function ConsoleActionIconButton(props: Readonly<{
  title: string;
  'aria-label': string;
  onClick: () => void;
  active?: boolean;
  'aria-expanded'?: boolean;
  'aria-haspopup'?: JSX.AriaAttributes['aria-haspopup'];
  disabled?: boolean;
  loading?: boolean;
  danger?: boolean;
  children: JSX.Element;
}>) {
  return (
    <button
      type="button"
      title={props.title}
      aria-label={props['aria-label']}
      aria-pressed={props.active}
      aria-expanded={props['aria-expanded']}
      aria-haspopup={props['aria-haspopup']}
      data-active={props.active === true}
      disabled={props.disabled || props.loading}
      aria-busy={props.loading === true ? 'true' : undefined}
      class={cn(
        'redeven-console-icon-button',
        props.danger && 'redeven-console-icon-button--danger',
      )}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

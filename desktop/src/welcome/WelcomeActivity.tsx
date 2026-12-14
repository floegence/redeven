import { Show } from 'solid-js';
import { cn } from '@floegence/floe-webapp-core';
import { Refresh } from '@floegence/floe-webapp-core/icons';

// The surrounding control or status owns the localized description.
export function WelcomeActivity(props: Readonly<{ class?: string }>) {
  return (
    <svg class={cn('redeven-welcome-activity shrink-0', props.class)} viewBox="0 0 18 18"
      width="14" height="14" fill="currentColor" aria-hidden="true">
      <rect x="1" y="6" width="4" height="6" rx="2" />
      <rect x="7" y="3" width="4" height="12" rx="2" />
      <rect x="13" y="6" width="4" height="6" rx="2" />
    </svg>
  );
}

export function WelcomeRefreshIcon(props: Readonly<{ busy: boolean; class?: string }>) {
  return (
    <Show when={props.busy} fallback={<Refresh class={props.class} aria-hidden="true" />}>
      <WelcomeActivity class={props.class} />
    </Show>
  );
}

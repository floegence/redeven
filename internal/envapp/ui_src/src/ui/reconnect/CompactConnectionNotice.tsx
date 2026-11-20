import { AlertCircle, Check, ChevronDown, Code, Copy, Monitor, Pause } from '@floegence/floe-webapp-core/icons';
import { Button, Popover } from '@floegence/floe-webapp-core/ui';
import { Show, type JSX } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { useI18n } from '../i18n';
import type { ConnectionIllustrationState } from './ConnectionRecoveryIllustration';
import type { ConnectionRecoverySnapshot } from './createRuntimeReconnectController';

const connectionIssue = { icon: AlertCircle, tone: 'bg-error/10 text-error' };
const statusSignals = {
  waiting: connectionIssue,
  connecting: connectionIssue,
  offline: connectionIssue,
  failed: connectionIssue,
  paused: { icon: Pause, tone: 'bg-muted text-muted-foreground' },
  succeeded: { icon: Check, tone: 'bg-success/10 text-success' },
};

export function CompactConnectionNotice(props: Readonly<{
  state: ConnectionRecoverySnapshot['state'];
  signal: ConnectionIllustrationState;
  title: string;
  environmentName: string;
  summary: string;
  diagnostic: string;
  copied: boolean;
  copyLabel: string;
  onCopy: () => Promise<void>;
  children: JSX.Element;
}>) {
  const i18n = useI18n();
  const active = () => props.signal === 'connecting' || props.signal === 'waiting';
  return <aside class="absolute inset-x-3 top-3 z-20 mx-auto w-fit max-w-[calc(100%-1.5rem)]" data-recovery-compact
    data-testid="connection-recovery-view" data-recovery-state={props.state}>
    <span class="sr-only" role="status" aria-atomic="true">{props.title}</span>
    <Popover placement="bottom-center" ariaLabel={props.title} class="w-[22rem] max-h-[min(32rem,calc(100dvh-6rem))] overflow-y-auto overscroll-contain"
      trigger={binding => <button type="button" {...binding} data-floe-surface="floating"
        class="group inline-flex min-h-10 max-w-[calc(100vw-2rem)] cursor-pointer items-center gap-2.5 rounded-full border border-border bg-popover py-1 pr-3 pl-1.5 text-popover-foreground shadow-[var(--floe-window-shadow)] hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
        <span aria-hidden="true" data-recovery-signal={props.signal}
          class={`relative grid size-7 shrink-0 place-items-center rounded-full ${statusSignals[props.signal].tone}`}>
          <Show when={active()}><span class="absolute inset-0 rounded-full border border-current opacity-25 motion-safe:animate-[pulse_2.8s_ease-in-out_infinite]" /></Show>
          <Dynamic component={statusSignals[props.signal].icon} class="size-3.5" />
        </span>
        <span class="text-left text-[length:var(--floe-type-control)] leading-snug font-medium">{props.title}</span>
        <ChevronDown class="size-3.5 shrink-0 text-muted-foreground motion-safe:transition-transform group-aria-expanded:rotate-180" />
      </button>}>
      {() => <><div class="p-4">
        <div class="flex items-center gap-2 text-foreground">
          <Monitor class="size-4 shrink-0 text-muted-foreground" />
          <h2 tabindex="-1" ref={heading => queueMicrotask(() => heading.isConnected && heading.focus({ preventScroll: true }))}
            class="min-w-0 text-sm leading-5 font-semibold wrap-anywhere outline-none" style={{ 'box-shadow': 'none' }}>{props.environmentName}</h2>
        </div>
        <p class="mt-2 text-xs leading-relaxed text-pretty text-muted-foreground">{props.summary}</p>
        {props.children}
      </div>
      <details class="group border-t border-border px-4">
        <summary class="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-sm text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
          <Code class="size-3.5 shrink-0" />{i18n.t('connectionRecovery.technicalDetails')}
          <ChevronDown class="ml-auto size-3.5 shrink-0 motion-safe:transition-transform group-open:rotate-180" />
        </summary>
        <div data-floe-surface="inset" class="mb-3 rounded-md border border-border bg-muted/40 p-2.5">
          <Button size="xs" variant="ghost" icon={props.copied ? Check : Copy} class="mb-2" onClick={() => void props.onCopy()}>
            <span role="status">{props.copyLabel}</span>
          </Button>
          <pre class="select-text font-mono text-[11px] leading-relaxed wrap-anywhere whitespace-pre-wrap text-foreground">{props.diagnostic}</pre>
        </div>
      </details></>}
    </Popover>
  </aside>;
}

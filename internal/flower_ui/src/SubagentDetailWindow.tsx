import { FeedbackIndicator, Button, FloatingWindow } from '@floegence/floe-webapp-core/ui';
import type { JSX } from 'solid-js';
import { Show, createEffect, createSignal, createUniqueId, onCleanup } from 'solid-js';
import { cn } from '@floegence/floe-webapp-core';
import { ChevronDown, Clock } from '@floegence/floe-webapp-core/icons';

import type { FlowerSubagentsCopy } from './copy';
import { FlowerScrollToLatest } from './FlowerScrollToLatest';
import { SubagentAvatar } from './SubagentAvatar';
import { FlowerHistoryLoading } from './FlowerHistoryLoading';
import { FlowerSubagentReading } from './FlowerFoldStats';
import { FlowerFailureRetry, FlowerInlineFailure } from './FlowerInlineFailure';
import type { FlowerSubagentPanelStatus } from './flowerSubagentProjection';

export type SubagentDetailWindowProps = Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  threadID: string;
  title: string;
  status: FlowerSubagentPanelStatus;
  statusLabel: string;
  statusIndicator: JSX.Element;
  agentCount?: number;
  agentSwitcher?: (dismiss: () => void) => JSX.Element;
  syncNotice?: JSX.Element;
  progressDock?: JSX.Element;
  elapsedLabel: string;
  description: string;
  loading: boolean;
  historyLoading?: boolean;
  preparing?: boolean;
  preparationNotice?: JSX.Element;
  error: string;
  detailAvailable: boolean;
  hasTimeline: boolean;
  inputControls?: JSX.Element;
  contextIndicator?: JSX.Element;
  renderTimeline: () => JSX.Element;
  bindScroll: (node: HTMLDivElement) => void;
  onScroll: () => void;
  onWheel: (event: WheelEvent) => void;
  onPointerDown: (event: PointerEvent) => void;
  onTouchMove: (event: TouchEvent) => void;
  onKeyDown?: (event: KeyboardEvent) => void;
  latestPointerBlocked?: boolean;
  showScrollToLatest: boolean;
  onScrollToLatest: () => void;
  onRetryLoad: () => void;
  viewportLeftInset: number;
  zIndex: number;
  threadLoadingLabel: string;
  loadFailureLabel: string;
  detailsLabel: string;
  scrollToLatestLabel: string;
  copy: FlowerSubagentsCopy;
}>;

export function SubagentDetailWindow(props: SubagentDetailWindowProps): JSX.Element {
  let overview: HTMLElement | undefined;
  let trigger: HTMLButtonElement | undefined;
  let directory: HTMLElement | undefined;
  const directoryID = createUniqueId();
  const multiple = () => (props.agentCount ?? 0) > 1;
  const [menuOpen, setMenuOpen] = createSignal(false);
  const dismiss = () => {
    if (!menuOpen()) return;
    setMenuOpen(false);
    trigger?.focus({ preventScroll: true });
  };
  const toggleMenu = () => {
    if (menuOpen()) return dismiss();
    setMenuOpen(true);
    const active = directory?.querySelector<HTMLButtonElement>('[aria-pressed="true"]') ?? directory?.querySelector('button');
    active?.focus({ preventScroll: true });
    active?.scrollIntoView({ block: 'nearest' });
  };
  const navigate = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && menuOpen()) {
      event.preventDefault();
      dismiss();
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const rows = [...directory!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
    const index = rows.indexOf(event.target as HTMLButtonElement);
    if (index < 0) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
    rows[next]?.focus();
  };
  createEffect(() => {
    if (!props.open || !multiple()) { setMenuOpen(false); return; }
    if (!menuOpen()) return;
    const outside = (event: Event) => {
      const path = event.composedPath();
      if (directory && !path.includes(directory) && trigger && !path.includes(trigger)) setMenuOpen(false);
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside, true);
    onCleanup(() => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside, true);
    });
  });
  return (
    <FloatingWindow
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={props.title}
      labels={{ close: props.copy.detailClose, maximize: props.copy.detailMaximize, restore: props.copy.detailRestore }}
      titleContent={
        <div class="flower-subagent-identity" title={[props.title, props.description].filter(Boolean).join(' · ')}>
          <SubagentAvatar threadID={props.threadID} class="flower-subagent-detail-avatar" />
          <span class="flower-subagent-identity-name">{props.title}</span>
          <Show when={multiple()}>
            <button type="button" class="flower-subagent-picker" ref={trigger} aria-controls={directoryID}
              aria-expanded={menuOpen()} aria-label={props.copy.title + ' · ' + props.title}
              onClick={toggleMenu} onKeyDown={event => {
                if (event.key === 'ArrowDown' && !menuOpen()) { event.preventDefault(); toggleMenu(); }
                if (event.key === 'Escape' && menuOpen()) { event.preventDefault(); dismiss(); }
              }}>
              <ChevronDown class="size-3.5" aria-hidden="true" />
            </button>
          </Show>
        </div>
      }
      headerActions={
        <header ref={overview} tabIndex={-1} class="flower-subagent-detail-overview">
          <div class="flower-subagent-detail-overview-meta">
            <div class="flower-subagent-detail-context">{props.contextIndicator}</div>
            <FeedbackIndicator label={props.title} closeLabel={props.copy.feedbackClose} restoreFocus={() => overview}
              entries={props.detailAvailable && props.error ? [{ id: 'detail', severity: 'error', summary: props.error,
                actions: <Button size="sm" variant="outline" disabled={props.loading} onClick={props.onRetryLoad}>{props.copy.detailRetry}</Button> }] : []} />
            <span class={cn('flower-subagent-status-label', 'flower-subagent-status-label-' + props.status)} title={props.statusLabel}>
              {props.statusIndicator}<span class="flower-subagent-status-text">{props.statusLabel}</span>
            </span>
            <Show when={props.elapsedLabel}>
              <span class="flower-subagent-detail-elapsed" title={props.elapsedLabel}>
                <Clock class="h-3 w-3" aria-hidden="true" /><span>{props.elapsedLabel}</span>
              </span>
            </Show>
          </div>
        </header>
      }
      class="flower-subagent-detail-window"
      defaultSize={{ width: 820, height: 680 }}
      minSize={{ width: 480, height: 360 }}
      viewportInsets={{ top: 56, right: 12, bottom: 12, left: props.viewportLeftInset }}
      resizable
      draggable
      zIndex={props.zIndex}
    >
      <div
        class="flower-subagent-detail-surface"
        data-flower-subagent-detail="open"
        data-flower-subagent-status={props.status}
      >
        <Show when={multiple()}>
          <nav ref={directory} id={directoryID} class="flower-subagent-switcher" data-flower-subagent-switcher
            data-open={menuOpen() ? 'true' : undefined} aria-label={props.copy.title} onKeyDown={navigate}>
            <div class="flower-subagent-switcher-heading">{props.copy.title}<span>{props.agentCount}</span></div>
            {props.agentSwitcher?.(dismiss)}
          </nav>
        </Show>
        <div class="flower-subagent-reader">
          <div class="flower-subagent-detail-transcript-region">
            <div class="flower-chat-notices">
              {props.syncNotice}
              <Show when={props.preparationNotice}>{props.preparationNotice}</Show>
              <Show when={!props.error && (props.historyLoading || props.loading && !props.detailAvailable || props.preparing && !props.preparationNotice)}>
                <FlowerHistoryLoading child label={props.threadLoadingLabel} />
              </Show>

              <Show when={props.error && !props.detailAvailable}>
                <div class="flower-subagent-detail-state-error flower-chat-notice">
                  <FlowerInlineFailure label={props.loadFailureLabel} detailsLabel={props.detailsLabel} action={
                    <FlowerFailureRetry class="flower-subagent-detail-retry" disabled={props.loading} onClick={props.onRetryLoad}>{props.copy.detailRetry}</FlowerFailureRetry>
                  }>
                    <div class="flower-error-message">{props.error}</div>
                  </FlowerInlineFailure>
                </div>
              </Show>
            </div>
            <Show when={props.detailAvailable}>
              <div
                ref={props.bindScroll}
                class="flower-subagent-detail-transcript"
                data-flower-tail-preparing={props.preparing ? 'true' : undefined}
                aria-busy={props.preparing ? 'true' : undefined}
                role="list"
                aria-label={props.copy.detailTimelineLabel}
                onScroll={props.onScroll}
                onWheel={props.onWheel}
                onPointerDown={props.onPointerDown}
                onTouchMove={props.onTouchMove}
                onKeyDown={props.onKeyDown}
                tabIndex={0}
              >
                <div class="flower-subagent-detail-timeline" inert={props.preparing}>
                  <Show
                    when={props.hasTimeline}
                    fallback={<div class="flower-subagent-detail-empty">{props.copy.emptyDescription}</div>}
                  >
                    <FlowerSubagentReading.Provider value={() => props.copy}>
                      {props.renderTimeline()}
                    </FlowerSubagentReading.Provider>
                  </Show>
                  {props.inputControls}
                </div>
              </div>
              <FlowerScrollToLatest visible={props.showScrollToLatest} blocked={props.latestPointerBlocked}
                onPointerDown={props.onPointerDown} onKeyDown={props.onKeyDown}
                label={props.scrollToLatestLabel} activate={props.onScrollToLatest} />
            </Show>
          </div>
          <Show when={props.progressDock}>
            <div class="flower-subagent-detail-progress-dock">
              {props.progressDock}
            </div>
          </Show>
        </div>
      </div>
    </FloatingWindow>
  );
}

import { enhanceCodeBlock } from '@floegence/floe-webapp-core/code-highlight';
import { ChevronDown, ChevronUp, Copy, Check } from '@floegence/floe-webapp-core/icons';
import { Portal } from 'solid-js/web';
import { diffWordsWithSpace } from 'diff';
import { extNoDot } from './FileBrowserShared';
import { StableText, Button, PersistentHorizontalScrollbar } from '@floegence/floe-webapp-core/ui';
import { writeTextToClipboard } from '../utils/clipboard';
import { For, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount, untrack } from 'solid-js';
import { cn, useLayout, useNotification } from '@floegence/floe-webapp-core';
import type { GitDiffFileContent } from '../protocol/redeven_v1';
import {
  GIT_PATCH_PREVIEW_LINES,
  formatGitPatchLineNumber,
  getGitPatchRenderSnapshot,
  type GitPatchRenderedLine,
  gitPatchRenderedLineClass,
} from '../utils/gitPatch';
import { hasMeaningfulGitPatchText } from '../utils/gitPatchText';
import { changeDisplayPath, changeMetricsText } from '../utils/gitWorkbench';
import { redevenDividerRoleClass, redevenSurfaceRoleClass } from '../utils/redevenSurfaceRoles';
import { REDEVEN_WORKBENCH_ACTION_SURFACE_PROPS } from '../workbench/surface/workbenchActionSurface';
import { REDEVEN_WORKBENCH_TEXT_SELECTION_SCROLL_VIEWPORT_PROPS } from '../workbench/surface/workbenchTextSelectionSurface';
import { gitToneActionButtonClass } from './GitChrome';
import { GitChangeMetrics, GitChangeStatusPill, GitMetaPill } from './GitWorkbenchPrimitives';
import { useI18n } from '../i18n';

export type GitPatchRenderable = GitDiffFileContent;

export interface GitPatchViewerProps {
  item: GitPatchRenderable | null | undefined;
  emptyMessage: string;
  unavailableMessage?: string | ((item: GitPatchRenderable) => string | undefined);
  class?: string;
  fillViewport?: boolean;
  showCopyButton?: boolean;
  toolbar?: HTMLElement;
  inspectionTarget?: string;
  showMetrics?: boolean;
  layout?: 'unified' | 'split';
  showMobileHint?: boolean;
  desktopPatchViewportClass?: string;
  mobilePatchViewportClass?: string;
}

type GitLinePart = { text: string; changed?: boolean };

// Work on paired replacements only. Keep the patch marker out of the code
// grammar, and keep large or unrelated lines readable as plain replacements.
function comparePatchLines(left: GitPatchRenderedLine, right: GitPatchRenderedLine) {
  const before = left.text.slice(1);
  const after = right.text.slice(1);
  if (before.length + after.length > 2000) return;
  const parts = diffWordsWithSpace(before, after, { maxEditLength: 96 });
  if (!parts?.some(part => !part.added && !part.removed && /[\p{L}\p{N}]/u.test(part.value))) return;
  return {
    left: parts.filter(part => !part.added).map(part => ({ text: part.value, changed: part.removed })),
    right: parts.filter(part => !part.removed).map(part => ({ text: part.value, changed: part.added })),
  };
}

function PatchCode(props: { line: GitPatchRenderedLine; language: string; parts?: GitLinePart[] }) {
  const source = () => props.line.text.slice(1);
  const parts = createMemo(() => props.parts ?? [{ text: source(), changed: false }]);
  return <Show when={props.line.kind !== 'meta'} fallback={props.line.text}>
    <span class="git-patch-marker">{props.line.text.slice(0, 1)}</span>
    <For each={parts()}>{part => {
      let code!: HTMLSpanElement;
      onMount(() => {
        if (typeof Worker !== 'undefined' && part.text.trim()) onCleanup(enhanceCodeBlock(code, props.language));
      });
      return <span ref={code} classList={{ 'git-patch-word': part.changed }}>{part.text}</span>;
    }}</For>
  </Show>;
}

export function GitPatchViewer(props: GitPatchViewerProps) {
  const i18n = useI18n();
  const layout = useLayout();
  const notification = useNotification();
  const [patchExpanded, setPatchExpanded] = createSignal(false);
  const [copied, setCopied] = createSignal(false);
  const [patchViewport, setPatchViewport] = createSignal<HTMLDivElement>();

  const patchText = createMemo(() => String(props.item?.patchText ?? ''));
  const patchTruncated = createMemo(() => Boolean(props.item?.patchTruncated));
  const patchSnapshot = createMemo(() => getGitPatchRenderSnapshot(patchText()));
  const renderedPatchLines = createMemo(() => patchSnapshot().renderedLines);
  const visiblePatchLines = createMemo(() => patchExpanded() ? renderedPatchLines() : renderedPatchLines().slice(0, GIT_PATCH_PREVIEW_LINES));
  const language = createMemo(() => extNoDot(props.item?.newPath || props.item?.path || props.item?.oldPath || '') ?? '');
  const [currentHunk, setCurrentHunk] = createSignal(0);
  const hunks = createMemo(() => renderedPatchLines().filter(line => line.kind === 'meta' && line.text.startsWith('@@')));
  const goToHunk = (delta: number) => {
    const viewport = patchViewport();
    const count = hunks().length;
    if (!viewport || !count) return;
    const next = (currentHunk() + delta + count) % count;
    const target = hunks()[next];
    if (!patchExpanded() && !visiblePatchLines().includes(target)) setPatchExpanded(true);
    setCurrentHunk(next);
    queueMicrotask(() => {
      if (target !== hunks()[currentHunk()] || !viewport.isConnected) return;
      const row = viewport.querySelector<HTMLElement>(`[data-git-hunk="${target.key}"]`);
      if (!row) return;
      const top = viewport.scrollTop + row.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
      viewport.scrollTo?.({ top, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    });
  };
  const hunkKey = (line?: GitPatchRenderedLine) => line?.kind === 'meta' && line.text.startsWith('@@') ? line.key : undefined;
  const presentation = createMemo(() => {
    const highlights = new Map<string, GitLinePart[]>();
    const lines = visiblePatchLines();
    const rows: { left?: GitPatchRenderedLine; right?: GitPatchRenderedLine }[] = [];
    let compared = 0;
    for (let index = 0; index < lines.length;) {
      const line = lines[index];
      if (line.kind === 'context' || line.kind === 'meta') {
        rows.push({ left: line, right: line });
        index++;
        continue;
      }
      const removed: typeof lines = [], added: typeof lines = [];
      while (index < lines.length && ['add', 'del'].includes(lines[index].kind)) {
        const changed = lines[index++];
        if (changed.kind === 'del') removed.push(changed);
        else added.push(changed);
      }
      for (let row = 0; row < Math.max(removed.length, added.length); row++) {
        const left = removed[row];
        const right = added[row];
        rows.push({ left, right });
        if (!left || !right || compared >= 500) continue;
        compared++;
        const parts = comparePatchLines(left, right);
        if (parts) {
          highlights.set(left.key, parts.left);
          highlights.set(right.key, parts.right);
        }
      }
    }
    return { rows, highlights };
  });
  const hasMorePatchLines = createMemo(() => renderedPatchLines().length > GIT_PATCH_PREVIEW_LINES);
  const canCopyPatch = createMemo(() => hasMeaningfulGitPatchText(patchText()));
  const showCopyButton = createMemo(() => props.showCopyButton !== false);
  const showMobileHint = createMemo(() => props.showMobileHint !== false);
  const desktopPatchViewportClass = createMemo(() => props.desktopPatchViewportClass ?? (props.fillViewport ? 'flex-1 max-h-none' : 'max-h-[28rem]'));
  const mobilePatchViewportClass = createMemo(() => props.mobilePatchViewportClass ?? 'flex-1 max-h-none');
  const unavailableMessage = createMemo(() => {
    const item = props.item;
    if (!item) return '';
    if (typeof props.unavailableMessage === 'function') return String(props.unavailableMessage(item) ?? '');
    return String(props.unavailableMessage ?? '');
  });
  const patchUnavailableMessage = createMemo(() => (
    props.item?.isBinary ? i18n.t('git.patchViewer.binaryDiffUnavailable') : unavailableMessage()
  ));

  const fileIdentity = createMemo(() => props.inspectionTarget || JSON.stringify([props.item?.path, props.item?.oldPath, props.item?.newPath]));
  let copiedTimer: number | undefined;
  onCleanup(() => window.clearTimeout(copiedTimer));
  createEffect(on(fileIdentity, () => {
    setPatchExpanded(false);
    setCopied(false);
    setCurrentHunk(0);
    const viewport = untrack(patchViewport);
    if (viewport) {
      viewport.scrollTop = 0;
      viewport.scrollLeft = 0;
    }
  }));
  createEffect(() => {
    if (currentHunk() >= hunks().length) setCurrentHunk(0);
  });

  const handleCopyPatch = async () => {
    const text = patchText();
    if (!text || !navigator?.clipboard?.writeText) return;
    try {
      await writeTextToClipboard(text);
      if (text !== patchText()) return;
      setCopied(true);
      window.clearTimeout(copiedTimer);
      copiedTimer = window.setTimeout(() => setCopied(false), 1400);
    } catch {
      notification.error(i18n.t('git.patchViewer.copyFailedTitle'), i18n.t('git.patchViewer.copyPatchFailed'));
    }
  };

  return (
    <div class={cn('min-h-0', props.class)}>
      <Show when={props.item} fallback={<div class={cn('rounded-md border px-3 py-2 text-xs leading-5 text-muted-foreground', redevenSurfaceRoleClass('inset'))}>{props.emptyMessage}</div>}>
        {(fileAccessor) => {
          const file = fileAccessor;
          return (
            <div class={cn("flex h-full min-h-0 flex-col gap-3 rounded-md bg-muted/[0.08] p-3", props.fillViewport && "git-patch-viewer--embedded")}>
              <Show when={props.toolbar} fallback={(
                <div class="git-patch-viewer__toolbar flex shrink-0 flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div class="min-w-0 flex-1 space-y-1">
                    <div class="flex min-w-0 flex-wrap items-center gap-1.5">
                      <GitChangeStatusPill change={file().changeType} />
                      <Show when={props.showMetrics !== false}><Show when={props.fillViewport} fallback={<GitMetaPill tone="neutral">{changeMetricsText(file())}</GitMetaPill>}>
                        <GitChangeMetrics compact additions={file().additions} deletions={file().deletions} />
                      </Show></Show>
                      <Show when={!props.fillViewport}>
                        <span class="min-w-0 max-w-full truncate font-mono text-[11px] text-foreground/90" title={changeDisplayPath(file())}>
                          {changeDisplayPath(file())}
                        </span>
                      </Show>
                      <Show when={file().isBinary}>
                        <GitMetaPill tone="warning">{i18n.t('git.patchViewer.binaryBadge')}</GitMetaPill>
                      </Show>
                    </div>
                  </div>

                  <Show when={showCopyButton()}>
                    <Button size="xs" variant="ghost" class={cn('self-start', gitToneActionButtonClass())} onClick={() => void handleCopyPatch()} disabled={!canCopyPatch()}>
                      <StableText reserve={[i18n.t('common.actions.copied'), i18n.t('git.patchViewer.copyPatch')]}>{copied() ? i18n.t('common.actions.copied') : i18n.t('git.patchViewer.copyPatch')}</StableText>
                    </Button>
                  </Show>
                </div>
              )}>{target => (
                <Portal mount={target()}>
                  <div class="git-patch-tools">
                    <Show when={hunks().length > 1}>
                      <Button size="icon" variant="ghost" icon={ChevronUp} aria-label={i18n.t('git.review.previous')} title={i18n.t('git.review.previous')} onClick={() => goToHunk(-1)} />
                      <span class="tabular-nums" aria-live="polite">{currentHunk() + 1} / {hunks().length}</span>
                      <Button size="icon" variant="ghost" icon={ChevronDown} aria-label={i18n.t('git.review.next')} title={i18n.t('git.review.next')} onClick={() => goToHunk(1)} />
                    </Show>
                    <Show when={showCopyButton() && canCopyPatch()}>
                      <Button size="icon" variant="ghost" icon={copied() ? Check : Copy} onClick={() => void handleCopyPatch()} title={i18n.t('git.patchViewer.copyPatch')}>
                        <span class="sr-only">{copied() ? i18n.t('common.actions.copied') : i18n.t('git.patchViewer.copyPatch')}</span>
                      </Button>
                    </Show>
                  </div>
                </Portal>
              )}</Show>

              <Show when={file().oldPath && file().newPath && file().oldPath !== file().newPath}>
                <div class={cn('flex min-w-0 items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] text-muted-foreground', redevenSurfaceRoleClass('inset'))}>
                  <span class="min-w-0 truncate font-mono" title={file().oldPath}>{file().oldPath}</span>
                  <span aria-hidden="true" class="text-muted-foreground/60">→</span>
                  <span class="min-w-0 truncate font-mono" title={file().newPath}>{file().newPath}</span>
                </div>
              </Show>

              <Show when={layout.isMobile() && showMobileHint()}>
                <div class="text-[11px] leading-5 text-muted-foreground">{i18n.t('git.patchViewer.mobileHorizontalHint')}</div>
              </Show>

              <Show
                when={!file().isBinary && !patchUnavailableMessage()}
                fallback={<div class={cn('rounded-md border px-3 py-2 text-[11px] leading-5 text-muted-foreground', redevenSurfaceRoleClass('inset'))}>{patchUnavailableMessage()}</div>}
              >
                <Show when={visiblePatchLines().length > 0} fallback={<div class={cn('rounded-md border px-3 py-2 text-[11px] leading-5 text-muted-foreground', redevenSurfaceRoleClass('inset'))}>{i18n.t('git.patchViewer.noInlineDiffLines')}</div>}>
                  <div
                    ref={setPatchViewport}
                    {...REDEVEN_WORKBENCH_TEXT_SELECTION_SCROLL_VIEWPORT_PROPS}
                    class={cn(
                      'git-patch-viewer__viewport min-h-0 overflow-auto rounded-md border bg-background p-1 [-webkit-overflow-scrolling:touch] [touch-action:pan-x_pan-y_pinch-zoom]',
                      redevenSurfaceRoleClass('control'),
                      layout.isMobile() ? mobilePatchViewportClass() : desktopPatchViewportClass()
                    )}
                  >
                    <div class="inline-block min-w-full bg-muted/[0.20] p-px align-top">
                      <Show when={props.layout === 'split'} fallback={(
                      <For each={visiblePatchLines()}>
                        {(line) => (
                          <div data-git-hunk={hunkKey(line)} data-current-hunk={line === hunks()[currentHunk()] || undefined} data-change-line={line.kind} class={cn('grid w-max min-w-full grid-cols-[2.25rem_2.25rem_minmax(max-content,1fr)] items-stretch sm:grid-cols-[2.5rem_2.5rem_minmax(max-content,1fr)]', gitPatchRenderedLineClass(line))}>
                            <span class={cn("px-1.5 text-right font-mono text-muted-foreground/60", props.fillViewport ? "text-[11px] leading-5" : "text-[10.5px] leading-[1.6]")}>{formatGitPatchLineNumber(line.oldLine)}</span>
                            <span class={cn('border-r px-1.5 text-right font-mono text-muted-foreground/60', props.fillViewport ? 'text-[11px] leading-5' : 'text-[10.5px] leading-[1.6]', redevenDividerRoleClass())}>{formatGitPatchLineNumber(line.newLine)}</span>
                            <span class={cn('block px-2 pr-3 whitespace-pre font-mono sm:px-2.5 sm:pr-4', props.fillViewport ? 'text-xs leading-5' : 'text-[10.5px] leading-[1.6] sm:text-[11px]')}><PatchCode line={line} parts={presentation().highlights.get(line.key)} language={language()} /></span>
                          </div>
                        )}
                      </For>
                      )}>
                        <div class="git-patch-split" data-git-patch-layout="split">
                          <For each={presentation().rows}>{row => <>
                            <For each={['left', 'right'] as const}>{side => {
                              const line = row[side];
                              return <div class={cn('git-patch-split__cell', line && gitPatchRenderedLineClass(line))} data-diff-side={side}
                                data-git-hunk={hunkKey(line)} data-current-hunk={Boolean(line && line === hunks()[currentHunk()]) || undefined} data-change-line={line?.kind}>
                                <span class="git-patch-split__number">{formatGitPatchLineNumber(side === 'left' ? line?.oldLine ?? null : line?.newLine ?? null)}</span>
                                <code><Show when={line} fallback=" ">{value => <PatchCode line={value()} parts={presentation().highlights.get(value().key)} language={language()} />}</Show></code>
                              </div>;
                            }}</For>
                          </>}</For>
                        </div>
                      </Show>
                    </div>
                  </div>
                  <PersistentHorizontalScrollbar
                    viewport={patchViewport()}
                    aria-label={i18n.t('git.patchViewer.horizontalScrollbar')}
                    {...REDEVEN_WORKBENCH_ACTION_SURFACE_PROPS}
                    class="git-patch-viewer__horizontal-scrollbar"
                  />
                </Show>

                <Show when={patchTruncated()}>
                  <div class="text-[11px] text-muted-foreground">{i18n.t('git.patchViewer.patchPreviewTruncated')}</div>
                </Show>

                <Show when={hasMorePatchLines()}>
                  <div class="flex justify-center pt-0.5">
                    <button
                      type="button"
                      class={cn('cursor-pointer rounded-md border px-2.5 py-2 text-[11px] font-medium text-muted-foreground transition-colors duration-150 hover:bg-muted/40 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70 focus-visible:ring-offset-1 sm:py-1', redevenSurfaceRoleClass('controlMuted'))}
                      onClick={() => {
                        if (patchExpanded()) setCurrentHunk(0);
                        setPatchExpanded(value => !value);
                      }}
                    >
                      {patchExpanded() ? i18n.t('git.patchViewer.showLess') : i18n.tn('git.patchViewer.showAllLines', renderedPatchLines().length)}
                    </button>
                  </div>
                </Show>
              </Show>
            </div>
          );
        }}
      </Show>
    </div>
  );
}

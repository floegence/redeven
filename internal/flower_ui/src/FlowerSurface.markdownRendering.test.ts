import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const surfacePath = path.join(repoRoot, 'internal', 'flower_ui', 'src', 'FlowerSurface.tsx');
const scrollTailPath = path.join(repoRoot, 'internal', 'flower_ui', 'src', 'flowerScrollTail.ts');
const flowerCssPath = path.join(repoRoot, 'internal', 'flower_ui', 'src', 'styles', 'flower.css');
const compactionDividerPath = path.join(repoRoot, 'internal', 'flower_ui', 'src', 'chat', 'FlowerContextCompactionDivider.tsx');

function surfaceSource(): string {
  return fs.readFileSync(surfacePath, 'utf8');
}

function scrollTailSource(): string {
  return fs.readFileSync(scrollTailPath, 'utf8');
}

function flowerCssSource(): string {
  return fs.readFileSync(flowerCssPath, 'utf8');
}

function compactionDividerSource(): string {
  return fs.readFileSync(compactionDividerPath, 'utf8');
}

describe('FlowerSurface markdown rendering boundary', () => {
  it('routes markdown blocks through the Flower chat markdown renderer', () => {
    const src = surfaceSource();

    expect(src).toContain("import { FlowerMarkdownBlock } from './chat/markdown/FlowerMarkdownBlock';");
    expect(src).toContain("const markdown = createMemo(() => block().block_type === 'markdown')");
    expect(src).toContain('<FlowerMarkdownBlock');
    expect(src).toContain('copyCodeLabel={copy().chat.copyCode}');
    expect(src).toContain('codeCopiedLabel={copy().chat.codeCopied}');
  });

  it('mounts Web Fetch previews only inside the activity disclosure and reuses the safe markdown renderer', () => {
    const src = surfaceSource();
    const webFetchBlock = src.indexOf("const webFetchBlock = (");
    const preview = src.indexOf('flower-activity-web-fetch-preview-section', webFetchBlock);
    const detailDispatch = src.indexOf("webFetchBlock(blockOfKind('web_fetch'))", preview);
    const mountedDisclosure = src.indexOf('<Show when={disclosure.mounted()}>', detailDispatch);
    const detailRender = src.indexOf('<ActivityDetailBlock ', mountedDisclosure);

    expect(webFetchBlock).toBeGreaterThanOrEqual(0);
    expect(preview).toBeGreaterThan(webFetchBlock);
    expect(src.slice(preview, detailDispatch)).toContain('<FlowerMarkdownBlock');
    expect(src.slice(preview, detailDispatch)).toContain('fallback={<pre>{preview()}</pre>}');
    expect(mountedDisclosure).toBeGreaterThan(detailDispatch);
    expect(detailRender).toBeGreaterThan(mountedDisclosure);
    expect(src).toContain('toolActivityExternalContentNotice');
    expect(src).not.toContain('flower-activity-web-fetch-title-icon');
    expect(src).not.toContain('site_icon_data_url');
  });

  it('keeps non-markdown content on the plain text route', () => {
    const src = surfaceSource();

    expect(src).toContain('flower-message-plain-text');
    expect(src).not.toContain('<span>{block.content}</span>');
  });

  it('uses the shared activity row without a separate thinking preview style', () => {
    const css = flowerCssSource();
    const component = fs.readFileSync(path.join(repoRoot, 'internal/flower_ui/src/FlowerThinkingDisclosure.tsx'), 'utf8');

    expect(component).toContain('class="flower-thinking-disclosure flower-activity-inline"');
    expect(component).not.toContain('flower-thinking-disclosure-inline');
    expect(component).not.toContain('inline?: Accessor<boolean>');
    expect(component).toContain('class="flower-thinking-toggle flower-activity-inline-button"');
    expect(component).toContain('class="flower-activity-inline-icon"');
    expect(component).toContain('<FlowerThinkingIcon />');
    expect(css).not.toContain('.flower-thinking-disclosure .flower-thinking-toggle {');
    expect(css).not.toContain('--flower-thinking-visible-lines');
    expect(css).not.toContain(".flower-thinking-content[data-flower-thinking-view='preview']");
  });

  it('binds activity row status to the timeline item status, not payload status', () => {
    const src = surfaceSource();

    expect(src).toContain("`flower-activity-inline-row-${computerObservationInterruption(item()) ? 'interrupted' : displayStatus()}`");
    expect(src).toContain('data-flower-activity-status={displayStatus()}');
    expect(src).not.toContain('flower-activity-inline-status-${displayStatus()}');
    expect(src).toContain("copy().chat.toolStatuses[item.status]");
    expect(src).not.toContain("activityWaitingForComputer");
    expect(src).not.toContain('payload.status');
    expect(src).not.toContain("payload['status']");
  });

  it('uses one cancellable live stream without polling fallbacks', () => {
    const src = surfaceSource();
    expect(src).toContain('props.adapter.connectLiveStream');
    expect(src).not.toContain('createFlowerLivePollLoop');
    expect(src).not.toContain('listThreadLiveEvents(');
    expect(src).not.toContain('COMPANION_SUMMARY_ACTIVE_REFRESH_MS');
    expect(src).not.toContain('setInterval(tick, 350)');
    expect(src).not.toContain('setInterval(() => void poll(), 350)');
  });

  it('renders context usage before the shared composer actions and outside timeline entries', () => {
    const src = surfaceSource();
    const timelineListIndex = src.indexOf('{readingTimeline(false)}');
    const headerIndex = src.indexOf('class="flower-chat-header ');
    const headerRowIndex = src.indexOf('flower-chat-header-row');
    const dockIndex = src.indexOf('flower-chat-bottom-dock-track', src.indexOf('const composerPanel ='));
    const statusLaneIndex = src.indexOf('<Show when={!props.embeddedConversation}>{progressLane()}</Show>', dockIndex);
    const composerAnchorIndex = src.indexOf('flower-composer-anchor', statusLaneIndex);
    const composerIndex = src.indexOf('flower-composer p-3');
    const composerActionsIndex = src.indexOf('flower-composer-actions');
    const compactContextIndicatorIndex = src.indexOf('<FlowerComposerContextIndicator', composerActionsIndex);
    const contextIndicatorIndex = src.indexOf('<FlowerComposerContextIndicator', compactContextIndicatorIndex + 1);
    const childContextIndex = src.indexOf('contextIndicator={<Show when={subagentDetailThread()?.context_usage ?? subagentDetailThread()?.model_context}>');
    const submitIndex = src.indexOf('<FlowerComposerActions action={composerPrimaryActionKind()}');
    const actions = fs.readFileSync(path.join(path.dirname(surfacePath), 'composer', 'FlowerComposerActions.tsx'), 'utf8');

    expect(headerIndex).toBeGreaterThanOrEqual(0);
    expect(headerRowIndex).toBeGreaterThan(headerIndex);
    expect(timelineListIndex).toBeGreaterThanOrEqual(0);
    expect(dockIndex).toBeGreaterThanOrEqual(0);
    expect(src.indexOf('<Show when={!props.embeddedConversation}>{composerPanel()}</Show>')).toBeGreaterThan(timelineListIndex);
    expect(statusLaneIndex).toBeGreaterThan(dockIndex);
    expect(composerAnchorIndex).toBeGreaterThan(statusLaneIndex);
    expect(src).toContain('flower-composer-command-menu');
    expect(src).not.toContain('manualCompactThread');
    expect(composerIndex).toBeGreaterThan(src.indexOf('const composerInputSurface ='));
    expect(src.indexOf('{composerInputSurface()}', composerAnchorIndex)).toBeGreaterThan(composerAnchorIndex);
    expect(composerActionsIndex).toBeGreaterThan(composerIndex);
    expect(compactContextIndicatorIndex).toBeGreaterThanOrEqual(0);
    expect(contextIndicatorIndex).toBe(-1);
    expect(childContextIndex).toBeGreaterThanOrEqual(0);
    const childTimelineIndex = src.indexOf('renderTimeline=', childContextIndex);
    expect(childTimelineIndex).toBeGreaterThan(childContextIndex);
    expect(src.indexOf('{readingTimeline(true)}', childTimelineIndex)).toBeGreaterThan(childTimelineIndex);
    expect(submitIndex).toBeGreaterThan(compactContextIndicatorIndex);
    expect(submitIndex).toBeLessThan(src.indexOf('</FlowerComposerFooter>', composerActionsIndex));
    expect(actions).toContain('flower-composer-submit');
    expect(actions).toContain('data-flower-primary-action={props.action}');
    expect(src).toContain('!livePresentationConfirmed() || selectedThreadTerminalSyncing() ? null : flowerRunProgress(selectedThread())');
    expect(src).not.toContain('projectFlowerLiveProgress');
    expect(src).toContain('const selectedThreadHasLiveProgress = createMemo(() => selectedRunProgress() != null)');
    expect(src).toContain('<FlowerProgressIndicator');
    expect(src).toContain('progress={selectedRunProgress()');
    expect(src).not.toContain('const liveProgressIndicator');
    expect(src).not.toContain('flower-live-progress-placeholder');
    expect(src).not.toContain('data-flower-composer-more-item="context"');
    expect(src).toContain('<Show when={selectedContextUsage() ?? (selectedThread()?.model_context ? {} : undefined)}>');
    expect(src).toContain('usage={contextUsage()}');
    expect(src).toContain('copy().chat.modelStatus');
    const progress = fs.readFileSync(path.join(path.dirname(surfacePath), 'flowerLiveProgressLabel.ts'), 'utf8');
    expect(src).toContain('flowerLiveProgressLabel(copy(),');
    expect(progress).toContain('DEFAULT_FLOWER_SURFACE_COPY.chat.modelStatus');
    expect(progress).toContain('trimString(modelStatus.streaming) || fallback.streaming');
    expect(src).toContain('const thinking = createMemo(() => block().block_type === \'thinking\')');
    expect(src).toContain('<FlowerThinkingDisclosure');
    expect(src).toContain('expandLabel={() => copy().chat.expandThinking}');
    expect(src).toContain('collapseLabel={() => copy().chat.collapseThinking}');
    expect(src).toContain('class="flower-composer-anchor"');
    expect(src).toContain('executeCompactContextCommand');
    expect(src).toContain('if (!threadID) { notifyComposerError(copy().chat.compactContextEmpty); return; }');
    expect(src).not.toContain('contextIndicator()');
    expect(src).not.toContain('selectedThreadThinking');
    expect(src).not.toContain('thinkingIndicator');
    expect(src).not.toContain('flower-message-streaming-tail');
    expect(src).not.toContain('flower-streaming-cursor');
  });

  it('renders context compaction timeline decorations as non-message divider entries', () => {
    const src = surfaceSource();
    const dividerSrc = compactionDividerSource();

    expect(src).toContain("case 'context_compaction':");
    expect(src).toContain('compactionDividerEntry');
    expect(src).toContain('<FlowerContextCompactionDivider');
    expect(dividerSrc).toContain('flower-compaction-divider');
    expect(dividerSrc).toContain('data-flower-compaction-status={compaction().status}');
    expect(dividerSrc).toContain('class="flower-compaction-divider-tooltip floe-floating-presence floe-floating-tooltip"');
    expect(dividerSrc).toContain('role="tooltip"');
    expect(dividerSrc).toContain('when={tooltipPresence.mounted()}');
    expect(dividerSrc).toContain("role={hasDetail() ? 'button' : undefined}");
    expect(dividerSrc).toContain('tabIndex={hasDetail() ? 0 : -1}');
    expect(dividerSrc).toContain('onFocus={openTooltip}');
    expect(dividerSrc).toContain("if (event.relatedTarget || !panel()?.matches(':hover')) closeTooltip()");
    expect(dividerSrc).toContain("event.key === 'Escape' || event.key === 'Tab'");
    expect(dividerSrc).toContain('onClick={openTooltip}');
    expect(dividerSrc).toContain("event.key === 'Enter' || event.key === ' '");
    expect(dividerSrc).toContain('data-open="true"');
    expect(dividerSrc).not.toContain('flower-compaction-divider-detail');
    expect(src).not.toContain("case 'decoration':");
  });

  it('renders the scroll-to-latest control as a floating dock affordance above the composer', () => {
    const src = surfaceSource();
    const scrollTail = scrollTailSource();
    const dockIndex = src.indexOf('flower-chat-bottom-dock');
    const floatIndex = src.indexOf('flower-scroll-to-latest-float', dockIndex);
    const scrollButtonIndex = src.indexOf('flower-scroll-to-latest-button', floatIndex);
    const dockTrackIndex = src.indexOf('flower-chat-bottom-dock-track', scrollButtonIndex);
    const statusLaneIndex = src.indexOf('<Show when={!props.embeddedConversation}>{progressLane()}</Show>', dockTrackIndex);
    const composerIndex = src.indexOf('{composerInputSurface()}', statusLaneIndex);

    expect(dockIndex).toBeGreaterThanOrEqual(0);
    expect(floatIndex).toBeGreaterThan(dockIndex);
    expect(scrollButtonIndex).toBeGreaterThan(floatIndex);
    expect(dockTrackIndex).toBeGreaterThan(scrollButtonIndex);
    expect(statusLaneIndex).toBeGreaterThan(dockTrackIndex);
    expect(composerIndex).toBeGreaterThan(statusLaneIndex);
    expect(scrollTail).toContain('export function createFlowerScrollTailController');
    expect(src).toContain('const transcriptScroll = createFlowerScrollTailController');
    expect(src).toContain('const subagentDetailScroll = createFlowerScrollTailController');
    expect(src).toContain('const [transcriptLayoutRevision, setTranscriptLayoutRevision] = createSignal(0)');
    expect(src).toContain('const showScrollToLatestButton = createMemo');
    expect(src).toContain('aria-label={copy().chat.scrollToLatest}');
    expect(src).toContain('title={copy().chat.scrollToLatest}');
    expect(src).toContain('transcriptScroll.startFollowing();');
    expect(src.slice(scrollButtonIndex, dockTrackIndex)).toContain('onClick={() => returnToLatest()}');
    expect(src).toContain('const returnToLatest = async (child = false, smooth = true)');
    expect(src).toContain('if (stillRequested()) scroll.scrollToBottom({ smooth });');
    expect(scrollTail).toContain('FLOWER_TRANSCRIPT_SCROLL_TO_LATEST_MS');
    expect(scrollTail).not.toContain('captureWasNearBottom');
  });

  it('keeps selected thread tail reveal hidden without collapsing transcript layout', () => {
    const src = surfaceSource();
    const css = flowerCssSource();
    const preparingRuleStart = css.indexOf('.flower-chat-transcript[data-flower-tail-preparing="true"] .flower-transcript-stack');
    const preparingRuleEnd = css.indexOf('}', preparingRuleStart);
    const preparingRule = css.slice(preparingRuleStart, preparingRuleEnd);

    expect(src).toContain("data-flower-tail-preparing={selectedThreadTailPreparing() ? 'true' : undefined}");
    expect(src).toContain("aria-busy={selectedThreadTailPreparing() ? 'true' : undefined}");
    expect(src).toContain('&& !selectedThreadTailPreparing()');
    expect(preparingRuleStart).toBeGreaterThanOrEqual(0);
    expect(preparingRule).toContain('visibility: hidden');
    expect(preparingRule).toContain('pointer-events: none');
    expect(preparingRule).not.toContain('display: none');
  });

  it('adds copy actions and user message time metadata to chat messages', () => {
    const src = surfaceSource();
    const user = fs.readFileSync(path.join(path.dirname(surfacePath), 'chat', 'FlowerUserMessageActions.tsx'), 'utf8');
    const answer = fs.readFileSync(path.join(path.dirname(surfacePath), 'FlowerFinalAnswerFooter.tsx'), 'utf8');
    expect(src).toContain('<FlowerUserMessageActions id={message().id} createdAt={message().created_at_ms}');
    expect(src).toContain('<FlowerFinalAnswerFooter answer={finalAnswer?.()} message={message()}');
    expect(user).toContain('formatMessageTime(props.createdAt)');
    expect(user).toContain('flower-message-time');
    expect(user).toContain('props.labels.copyOriginal');
    expect(user).toContain('writeTextToClipboard(text)');
    expect(user).toContain('data-copied={copied()}');
    expect(user).toContain('window.setTimeout(() => setCopied(false), 1600)');
    expect(answer).toContain('props.copy.chat.copyMessage');
    expect(answer).toContain('writeTextToClipboard(content)');
    expect(answer).toContain("data-copied={copied() === 'message'}");
    expect(answer).toContain('window.setTimeout(() => setCopied(undefined), 1600)');
    expect(answer).toContain("block.type === 'content' && block.block_type !== 'thinking'");
    for (const actions of [user, answer]) {
      expect(actions).toContain('messageCopied');
      expect(actions).toContain('flower-message-copy-button');
      expect(actions).toContain('flower-message-copy-icon-idle');
      expect(actions).toContain('flower-message-copy-icon-copied');
    }
  });
});

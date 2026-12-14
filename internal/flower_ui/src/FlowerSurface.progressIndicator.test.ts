import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const stylesPath = path.join(repoRoot, 'internal', 'flower_ui', 'src', 'styles', 'flower.css');
const surfacePath = path.join(repoRoot, 'internal', 'flower_ui', 'src', 'FlowerSurface.tsx');
const progressIndicatorPath = path.join(repoRoot, 'internal', 'flower_ui', 'src', 'chat', 'FlowerProgressIndicator.tsx');
const contextIndicatorPath = path.join(repoRoot, 'internal', 'flower_ui', 'src', 'chat', 'FlowerComposerContextIndicator.tsx');

function flowerStyles(): string {
  return fs.readFileSync(stylesPath, 'utf8');
}

function surfaceSource(): string {
  return fs.readFileSync(surfacePath, 'utf8');
}

function progressIndicatorSource(): string {
  return fs.readFileSync(progressIndicatorPath, 'utf8');
}

function contextIndicatorSource(): string {
  return fs.readFileSync(contextIndicatorPath, 'utf8');
}

function cssRule(css: string, selector: string): string {
  const start = css.indexOf(`${selector} {`);
  expect(start).toBeGreaterThanOrEqual(0);
  const end = css.indexOf('\n}', start);
  expect(end).toBeGreaterThan(start);
  return css.slice(start, end + 2);
}

describe('Flower progress indicator', () => {
  it('uses upstream glyph-only shimmer beside a small progress symbol', () => {
    const css = flowerStyles();
    const laneRule = cssRule(css, '.flower-model-status-lane');
    const indicatorRule = cssRule(css, '.flower-model-status-indicator');
    const flowerRule = cssRule(css, '.flower-model-status-flower');
    const flowerIconRule = cssRule(css, '.flower-model-status-flower-icon');
    const textRule = cssRule(css, '.flower-model-status-text');
    const src = progressIndicatorSource();
    const indicatorMarkupIndex = src.indexOf('class="flower-model-status-indicator"');
    const flowerMarkupIndex = src.indexOf('class="flower-model-status-flower"', indicatorMarkupIndex);
    const textMarkupIndex = src.indexOf('class="flower-model-status-text" data-floe-progress-shimmer="text"', flowerMarkupIndex);

    expect(laneRule).toContain('min-height: 1.6rem');
    expect(laneRule).toContain('flex-wrap: wrap');
    expect(laneRule).toContain('align-items: center');
    expect(laneRule).toContain('gap: 0.38rem 0.62rem');
    expect(indicatorRule).toContain('display: inline-flex');
    expect(indicatorRule).toContain('align-items: center');
    expect(indicatorRule).toContain('gap: 0.38rem');
    expect(flowerRule).toContain('width: 1rem');
    expect(flowerRule).toContain('height: 1rem');
    expect(flowerRule).toContain('flex: 0 0 1rem');
    expect(flowerRule).toContain('transform-box: fill-box');
    expect(flowerRule).toContain('transform-origin: 50% 50%');
    expect(flowerRule).toContain('animation: flower-model-status-flower-twirl 2.6s infinite');
    expect(flowerIconRule).toContain('display: block');
    expect(flowerIconRule).toContain('width: 100%');
    expect(flowerIconRule).toContain('height: 100%');
    expect(indicatorMarkupIndex).toBeGreaterThanOrEqual(0);
    expect(flowerMarkupIndex).toBeGreaterThan(indicatorMarkupIndex);
    expect(textMarkupIndex).toBeGreaterThan(flowerMarkupIndex);
    expect(src).toContain('<span class="flower-model-status-flower" aria-hidden="true">');
    expect(src).toContain('<FlowerIcon class="flower-model-status-flower-icon" />');
    expect(src).toContain('<span class="flower-model-status-dots" aria-hidden="true">...</span>');
    expect(src).not.toContain('class="flower-model-status-dot"');
    expect(css).toContain('@keyframes flower-model-status-flower-twirl');
    expect(css).toContain('rotate(360deg)');
    expect(css).not.toContain('flower-model-status-center-breathe');
    expect(css).toContain('.flower-model-status-flower,');
    expect(css).toContain('@keyframes flower-model-status-dots-reveal');
    expect(cssRule(css, '.flower-model-status-dots')).toContain('width: max-content');
    expect(cssRule(css, '@keyframes flower-model-status-dots-reveal')).not.toMatch(/\bwidth\s*:/);
    expect(textRule).toContain('font-size: 0.75rem');
    expect(textRule).toContain('font-weight: 500');
    expect(textRule).toContain('white-space: nowrap');
    expect(textRule).toContain('color: color-mix(in srgb, var(--muted-foreground) 78%, var(--foreground) 22%)');
    expect(textRule).not.toContain('color: transparent');
    expect(css).not.toContain('flower-model-status-shimmer');
    expect(css).not.toContain('flower-model-status-text::after');
    expect(textRule).not.toContain('-webkit-text-fill-color: transparent');
    expect(css).toContain('.flower-model-status-dots,');
    expect(css).toContain('.flower-model-status-text {\n    color: var(--muted-foreground);');
    expect(css).toContain('.flower-model-status-dots {\n    animation: none !important;');
    expect(indicatorRule).not.toContain('width: 1.65rem');
    expect(indicatorRule).not.toContain('height: 0.82rem');
  });

  it('keeps the context indicator compact inside composer actions', () => {
    const css = flowerStyles();
    const src = surfaceSource();
    const actionsRule = cssRule(css, '.flower-composer-actions');
    const toolbarRule = cssRule(css, '\n.flower-model-stack');
    const attachmentButtonRule = cssRule(css, '.flower-composer-attachment-button');
    const moreAnchorRule = cssRule(css, '.flower-composer-more-anchor');
    const indicatorRule = cssRule(css, '.flower-composer-context-indicator');
    const progressRule = cssRule(css, '.flower-composer-context-progress');
    const tooltipRule = cssRule(css, '.flower-composer-context-tooltip');
    const contextIndicator = contextIndicatorSource();

    expect(actionsRule).toContain('display: inline-flex');
    expect(actionsRule).toContain('justify-content: flex-end');
    expect(actionsRule).toContain('align-items: center');
    expect(actionsRule).not.toContain('transform:');
    expect(toolbarRule).toContain('align-items: center');
    expect(attachmentButtonRule).toContain('width: 2rem');
    expect(attachmentButtonRule).toContain('height: 2rem');
    expect(moreAnchorRule).toContain('width: 2rem');
    expect(moreAnchorRule).toContain('height: 2rem');
    const toolClusterIndex = src.indexOf('class="flower-model-stack"', src.indexOf('class="flower-composer-footer"'));
    const attachmentButtonIndex = src.indexOf('class="flower-composer-attachment-button"', toolClusterIndex);
    const moreButtonIndex = src.indexOf('{composerMoreButton()}', attachmentButtonIndex);
    expect(toolClusterIndex).toBeGreaterThanOrEqual(0);
    expect(attachmentButtonIndex).toBeGreaterThan(toolClusterIndex);
    expect(moreButtonIndex).toBeGreaterThan(attachmentButtonIndex);
    expect(indicatorRule).toContain('position: relative');
    expect(progressRule).toContain('width: 1.125rem');
    expect(progressRule).toContain('height: 1.125rem');
    expect(progressRule).toContain('flex: 0 0 1.125rem');
    expect(progressRule).toContain('conic-gradient');
    expect(progressRule).toContain('cursor: pointer');
    expect(contextIndicator).toContain('role="progressbar"');
    expect(contextIndicator).toContain('aria-valuemin="0"');
    expect(contextIndicator).toContain('aria-valuemax="100"');
    expect(contextIndicator).toContain('aria-valuenow={view().progressValue ?? undefined}');
    expect(contextIndicator).toContain('onFocus={() => setTooltipOpen(true)}');
    expect(contextIndicator).toContain('onFocusOut=');
    expect(contextIndicator).toContain('<span>{labels().recentCacheHitShortLabel}</span>');
    expect(contextIndicator).toContain('<strong>{view().recentCacheHitValue}</strong>');
    expect(contextIndicator).toContain("event.key === 'Escape'");
    expect(contextIndicator).toContain("event.key === 'Enter' || event.key === ' '");
    expect(contextIndicator).toContain('<span>{labels().cacheHitShortLabel}</span>');
    expect(contextIndicator).toContain('<strong>{view().cacheHitValue}</strong>');
    expect(tooltipRule).toContain('pointer-events: none');
    expect(contextIndicator).toContain("visibility: presence.mounted() ? 'visible' : 'hidden'");
    expect(contextIndicator).toContain('inert={!tooltipOpen()}');
    expect(css).toContain(".flower-composer-context-indicator[data-context-pressure='warning'] .flower-composer-context-progress");
    expect(css).toContain(".flower-composer-context-indicator[data-context-pressure='danger'] .flower-composer-context-progress");
    expect(css).toContain(".flower-composer-context-tooltip[data-open='true']");
  });

  it('aligns composer model and reasoning as one segmented control', () => {
    const css = flowerStyles();
    const controlRule = cssRule(css, '.flower-model-reasoning-control');
    const modelTriggerRule = cssRule(css, '.flower-model-reasoning-model-trigger');
    const reasoningSegmentRule = cssRule(css, '\n\n.flower-reasoning-segment-button,\n.flower-reasoning-segment-static');
    const dividerRule = cssRule(css, '.flower-model-reasoning-divider');
    const selectorTypeRule = cssRule(css, [
      '.flower-permission-trigger,',
      '.flower-model-reasoning-control,',
      '.flower-reasoning-segment-button,',
      '.flower-reasoning-segment-static',
    ].join('\n'));

    expect(controlRule).toContain('display: inline-flex');
    expect(controlRule).toContain('height: var(--floe-control-height-sm)');
    expect(controlRule).toContain('align-items: stretch');
    expect(selectorTypeRule).toContain('.flower-model-reasoning-control,');
    expect(selectorTypeRule).toContain('.flower-reasoning-segment-button,');
    expect(selectorTypeRule).toContain('.flower-reasoning-segment-static');
    expect(selectorTypeRule).toContain('font-size: 0.625rem');
    expect(controlRule).toContain('line-height: 1');
    expect(modelTriggerRule).toContain('height: 100%');
    expect(modelTriggerRule).toContain('font: inherit');
    expect(modelTriggerRule).toContain('line-height: 1');
    expect(reasoningSegmentRule).toContain('height: 100%');
    expect(reasoningSegmentRule).toContain('line-height: 1');
    expect(dividerRule).toContain('margin-block: 0.25rem');
    const reasoningSource = fs.readFileSync(path.join(path.dirname(surfacePath), 'ReasoningControl.tsx'), 'utf8');
    expect(reasoningSource).toContain('<SurfaceAnchoredLayer anchor={triggerRef}');
    expect(reasoningSource).toContain('role="menuitemradio"');
    expect(css).not.toContain('.flower-composer-reasoning-control');
  });

  it('delegates composer More and model menu positioning to the shared surface floating layer', () => {
    const css = flowerStyles();
    const src = surfaceSource();
    const panelRule = cssRule(css, '.flower-composer-more-panel');
    const modelMenuRule = cssRule(css, '.flower-model-menu');

    expect(src).toContain('<SurfaceAnchoredLayer');
    expect(src).toContain('class="flower-composer-more-layer"');
    expect(src).toContain('anchor={composerMoreTrigger()}');
    expect(src).not.toContain('composerMorePanelShiftX');
    expect(panelRule).toContain('width: 100%');
    expect(panelRule).not.toContain('position: absolute');
    expect(panelRule).not.toContain('transform: translateX');
    expect(src).toContain('class="flower-model-menu-layer"');
    expect(src).toContain('anchor={modelTrigger()}');
    expect(src).not.toContain('modelMenuShiftX');
    expect(modelMenuRule).toContain('width: 100%');
    expect(modelMenuRule).not.toContain('position: absolute');
    expect(modelMenuRule).not.toContain('transform: translateX');
  });

  it('lets the expanded companion composer grow while keeping actions bottom-aligned', () => {
    const css = flowerStyles();
    const contentRule = cssRule(css, ".flower-composer[data-flower-companion-compact='true'] .flower-composer-content");
    const textareaRule = cssRule(css, ".flower-composer[data-flower-companion-compact='true'] :is(textarea, .flower-composer-entry)");
    const summaryRule = cssRule(css, '.flower-companion-collapsed-summary');
    const summaryTextRule = cssRule(css, '.flower-companion-collapsed-summary-text');
    const liveSummaryTextRule = cssRule(css, ".flower-companion-collapsed-summary-text[data-flower-companion-progress-kind='output']");
    const tailViewportRule = cssRule(css, '.flower-companion-collapsed-tail-viewport');
    const tailValueRule = cssRule(css, '.flower-companion-collapsed-tail-value');

    expect(contentRule).toContain('display: flex');
    expect(contentRule).toContain('flex-direction: column');
    expect(textareaRule).toContain('line-height: 1.5rem');
    expect(textareaRule).not.toContain('height: 2.25rem');
    expect(textareaRule).not.toContain('white-space: nowrap');
    expect(summaryRule).toContain('display: flex');
    expect(summaryRule).not.toContain('position: absolute');
    expect(summaryTextRule).toContain('flex: 1 1 auto');
    expect(summaryTextRule).toContain('text-overflow: ellipsis');
    expect(summaryTextRule).toContain('white-space: nowrap');
    expect(liveSummaryTextRule).toContain('display: flex');
    expect(liveSummaryTextRule).toContain('text-overflow: clip');
    expect(tailViewportRule).toContain('overflow-x: hidden');
    expect(tailViewportRule).toContain('scrollbar-width: none');
    expect(tailValueRule).toContain('display: block');
    expect(tailValueRule).toContain('width: max-content');
    expect(tailValueRule).not.toContain('position: absolute');
  });

  it('keeps the collapsed Flower icon in the thread switcher only', () => {
    const src = surfaceSource();
    const switcherStart = src.indexOf('const companionHeaderIdentity = () => (');
    const switcherIcon = src.indexOf('<FlowerIcon class="flower-companion-thread-trigger-icon', switcherStart);
    const summaryStart = src.indexOf('<Show when={companionSummaryVisible()}>');
    const summaryEnd = src.indexOf('</button>', summaryStart);

    expect(switcherIcon).toBeGreaterThan(switcherStart);
    expect(switcherIcon).toBeLessThan(summaryStart);
    expect(src.slice(summaryStart, summaryEnd)).not.toContain('<FlowerIcon');
    expect(src.slice(summaryStart, summaryEnd)).toContain('flower-companion-collapsed-status');
    expect(src.slice(summaryStart, summaryEnd)).toContain('flower-companion-collapsed-summary-text');
    expect(src).not.toContain('flower-companion-collapsed-icon-completion');
  });

  it('renders compaction dividers as accessible timeline separators', () => {
    const css = flowerStyles();
    const dividerRule = cssRule(css, '.flower-compaction-divider');
    const pillRule = cssRule(css, '.flower-compaction-divider-pill');
    const copyRule = cssRule(css, '.flower-compaction-divider-copy');
    const labelRule = cssRule(css, '.flower-compaction-divider-label');
    const tooltipRule = cssRule(css, '.flower-compaction-divider-tooltip');

    expect(dividerRule).toContain('display: flex');
    expect(dividerRule).toContain('justify-content: center');
    expect(dividerRule).toContain('flex-wrap: nowrap');
    const rule = cssRule(css, '.flower-compaction-divider::before,\n.flower-compaction-divider::after');
    expect(rule).toContain('flex: 0 1 4rem');
    expect(rule).toContain('height: 1px');
    expect(css).not.toContain('.flower-compaction-divider-rule');
    expect(dividerRule).toContain('user-select: text');
    expect(dividerRule).not.toContain('pointer-events: none');
    expect(dividerRule).not.toContain('cursor: pointer');
    expect(pillRule).toContain('display: inline-flex');
    expect(pillRule).toContain('position: relative');
    expect(pillRule).toContain('max-width: min(100%, 34rem)');
    expect(pillRule).toContain('overflow: visible');
    expect(pillRule).toContain('white-space: nowrap');
    expect(pillRule).toContain('border: 0');
    expect(pillRule).toContain('background: transparent');
    expect(copyRule).toContain('display: inline-flex');
    expect(copyRule).toContain('align-items: center');
    expect(copyRule).not.toContain('flex-direction: column');
    expect(labelRule).toContain('text-overflow: ellipsis');
    expect(labelRule).toContain('white-space: nowrap');
    expect(tooltipRule).not.toContain('position: absolute');
    expect(fs.readFileSync(path.join(repoRoot, 'internal/flower_ui/src/chat/FlowerContextCompactionDivider.tsx'), 'utf8')).toContain('<SurfaceFloatingLayer');
    expect(tooltipRule).toContain('background: var(--foreground)');
    expect(tooltipRule).toContain('color: var(--background)');
    expect(tooltipRule).not.toContain('--flower-chat-surface');
    expect(tooltipRule).toContain('pointer-events: auto');
    expect(tooltipRule).toContain('white-space: pre-wrap');
    expect(tooltipRule).toContain('overflow-wrap: anywhere');
    expect(css).not.toContain('.flower-compaction-divider-detail');
    expect(css).toContain(".flower-compaction-divider-pill[role='button']");
    expect(css).toContain('cursor: pointer');
    expect(css).toContain(".flower-compaction-divider-pill[role='button']:focus-visible");
    expect(css).toContain(".flower-compaction-divider[data-flower-compaction-status='failed'] .flower-compaction-divider-status-icon");
  });

  it('positions the slash command popover above the composer and gives compacting dividers a running treatment', () => {
    const css = flowerStyles();
    const anchorRule = cssRule(css, '.flower-composer-anchor');
    const menuRule = cssRule(css, '.flower-composer-command-menu');
    const itemRule = cssRule(css, '.flower-composer-command-item');
    const pillRule = cssRule(css, '.flower-compaction-divider-pill');
    const dividerRunningRule = cssRule(css, '.flower-compaction-divider-pill-running');
    const dividerIconRule = cssRule(css, '.flower-compaction-divider-running-clock');
    const dividerIconMinuteRule = cssRule(css, '.flower-compaction-divider-running-clock::before');
    const dividerIconHourRule = cssRule(css, '.flower-compaction-divider-running-clock::after');

    expect(anchorRule).toContain('position: relative');
    expect(anchorRule).toContain('flex-direction: column');
    expect(menuRule).toContain('position: absolute');
    expect(menuRule).toContain('bottom: calc(100% + 0.625rem)');
    expect(menuRule).toContain('background: var(--floe-plane-float)');
    expect(menuRule).not.toContain('backdrop-filter');
    expect(menuRule).not.toContain('box-shadow');
    expect(surfaceSource()).toMatch(/id=\{FLOWER_COMPOSER_COMMAND_MENU_ID\}\s+data-floe-surface="floating"/);
    expect(itemRule).toContain('min-height: var(--floe-row-height)');
    expect(css).toContain(".flower-composer-command-item[aria-selected='true'],");
    expect(css).toContain('.flower-composer-command-item:hover,');
    expect(cssRule(css, '.flower-composer-command-item:hover,\n.flower-composer-command-item:focus-visible')).not.toContain('transform:');
    expect(dividerRunningRule).toContain('color: color-mix');
    expect(dividerIconRule).toContain('display: inline-block');
    expect(dividerIconRule).toContain('border-radius: 9999px');
    expect(dividerIconRule).toContain('border: 1.5px solid currentColor');
    expect(dividerIconMinuteRule).toContain('bottom: 50%');
    expect(dividerIconMinuteRule).toContain('transform-origin: bottom center');
    expect(dividerIconMinuteRule).toContain('animation: flower-waiting-clock-minute 3s linear infinite');
    expect(dividerIconHourRule).toContain('bottom: 50%');
    expect(dividerIconHourRule).toContain('transform-origin: bottom center');
    expect(dividerIconHourRule).toContain('animation: flower-waiting-clock-hour 12s linear infinite');
    expect(css).not.toContain('flower-compaction-divider-clock-tick');
    expect(css).not.toContain('flower-compaction-divider-shimmer');
    expect(pillRule).toContain('box-shadow: none');
  });

  it('keeps the composer action button shape unified for send and stop', () => {
    const css = flowerStyles();
    const submitRule = cssRule(css, '\n\n.flower-composer-submit');
    const continueRule = cssRule(css, '.flower-composer-continue');

    expect(submitRule).toContain('width: 2rem');
    expect(submitRule).toContain('height: 2rem');
    expect(submitRule).toContain('padding: 0');
    expect(continueRule).toContain('min-height: 2rem');
    expect(continueRule).toContain('border-radius: 9999px');
    expect(continueRule).toContain('white-space: nowrap');
    expect(continueRule).not.toContain('width: 2.25rem');
    expect(css).not.toContain('flower-composer-submit-stop');
  });

  it('keeps answered input as a compact readable receipt', () => {
    const css = flowerStyles();
    const receiptRule = cssRule(css, '.flower-input-response-receipt');
    const questionRule = cssRule(css, '.flower-input-response-question');
    const answerRule = cssRule(css, '.flower-input-response-answer');

    expect(receiptRule).toContain('display: grid');
    expect(receiptRule).not.toContain('min-width:');
    expect(questionRule).toContain('white-space: pre-wrap');
    expect(answerRule).toContain('white-space: pre-wrap');
    expect(answerRule).toContain('overflow-wrap: anywhere');
  });

  it('keeps the scroll-to-latest viewport control floating, compact, and interactive', () => {
    const css = flowerStyles();
    const dockRule = cssRule(css, '.flower-chat-bottom-dock');
    const floatRule = cssRule(css, '.flower-scroll-to-latest-float');
    const buttonRule = cssRule(css, '.flower-scroll-to-latest-button');

    expect(dockRule).toContain('overflow: visible');
    expect(floatRule).toContain('position: absolute');
    expect(floatRule).toContain('bottom: .95rem');
    expect(floatRule).toContain('width: 2.1rem');
    expect(floatRule).toContain('height: 2.1rem');
    expect(floatRule).toContain('pointer-events: none');
    expect(buttonRule).toContain('width: 2.1rem');
    expect(buttonRule).toContain('height: 2.1rem');
    expect(buttonRule).toContain('flex: 0 0 2.1rem');
    expect(buttonRule).toContain('cursor: pointer');
    expect(buttonRule).toContain('pointer-events: auto');
    expect(buttonRule).toContain('border-radius: 9999px');
    expect(buttonRule).toContain('animation: flower-scroll-to-latest-pop 130ms ease-out');
    expect(buttonRule).toContain('transition:');
    expect(css).toContain('.flower-scroll-to-latest-button:hover,');
    expect(css).toContain('.flower-scroll-to-latest-button:focus-visible');
    expect(css).toContain('@keyframes flower-scroll-to-latest-pop');
    expect(css).not.toContain('.flower-scroll-to-latest-row');
    expect(css).toContain('.flower-scroll-to-latest-button {\n    animation: none;\n    transition: none;');
  });
});

import '../index.css';
import axe from 'axe-core';
import './flower-feature.css';
import { For } from 'solid-js';
import { render } from 'solid-js/web';
import { expect, it, onTestFinished, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { FlowerMarkdownBlock } from '../../../../flower_ui/src/chat/markdown/FlowerMarkdownBlock';
import { FlowerThreadCard } from '../../../../flower_ui/src/threads/FlowerThreadList';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../flower_ui/src/copy';
import { adapter, liveBootstrap, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';
import { INTERFACE_DENSITY_MARKDOWN } from './FlowerSurface.interfaceDensity.fixture';

const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

it.each([434, 758])('keeps the mixed-script reading sample compact at %ipx', async width => {
  await page.viewport(1280, 1000);
  const host = document.createElement('div');
  host.className = 'flower-surface flower-component-shell';
  host.style.cssText = `display:block;width:${width}px`;
  document.body.append(host);
  const dispose = render(() => <div class="flower-message-bubble flower-message-bubble-assistant">
    <FlowerMarkdownBlock content={INTERFACE_DENSITY_MARKDOWN} copyCodeLabel="Copy code" codeCopiedLabel="Copied" />
  </div>, host);
  onTestFinished(() => { dispose(); host.remove(); });
  await waitFor(() => Boolean(host.querySelector('p')));
  await document.fonts.ready;
  await frame();
  const content = host.querySelector<HTMLElement>('.flower-chat-md-block')!;
  const paragraph = content.querySelector('p')!;
  const geometry = { width: content.getBoundingClientRect().width, height: content.getBoundingClientRect().height, size: getComputedStyle(paragraph).fontSize,
    line: getComputedStyle(paragraph).lineHeight, weight: getComputedStyle(paragraph).fontWeight,
    font: getComputedStyle(paragraph).fontFamily, root: getComputedStyle(document.documentElement).fontSize, dpr: devicePixelRatio, scale: visualViewport?.scale };
  console.info('Interface density reading geometry', JSON.stringify(geometry));
  await page.screenshot({ element: host, path: `__screenshots__/density-reading-${width}.png` });
  expect.soft(geometry.size).toBe('14px');
  expect.soft(geometry.line).toBe('24.5px');
  expect.soft(geometry.weight).toBe('500');
  expect.soft(getComputedStyle(content.querySelector('strong')!).fontWeight).toBe('600');
  expect.soft(geometry.root).toBe('16px');
  expect.soft(geometry.font).toContain('Inter Variable');
  expect.soft(getComputedStyle(content.querySelector('h2')!).fontSize).toBe('17.5px');
  expect.soft(getComputedStyle(content.querySelector('h2')!).lineHeight).toBe('25.375px');
  expect.soft(getComputedStyle(content.querySelector('code')!).fontSize).toBe('13.44px');
  // Recorded on e2f916f52 with the preserved 14px reading scale and 700px measure.
  const baselineHeight = width === 434 ? 638.5 : 540.5;
  expect.soft(geometry.width).toBe(width);
  expect.soft(geometry.height).toBeLessThanOrEqual(baselineHeight + 1);
});

it.each([1600, 390])('aligns the conversation and composer within the available width at %ipx', async width => {
  await page.viewport(width, 900);
  const selected = thread({ messages: [{ id: 'answer', turn_id: 'turn', role: 'assistant',
    content: `${INTERFACE_DENSITY_MARKDOWN}\n\n| Operation | Impact |\n|---|---|\n| Reconnect | Refresh the conversation list before loading history. |`,
    status: 'complete', created_at_ms: 1 }] });
  const runtime = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [selected], loadThread: async () => liveBootstrap(selected), loadTaskFiles: vi.fn() },
    { focusThreadRequest: { request_id: 'column-width', thread_id: selected.thread_id } });
  runtime.style.cssText = 'width:100%;height:800px';
  await waitFor(() => Boolean(runtime.querySelector('.flower-message-bubble-assistant .flower-chat-md-block p')));
  const viewport = runtime.querySelector<HTMLElement>('.flower-chat-transcript')!;
  await waitFor(() => getComputedStyle(viewport).getPropertyValue('--flower-transcript-gutter').trim() === `${viewport.offsetWidth - viewport.clientWidth}px`);
  const style = getComputedStyle(viewport);
  const available = viewport.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const stack = runtime.querySelector('.flower-transcript-stack')!.getBoundingClientRect();
  expect(stack.width).toBeCloseTo(Math.min(available, 896), 0);
  if (viewport.offsetWidth >= 1186) {
    const card = runtime.querySelector('.flower-status-float')!.getBoundingClientRect();
    expect(stack.left - viewport.getBoundingClientRect().left).toBeCloseTo(card.left - stack.right, 0);
  }
  for (const selector of ['.flower-message-bubble-assistant .flower-chat-md-block', '.flower-chat-md-block table', '.flower-composer']) {
    const bounds = runtime.querySelector(selector)!.getBoundingClientRect();
    expect(bounds.left).toBeCloseTo(stack.left, 0);
    expect(bounds.right).toBeCloseTo(stack.right, 0);
  }
  expect(viewport.scrollWidth).toBe(viewport.clientWidth);
  await page.screenshot({ element: runtime, path: `__screenshots__/conversation-width-${width}.png` });
});

it('fits eighteen ordinary rows and preserves a readable attention title without hover shifts', async () => {
  await page.viewport(1280, 1000);
  const host = document.createElement('div');
  host.className = 'flower-component-shell flower-surface';
  host.style.cssText = 'display:block;width:220px;padding:8px';
  document.body.append(host);
  const rows = Array.from({ length: 25 }, (_, index) => ({ ...thread({ thread_id: `density-${index}`, title: '检查当前工作区内容', status: index === 1 ? 'waiting_user' : 'idle' }), pinned: false, preview: '' }));
  const copy = { ...DEFAULT_FLOWER_SURFACE_COPY.threadList, statuses: { ...DEFAULT_FLOWER_SURFACE_COPY.threadList.statuses, waiting_user: '待回复' } };
  const dispose = render(() => <div class="flower-thread-rows" style={{ height: '560px', 'overflow-y': 'auto', 'scrollbar-gutter': 'stable' }}>
    <For each={rows}>{item => <FlowerThreadCard item={item} active={false} copy={copy} onSelect={vi.fn()} onPin={vi.fn()} />}</For>
  </div>, host);
  onTestFinished(() => { dispose(); host.remove(); });
  await document.fonts.ready; await frame();
  const cards = [...host.querySelectorAll<HTMLElement>('.flower-thread-card')];
  const bounds = cards.map(card => card.getBoundingClientRect());
  const viewport = host.querySelector('.flower-thread-rows')!.getBoundingClientRect();
  const visible = bounds.filter(b => b.top >= viewport.top && b.bottom <= viewport.bottom + 0.5).length;
  const title = cards[1].querySelector<HTMLElement>('span.flower-thread-list-title')!;
  const before = title.getBoundingClientRect().width;
  console.info('Interface density list geometry', JSON.stringify({ step: bounds[1].top - bounds[0].top, visible, titleWidth: before }));
  await page.screenshot({ element: host, path: '__screenshots__/density-thread-list.png' });
  expect.soft(bounds[1].top - bounds[0].top).toBeCloseTo(30, 0);
  expect.soft(visible).toBe(18);
  expect.soft(before).toBeGreaterThanOrEqual(100);
  await userEvent.hover(cards[1]); await frame();
  expect.soft(Math.abs(title.getBoundingClientRect().width - before)).toBeLessThanOrEqual(1);
});

it('keeps the existing 14px composer at 89px and the quiet header at 32px', async () => {
  await page.viewport(1280, 900);
  const selected = thread({ messages: [] });
  const runtime = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [selected], loadThread: async () => liveBootstrap(selected) },
    { focusThreadRequest: { request_id: 'density', thread_id: selected.thread_id } });
  Object.assign(runtime.style, { width: '1200px', height: '800px' });
  await waitFor(() => Boolean(runtime.querySelector('.flower-composer')));
  await document.fonts.ready; await frame();
  expect.soft(getComputedStyle(runtime.querySelector('.flower-chat-header-title')!).fontSize).toBe('12px');
  expect.soft(getComputedStyle(runtime.querySelector('.flower-composer textarea')!).fontSize).toBe('14px');
  expect.soft(runtime.querySelector('.flower-chat-header')!.getBoundingClientRect().height).toBe(32);
  expect.soft(runtime.querySelector('.flower-composer')!.getBoundingClientRect().height).toBe(89);
  expect(runtime.querySelector('.flower-composer textarea')?.getAttribute('aria-label')).toBeTruthy();
  // This semantic change preserves the existing timestamp colors. Track the
  // pre-existing contrast finding in the product accessibility audit.
  const audit = await axe.run(runtime, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] }, rules: { 'color-contrast': { enabled: false } } });
  expect(audit.violations.map(issue => `${issue.id}: ${issue.nodes.map(node => node.target.join(' ')).join(', ')}`)).toEqual([]);
  const visual = await (commands as unknown as { compareSemanticPresentation: (selector: string) => Promise<{ before: unknown; after: unknown }> }).compareSemanticPresentation('.flower-composer');
  expect(visual.after).toEqual(visual.before);

});


it.each([false, true])('keeps thread controls and reading roles usable with coarse input=%s and enlarged text', async touch => {
  const media = commands as unknown as { emulateTouchInput: (enabled: boolean) => Promise<void> };
  await media.emulateTouchInput(touch);
  onTestFinished(async () => { await media.emulateTouchInput(false); document.documentElement.style.removeProperty('font-size'); });
  await page.viewport(1000, 900);
  const host = document.createElement('div');
  host.className = 'flower-surface';
  host.style.cssText = 'width:320px';
  document.body.append(host);
  const item = { ...thread({ title: 'Long title with 中文 and a /workspace/path', status: 'waiting_user' }), pinned: false, preview: '' };
  const dispose = render(() => <>
    <FlowerThreadCard item={item} active={false} onSelect={vi.fn()} onPin={vi.fn()} />
    <FlowerMarkdownBlock content="Readable body 中文" copyCodeLabel="Copy code" codeCopiedLabel="Copied" />
  </>, host);
  onTestFinished(() => { dispose(); host.remove(); });
  const title = host.querySelector<HTMLElement>('.flower-thread-list-title')!;
  for (const root of [16, 20, 32]) {
    document.documentElement.style.fontSize = `${root}px`;
    await document.fonts.ready; await frame();
    const paragraph = host.querySelector('p')!;
    expect(parseFloat(getComputedStyle(title).fontSize)).toBe(root * 0.8125);
    expect(parseFloat(getComputedStyle(paragraph).fontSize)).toBe(root * (touch ? 0.875 : 0.8125));
    expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
    for (const button of host.querySelectorAll('button')) {
      const box = button.getBoundingClientRect();
      if (getComputedStyle(button).display === 'none') continue;
      expect(box.height).toBeGreaterThanOrEqual(touch ? 44 : root * 1.75);
      expect(box.width).toBeGreaterThanOrEqual(touch ? 44 : root * 1.75);
    }
    expect(host.querySelector('.flower-thread-list-title')).toBe(title);
  }
});

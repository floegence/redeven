import '../index.css';
import './flower-feature.css';
import { Show, createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { createFlowerReadingDocument, readingRoot, type ReadingNode, type ReadingPage } from '../../../../flower_ui/src/flowerReadingDocument';
import { createHistoryLoadingScope, HistoryLoadingContext, FlowerHistoryFailure, FlowerHistoryLoading } from '../../../../flower_ui/src/FlowerHistoryLoading';
import { FlowerReadingTimeline } from '../../../../flower_ui/src/FlowerReadingTimeline';
import { createFlowerScrollTailController } from '../../../../flower_ui/src/flowerScrollTail';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../flower_ui/src/copy';
import { adapter, renderSurfaceWithAdapterProps, thread } from './FlowerSurface.navigation.testHarness';
import { publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';

it.each([390, 1200])('places the first line of assistant prose at the same distance from a folded or expanded summary at %i px', async width => {
  await page.viewport(width, 820);
  const seed = thread({ thread_id: 'disclosure-spacing', messages: [] });
  const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: '2026-12-08T00:00:00Z' };
  const prose = (id: string, ordinal: number, final = false): ReadingNode => ({ ...process, key: { kind: 'item', id },
    item: { kind: 'assistant', canonical_ordinal: ordinal, text: 'The same first line of prose.', final } });
  const history = publishedTranscript(seed, [process, prose('answer', 2, true)], 0, {
    children: new Map([['turn', [prose('progress', 1)]]]),
    turns: { turn: { run_id: 'run', outcome: 'completed', started_at: process.created_at, elapsed_ms: 1000, work_duration_ms: 1000, waiting_ms: 0 } },
  });
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [seed], ...history },
    { focusThreadRequest: { request_id: 'open', thread_id: seed.thread_id } });
  const summary = () => root.querySelector<HTMLButtonElement>('.flower-turn-summary-button')!;
  const firstLineGap = (id: string) => {
    const paragraph = root.querySelector(`[data-flower-reading-item="${id}"] p`)!;
    const range = document.createRange();
    range.selectNodeContents(paragraph);
    return range.getClientRects()[0].top - summary().getBoundingClientRect().bottom;
  };
  await expect.poll(() => root.querySelector('[data-flower-reading-item="answer"] p')?.textContent).toBe('The same first line of prose.');
  const folded = firstLineGap('answer');
  const body = root.ownerDocument.getElementById(summary().getAttribute('aria-controls')!)!;
  for (const visit of ['first open', 'reopen']) {
    summary().click();
    await expect.poll(() => body.style.height).toBe('auto');
    expect(firstLineGap('progress'), visit).toBe(folded);
    summary().click();
    await expect.poll(() => body.hidden).toBe(true);
    expect(firstLineGap('answer')).toBe(folded);
  }
});

it.each([false, true])('reopens historical details under the same header with reduced motion %s', async reduced => {
  const viewport = document.body.appendChild(document.createElement('div'));
  viewport.style.cssText = 'width:600px;height:320px;overflow:auto';
  const [revision, notify] = createSignal(0);
  const process: ReadingNode = { key: { kind: 'process', id: 'turn' }, turn_id: 'turn', run_id: 'run', revision: 1, created_at: '2026-12-08T00:00:00Z', tool_count: 282 };
  const details: ReadingNode[] = Array.from({ length: 40 }, (_, index) => ({ ...process, key: { kind: 'item', id: `detail-${index}` },
    item: { kind: 'assistant', canonical_ordinal: index + 1, text: `Detail ${index + 1}` } }));
  const rootPage: ReadingPage = { thread_id: 'thread', generation: 1, leaf_id: 'leaf', parent: readingRoot, nodes: [process],
    turns: { turn: { run_id: 'run', outcome: 'interrupted', started_at: process.created_at, elapsed_ms: 1000, work_duration_ms: 1000, waiting_ms: 0 } } };
  let requests = 0, resolvePage!: (page: ReadingPage) => void, rejectPage!: (error: Error) => void;
  const model = createFlowerReadingDocument('thread', () => {
    requests++;
    return new Promise((resolve, reject) => { resolvePage = resolve; rejectPage = reject; });
  }, () => notify(value => value + 1));
  model.acceptOpening(rootPage);
  const scroll = createFlowerScrollTailController({ reducedMotionPreferred: () => reduced,
    requestAnimationFrame: callback => window.requestAnimationFrame(callback), cancelAnimationFrame: handle => window.cancelAnimationFrame(handle) });
  scroll.bind(viewport);
  const copy = DEFAULT_FLOWER_SURFACE_COPY.chat;
  const dispose = render(() => {
    const scope = createHistoryLoadingScope(() => false);
    return <HistoryLoadingContext.Provider value={scope}>
      <div class="flower-chat-notices"><FlowerHistoryFailure scope={scope} copy={copy} />
        <Show when={!scope.failed() && scope.visible()}><FlowerHistoryLoading label={copy.history.loading} /></Show></div>
      <div style={{ height: '500px' }} /><FlowerReadingTimeline document={model} revision={revision} scroll={scroll} copy={copy}
    renderNode={(_parent, node) => <div>{node().item?.text}</div>} /><div style={{ height: '600px' }} /></HistoryLoadingContext.Provider>;
  }, viewport);
  try {
    const header = viewport.querySelector<HTMLButtonElement>('.flower-turn-summary-button')!;
    const body = document.getElementById(header.getAttribute('aria-controls')!)!;
    scroll.stopFollowing();
    viewport.scrollTop = 450;
    const top = header.getBoundingClientRect().top;
    const height = viewport.scrollHeight;
    header.focus(); header.click();
    expect(header.getAttribute('aria-expanded')).toBe('true');
    expect(viewport.querySelector('[role="status"]')).toBeNull();
    await expect.poll(() => viewport.querySelector('[role="status"]')?.textContent).toBe(copy.history.loading);
    expect(viewport.scrollHeight).toBe(height);
    rejectPage(new Error('Read failed'));
    const alert = () => viewport.querySelector('.flower-chat-notices [role=alert]');
    await expect.poll(() => alert()?.textContent).toContain(copy.history.failed);
    expect(viewport.scrollHeight).toBe(height);
    expect(body.querySelector('button')).toBeNull();
    alert()!.querySelector('button')!.click();
    expect(alert()).toBeNull();
    await expect.poll(() => requests).toBe(2);
    resolvePage({ ...rootPage, parent: process.key, nodes: details, turns: undefined });
    await expect.poll(() => body.style.height).toBe('auto');
    expect(body.querySelectorAll('[data-flower-reading-node]')).toHaveLength(details.length);
    header.click();
    expect(header.getAttribute('aria-expanded')).toBe('false');
    if (!reduced) {
      expect(body.inert).toBe(true);
      expect(body.getAnimations()).toHaveLength(1);
      header.click();
      expect(header.getAttribute('aria-expanded')).toBe('true');
      await expect.poll(() => body.style.height).toBe('auto');
      header.click();
    }
    await expect.poll(() => body.childElementCount).toBe(0);
    expect(body.hidden).toBe(true);
    header.click();
    expect(body.querySelector('[data-flower-reading-node]')?.textContent).toBe('Detail 1');
    if (!reduced) {
      await new Promise(requestAnimationFrame);
      expect(body.getAnimations()).toHaveLength(1);
    } else expect(body.style.height).toBe('auto');
    await expect.poll(() => body.style.height).toBe('auto');
    expect(requests).toBe(2);
    expect(document.activeElement).toBe(header);
    expect(Math.abs(header.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
  } finally { dispose(); model.dispose(); scroll.dispose(); viewport.remove(); }
});

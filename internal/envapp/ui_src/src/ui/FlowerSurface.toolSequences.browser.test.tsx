import '../index.css';
import './flower-feature.css';
import { builtInShellThemePresets } from '@floegence/floe-webapp-core/themes';
import { commands, page, userEvent } from 'vitest/browser';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { FlowerLiveStreamEnvelope, FlowerParentEvent, FlowerRuntimeCurrentView, FlowerRuntimeCurrentItem, FlowerToolCallPreview } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { applyFlowerRuntimeCurrentView } from '../../../../flower_ui/src/runtimeCurrentView';
import type { FlowerSurfaceCopy } from '../../../../flower_ui/src/copy';
import type { FlowerSurfaceProps } from '../../../../flower_ui/src/FlowerSurface';
import { createLocalizedFlowerSurfaceCopy } from '../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import { createTestI18nHelpers } from './i18n/locales/testDictionaries';
import type { EnvAppTranslationKey } from './i18n';
import { flowerActivityIdentity } from '../../../../flower_ui/src/flowerActivityIdentity';
import { renderThinkingComponent } from './flowerThinkingComponent.testHarness';
import { adapter, liveBootstrap, renderSurfaceWithAdapterProps, thread, waitFor } from './FlowerSurface.navigation.testHarness';

const media = commands as unknown as { emulateTouchInput: (enabled: boolean) => Promise<void>; emulateMediaPreferences: (input: { reducedMotion?: 'reduce' | 'no-preference'; forcedColors?: 'active' | 'none' }) => Promise<void> };
const evidence = commands as unknown as { recordFoldedThreadMetrics: (sample: 'growth' | 'switch' | 'motion-narrow' | 'motion-wide', metrics: Record<string, unknown>) => Promise<void> };
const item = (id: string, kind: FlowerRuntimeCurrentItem['kind'], text = id): FlowerRuntimeCurrentItem => ({ id, kind, text, turn_id: 'turn', run_id: 'run', ordinal: 0 });
const emptyLiveText = (id: string): FlowerRuntimeCurrentItem => ({ ...item(id, 'assistant', ''), live: true });
const tool = (id: string, status: 'success' | 'running' | 'error' = 'success', toolName = 'terminal_exec', renderer = 'terminal'): FlowerRuntimeCurrentItem => ({ ...item(id, 'tool'), activity: {
  item_id: id, tool_id: id, kind: 'tool', tool_name: toolName, status, severity: status === 'error' ? 'error' : status === 'running' ? 'normal' : 'quiet',
  needs_attention: status !== 'success', requires_approval: false,
  ...(status === 'error' ? { attention_reasons: ['error'] } : status === 'running' ? { attention_reasons: ['running'] } : {}),
  presentation: { label: `Execute ${id}`, renderer, payload: renderer === 'subagent_operation'
    ? { action: 'spawn', requested_count: 1 }
    : { operation: renderer === 'web_search' ? 'search' : 'exec', query: `query ${id}`, command: `echo ${id}`, output: `${id} output`, ...(status === 'error' ? { error: { message: `${id} failed` } } : {}) } },
} });
function current(items: FlowerRuntimeCurrentItem[], version = 1, parentEvents: readonly FlowerParentEvent[] = []): FlowerRuntimeCurrentView {
  return { thread_id: 'sequences', turn_id: 'turn', run_id: 'run', view_version: version, activity: 'active', run_progress: { phase: 'streaming' },
    turns: [{ turn_id: 'turn', run_id: 'run', started_at: '2026-10-21T10:00:00Z', elapsed_ms: 0, waiting_ms: 0,
      work_duration_ms: 0, intermediate_item_ids: [], final_item_ids: [], final_boundary_complete: false }],
    items: items.map((value, i) => ({ ...value, ordinal: i + 1 })),
    ...(parentEvents.length ? { parent_events: { thread_id: 'sequences', events: parentEvents,
      first_event_id: parentEvents[0]!.id, last_event_id: parentEvents.at(-1)!.id } } : {}),
  };
}
const preview = (id: string): FlowerToolCallPreview => ({
  thread_id: 'sequences', turn_id: 'turn', run_id: 'run', logical_request_id: 'request',
  attempt_id: 'attempt', attempt_epoch: 0, call_id: id, name: 'file_apply_patch', arguments_complete: false,
  preview: { display_name: `${id}.ts`, additions: 2 },
});
async function mount(items: FlowerRuntimeCurrentItem[], previews: readonly FlowerToolCallPreview[] = [], parentEvents: readonly FlowerParentEvent[] = [], partial = false, copy?: FlowerSurfaceCopy, surfaceProps?: Pick<FlowerSurfaceProps, 'presentation'>, peerItems?: FlowerRuntimeCurrentItem[]) {
  await page.viewport(1280, 900);
  const window = partial ? { first_item_id: items[0].id, last_item_id: items.at(-1)!.id, has_before: true, has_after: false } : undefined;
  let latest = { ...current(items, 1, parentEvents), ...(window ? { window } : {}), ...(previews.length ? { tool_call_previews: previews } : {}) };
  const seed = applyFlowerRuntimeCurrentView(thread({ thread_id: 'sequences', title: 'Tool sequences', messages: [] }), latest);
  const peerSeed = thread({ thread_id: 'peer', title: 'Another conversation' });
  const peerCurrent = peerItems && { ...current(peerItems), thread_id: 'peer' };
  const peer = peerCurrent ? applyFlowerRuntimeCurrentView(peerSeed, peerCurrent) : peerSeed;
  const values: FlowerLiveStreamEnvelope[] = [{ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [seed, peer] }];
  let wake: (() => void) | undefined;
  const root = renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: vi.fn(async () => [applyFlowerRuntimeCurrentView(seed, latest), peer]),
    loadThread: vi.fn(async id => id === peer.thread_id ? peerCurrent ? { thread: peer, current: peerCurrent } : liveBootstrap(peer) : { thread: applyFlowerRuntimeCurrentView(seed, latest), current: latest }),
    async *connectLiveStream({ signal }) {
      const abort = () => wake?.(); signal.addEventListener('abort', abort, { once: true });
      try { while (!signal.aborted) { const value = values.shift(); if (value) yield value; else await new Promise<void>(resolve => { wake = resolve; }); } }
      finally { signal.removeEventListener('abort', abort); }
    },
  }, { copy, ...surfaceProps });
  root.style.height = '780px';
  await waitFor(() => Boolean(root.querySelector('[data-thread-id="sequences"] button')));
  root.querySelector<HTMLButtonElement>('[data-thread-id="sequences"] button')!.click();
  await waitFor(() => Boolean(root.querySelector('[data-flower-activity-item-id], .flower-thinking-disclosure, .flower-tool-sequence-toggle')));
  await waitFor(() => root.querySelector('.flower-chat-transcript')?.getAttribute('data-flower-tail-preparing') !== 'true');
  return { root, push(next: FlowerRuntimeCurrentItem[], nextPreviews: readonly FlowerToolCallPreview[] = [], terminal = false) {
    latest = { ...current(next, latest.view_version + 1), ...(window ? { window } : {}), ...(nextPreviews.length ? { tool_call_previews: nextPreviews } : {}) };
    if (terminal) latest = { ...latest, activity: 'idle', run_progress: undefined, last_outcome: 'completed',
      turns: [{ ...latest.turns![0], ended_at: '2026-10-21T10:01:00Z', outcome: 'completed', elapsed_ms: 60000, work_duration_ms: 60000,
        final_item_ids: next.filter(value => value.kind === 'assistant').map(value => value.id), final_boundary_complete: true }] };
    values.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'sequences', current: latest }); wake?.();
  } };
}
const row = (root: HTMLElement, id: string) => root.querySelector<HTMLElement>(`[data-flower-activity-item-id="${id}"]`)!;
const group = (root: HTMLElement, id: string) => root.querySelector<HTMLElement>(`[data-flower-tool-row-identity="${id}"]`)
  ?? root.querySelector<HTMLElement>(`[data-flower-tool-row-identity="${CSS.escape(flowerActivityIdentity({ threadID: 'sequences', runID: 'run', turnID: 'turn', itemID: id }))}"]`)
  ?? row(root, id).closest<HTMLElement>('.flower-tool-sequence-node')!;
const toggle = (root: HTMLElement, id: string) => group(root, id).querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!;
const collapsed = (root: HTMLElement, id: string) => group(root, id).querySelector('.flower-tool-sequence-viewport')!.getAttribute('aria-hidden') === 'true';
const openGroup = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle[aria-expanded="false"]')?.click();
function terminalOutput(output: string) {
  const call = tool('inspected');
  return { ...call, activity: { ...call.activity!, presentation: {
    label: 'Inspect output', renderer: 'terminal', payload: { operation: 'exec', command: 'echo output', output },
  } } };
}
async function openOutput(root: HTMLElement) {
  openGroup(root);
  row(root, 'inspected').querySelector<HTMLButtonElement>('.flower-activity-inline-button')!.click();
  await waitFor(() => row(root, 'inspected').querySelector('.flower-activity-inline-details')?.getAttribute('data-state') === 'open');
  expect(root.querySelector('.flower-thinking-disclosure')).toBeNull();
  return root.querySelector<HTMLElement>('.flower-activity-terminal-output')!;
}
async function readToEnd(root: HTMLElement) {
  const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
  await (commands as unknown as { wheelScrollRegion: (input: { regionSelector: string; deltaY: number }) => Promise<unknown> })
    .wheelScrollRegion({ regionSelector: '.flower-chat-transcript', deltaY: viewport.scrollHeight });
  await expect.poll(() => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop).toBeLessThanOrEqual(1);
}
afterEach(async () => { await media.emulateTouchInput(false); document.getSelection()?.removeAllRanges(); await media.emulateMediaPreferences({ reducedMotion: 'no-preference', forcedColors: 'none' }); });

describe('consecutive tools in the shared Redi surface', () => {
  it('moves the live group edge continuously and reverses from the displayed height', async () => {
    const { root } = await mount(Array.from({ length: 10 }, (_, index) => tool(`live-${index}`)));
    const button = toggle(root, 'live-0');
    const body = group(root, 'live-0').querySelector<HTMLElement>('.flower-tool-sequence-body')!;
    const motion = () => body.getAnimations().find(animation => (animation.effect as KeyframeEffect).getKeyframes().some(frame => 'height' in frame));
    button.click();
    await expect.poll(() => Boolean(motion())).toBe(true);
    const opening = motion()!;
    opening.pause();
    const duration = Number(opening.effect!.getTiming().duration);
    const steps = Math.ceil(duration * 120 / 1000);
    let previous = 0;
    for (let index = 0; index <= steps; index++) {
      opening.currentTime = duration * index / steps;
      const height = body.getBoundingClientRect().height;
      expect(height).toBeGreaterThanOrEqual(previous);
      expect(height - previous).toBeLessThan(32);
      previous = height;
    }
    expect(previous).toBe(320);
    opening.currentTime = duration * 0.4;
    const between = body.getBoundingClientRect().height;
    expect(between).toBeGreaterThan(32);
    expect(between).toBeLessThan(300);
    button.click();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(body.inert).toBe(true);
    const closing = motion()!;
    closing.pause(); closing.currentTime = 0;
    expect(body.getBoundingClientRect().height).toBeCloseTo(between, 0);
    closing.finish();
    await expect.poll(() => body.getBoundingClientRect().height).toBe(0);
  });

  it.each([50, 100, 150])('paces a %i ms animation clock gap without skipping tool rows', async gap => {
    const { root } = await mount(Array.from({ length: 10 }, (_, index) => tool(`paced-${index}`)));
    const header = toggle(root, 'paced-0');
    const body = group(root, 'paced-0').querySelector<HTMLElement>('.flower-tool-sequence-body')!;
    header.focus();
    for (const opening of [true, false]) {
      await userEvent.keyboard('{Enter}');
      await expect.poll(() => body.getAnimations().length).toBe(1);
      const motion = body.getAnimations()[0];
      await motion.ready;
      const before = Number(motion.currentTime);
      motion.currentTime = before + gap;
      await new Promise(resolve => requestAnimationFrame(resolve));
      expect(Number(motion.currentTime) - before).toBeLessThanOrEqual(1000 / 30 + 0.1);
      expect(header.getAttribute('aria-expanded')).toBe(String(opening));
      await motion.finished;
      expect(body.offsetHeight).toBe(opening ? 320 : 0);
      expect(document.activeElement).toBe(header);
    }
  });

  it('settles the current height and skips subsequent geometry motion under reduced motion', async () => {
    const { root } = await mount([tool('motion-first'), tool('motion-second')]);
    const button = toggle(root, 'motion-first');
    const body = group(root, 'motion-first').querySelector<HTMLElement>('.flower-tool-sequence-body')!;
    button.click();
    await expect.poll(() => body.dataset.motion).toBe('opening');
    await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
    await expect.poll(() => body.dataset.motion).toBe('open');
    expect(body.offsetHeight).toBe(64);
    button.click();
    expect(body.offsetHeight).toBe(0);
    button.click();
    expect(body.offsetHeight).toBe(64);
    expect(body.getAnimations()).toHaveLength(0);
  });
  it.each([390, 1200])('paces mixed live rows past the same reading marker at %i px', async width => {
    await page.viewport(width, 800);
    await media.emulateMediaPreferences({ reducedMotion: 'no-preference' });
    const history = [tool('previous'), item('marker', 'assistant', Array.from({ length: 45 }, (_, index) => `Paragraph ${index}.`).join('\n\n'))];
    const { root, push } = await mount(history);
    root.style.width = `${width}px`;
    const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    const distance = () => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop;
    // Let ResizeObserver publish the new width before measuring live arrivals.
    // A width change intentionally snaps the transcript to its new tail.
    await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    await expect.poll(() => viewport.scrollTop > 100 && Math.abs(distance()) <= 1).toBe(true);
    const marker = viewport.querySelector<HTMLElement>('[data-flower-message-id="marker"] p:last-of-type')!;
    const initialTop = marker.getBoundingClientRect().top;
    const initialScroll = viewport.scrollTop;
    const additions = [tool('executing', 'running'), item('analysis', 'thinking', 'Inspect the result.'),
      item('response', 'assistant', Array.from({ length: 8 }, (_, index) => `Result ${index}.`).join('\n\n'))];
    let previous = initialScroll;
    let previousTime = performance.now();
    let peak = 0;
    let movingFrames = 0;
    const started = previousTime;
    for (let frame = 0; performance.now() - started < 1800; frame++) {
      if (frame === 0 || frame === 3 || frame === 6) push([...history, ...additions.slice(0, frame / 3 + 1)]);
      const time = await new Promise<number>(resolve => requestAnimationFrame(resolve));
      const delta = viewport.scrollTop - previous;
      if (delta > 0) movingFrames++;
      peak = Math.max(peak, delta * 16 / Math.max(8, time - previousTime));
      expect(Math.abs(initialTop - marker.getBoundingClientRect().top - (viewport.scrollTop - initialScroll))).toBeLessThanOrEqual(1);
      previous = viewport.scrollTop;
      previousTime = time;
    }
    expect(viewport.textContent).toContain('Result 7.');
    expect(viewport.scrollTop - initialScroll).toBeGreaterThan(100);
    expect(Math.abs(distance())).toBeLessThanOrEqual(1);
    expect(movingFrames).toBeGreaterThan(10);
    await evidence.recordFoldedThreadMetrics(width === 390 ? 'motion-narrow' : 'motion-wide',
      { width, movingFrames, travelPx: viewport.scrollTop - initialScroll, peakPxPer16Ms: peak, finalGapPx: distance() });
    expect(peak).toBeLessThanOrEqual(18);
  });
  it('retains the last finished tool quietly between live activities, then clears it when the turn ends', async () => {
    const finished = (id: string, end: number) => {
      const call = tool(id);
      return { ...call, activity: { ...call.activity!, started_at_unix_ms: 1000, ended_at_unix_ms: end } };
    };
    const calls = [finished('slow', 4000), finished('fast', 2000)];
    const { root, push } = await mount(calls);
    const header = toggle(root, 'slow');
    const titles = () => [...header.querySelectorAll('.flower-activity-inline-title')].map(title => title.textContent);
    expect(titles()).toEqual(['Run command: Execute slow']);
    expect(header.textContent).toContain('3s');
    expect(header.querySelector('[data-floe-progress-shimmer]')).toBeNull();
    expect(row(root, 'fast')).toBeNull();
    const thought = item('thinking', 'thinking', 'Preparing the next step.');
    push([...calls, { ...thought, live: true }]);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(titles()).toEqual(['Run command: Execute slow']);
    expect(root.querySelector('.flower-thinking-disclosure')).toBeNull();
    expect(root.textContent).not.toContain(thought.text);
    push([...calls, thought, tool('next', 'running')]);
    await expect.poll(titles).toEqual(['Run command: Execute next']);
    const title = header.querySelector('.flower-activity-inline-title')!;
    const target = title.querySelector('.flower-activity-inline-title-target')!;
    const common = document.createRange();
    common.setStart(target.firstChild!, 0);
    common.setEnd(target.firstChild!, target.textContent!.indexOf('next'));
    expect(parseFloat(getComputedStyle(title).getPropertyValue('--flower-focus-start')))
      .toBeCloseTo(common.getBoundingClientRect().right - title.getBoundingClientRect().left, 0);
    expect(getComputedStyle(header.querySelector('.flower-tool-sequence-chevron')!).opacity).toBe('0');
    push([...calls, thought, finished('next', 5000)]);
    await expect.poll(() => header.textContent).toContain('4s');
    expect(titles()).toEqual(['Run command: Execute next']);
    header.click();
    expect(header.textContent).toBe('3 tool calls');
    header.click();
    expect(titles()).toEqual(['Run command: Execute next']);
    push([...calls, thought, finished('next', 5000), item('answer', 'assistant', 'Done.')], [], true);
    await expect.poll(() => header.textContent).toBe('3 tool calls');
    expect(header.getAttribute('aria-label')).toBe('Expand tool calls: 3 tool calls');
  });
  it('shows exact folded history totals without treating a partial group as complete', async () => {
    const { root } = await mount([tool('partial'), tool('partial-error', 'error'), item('boundary', 'assistant'),
      tool('one'), tool('two', 'error'), tool('three'), item('after', 'assistant')], [], [], true);
    expect(toggle(root, 'partial').textContent).toBe('Consecutive tool calls');
    const history = toggle(root, 'one');
    expect(history.textContent).toBe('3 tool calls1 failed');
    expect(history.getAttribute('aria-label')).toContain('3 tool calls · 1 failed');
    expect(row(root, 'two')).toBeNull();
  });
  it('keeps Companion on the latest public tool through hidden reasoning and moves statistics to the open header', async () => {
    const html = document.documentElement;
    const previous = ['style', 'class', 'data-floe-shell-theme'].map(key => [key, html.getAttribute(key)] as const);
    onTestFinished(() => { for (const [key, value] of previous) { if (value === null) html.removeAttribute(key); else html.setAttribute(key, value); } });
    const theme = builtInShellThemePresets.find(preset => preset.name === 'porcelain-dark')!;
    html.classList.remove('light'); html.classList.add('dark'); html.dataset.floeShellTheme = theme.name;
    for (const [key, value] of Object.entries(theme.semanticTokens ?? {})) if (value) html.style.setProperty(key, value);
    await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
    const i18n = createTestI18nHelpers('zh-CN');
    const copy = createLocalizedFlowerSurfaceCopy({ locale: 'zh-CN', t: (key, params) => i18n.t(key as EnvAppTranslationKey, params),
      tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) });
    const calls = Array.from({ length: 5 }, (_, index) => tool(`checked-${index}`));
    calls[4] = { ...calls[4], activity: { ...calls[4].activity!, started_at_unix_ms: 1000, ended_at_unix_ms: 1504 } };
    const thought = { ...item('next-step', 'thinking'), output_started_at: '2026-10-21T10:00:00Z', output_ended_at: '2026-10-21T10:00:00.369Z' };
    const withRecord = [...calls.slice(0, 2), { ...thought, id: 'earlier-step' }, ...calls.slice(2)];
    const { root, push } = await mount([...withRecord, { ...thought, live: true }], [], [], false, copy, { presentation: 'companion' });
    await page.viewport(390, 850);
    const header = toggle(root, calls[0].id);
    expect(header.textContent).toContain('Execute checked-4');
    expect(header.textContent).not.toContain(copy.chat.thinkingActiveLabel);
    expect(header.textContent).toContain('504ms');
    expect(header.textContent).not.toContain('369ms');
    expect(header.querySelector('.flower-activity-inline-duration')!.getBoundingClientRect().width).toBeGreaterThan(0);
    expect(header.textContent).not.toContain(copy.chat.turnProcess.toolCalls(5));
    expect(header.querySelector('button, [tabindex]')).toBeNull();
    expect(group(root, calls[0].id).getBoundingClientRect().height).toBeCloseTo(header.getBoundingClientRect().height, 0);
    const transcript = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    await page.screenshot({ element: transcript, path: '__screenshots__/flower-current-thinking.png' });
    await userEvent.click(header);
    expect(header.textContent).toContain(copy.chat.turnProcess.toolCalls(5));
    expect(row(root, calls[4].id).getBoundingClientRect().height).toBeGreaterThan(0);
    const records = transcript.querySelectorAll<HTMLElement>('.flower-thinking-record');
    expect(records).toHaveLength(1);
    expect(records[0].innerText).toContain('0.4 秒');
    expect(records[0].getAnimations({ subtree: true })).toHaveLength(0);
    expect(records[0].querySelector('[aria-live], [role="status"], button')).toBeNull();
    expect(transcript.scrollWidth).toBeLessThanOrEqual(transcript.clientWidth + 1);
    await page.screenshot({ element: transcript, path: '__screenshots__/flower-current-expanded.png' });
    await userEvent.click(header.querySelector('.flower-tool-sequence-rail')!);
    expect(header.textContent).toContain('Execute checked-4');
    push([...withRecord, thought]);
    await expect.poll(() => header.textContent).not.toContain(copy.chat.thinkingActiveLabel);
    expect(header.textContent).not.toContain(copy.chat.turnProcess.toolCalls(5));
    expect(header.getAttribute('aria-expanded')).toBe('false');
  });
  it('keeps a standalone running tool static and makes its settled output inspectable', async () => {
    const { root, push } = await mount([tool('standalone', 'running')]);
    const active = row(root, 'standalone');
    expect(active.querySelector('.flower-activity-inline-button-static')).not.toBeNull();
    expect(root.querySelector('.flower-tool-sequence-toggle, .flower-activity-inline-chevron')).toBeNull();
    push([tool('standalone')]);
    await waitFor(() => Boolean(active.querySelector('button[aria-expanded="false"]')));
    expect(root.querySelector('.flower-tool-sequence-toggle')).toBeNull();
  });

  it('aligns quiet group and standalone headers without exposing hidden reasoning', async () => {
    const { root } = await mount([tool('first'), tool('second', 'error'), item('break', 'assistant', 'Checking the server.'),
      item('thought', 'thinking'), item('next', 'assistant'), tool('alone')]);
    const grouped = toggle(root, 'first');
    const single = row(root, 'alone').querySelector<HTMLButtonElement>('button[aria-expanded]')!;
    expect(root.querySelector('.flower-thinking-toggle')).toBeNull();
    expect(toggle(root, 'alone')).toBeNull();
    for (const width of [1280, 390]) {
      await page.viewport(width, 900);
      await userEvent.hover(root.querySelector<HTMLElement>('[data-flower-message-id="break"]')!);
      expect(grouped.matches(':hover')).toBe(false);
      expect(single.matches(':hover')).toBe(false);
      expect(getComputedStyle(grouped).backgroundColor).toBe('rgba(0, 0, 0, 0)');
      expect(getComputedStyle(single).backgroundColor).toBe('rgba(0, 0, 0, 0)');
      expect(single.offsetHeight).toBe(grouped.offsetHeight);
      for (const [individual, sequence] of [['icon', 'icon'], ['title', 'label']]) {
        const expected = single.getBoundingClientRect().left + (individual === 'icon' ? 0 : 16 + parseFloat(getComputedStyle(single).columnGap));
        for (const peer of [single.querySelector(`.flower-activity-inline-${individual}`), grouped.querySelector(`.flower-tool-sequence-${sequence}`)]) {
          expect(Math.abs(peer!.getBoundingClientRect().left - expected)).toBeLessThanOrEqual(1);
        }
      }
      const failures = grouped.querySelector('.flower-tool-sequence-failures')!;
      expect(failures.textContent).toBe('1 failed');
      const gap = grouped.querySelector('.flower-tool-sequence-chevron')!.getBoundingClientRect().left - failures.getBoundingClientRect().right;
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThanOrEqual(8);
      await page.screenshot({ element: root.querySelector<HTMLElement>('.flower-chat-transcript')!, path: `__screenshots__/flower-standalone-and-group-${width}.png` });
    }
    single.focus();
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => single.getAttribute('aria-expanded')).toBe('true');
    expect(grouped.getAttribute('aria-expanded')).toBe('false');
  });

  it('keeps one group trigger as parallel tools finish and history becomes inspectable', async () => {
    const first = tool('first', 'error'), second = tool('second', 'running'), last = tool('last', 'running');
    const { root, push } = await mount([first, second, last]);
    const groupNode = group(root, first.id);
    const header = toggle(root, first.id);
    expect(header.getAttribute('aria-expanded')).toBe('false');
    expect(header.textContent).toContain('Execute second');
    expect(header.textContent).toContain('Execute last');
    const before = header.getBoundingClientRect();
    const lastTitle = header.querySelectorAll('.flower-activity-inline-title')[1];
    push([first, tool(second.id), last]);
    await waitFor(() => !header.textContent?.includes('Execute second'));
    expect(header.querySelector('.flower-activity-inline-title')).toBe(lastTitle);
    expect(header.getBoundingClientRect().height).toBe(before.height);
    expect(header.getBoundingClientRect().top).toBeCloseTo(before.top, 1);
    expect(header.querySelector('.flower-tool-sequence-summary')!.getAnimations().map(animation => animation.id)).toContain('flower-heading-focus');
    const active = row(root, last.id);
    expect(header.textContent).toContain('Execute last');
    expect(header.querySelector('button')).toBeNull();
    expect(groupNode.getBoundingClientRect().height).toBeCloseTo(header.getBoundingClientRect().height, 0);
    push([first, tool(second.id), tool(last.id)]);
    await expect.poll(() => header.querySelector('[data-floe-progress-shimmer]')).toBeNull();
    expect(header.textContent).toContain('Execute last');
    expect(active.getBoundingClientRect().height).toBe(0);
    await userEvent.click(toggle(root, first.id));
    expect(header.textContent).toBe('3 tool calls1 failed');
    expect(row(root, last.id)).toBe(active);
    expect(active.querySelector('.flower-activity-inline-button')?.getAttribute('aria-expanded')).toBe('false');
  });

  it('shows only active rows until opened, then shows the whole list under its summary', async () => {
    await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
    const done = Array.from({ length: 20 }, (_, index) => tool(`done-${index}`));
    const thought = item('thought', 'thinking', 'Thinking about the results');
    const { root, push } = await mount([...done, tool('one', 'running'), tool('two', 'running'), { ...thought, live: true }]);
    const header = toggle(root, 'done-0');
    expect(header.getAttribute('aria-expanded')).toBe('false');
    const visibleTools = () => [...root.querySelectorAll<HTMLElement>('[data-flower-activity-item-id]')]
      .filter(element => element.getBoundingClientRect().height > 0).map(element => element.dataset.flowerActivityItemId);
    expect(visibleTools()).toEqual([]);
    expect([...header.querySelectorAll('.flower-activity-inline-title')].map(node => node.textContent)).toEqual(['Run command: Execute one', 'Run command: Execute two']);
    expect(group(root, 'done-0').getBoundingClientRect().height).toBeCloseTo(header.getBoundingClientRect().height, 0);
    push([...done, tool('one'), tool('two', 'error'), thought]);
    await expect.poll(() => header.querySelector('.flower-tool-sequence-summary')?.getAttribute('data-preview')).toBe('recent');
    expect(header.textContent).toContain('Execute two');
    expect(visibleTools()).toEqual([]);
    expect(root.querySelector('.flower-thinking-toggle')?.getBoundingClientRect().height ?? 0).toBe(0);
    expect(header.textContent).not.toMatch(/\d/);
    await userEvent.click(header);
    expect(header.textContent).toBe('22 tool calls1 failed');
    await waitFor(() => visibleTools().length === 22);
    const summary = header.querySelector('.flower-tool-sequence-summary')!;
    expect(getComputedStyle(summary).opacity).toBe('1');
    expect(summary.getBoundingClientRect().bottom).toBeLessThanOrEqual(row(root, 'done-0').getBoundingClientRect().top + 1);
    const body = group(root, 'done-0').querySelector<HTMLElement>('.flower-tool-sequence-body')!;
    expect(body.scrollHeight).toBeLessThanOrEqual(body.clientHeight + 1);
    expect(row(root, 'two').getBoundingClientRect().bottom).toBeLessThanOrEqual(body.getBoundingClientRect().bottom + 1);
    await userEvent.click(header);
    expect(visibleTools()).toEqual([]);
  });
  it('folds repeated canvas read failures and discloses individual calls beside the edit receipt', async () => {
    await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
    const canvas = (id: string, receipt = false) => {
      const source = tool(id, receipt ? 'success' : 'error', 'automation_read_definition', 'structured');
      return { ...source, activity: { ...source.activity, presentation: { renderer: 'structured', label: 'automation_read_definition',
        chips: receipt ? [] : [{ kind: 'read_validation', label: 'cause', value: 'automation.read.unexpected_receipt_id' }],
        payload: { operation: receipt ? 'read_edit_receipt' : 'automation_read_definition', ...(receipt ? {} : { error: { code: 'INVALID_ARGUMENTS', message: 'Omit request_id' } }) } } } };
    };
    const { root } = await mount([canvas('outline'), item('thought', 'thinking'), canvas('full'), canvas('receipt', true)]);
    await waitFor(() => collapsed(root, 'outline'));
    const button = toggle(root, 'outline');
    expect(button.textContent).toBe('2 tool calls2 failed');
    expect(row(root, 'receipt').textContent).toContain('View edit receipt');
    await userEvent.click(button);
    await waitFor(() => !collapsed(root, 'outline'));
    expect(button.getAttribute('aria-label')).toContain('2 failed');
    for (const id of ['outline', 'full']) expect(row(root, id).textContent).toContain('Read canvas');
  });
  it('does not measure retained tool row geometry to protect reading while following the tail', async () => {
    await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
    const first = tool('first'), active = tool('active', 'running');
    const { root, push } = await mount([first, active]);
    const retained = group(root, 'first');
    const bounds = vi.spyOn(retained, 'getBoundingClientRect');
    try {
      push([first, tool('active'), item('answer', 'assistant', 'The tools completed.')]);
      await waitFor(() => Boolean(root.querySelector('[data-flower-message-id="answer"]')));
      await waitFor(() => collapsed(root, 'first'));
      expect(bounds).not.toHaveBeenCalled();
      expect(group(root, 'first')).toBe(retained);
      expect(root.querySelector('[data-flower-message-id="answer"]')?.textContent).toContain('The tools completed.');
    } finally { bounds.mockRestore(); }
  });

  it.each([
    ['en-US', '2 failed'], ['zh-CN', '2 次失败'], ['zh-TW', '2 次失敗'],
    ['de-DE', '2 fehlgeschlagen'], ['ja-JP', '2 件失敗'], ['ko-KR', '2건 실패'],
    ['fr-FR', '2 échecs'], ['es-ES', '2 fallos'], ['pt-BR', '2 falhas'], ['ru-RU', '2 сбоя'],
  ] as const)('keeps the tool summary and every failure accessible without exposing reasoning in %s', async (locale, failures) => {
    const i18n = createTestI18nHelpers(locale);
    const copy = createLocalizedFlowerSurfaceCopy({ locale, t: (key, params) => i18n.t(key as EnvAppTranslationKey, params),
      tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) });
    const calls = [tool('summary-first', 'error'), item('summary-thought', 'thinking', 'Keep the reasoning available.'), tool('summary-last', 'error')];
    const { root, push } = await mount([...calls, item('progress', 'assistant', 'Reviewed.')], [], [], false, copy);
    const button = toggle(root, 'summary-first');
    expect(button.textContent).toBe(copy.chat.turnProcess.toolCalls(2) + failures);
    expect(button.getAttribute('aria-label')).toBe(`${copy.chat.turnProcess.expandTools}: ${copy.chat.turnProcess.toolCalls(2)} · ${failures}`);
    await userEvent.click(button);
    const label = button.querySelector<HTMLElement>('.flower-tool-sequence-label')!;
    const assertSummary = () => {
      expect([...label.children].map(child => child.textContent)).toEqual([copy.chat.turnProcess.toolCalls(2), failures]);
      expect(button.getAttribute('aria-label')).toContain(`${copy.chat.turnProcess.toolCalls(2)} · ${failures}`);
      expect(button.getAttribute('aria-label')).not.toMatch(/thinking|思考/i);
    };
    assertSummary();
    for (const width of [1280, 390]) {
      await page.viewport(width, 900);
      assertSummary();
      expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 1);
      if (locale === 'zh-CN' && import.meta.env.VITE_FLOWER_DESIGN_SCREENSHOTS === '1') {
        await page.screenshot({ element: root, path: `__screenshots__/flower-concise-summary-${width}.png` });
      }
    }
    await waitFor(() => group(root, 'summary-first').dataset.state === 'open');
    if (locale === 'zh-CN' && import.meta.env.VITE_FLOWER_DESIGN_SCREENSHOTS === '1') {
      await page.viewport(1280, 900);
      await Promise.all(group(root, 'summary-first').getAnimations({ subtree: true }).filter(animation => animation.effect?.getTiming().iterations !== Infinity).map(animation => animation.finished));
      await page.screenshot({ element: root.querySelector<HTMLElement>('.flower-chat-transcript')!, path: '__screenshots__/flower-sequence-open-zh.png' });
    }
    expect(root.querySelector('.flower-thinking-disclosure')).toBeNull();
    expect(root.textContent).not.toContain('Keep the reasoning available.');
    const failed = [...root.querySelectorAll<HTMLElement>('[data-flower-activity-status="error"]')];
    expect(failed.map(node => node.dataset.flowerActivityItemId)).toEqual(['summary-first', 'summary-last']);
    expect(failed.every(node => !node.closest('[inert]'))).toBe(true);
    push([...calls, item('summary-answer', 'assistant', 'Finished.')], [], true);
    await waitFor(() => root.textContent?.includes('Finished.') === true);
    assertSummary();
  });

  it.each([
    ['terminal_exec', 'terminal'], ['web_search', 'web_search'],
    ['computer_exec', 'computer'], ['browser_navigate', 'browser'], ['computer_capture_screenshot', 'computer'],
    ['file_read_many', 'structured'], ['extension.inspect', 'structured'],
  ])('points the %s disclosure right when closed and down when open', async (name, renderer) => {
    const base = tool('direction', 'success', name, renderer);
    const defaultOpen = name === 'computer_capture_screenshot';
    const call = { ...base, activity: { ...base.activity!, presentation: { ...base.activity!.presentation as Record<string, unknown>,
      ...(renderer === 'web_search' ? { payload: { operation: 'search', query: 'release', results_provided: true,
        results: [{ title: 'Release notes', url: 'https://example.test/release', snippet: 'A useful result.' }] } } : {}),
      ...(defaultOpen ? { target_refs: [{ kind: 'computer_frame', label: 'Screenshot', resource_ref: 'computer://page/' + 'a'.repeat(64) }] } : {}),
    } } };
    const { root, push } = await mount([call]);
    const button = row(root, 'direction').querySelector<HTMLButtonElement>('.flower-activity-inline-button')!;
    const chevron = button.querySelector<SVGSVGElement>('.flower-activity-inline-chevron')!;
    const glyph = chevron.querySelector<SVGGeometryElement>('path, polyline')!;
    // Assert the rendered direction, including the base glyph and CSS rotation.
    const direction = () => {
      const length = glyph.getTotalLength();
      const start = glyph.getPointAtLength(0);
      const end = glyph.getPointAtLength(length);
      const tip = glyph.getPointAtLength(length / 2);
      const vector = new DOMPoint(tip.x - (start.x + end.x) / 2, tip.y - (start.y + end.y) / 2);
      const transformed = vector.matrixTransform(new DOMMatrix(getComputedStyle(chevron).transform));
      return Math.abs(transformed.y) < 0.01 && transformed.x > 0 ? 'right'
        : Math.abs(transformed.x) < 0.01 && transformed.y > 0 ? 'down' : 'other';
    };
    if (defaultOpen) {
      expect(button.getAttribute('aria-expanded')).toBe('true');
      await waitFor(() => direction() === 'down');
      await userEvent.click(button);
      await waitFor(() => row(root, 'direction').dataset.state === 'closed');
      await waitFor(() => direction() === 'right');
    }
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(direction()).toBe('right');
    await userEvent.click(button);
    await waitFor(() => row(root, 'direction').dataset.state === 'open');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    await waitFor(() => direction() === 'down');
    push([call]);
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    expect(row(root, 'direction').querySelector('.flower-activity-inline-chevron')).toBe(chevron);
    expect(direction()).toBe('down');
    if (import.meta.env.VITE_FLOWER_DESIGN_SCREENSHOTS === '1') await page.screenshot({ element: root, path: '__screenshots__/flower-direction-' + name + '.png' });
    await userEvent.click(button);
    await waitFor(() => row(root, 'direction').dataset.state === 'closed');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    await waitFor(() => direction() === 'right');
  });

  it.each(['zh-CN', 'en-US'] as const)('omits absent BrowserUse observation copy in %s', async locale => {
    const i18n = createTestI18nHelpers(locale);
    const copy = createLocalizedFlowerSurfaceCopy({ locale, t: (key, params) => i18n.t(key as EnvAppTranslationKey, params),
      tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) });
    const base = tool('browser-clean', 'success', 'computer_exec', 'computer');
    const call = { ...base, activity: { ...base.activity!, presentation: { ...base.activity!.presentation as Record<string, unknown>,
      chips: [{ kind: 'browser_source', label: 'source', value: 'browser.managed' },
        { kind: 'computer_observation', label: 'observation', value: 'not_observed' }],
      payload: { rows_provided: true, inputs: [{ title: 'script', content: 'return 1;', format: 'code', language: 'javascript' }] },
    } } };
    const { root } = await mount([call], [], [], false, copy);
    const browserRow = row(root, 'browser-clean');
    expect(browserRow.textContent).toContain('BrowserUse');
    expect(browserRow.querySelector('.flower-activity-inline-icon svg')).not.toBeNull();
    const expectClean = () => {
      expect(browserRow.textContent).not.toContain('本次没有新的页面观察');
      expect(browserRow.textContent).not.toContain('No new page observation');
      expect(browserRow.querySelector('.flower-activity-inline-detail')).toBeNull();
    };
    expectClean();
    await userEvent.click(browserRow.querySelector<HTMLButtonElement>('.flower-activity-inline-button')!);
    await waitFor(() => browserRow.dataset.state === 'open');
    expectClean();
    expect(browserRow.textContent).toContain('return 1;');
    if (import.meta.env.VITE_FLOWER_DESIGN_SCREENSHOTS === '1') await page.screenshot({ element: root, path: '__screenshots__/flower-browser-clean-' + locale + '.png' });
  });

  it.each([{ width: 1280, touch: false }, { width: 360, touch: false }, { width: 360, touch: true }])('keeps standalone and grouped detail controls beside the content at $width pixels, touch=$touch', async ({ width, touch }) => {
    await media.emulateTouchInput(touch);
    const shortSource = tool('inline-short');
    const short = { ...shortSource, activity: { ...shortSource.activity!, started_at_unix_ms: 1000, ended_at_unix_ms: 1890,
      presentation: { ...shortSource.activity!.presentation!, label: 'pwd', payload: { operation: 'exec', command: 'pwd', output: '/workspace' } } } };
    const thought = { ...item('inline-thinking', 'thinking', 'Inspecting the result.'), started_at_unix_ms: 1000, ended_at_unix_ms: 1800 };
    const longSource = tool('inline-long-' + 'command-'.repeat(30));
    const long = { ...longSource, activity: { ...longSource.activity!, started_at_unix_ms: 1000, ended_at_unix_ms: 2200 } };
    const { root, push } = await mount([short]);
    await page.viewport(width, 900);
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const button = row(root, short.id).querySelector<HTMLElement>('.flower-activity-inline-button')!;
    const chevron = button.querySelector('.flower-activity-inline-chevron')!;
    const chevronCenter = () => { const bounds = chevron.getBoundingClientRect(); return bounds.left + bounds.width / 2; };
    expect(button.querySelector('.flower-activity-inline-title')!.textContent).toBe('Run command');
    expect(button.querySelector('.flower-activity-inline-duration')).not.toBeNull();
    const expectAdjacent = (target: HTMLElement) => {
      for (const text of target.querySelectorAll('.flower-activity-inline-title, .flower-activity-inline-detail, .flower-activity-inline-duration')) {
        expect(getComputedStyle(text).fontSize).toBe('13px');
        expect(getComputedStyle(text).lineHeight).toBe('18px');
      }
      const copy = target.querySelector<HTMLElement>('.flower-activity-inline-copy, .flower-activity-inline-title')!;
      const elapsed = target.querySelector<HTMLElement>('.flower-activity-inline-duration');
      const arrow = target.querySelector<HTMLElement>('.flower-activity-inline-chevron, .flower-thinking-toggle-icon')!;
      const visibleElapsed = elapsed && getComputedStyle(elapsed).display !== 'none';
      const next = visibleElapsed ? elapsed : arrow;
      const gap = next.getBoundingClientRect().left - copy.getBoundingClientRect().right;
      expect(gap).toBeGreaterThanOrEqual(0);
      expect(gap).toBeLessThanOrEqual(8);
      if (visibleElapsed) expect(arrow.getBoundingClientRect().left - elapsed.getBoundingClientRect().right).toBeLessThanOrEqual(8);
      const title = copy.querySelector('.flower-activity-inline-title') ?? copy;
      if (target === button) {
        const text = document.createRange(); text.selectNodeContents(title);
        expect(next.getBoundingClientRect().left - text.getBoundingClientRect().right).toBeLessThanOrEqual(8);
      }
      expect(arrow.getBoundingClientRect().right).toBeLessThanOrEqual(target.getBoundingClientRect().right);
      expect(target.scrollWidth).toBeLessThanOrEqual(target.clientWidth + 1);
    };
    expectAdjacent(button);
    push([short, thought, long, tool('inline-running', 'running'), tool('parallel', 'running')]);
    await waitFor(() => Boolean(root.querySelector('.flower-tool-sequence-toggle')));
    openGroup(root);
    const groupedCenter = chevronCenter();
    expect(button.getBoundingClientRect().left - toggle(root, short.id).getBoundingClientRect().left).toBeCloseTo(touch ? 44 : 32, 0);
    for (const target of root.querySelectorAll<HTMLElement>('.flower-activity-inline-button')) {
      if (target.querySelector('.flower-activity-inline-chevron, .flower-thinking-toggle-icon')) expectAdjacent(target);
    }
    await userEvent.click(button);
    await waitFor(() => button.getAttribute('aria-expanded') === 'true');
    expect(Math.abs(chevronCenter() - groupedCenter)).toBeLessThanOrEqual(0.1);
    expect(toggle(root, short.id).getAttribute('aria-expanded')).toBe('true');
    if (import.meta.env.VITE_FLOWER_DESIGN_SCREENSHOTS === '1') {
      await new Promise(resolve => setTimeout(resolve, 500));
      await page.screenshot({ element: root, path: '__screenshots__/flower-inline-tail-' + width + '-' + touch + '.png' });
    }
  });

  it.each(['full', 'companion'] as const)('keeps prose, activity and progress aligned through resize in %s', async presentation => {
    const prose = item('resize-prose', 'assistant', 'Stable transcript alignment.');
    const { root, push } = await mount([prose, tool('resize-tool')], [], [], false, undefined, { presentation });
    for (const width of [1280, 800, 360, 1280]) {
      await page.viewport(width, 900);
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const left = root.querySelector('[data-flower-message-id="resize-prose"] .flower-message-bubble')!.getBoundingClientRect().left;
      expect(Math.abs(row(root, 'resize-tool').querySelector('.flower-activity-inline-button')!.getBoundingClientRect().left - left)).toBeLessThanOrEqual(1);
      expect(Math.abs(root.querySelector('.flower-model-status-indicator')!.getBoundingClientRect().left - left)).toBeLessThanOrEqual(1);
    }
    const progress = root.querySelector('.flower-model-status-indicator')!;
    const left = progress.getBoundingClientRect().left;
    const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    const widthRead = vi.spyOn(viewport, 'offsetWidth', 'get');
    try {
      push([prose, tool('resize-tool'), tool('resize-second', 'running')]);
      await waitFor(() => Boolean(row(root, 'resize-second')));
      expect(toggle(root, 'resize-tool').textContent).toContain('Execute resize-second');
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      expect(progress.getBoundingClientRect().left).toBe(left);
      expect(widthRead).not.toHaveBeenCalled();
    } finally { widthRead.mockRestore(); }
  });

  it.each(['zh-CN', 'zh-TW', 'en-US', 'de-DE', 'ja-JP', 'ko-KR', 'fr-FR', 'es-ES', 'pt-BR', 'ru-RU'] as const)('keeps localized summary and summary button accessible at desktop and narrow widths in %s', async locale => {
    const i18n = createTestI18nHelpers(locale);
    const copy = createLocalizedFlowerSurfaceCopy({ locale, t: (key, params) => i18n.t(key as EnvAppTranslationKey, params),
      tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) });
    const { root } = await mount([tool('a'), tool('b', 'running')], [], [], true, copy);
    const button = toggle(root, 'a');
    const summary = button.querySelector<HTMLElement>('.flower-tool-sequence-summary')!;
    expect(button.querySelector('.flower-tool-sequence-action')).toBeNull();
    await waitFor(() => group(root, 'a').dataset.state === 'closed');
    expect(button.textContent).toContain(copy.chat.turnProcess.expandTools);
    expect(summary.scrollWidth).toBeLessThanOrEqual(summary.clientWidth + 1);
    await userEvent.click(button);
    await waitFor(() => group(root, 'a').dataset.state === 'open');
    await page.viewport(320, 850);
    expect(summary.querySelector('.flower-tool-sequence-label')!.textContent).toBe(copy.chat.turnProcess.continuousTools);
    expect(button.getAttribute('aria-label')).toContain(copy.chat.turnProcess.continuousTools);
    expect(button.getBoundingClientRect().bottom).toBeLessThanOrEqual(row(root, 'a').getBoundingClientRect().top + 1);
    if (locale === 'zh-CN') expect(summary.querySelector('.flower-tool-sequence-label')!.textContent).toBe('连续工具调用');
  });
  it('shows observed activity without claiming totals for an incomplete live group', async () => {
    const { root, push } = await mount([tool('a'), tool('b', 'running')], [], [], true);
    const button = toggle(root, 'a');
    expect(button.textContent).toContain('Execute b');
    expect(button.querySelector('.flower-tool-sequence-label')).toBeNull();
    push([tool('a'), tool('b'), tool('c', 'running')]);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await expect.poll(() => button.textContent).toContain('Execute c');
    expect(button.textContent).not.toContain('Execute b');
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });
  it('shows full group statistics inside a partial history window without waiting for turn completion', async () => {
    const { root } = await mount([item('before', 'assistant'), tool('a', 'running'), tool('b', 'running')], [], [], true);
    const button = toggle(root, 'a');
    button.click();
    expect(button.textContent).toContain('2 tool calls');
    expect(button.textContent).toContain('2 running');
    expect(button.textContent).not.toContain('Consecutive tool calls');
  });
  it('keeps returned uncertainty grouped and visible while preserving manual disclosure', async () => {
    const failed = tool('uncertain', 'error', 'computer_exec', 'structured');
    const uncertain = { ...failed, activity: { ...failed.activity!, presentation: { ...failed.activity!.presentation as Record<string, unknown>,
      chips: [{ kind: 'effect_outcome', label: 'result', value: 'uncertain', tone: 'warning' }] } } };
    const { root, push } = await mount([tool('before', 'running'), tool('uncertain', 'running')]);
    const header = toggle(root, 'before');
    expect(header.getAttribute('aria-expanded')).toBe('false');
    push([tool('before'), uncertain, tool('after')]);
    await expect.poll(() => header.textContent).toContain('Execute after');
    expect(root.querySelectorAll('.flower-tool-sequence-toggle')).toHaveLength(1);
    expect(toggle(root, 'before')).toBe(header);
    expect(collapsed(root, 'before')).toBe(true);
    expect(header.textContent).not.toMatch(/\d/);
    expect(header.textContent).not.toContain('Result unconfirmed');
    header.click();
    await waitFor(() => group(root, 'before').getAttribute('data-state') === 'open');
    expect(header.textContent).toContain('Result unconfirmed · 1');
    expect(row(root, 'uncertain').textContent).toContain('Result unconfirmed');
  });
  it.each([[4, 'mouse'], [24, 'mouse'], [24, 'keyboard']] as const)('keeps the selected tool in place across detail expansion and live output (%i rows, %s)', async (count, input) => {
    const calls = Array.from({ length: count }, (_, index) => tool('inspect-' + index));
    const selected = calls[count - 2];
    const withOutput = (output: string) => ({ ...selected, activity: { ...selected.activity!, presentation: {
      label: `Execute ${selected.id}`, renderer: 'terminal', payload: { command: 'inspect', output },
    } } });
    calls[count - 2] = withOutput('Line of output.\n'.repeat(80));
    const intro = item('intro', 'assistant', 'Context.\n\n'.repeat(50));
    const { root, push } = await mount([intro, ...calls]);
    openGroup(root);
    const selector = `[data-flower-activity-item-id="${selected.id}"] .flower-activity-inline-button`;
    const button = root.querySelector<HTMLButtonElement>(selector)!;
    await readToEnd(root);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const click = (commands as unknown as { clickVisibleControl: (selector: string, input: 'mouse') => Promise<void> }).clickVisibleControl;
    const top = button.getBoundingClientRect().top;
    const offsets: number[] = [];
    let frame = 0;
    const sample = () => { offsets.push(button.getBoundingClientRect().top - top); frame = requestAnimationFrame(sample); };
    sample();
    try {
      if (input === 'keyboard') { button.focus({ preventScroll: true }); await userEvent.keyboard('{Enter}'); }
      else await click(selector, 'mouse');
      await waitFor(() => row(root, selected.id).dataset.state === 'open');
      const panel = row(root, selected.id).querySelector<HTMLElement>('.flower-activity-inline-details')!;
      expect(panel.getBoundingClientRect().top).toBeGreaterThanOrEqual(button.getBoundingClientRect().bottom - 1);
      const updated = withOutput('Line of output.\n'.repeat(100) + 'Late output.');
      push([intro, ...calls.map(call => call.id === selected.id ? updated : call), tool('inspect-live', 'running')]);
      await waitFor(() => Boolean(row(root, 'inspect-live')));
      await waitFor(() => panel.textContent?.includes('Late output.') === true);
      await new Promise(resolve => setTimeout(resolve, 160));
      expect(Math.max(...offsets.map(Math.abs))).toBeLessThanOrEqual(1);
    } finally { cancelAnimationFrame(frame); }
  });

  it('defers unopened historical tool details until expansion and retains inspected content', async () => {
    const history = Array.from({ length: 300 }, (_, index) => tool(`deferred-${index}`));
    const tail = [item('progress', 'assistant'), tool('active-a'), tool('active-b', 'running')];
    const { root, push } = await mount([...history, ...tail]);
    const header = toggle(root, 'deferred-0');
    expect(header.textContent).toBe('300 tool calls');
    expect(collapsed(root, 'deferred-0')).toBe(true);
    expect(root.querySelector('[data-flower-activity-item-id="deferred-0"]')).toBeNull();
    expect(root.querySelector('[data-flower-activity-item-id="deferred-299"]')).toBeNull();
    expect(root.querySelectorAll('[data-flower-activity-item-id]')).toHaveLength(1);
    expect(root.querySelectorAll('.flower-turn-row').length).toBeLessThan(10);
    expect(root.querySelectorAll('.flower-tool-sequence-node').length).toBeLessThan(5);
    push([...history, tool('deferred-300'), ...tail]);
    await waitFor(() => header.textContent === '301 tool calls');
    expect(row(root, 'deferred-300')).toBeNull();
    header.click();
    await waitFor(() => group(root, 'deferred-0').dataset.state === 'open');
    expect(header.textContent).toContain('301 tool calls');
    const inspected = row(root, 'deferred-299');
    expect(inspected).not.toBeNull();
    expect(root.querySelectorAll('[data-flower-activity-item-id]')).toHaveLength(302);
    expect(row(root, 'deferred-300')).not.toBeNull();
    header.click();
    await waitFor(() => group(root, 'deferred-0').dataset.state === 'closed');
    header.click();
    await waitFor(() => group(root, 'deferred-0').dataset.state === 'open');
    expect(row(root, 'deferred-299')).toBe(inspected);
  });

  it('keeps folded DOM and height bounded as uninspected live calls accumulate', async () => {
    await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
    const calls = Array.from({ length: 1000 }, (_, index) => tool(`growing-${index}`));
    const { root, push } = await mount(calls.slice(0, 10));
    const header = toggle(root, calls[0].id);
    const transcript = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    const before = { nodes: transcript.querySelectorAll('*').length, height: transcript.scrollHeight };
    for (const count of [11, 12, 13, 14, 20, 50, 100, 500, 1000]) {
      push(calls.slice(0, count));
      await waitFor(() => header.textContent?.includes(`Execute growing-${count - 1}`) === true);
      expect(header.dataset.flowerLoadedMembers).toBe(String(count));
      expect(transcript.querySelectorAll('.flower-turn-row').length).toBeLessThan(5);
      expect(transcript.querySelectorAll('*').length).toBeLessThanOrEqual(before.nodes + 2);
      expect(Math.abs(transcript.scrollHeight - before.height)).toBeLessThanOrEqual(1);
    }
    await evidence.recordFoldedThreadMetrics('growth', { nodesAt10: before.nodes, nodesAt1000: transcript.querySelectorAll('*').length,
      rowsAt1000: transcript.querySelectorAll('.flower-turn-row').length, heightAt10: before.height, heightAt1000: transcript.scrollHeight });
  });

  it('switches between running folded histories with the correct visible tail and enabled composer', async () => {
    const history = (id: string, count: number) => [...Array.from({ length: count }, (_, index) => tool(`${id}-${index}`)),
      item(`${id}-text`, 'assistant', `${id} visible reply`), tool(`${id}-active`, 'running')];
    const { root } = await mount(history('sequences', 1000), [], [], false, undefined, undefined, history('peer', 300));
    const timings: Record<string, number[]> = { sequences: [], peer: [] };
    for (let index = 0; index < 42; index++) {
      const id = index % 2 ? 'sequences' : 'peer';
      const button = root.querySelector<HTMLButtonElement>(`[data-thread-id="${id}"] .flower-thread-card-select-button`)!;
      let start = 0, trusted = false;
      button.addEventListener('click', event => { start = event.timeStamp; trusted = event.isTrusted; }, { once: true, capture: true });
      let frames = 0, elapsed = 0;
      const stable = new Promise<void>((resolve, reject) => {
        const deadline = performance.now() + 5000;
        const sample = () => {
          const main = root.querySelector<HTMLElement>('[data-flower-selected-thread-id]');
          const editor = main?.querySelector<HTMLTextAreaElement>('.flower-composer textarea');
          const viewport = main?.querySelector('.flower-chat-transcript')?.getBoundingClientRect();
          const reply = main?.querySelector(`[data-flower-message-id="${id}-text"]`);
          const bounds = reply?.getBoundingClientRect();
          const ready = start && main?.dataset.flowerSelectedThreadId === id && main.dataset.flowerSelectedThreadStatus === 'running'
            && main.dataset.flowerSelectedThreadLoading === 'false' && !main.dataset.flowerPendingThreadId && !main.querySelector('[data-flower-tail-preparing="true"]')
            && editor && !editor.disabled && editor.clientHeight && viewport && bounds && bounds.height && bounds.top < viewport.bottom && bounds.bottom > viewport.top
            && reply?.textContent?.includes(`${id} visible reply`) && row(root, `${id}-active`);
          frames = ready ? frames + 1 : 0;
          if (frames === 3) { elapsed = performance.now() - start; resolve(); }
          else if (performance.now() >= deadline) reject(new Error(`No stable running destination: ${id}`));
          else requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      await Promise.all([stable, userEvent.click(button)]);
      expect(trusted).toBe(true);
      if (index >= 2) timings[id].push(elapsed);
    }
    await evidence.recordFoldedThreadMetrics('switch', { samplesMs: timings });
    for (const samples of Object.values(timings)) {
      const sorted = [...samples].sort((left, right) => left - right);
      const p95 = sorted[Math.ceil(samples.length * 0.95) - 1];
      expect(p95).toBeLessThan(250);
    }
  }, 30000);

  it.each([
    ['success', false, 1280], ['running', false, 1280],
    ['success', true, 1280], ['running', false, 390],
  ] as const)('scrolls over short %s tool rows with details open=%s at width %i', async (status, detailsOpen, width) => {
    const history = item('scroll-history', 'assistant', 'Earlier conversation paragraph.\n\n'.repeat(60));
    const initial = [history, tool('scroll-first', status), tool('scroll-last', status)];
    const { root, push } = await mount(initial);
    openGroup(root);
    await page.viewport(width, 900);
    const transcript = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    const sequence = root.querySelector<HTMLElement>('.flower-tool-sequence-body')!;
    await readToEnd(root);
    const trigger = row(root, 'scroll-last').querySelector<HTMLButtonElement>('button')!;
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    if (detailsOpen) {
      trigger.click();
      await waitFor(() => row(root, 'scroll-last').dataset.state === 'open');
    }
    expect(sequence.scrollHeight).toBe(sequence.clientHeight);
    const wheel = commands as unknown as { wheelScrollRegion: (request: { regionSelector: string; targetSelector: string; deltaY: number }) => Promise<{ before: number; after: number }> };
    let beforeWheel = transcript.scrollTop;
    transcript.addEventListener('wheel', () => { beforeWheel = transcript.scrollTop; }, { once: true });
    await wheel.wheelScrollRegion({ regionSelector: '.flower-chat-transcript', targetSelector: '[data-flower-activity-item-id="scroll-last"] button', deltaY: -180 });
    await expect.poll(() => transcript.scrollTop).toBeLessThan(beforeWheel - 100);
    const readingTop = transcript.scrollTop;
    push([...initial, item('scroll-growth', 'assistant', 'New output.\n\n'.repeat(10))]);
    await waitFor(() => root.textContent?.includes('New output.') === true);
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    expect(transcript.scrollTop).toBe(readingTop);
  });

  it.each([1280, 390])('scrolls the conversation over short expanded output at width %i', async width => {
    const initial = [item('thinking-history', 'assistant', 'Earlier conversation paragraph.\n\n'.repeat(60)),
      item('short-thinking', 'thinking', 'A short reasoning paragraph.'), tool('short-output')];
    const { root, push } = await mount(initial);
    await page.viewport(width, 900);
    expect(root.querySelector('.flower-thinking-toggle')).toBeNull();
    row(root, 'short-output').querySelector<HTMLButtonElement>('.flower-activity-inline-button')!.click();
    const content = root.querySelector<HTMLElement>('.flower-activity-inline-details-content')!;
    const transcript = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    await expect.poll(() => content.closest('.flower-activity-inline-details')!.getAttribute('data-state')).toBe('open');
    root.querySelector<HTMLButtonElement>('[data-flower-scroll-to-latest]')?.click();
    await expect.poll(() => transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop).toBeLessThanOrEqual(1);
    expect(content.scrollHeight).toBe(content.clientHeight);
    const wheel = commands as unknown as { wheelScrollRegion: (request: { regionSelector: string; targetSelector: string; deltaY: number }) => Promise<{ before: number; after: number }> };
    let before = transcript.scrollTop;
    transcript.addEventListener('wheel', () => { before = transcript.scrollTop; }, { once: true });
    await wheel.wheelScrollRegion({ regionSelector: '.flower-chat-transcript', targetSelector: '.flower-activity-inline-details-content', deltaY: -180 });
    await expect.poll(() => transcript.scrollTop).toBeLessThan(before - 100);
    const readingTop = transcript.scrollTop;
    push([...initial, item('thinking-growth', 'assistant', 'Later output.\n\n'.repeat(10))]);
    await waitFor(() => root.textContent?.includes('Later output.') === true);
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    expect(transcript.scrollTop).toBe(readingTop);
  });

  it.each([['wheel', false], ['keyboard', false], ['wheel', true], ['keyboard', true]] as const)('hands long file edge input to the transcript with %s (grouped: %s)', async (source, grouped) => {
    const file = tool('long-file', 'success', 'file_read', 'file');
    const initial = [item('thinking-history', 'assistant', 'Earlier conversation paragraph.\n\n'.repeat(60)),
      item('long-thinking', 'thinking', 'Reasoning line.\n'.repeat(100)), { ...file, activity: { ...file.activity!, presentation: {
        label: 'Read log', renderer: 'file', payload: { operation: 'read', display_name: 'log.txt', content: 'Log line.\n'.repeat(100) },
      } } }, ...(grouped ? [tool('after-thinking')] : [])];
    const { root, push } = await mount(initial);
    if (grouped) openGroup(root);
    expect(root.querySelector('.flower-thinking-toggle')).toBeNull();
    row(root, 'long-file').querySelector<HTMLButtonElement>('.flower-activity-inline-button')!.click();
    const content = root.querySelector<HTMLElement>('.flower-activity-file-read-content')!;
    const transcript = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    await expect.poll(() => content.closest('.flower-activity-inline-details')!.getAttribute('data-state')).toBe('open');
    expect(content.scrollHeight).toBeGreaterThan(content.clientHeight * 2);
    // Opening pins the title; expose its reading body before testing native
    // nested input, so hover cannot fight that anchor or hit the composer.
    root.querySelector<HTMLButtonElement>('[data-flower-scroll-to-latest]')?.click();
    await expect.poll(() => transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop).toBeLessThanOrEqual(1);
    const wheel = commands as unknown as { wheelScrollRegion: (request: { regionSelector: string; targetSelector: string; deltaY: number; preserveScroll?: boolean }) => Promise<{ before: number; after: number }> };
    const input = async (direction: number, preserveScroll = false) => {
      if (source === 'keyboard') { content.focus({ preventScroll: true }); await userEvent.keyboard(direction < 0 ? preserveScroll ? '{PageUp}' : '{ArrowUp}' : '{PageDown}'); }
      else await wheel.wheelScrollRegion({ regionSelector: '.flower-chat-transcript', targetSelector: '.flower-activity-file-read-content', deltaY: direction * 120, preserveScroll });
    };
    content.scrollTop = 200;
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    let outerTop = transcript.scrollTop;
    // Initial hover makes the reading region visible before measuring ownership.
    if (source === 'wheel') transcript.addEventListener('wheel', () => { outerTop = transcript.scrollTop; }, { once: true });
    const innerEnd = new Promise<void>(resolve => content.addEventListener('scrollend', () => resolve(), { once: true }));
    await input(-1);
    await expect.poll(() => content.scrollTop).toBeLessThan(190);
    await innerEnd;
    expect(transcript.scrollTop).toBe(outerTop);
    content.scrollTop = 0;
    const end = new Promise<void>(resolve => transcript.addEventListener('scrollend', () => resolve(), { once: true }));
    await input(-1, true);
    await expect.poll(() => transcript.scrollTop).toBeLessThan(outerTop - 10);
    await end;
    const readingTop = transcript.scrollTop;
    push([...initial, item('thinking-growth', 'assistant', 'Later output.\n\n'.repeat(2))]);
    await waitFor(() => root.textContent?.includes('Later output.') === true);
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    expect(transcript.scrollTop).toBe(readingTop);
    content.scrollTop = content.scrollHeight;
    await input(1);
    await expect.poll(() => transcript.scrollTop).toBeGreaterThan(readingTop + 10);
  });

  it.each([
    ['terminal', 'terminal_exec', '.flower-activity-terminal-output', { operation: 'exec', command: 'echo output', output: 'Output line.\n'.repeat(80) }],
    ['file', 'file_read', '.flower-activity-file-read-content', { operation: 'read', display_name: 'example.txt', content: 'File line.\n'.repeat(80) }],
    ['web_fetch', 'web_fetch', '.flower-activity-web-fetch-preview', { url: 'https://example.com', format: 'text', content_preview: 'Fetched line.\n'.repeat(80) }],
    ['patch', 'file_apply_patch', '.flower-activity-file-diff-unified', { mutations: [{ display_name: 'example.txt', change_type: 'update', additions: 80, deletions: 1, unified_diff: '@@ -1 +1,80 @@\n-old\n' + '+New line.\n'.repeat(80) }] }],
  ] as const)('hands %s preview edges through a sequence to the transcript', async (renderer, toolName, selector, payload) => {
    const template = tool('preview', 'success', toolName, renderer);
    const result = { ...template, activity: { ...template.activity!, presentation: { label: 'Inspect output', renderer, payload } } };
    const initial = [item('preview-history', 'assistant', 'Earlier conversation paragraph.\n\n'.repeat(60)), result, tool('after-preview')];
    const { root, push } = await mount(initial);
    openGroup(root);
    row(root, 'preview').querySelector<HTMLButtonElement>('.flower-activity-inline-button')!.click();
    await waitFor(() => row(root, 'preview').querySelector('.flower-activity-inline-details')?.getAttribute('data-state') === 'open');
    const content = root.querySelector<HTMLElement>(selector)!;
    const transcript = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    expect(content.scrollHeight).toBeGreaterThan(content.clientHeight * 2);
    root.querySelector<HTMLButtonElement>('[data-flower-scroll-to-latest]')?.click();
    await expect.poll(() => transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop).toBeLessThanOrEqual(1);
    const wheel = commands as unknown as { wheelScrollRegion: (request: { regionSelector: string; targetSelector: string; deltaY: number; preserveScroll?: boolean }) => Promise<{ before: number; after: number }> };
    content.scrollTop = 100;
    let outerTop = transcript.scrollTop;
    transcript.addEventListener('wheel', () => { outerTop = transcript.scrollTop; }, { once: true });
    await wheel.wheelScrollRegion({ regionSelector: selector, deltaY: -60, targetSelector: selector });
    await expect.poll(() => content.scrollTop).toBeLessThan(80);
    expect(transcript.scrollTop).toBe(outerTop);
    content.scrollTop = 0;
    let edgeTop = transcript.scrollTop;
    transcript.addEventListener('wheel', () => { edgeTop = transcript.scrollTop; }, { once: true });
    await wheel.wheelScrollRegion({ regionSelector: '.flower-chat-transcript', targetSelector: selector, deltaY: -120, preserveScroll: true });
    await expect.poll(() => transcript.scrollTop).toBeLessThan(edgeTop - 50);
    const readingTop = transcript.scrollTop;
    push([...initial, item('preview-growth', 'assistant', 'New preview result.\n\n'.repeat(5))]);
    await waitFor(() => root.textContent?.includes('New preview result.') === true);
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    expect(transcript.scrollTop).toBe(readingTop);
  });

  it.each([
    { touch: false, count: 2 }, { touch: false, count: 8 }, { touch: false, count: 9 },
    { touch: true, count: 2 }, { touch: true, count: 8 }, { touch: true, count: 9 },
  ])('shows all rows without stretching short sequences (touch=$touch, count=$count)', async ({ touch, count }) => {
    await media.emulateTouchInput(touch);
    const { root } = await mount(Array.from({ length: count }, (_, index) => tool(`limit-${index}`)));
    openGroup(root);
    const viewport = group(root, 'limit-0').querySelector<HTMLElement>('.flower-tool-sequence-body')!;
    const rowHeight = row(root, 'limit-0').querySelector('.flower-activity-inline-button')!.getBoundingClientRect().height;
    expect(rowHeight).toBe(touch ? 44 : 32);
    await expect.poll(() => viewport.dataset.motion).toBe('open');
    expect(viewport.clientHeight).toBe(count * rowHeight);
    await expect.poll(() => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop).toBeLessThanOrEqual(1);
    const bounds = viewport.getBoundingClientRect();
    const visible = Array.from({ length: count }, (_, index) => row(root, `limit-${index}`).getBoundingClientRect())
      .filter(rect => rect.bottom > bounds.top + 1 && rect.top < bounds.bottom - 1);
    expect(visible).toHaveLength(count);
    expect(viewport.scrollHeight > viewport.clientHeight).toBe(false);
  });

  it('bounds long thinking independently and preserves the reading position while content streams', async () => {
    const longThought = Array.from({ length: 100 }, (_, index) => `Reasoning line ${index}.`).join('\n');
    const { root, row: thinking, setContent } = renderThinkingComponent(longThought);
    thinking.querySelector<HTMLButtonElement>('.flower-thinking-toggle')!.click();
    const content = thinking.querySelector<HTMLElement>('.flower-thinking-content')!;
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    expect(content.clientHeight).toBeGreaterThan(100);
    expect(content.clientHeight).toBeLessThanOrEqual(320);
    expect(content.scrollHeight).toBeGreaterThan(content.clientHeight * 2);
    content.scrollTop = 40;
    content.dispatchEvent(new Event('scroll'));
    setContent(`${longThought}\nNew reasoning.`);
    await waitFor(() => content.textContent?.includes('New reasoning.') === true);
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    expect(content.scrollTop).toBe(40);
    content.focus();
    expect(document.activeElement).toBe(content);
    await page.screenshot({ element: root, path: '__screenshots__/flower-bounded-thinking.png' });
    content.scrollTop = content.scrollHeight;
    content.dispatchEvent(new Event('scroll'));
    setContent(`${longThought}\nLatest reasoning.\nMore reasoning.`);
    await waitFor(() => content.textContent?.includes('Latest reasoning.') === true);
    await expect.poll(() => content.scrollHeight - content.clientHeight - content.scrollTop).toBeLessThanOrEqual(1);
  });

  it.each([false, true])('preserves selected output and focused controls when grouping grows (standard DOM moves: %s)', async standardMoves => {
    const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'moveBefore');
    if (standardMoves) Object.defineProperty(Element.prototype, 'moveBefore', { configurable: true, value: undefined });
    try {
      const initial = [tool('stable-first')];
      const { root, push } = await mount(initial);
      const firstRow = row(root, 'stable-first');
      firstRow.querySelector<HTMLButtonElement>('.flower-activity-inline-button')!.focus();
      const focused = document.activeElement;
      const pair = [...initial, tool('selected')];
      push(pair);
      await waitFor(() => Boolean(row(root, 'selected')));
      expect(row(root, 'stable-first')).toBe(firstRow);
      expect(document.activeElement).toBe(focused);
      const selected = row(root, 'selected');
      selected.querySelector<HTMLButtonElement>('.flower-activity-inline-button')!.click();
      await expect.poll(() => selected.querySelector('.flower-activity-inline-details')?.getAttribute('data-state')).toBe('open');
      const text = selected.querySelector('.flower-activity-terminal-output pre')!;
      const selection = document.getSelection()!;
      const range = document.createRange();
      range.selectNodeContents(text);
      selection.removeAllRanges();
      selection.addRange(range);
      push([...pair, tool('stable-third')]);
      await waitFor(() => Boolean(row(root, 'stable-third')));
      expect(selection.toString()).toBe('selected output');
      expect(row(root, 'selected')).toBe(selected);
    } finally {
      if (descriptor) Object.defineProperty(Element.prototype, 'moveBefore', descriptor);
      else Reflect.deleteProperty(Element.prototype, 'moveBefore');
    }
  });

  it('folds web search and confirmed goal activity without exposing trailing reasoning', async () => {
    const goal = tool('goal', 'success', 'goal', 'structured');
    const { root } = await mount([
      tool('search', 'success', 'web_search', 'web_search'),
      { ...goal, activity: { ...goal.activity!, presentation: { label: 'Set goal', renderer: 'structured', payload: { goal: { operation: 'set', applied: true } } } } },
      item('after-goal', 'thinking'),
    ]);
    openGroup(root);
    const sequenceToggle = toggle(root, 'search');
    const sequenceKey = group(root, 'search').dataset.flowerSequence;
    expect(sequenceToggle.textContent).toContain('2 tool calls');
    expect(sequenceToggle.textContent).not.toMatch(/thinking segment/i);
    expect(getComputedStyle(sequenceToggle).fontSize).toBe('13px');
    expect(getComputedStyle(sequenceToggle).lineHeight).toBe('18px');
    expect(group(root, 'goal').dataset.flowerSequence).toBe(sequenceKey);
    expect(root.querySelector('.flower-thinking-disclosure')).toBeNull();

    sequenceToggle.click();
    await waitFor(() => collapsed(root, 'search'));
    expect(row(root, 'search').closest('[inert]')).not.toBeNull();
    expect(row(root, 'goal').closest('[inert]')).not.toBeNull();
  });

  it('folds adjacent SubAgent activity without exposing surrounding reasoning', async () => {
    const { root } = await mount([
      item('leading-thought', 'thinking'),
      tool('subagent-a', 'success', 'subagents', 'subagent_operation'),
      item('middle-thought', 'thinking'),
      tool('subagent-b', 'success', 'subagents', 'subagent_operation'),
      item('trailing-thought', 'thinking'),
    ]);
    openGroup(root);
    const ids = ['subagent-a', 'subagent-b'];
    const nodes = [...root.querySelectorAll<HTMLElement>('.flower-tool-sequence-node[data-flower-sequence]')];
    expect(nodes).toHaveLength(ids.length);
    expect(root.querySelectorAll('.flower-tool-sequence-toggle')).toHaveLength(1);
    expect(root.querySelector('.flower-thinking-disclosure')).toBeNull();
    expect(nodes).toEqual(ids.map(id => group(root, id)));
    expect(nodes.map(node => node.dataset.flowerSequence)).toEqual(ids.map(() => nodes[0].dataset.flowerSequence));
    expect(nodes.map(node => node.dataset.flowerSequenceStart)).toEqual(['true', 'false']);
    expect(nodes.map(node => node.dataset.flowerSequenceEnd)).toEqual(['false', 'true']);
    for (let index = 1; index < nodes.length; index += 1) {
      const previous = nodes[index - 1]!.querySelector('.flower-tool-sequence-content')!;
      expect(Math.abs(nodes[index]!.getBoundingClientRect().top - previous.getBoundingClientRect().bottom)).toBeLessThan(1);
    }
    const sequenceToggle = nodes[0]!.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!;
    expect(sequenceToggle.textContent).toContain('2 tool calls');
    sequenceToggle.click();
    await waitFor(() => collapsed(root, 'subagent-a'));
    expect(nodes.every(node => node.querySelector('.flower-tool-sequence-viewport')?.hasAttribute('inert'))).toBe(true);
  });

  it('folds canonical SubAgent report and completion events with their surrounding tools', async () => {
    const items = [item('before', 'thinking'), tool('spawn', 'success', 'subagents', 'subagent_operation'),
      item('after', 'thinking'), tool('read', 'success', 'subagent_events', 'subagent')].map((entry, index) => ({ ...entry, canonical_ordinal: index + 1 }));
    const event = (id: string, kind: FlowerParentEvent['kind'], canonical_ordinal: number): FlowerParentEvent => ({
      id, canonical_ordinal, parent_thread_id: 'sequences', parent_turn_id: 'turn',
      source_thread_id: `child-${id}`, source_turn_id: `child-turn-${id}`, source_run_id: `child-run-${id}`,
      source_entry_id: `child-entry-${id}`, kind, received_at: '2026-10-21T10:00:00Z', admitted: true,
      ...(kind === 'report' ? { message: 'A completed research update.' } : {}),
    });
    const events = [event('report', 'report', 5), event('completed', 'completed', 6), event('failed', 'failed', 7)];
    const { root } = await mount(items, [], events);
    openGroup(root);
    const sequenceNodes = [...root.querySelectorAll<HTMLElement>('.flower-tool-sequence-node[data-flower-sequence]')];
    const reportNode = root.querySelector<HTMLElement>('[data-parent-event="report"]')!.closest<HTMLElement>('.flower-tool-sequence-node')!;
    const completeNode = root.querySelector<HTMLElement>('[data-parent-event="completed"]')!.closest<HTMLElement>('.flower-tool-sequence-node')!;
    expect(sequenceNodes).toEqual([group(root, 'spawn'), group(root, 'read'), reportNode, completeNode,
      root.querySelector('[data-parent-event="failed"]')!.closest('.flower-tool-sequence-node')]);
    expect(root.querySelector('.flower-thinking-disclosure')).toBeNull();
    expect(reportNode.dataset.flowerSequence).toBe(group(root, 'spawn').dataset.flowerSequence);
    expect(completeNode.dataset.flowerSequence).toBe(group(root, 'spawn').dataset.flowerSequence);
    const sequenceToggle = sequenceNodes[0]!.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!;
    expect(sequenceToggle.textContent).toContain('3 subtask updates');
    expect(sequenceToggle.textContent).toContain('1 failed subtask update');
    sequenceToggle.click();
    await waitFor(() => collapsed(root, 'spawn'));
    expect(root.querySelector('[data-parent-event="report"]')!.closest('[inert]')).not.toBeNull();
    expect(root.querySelector('[data-parent-event="completed"]')!.closest('[inert]')).not.toBeNull();
  });

  it('keeps active inline thinking closed with Redi eye motion and shimmers SubAgent waits', async () => {
    const baseWait = tool('wait', 'running', 'subagents', 'subagent_operation');
    const waiting: FlowerRuntimeCurrentItem = { ...baseWait, activity: { ...baseWait.activity!, presentation: {
      ...baseWait.activity!.presentation!, payload: { action: 'wait', requested_count: 2 },
    } } };
    const activeThinking = { ...item('active-thinking', 'thinking'), live: true };
    const { root } = await mount([tool('before'), activeThinking, waiting, tool('after')]);
    openGroup(root);
    expect(root.querySelector('.flower-thinking-disclosure')).toBeNull();
    const { row: thinking } = renderThinkingComponent('Active');
    expect(thinking.dataset.flowerThinkingView).toBe('collapsed');
    expect(thinking.querySelector('.flower-thinking-toggle')?.textContent).toContain('Thinking...');
    expect(thinking.querySelector('[data-floe-progress-shimmer="text"]')?.textContent).toContain('Thinking...');
    expect(thinking.querySelector('.redi-thinking-symbol')!.getAnimations({ subtree: true })).toHaveLength(1);
    expect(row(root, 'wait').querySelector('[data-floe-progress-shimmer="text"]')?.textContent).not.toBe('');
  });

  it('folds thinking records with their tools while preserving prose and omitting private reasoning', async () => {
    const { root } = await mount([item('leading', 'thinking'), tool('a'), item('inside', 'thinking'), tool('b'), item('outside', 'thinking'),
      item('progress', 'assistant', 'A useful progress report.'), tool('failure', 'error'), tool('c'), tool('d', 'running')]);
    const firstToggle = root.querySelector<HTMLButtonElement>('.flower-tool-sequence-toggle')!;
    expect(firstToggle.textContent).toBe('2 tool calls');
    expect(firstToggle.textContent).not.toMatch(/thinking segment/i);
    expect(root.querySelector('.flower-thinking-record')).toBeNull();
    expect(row(root, 'a')).toBeNull();
    expect(row(root, 'b')).toBeNull();
    expect(document.getElementById(firstToggle.getAttribute('aria-controls')!)).toBe(firstToggle.closest('.flower-tool-sequence-node')!.querySelector('.flower-tool-sequence-body'));
    expect(collapsed(root, 'failure')).toBe(true);
    expect(toggle(root, 'failure').textContent).toContain('Execute d');
    expect(row(root, 'd').closest('[inert]')).not.toBeNull();
    expect(row(root, 'failure')).toBeNull();
    expect(root.querySelector('[data-flower-message-id="progress"]')?.closest('[inert]')).toBeNull();
    expect(root.querySelectorAll('.flower-thinking-disclosure')).toHaveLength(0);
    firstToggle.click();
    await waitFor(() => firstToggle.closest('.flower-tool-sequence-node')?.getAttribute('data-state') === 'open');
    expect(root.querySelector('.flower-thinking-disclosure')).toBeNull();
    expect(group(root, 'a').dataset.flowerSequence).toBe(group(root, 'b').dataset.flowerSequence);
    expect(collapsed(root, 'b')).toBe(false);
    expect(row(root, 'a').getBoundingClientRect().height).toBe(32);
    const records = [...root.querySelectorAll<HTMLElement>('.flower-thinking-record')];
    expect(records.map(note => note.textContent)).toEqual(['Thought', 'Thought', 'Thought']);
    const lines = [records[0], row(root, 'a'), records[1], row(root, 'b'), records[2]].map(node => node.getBoundingClientRect());
    for (const [index, line] of lines.entries()) {
      expect(line.height).toBe(32);
      if (index) expect(Math.abs(line.top - lines[index - 1].bottom)).toBeLessThan(1);
    }
    expect(getComputedStyle(row(root, 'a').querySelector('.flower-activity-inline-title')!).fontSize).toBe('13px');
    expect(getComputedStyle(row(root, 'a').querySelector('.flower-activity-inline-title')!).lineHeight).toBe('18px');
    await page.screenshot({ element: root, path: '__screenshots__/flower-tools-mixed.png' });
    await userEvent.click(firstToggle);
    await expect.poll(() => records.every(el => !el.getBoundingClientRect().height)).toBe(true);
    expect(document.activeElement).toBe(firstToggle);
  });

  it('folds failed and successful calls together, and colors failure text and glyph with the warning palette', async () => {
    const { root } = await mount([tool('failed', 'error'), tool('succeeded'), item('progress', 'assistant'), tool('c'), tool('d')]);
    const failedGroup = group(root, 'failed');
    expect(toggle(root, 'failed').textContent).toBe('2 tool calls1 failed');
    expect(collapsed(root, 'failed')).toBe(true);
    expect(row(root, 'failed')).toBeNull();
    toggle(root, 'failed').click();
    await waitFor(() => failedGroup.getAttribute('data-state') === 'open');
    expect(toggle(root, 'failed').textContent).toContain('2 tool calls1 failed');
    const failedRow = row(root, 'failed');
    const failedGlyph = failedRow.querySelector<HTMLElement>('.flower-tool-icon')!;
    const failedTitle = failedRow.querySelector<HTMLElement>('.flower-activity-inline-title')!;
    const failedButton = failedRow.querySelector<HTMLElement>('.flower-activity-inline-button')!;
    const warning = document.createElement('span'); warning.style.color = 'var(--redeven-status-warning)'; root.append(warning);
    const warningForeground = document.createElement('span'); warningForeground.style.color = 'var(--redeven-status-warning-foreground)'; root.append(warningForeground);
    expect(failedRow.querySelectorAll('.flower-activity-inline-icon svg')).toHaveLength(1);
    expect(getComputedStyle(failedGlyph).color).toBe(getComputedStyle(warning).color);
    expect(getComputedStyle(failedTitle).color).toBe(getComputedStyle(warningForeground).color);
    expect(getComputedStyle(failedButton).color).toBe(getComputedStyle(warningForeground).color);
    expect(getComputedStyle(failedTitle).fontSize).toBe('13px');
    warningForeground.remove();
    warning.remove();
    failedRow.querySelector<HTMLButtonElement>('.flower-activity-inline-button')!.click();
    await waitFor(() => Boolean(failedRow.querySelector('[data-state="open"]')));
    expect(failedRow.textContent).toContain('failed failed');
  });

  it('keeps running and completed commands on the same connected row geometry across empty live messages', async () => {
    const initial = [tool('a'), tool('b'), emptyLiveText('live-empty-1'), tool('c', 'running'), emptyLiveText('live-empty-2'), tool('d', 'running')];
    const { root, push } = await mount(initial);
    const button = toggle(root, 'a');
    const groupKey = group(root, 'a').dataset.flowerSequence;
    openGroup(root);
    const runningRows = [row(root, 'c'), row(root, 'd')];
    const runningTops = runningRows.map(entry => entry.getBoundingClientRect().top);
    expect(button.textContent).toContain('4 tool calls');
    expect(button.textContent).toContain('2 running');
    expect(group(root, 'c').dataset.flowerSequence).toBe(groupKey);
    expect(group(root, 'd').dataset.flowerSequence).toBe(groupKey);
    expect(Math.abs(row(root, 'c').getBoundingClientRect().top - row(root, 'b').getBoundingClientRect().bottom)).toBeLessThan(1);
    const completedLine = row(root, 'b').querySelector<HTMLElement>('.flower-activity-inline-button')!.getBoundingClientRect();
    const runningLine = row(root, 'c').querySelector<HTMLElement>('.flower-activity-inline-button')!.getBoundingClientRect();
    expect(Math.abs(completedLine.height - runningLine.height)).toBeLessThan(1);
    expect(getComputedStyle(row(root, 'b').querySelector('.flower-activity-inline-icon')!).width).toBe('16px');
    expect(getComputedStyle(row(root, 'c').querySelector('.flower-activity-inline-icon')!).width).toBe('16px');
    await page.screenshot({ element: root, path: '__screenshots__/flower-tools-running-connector.png' });
    for (const id of ['b', 'live-empty-1', 'c', 'live-empty-2']) {
      expect(root.querySelector(`[data-flower-row-message-id="${id}"]`)?.closest('.flower-turn-row')
        ?.getAttribute('data-flower-sequence-continues')).toBe('true');
    }

    push([tool('a'), tool('b'), emptyLiveText('live-empty-1'), tool('c'), emptyLiveText('live-empty-2'), tool('d', 'success')]);
    await waitFor(() => row(root, 'd').classList.contains('flower-activity-inline-row-success'));
    expect(group(root, 'd').dataset.flowerSequence).toBe(groupKey);
    expect(row(root, 'c')).toBe(runningRows[0]);
    expect(row(root, 'd')).toBe(runningRows[1]);
    expect(Math.abs(row(root, 'c').getBoundingClientRect().top - runningTops[0])).toBeLessThan(1);
    expect(Math.abs(row(root, 'd').getBoundingClientRect().top - runningTops[1])).toBeLessThan(1);
    expect(Math.abs(row(root, 'c').getBoundingClientRect().top - row(root, 'b').getBoundingClientRect().bottom)).toBeLessThan(1);
  });

  it('places colored change counts after the file in the folded edit heading', async () => {
    const edit = tool('report', 'success', 'file_apply_patch', 'patch');
    const { root } = await mount([tool('lookup'), { ...edit, activity: { ...edit.activity!, presentation: { renderer: 'patch', payload: {
      additions: 30, deletions: 1, mutations: [{ display_name: 'report.md', change_type: 'update', additions: 30, deletions: 1 }],
    } } } }]);
    const heading = toggle(root, 'lookup');
    await waitFor(() => !!heading.querySelector('.flower-activity-inline-change-stats'));
    const title = heading.querySelector('.flower-activity-inline-title')!;
    const added = heading.querySelector('.flower-activity-file-stat-add')!;
    const removed = heading.querySelector('.flower-activity-file-stat-del')!;
    expect(title.textContent).toContain('report.md');
    expect(title.getBoundingClientRect().right).toBeLessThanOrEqual(added.getBoundingClientRect().left);
    const probe = document.createElement('span');
    heading.append(probe);
    for (const [element, semantic] of [[added, 'success'], [removed, 'error']] as const) {
      probe.style.color = `var(--redeven-status-${semantic}-foreground)`;
      expect(getComputedStyle(element).color).toBe(getComputedStyle(probe).color);
    }
    probe.remove();
  });

  it('keeps repeated provider call IDs independent as the second occurrence settles', async () => {
    const occurrence = (name: string, id: string, status: 'success' | 'running') => {
      const entry = tool(name, status);
      return { ...entry, id, activity: { ...entry.activity!, item_id: 'shared', tool_id: 'shared' } };
    };
    const first = occurrence('first', 'tool:turn:shared', 'success');
    const second = occurrence('second', 'tool-occurrence:second', 'running');
    const { root, push } = await mount([first, second]);
    openGroup(root);
    const rows = () => [...root.querySelectorAll<HTMLElement>('[data-flower-activity-item-id]')];
    await waitFor(() => rows().length === 2);
    expect(rows().map(node => node.dataset.flowerActivityItemId)).toEqual([first.id, second.id]);
    const [earlier, later] = rows();
    earlier.querySelector<HTMLButtonElement>('.flower-activity-inline-button')!.click();
    await waitFor(() => earlier.dataset.state === 'open' && earlier.textContent?.includes('first output') === true);
    expect(earlier.textContent).not.toContain('second output');
    expect(later.dataset.state).toBe('closed');
    push([first, occurrence('second', second.id, 'success')]);
    await waitFor(() => later.dataset.flowerActivityStatus === 'success');
    expect(row(root, first.id)).toBe(earlier);
    expect(row(root, second.id)).toBe(later);
    expect(earlier.dataset.state).toBe('open');
    expect(later.dataset.state).toBe('closed');
    later.querySelector<HTMLButtonElement>('.flower-activity-inline-button')!.click();
    await waitFor(() => later.textContent?.includes('second output') === true);
    expect(later.textContent).not.toContain('first output');
  });

  it('keeps a named Chinese patch preview through confirmed line counts on a narrow screen', async () => {
    const i18n = createTestI18nHelpers('zh-CN');
    const copy = createLocalizedFlowerSurfaceCopy({ locale: 'zh-CN', t: (key, params) => i18n.t(key as EnvAppTranslationKey, params),
      tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) });
    const preceding = [tool('lookup'), item('update', 'assistant', 'Report')];
    const call = preview('report');
    const { root, push } = await mount(preceding, [{ ...call, preview: { additions: 0, deletions: 0 } }], [], false, copy);
    await page.viewport(390, 844);
    expect(root.querySelector('[data-flower-argument-generation]')).toBeNull();
    push(preceding, [{ ...call, preview: { display_name: 'report.md', additions: 22, deletions: 0 } }]);
    await waitFor(() => Boolean(root.querySelector('[data-flower-argument-generation]')));
    const owner = group(root, 'tool:turn:report');
    expect(owner.textContent).toContain('拟修改');
    expect(owner.textContent).toContain('report.md');
    expect(owner.textContent).toContain('+22');
    expect(owner.querySelector('button, a')).toBeNull();
    expect(owner.getBoundingClientRect().right).toBeLessThanOrEqual(391);
    const settled = tool('report', 'success', 'file_apply_patch', 'patch');
    push([...preceding, { ...settled, id: 'tool:turn:report', activity: { ...settled.activity!, presentation: { renderer: 'patch', payload: {
      operation: 'file_apply_patch', additions: 32, mutations: [{ display_name: 'report.md', change_type: 'update', additions: 32 }],
    } } } }]);
    await waitFor(() => owner.textContent?.includes('已修改') === true);
    expect(owner.textContent).toContain('report.md');
    expect(owner.textContent).toContain('+32');
    expect(owner.textContent).not.toContain('+22');
    expect(group(root, 'tool:turn:report')).toBe(owner);
  });

  it('keeps the argument-generation preview row compact and connected as it becomes a running tool', async () => {
    const { root, push } = await mount([tool('a'), tool('b', 'running')], [preview('c')]);
    openGroup(root);
    const pendingRow = root.querySelector<HTMLElement>('[data-flower-tool-call-id="c"]')!;
    const pendingNode = pendingRow.closest<HTMLElement>('.flower-tool-sequence-node')!;
    const groupKey = pendingNode.dataset.flowerSequence;
    expect(pendingRow.classList.contains('flower-activity-inline-row-generating')).toBe(true);
    expect(pendingRow.querySelector('.flower-activity-inline-detail')).toBeNull();
    expect(pendingRow.querySelector('.flower-activity-inline-title-target')?.textContent).toBe('c.ts');
    expect(root.querySelector('.flower-tool-sequence-toggle')?.textContent).toContain('3 tool calls');
    expect(Math.abs(pendingRow.getBoundingClientRect().top - row(root, 'b').getBoundingClientRect().bottom)).toBeLessThan(1);

    const running = { ...tool('c', 'running'), id: 'tool:turn:c' };
    push([tool('a'), tool('b'), running]);
    await waitFor(() => Boolean(row(root, running.id)));
    expect(group(root, running.id)).toBe(pendingNode);
    expect(group(root, running.id).dataset.flowerSequence).toBe(groupKey);
    expect(Math.abs(row(root, running.id).getBoundingClientRect().top - row(root, 'b').getBoundingClientRect().bottom)).toBeLessThan(1);
  });

  it.each(['reduce', 'no-preference'] as const)('retains manual group and tool detail state through updates and navigation with %s motion', async reducedMotion => {
    await media.emulateMediaPreferences({ reducedMotion });
    const initial = [tool('a'), tool('b')];
    const { root, push } = await mount(initial);
    openGroup(root);
    const original = row(root, 'a');
    const button = original.querySelector<HTMLButtonElement>('.flower-activity-inline-button')!;
    button.click();
    await waitFor(() => button.getAttribute('aria-expanded') === 'true');
    button.focus();
    toggle(root, 'a').click();
    await waitFor(() => group(root, 'a').getAttribute('data-state') === 'closed');
    expect(document.activeElement).toBe(toggle(root, 'a'));
    push([...initial, item('progress', 'assistant'), tool('c'), tool('d')]);
    await waitFor(() => Boolean(toggle(root, 'c')));
    expect(collapsed(root, 'a')).toBe(true);
    toggle(root, 'a').click();
    await waitFor(() => group(root, 'a').getAttribute('data-state') === 'open');
    expect(row(root, 'a')).toBe(original);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    root.querySelector<HTMLButtonElement>('[data-thread-id="peer"] button')!.click();
    await waitFor(() => !root.querySelector('[data-flower-activity-item-id="a"]'));
    root.querySelector<HTMLButtonElement>('[data-thread-id="sequences"] button')!.click();
    await waitFor(() => Boolean(root.querySelector('[data-flower-activity-item-id="a"]')));
    expect(collapsed(root, 'a')).toBe(false);
    expect(row(root, 'a').querySelector('.flower-activity-inline-button')?.getAttribute('aria-expanded')).toBe('true');
  });

  it.each(['mouse', 'touch'] as const)('collapses only its own group from the full-height left rail using %s input', async input => {
    await media.emulateTouchInput(input === 'touch');
    const { root } = await mount([tool('scope-a'), tool('scope-b'), item('scope-prose', 'assistant', 'Between separate groups.'), tool('scope-c'), tool('scope-d')]);
    const first = toggle(root, 'scope-a');
    const second = toggle(root, 'scope-c');
    expect(root.querySelector('.flower-tool-sequence-rail')).toBeNull();
    await userEvent.click(first);
    await waitFor(() => group(root, 'scope-a').dataset.state === 'open');
    await userEvent.click(row(root, 'scope-b').querySelector<HTMLButtonElement>('.flower-activity-inline-button')!);
    await waitFor(() => row(root, 'scope-b').dataset.state === 'open');
    const rail = first.querySelector<HTMLElement>('.flower-tool-sequence-rail')!;
    const bounds = rail.getBoundingClientRect();
    const last = row(root, 'scope-b').getBoundingClientRect();
    expect(bounds.width).toBeGreaterThanOrEqual(input === 'touch' ? 44 : 24);
    expect(bounds.right).toBeLessThanOrEqual(last.left + 1);
    expect(bounds.top).toBeCloseTo(first.getBoundingClientRect().bottom, 0);
    const icon = first.querySelector('.flower-tool-sequence-icon')!.getBoundingClientRect();
    expect(bounds.left + bounds.width / 2).toBeCloseTo(icon.left + icon.width / 2, 0);
    expect(last.left - icon.left).toBeCloseTo(input === 'touch' ? 44 : 32, 0);
    expect(bounds.bottom).toBeGreaterThanOrEqual(last.bottom - 1);
    expect(getComputedStyle(rail, '::before').borderInlineStartStyle).toBe('solid');
    for (const y of [bounds.top + 8, (bounds.top + bounds.bottom) / 2, last.bottom - 8]) {
      expect(document.elementFromPoint(bounds.left + bounds.width / 2, y)).toBe(rail);
    }
    const prose = root.querySelector('[data-flower-message-id="scope-prose"] .flower-message-bubble')!.getBoundingClientRect();
    expect(bounds.bottom).toBeLessThanOrEqual(prose.top);
    expect(second.getBoundingClientRect().top).toBeGreaterThan(prose.bottom);
    await (commands as unknown as { clickVisibleControl: (selector: string, input: 'mouse' | 'touch') => Promise<void> }).clickVisibleControl('.flower-tool-sequence-rail', input);
    await waitFor(() => group(root, 'scope-a').dataset.state === 'closed');
    expect(root.querySelector('.flower-tool-sequence-rail')).toBeNull();
    expect(second.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(first);
  });

  it('returns to the summary when folding a long group from below its header', async () => {
    const calls = Array.from({ length: 64 }, (_, index) => tool(`long-rail-${index}`));
    const { root } = await mount([item('intro', 'assistant', 'Introduction.\n\n'.repeat(40)), ...calls, item('after', 'assistant', 'Afterward.\n\n'.repeat(40))]);
    const button = toggle(root, calls[0].id);
    await userEvent.click(button);
    button.blur();
    await expect.poll(() => group(root, calls[0].id).querySelector<HTMLElement>('.flower-tool-sequence-body')!.dataset.motion).toBe('open');
    const viewport = root.querySelector('.flower-chat-transcript')!.getBoundingClientRect();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    row(root, calls[32].id).scrollIntoView({ block: 'center' });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await expect.poll(() => button.getBoundingClientRect().bottom).toBeLessThan(viewport.top);
    const rail = button.querySelector('.flower-tool-sequence-rail')!;
    const bounds = rail.getBoundingClientRect();
    expect(document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2)).toBe(rail);
    await (commands as unknown as { clickVisibleControl: (selector: string, input: 'mouse') => Promise<void> }).clickVisibleControl('.flower-tool-sequence-rail', 'mouse');
    await waitFor(() => button.getAttribute('aria-expanded') === 'false');
    await expect.poll(() => button.getBoundingClientRect().top).toBeGreaterThanOrEqual(viewport.top - 1);
    expect(button.getBoundingClientRect().bottom).toBeLessThanOrEqual(viewport.bottom);
    expect(document.activeElement).toBe(button);
  });

  it('supports native keyboard folding and forced colors without losing focus', async () => {
    await media.emulateMediaPreferences({ reducedMotion: 'reduce', forcedColors: 'active' });
    const { root } = await mount([tool('a'), tool('b')]);
    const button = toggle(root, 'a');
    button.focus();
    await userEvent.keyboard('{Enter}');
    expect(collapsed(root, 'a')).toBe(false);
    expect(document.activeElement).toBe(button);
    expect(getComputedStyle(button).outlineStyle).toBe('solid');
    expect(getComputedStyle(button.closest('.flower-tool-sequence-node')!.querySelector('.flower-tool-sequence-body')!).animationName).toBe('none');
    const controlled = button.getAttribute('aria-controls')!.split(' ');
    expect(controlled).toHaveLength(1);
    expect(document.getElementById(controlled[0])).toContainElement(row(root, 'b'));
    await userEvent.keyboard(' ');
    expect(collapsed(root, 'a')).toBe(true);
  });

  it('reveals a waiting call and restores focus when a two-call group dissolves', async () => {
    const { root, push } = await mount([tool('a'), tool('b')]);
    const button = toggle(root, 'a'); button.focus(); button.click();
    push([tool('a'), { ...tool('b'), activity: { ...tool('b').activity!, status: 'waiting' } }]);
    await waitFor(() => !root.querySelector('.flower-tool-sequence-toggle'));
    await waitFor(() => row(root, 'b').closest('[inert]') === null);
    expect(document.activeElement).toBe(row(root, 'a').querySelector('.flower-activity-inline-button'));
  });

  it('respects a manually closed group when more consecutive tools arrive', async () => {
    const initial = [tool('a'), tool('b')];
    const { root, push } = await mount(initial);
    openGroup(root);
    toggle(root, 'a').focus();
    toggle(root, 'a').click();
    push([...initial, tool('c')]);
    await waitFor(() => toggle(root, 'a').dataset.flowerLoadedMembers === '3');
    expect(collapsed(root, 'a')).toBe(true);
    expect(collapsed(root, 'c')).toBe(true);
    expect(document.activeElement).toBe(toggle(root, 'a'));
  });

  it.each(['selection', 'focus', 'gesture', 'manual detail'] as const)('protects %s while an existing sequence becomes older', async protection => {
    const initial = [tool('a'), item('thinking', 'thinking'), tool('b')];
    const { root, push } = await mount(initial);
    openGroup(root);
    const node = row(root, 'a');
    if (protection === 'selection') {
      const range = document.createRange(); range.selectNodeContents(node.querySelector('.flower-activity-inline-title')!);
      document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
    } else if (protection === 'focus') node.querySelector<HTMLButtonElement>('button')!.focus();
    else if (protection === 'gesture') node.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 9 }));
    else {
      node.querySelector<HTMLButtonElement>('.flower-activity-inline-button')!.click();
      (document.activeElement as HTMLElement | null)?.blur();
    }
    push([...initial, item('progress', 'assistant'), tool('c'), tool('d')]);
    await waitFor(() => Boolean(toggle(root, 'c')));
    expect(collapsed(root, 'a')).toBe(false);
    expect(row(root, 'a')).toBe(node);
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 9 }));
  });

  it.each([1280, 390])('scrolls the conversation over short expanded output alongside hidden reasoning at width %i', async width => {
    const initial = [item('thinking-history', 'assistant', 'Earlier conversation paragraph.\n\n'.repeat(60)),
      item('short-thinking', 'thinking', 'A short reasoning paragraph.'), terminalOutput('Short output.')];
    const { root, push } = await mount(initial);
    await page.viewport(width, 900);
    const content = await openOutput(root);
    const transcript = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    expect(content.scrollHeight).toBe(content.clientHeight);
    const wheel = commands as unknown as { wheelScrollRegion: (request: { regionSelector: string; targetSelector: string; deltaY: number }) => Promise<{ before: number; after: number }> };
    let before = transcript.scrollTop;
    transcript.addEventListener('wheel', () => { before = transcript.scrollTop; }, { once: true });
    await wheel.wheelScrollRegion({ regionSelector: '.flower-chat-transcript', targetSelector: '.flower-activity-terminal-output', deltaY: -180 });
    await expect.poll(() => transcript.scrollTop).toBeLessThan(before - 100);
    const readingTop = transcript.scrollTop;
    push([...initial, item('thinking-growth', 'assistant', 'Later output.\n\n'.repeat(10))]);
    await waitFor(() => root.textContent?.includes('Later output.') === true);
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    expect(transcript.scrollTop).toBe(readingTop);
  });

  it.each([['wheel', false], ['keyboard', false], ['wheel', true], ['keyboard', true]] as const)('hands long output edge input across hidden reasoning to the transcript with %s (grouped: %s)', async (source, grouped) => {
    const initial = [item('thinking-history', 'assistant', 'Earlier conversation paragraph.\n\n'.repeat(60)),
      item('long-thinking', 'thinking', 'Reasoning line.\n'.repeat(100)), terminalOutput('Output line.\n'.repeat(100)), ...(grouped ? [tool('after-thinking')] : [])];
    const { root, push } = await mount(initial);
    const content = await openOutput(root);
    const transcript = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    expect(content.scrollHeight).toBeGreaterThan(content.clientHeight * 2);
    // Opening pins the title; expose its reading body before testing native
    // nested input, so hover cannot fight that anchor or hit the composer.
    root.querySelector<HTMLButtonElement>('[data-flower-scroll-to-latest]')?.click();
    await expect.poll(() => transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop).toBeLessThanOrEqual(1);
    const wheel = commands as unknown as { wheelScrollRegion: (request: { regionSelector: string; targetSelector: string; deltaY: number; preserveScroll?: boolean }) => Promise<{ before: number; after: number }> };
    const input = async (direction: number, preserveScroll = false) => {
      if (source === 'keyboard') { content.focus({ preventScroll: true }); await userEvent.keyboard(direction < 0 ? preserveScroll ? '{PageUp}' : '{ArrowUp}' : '{PageDown}'); }
      else await wheel.wheelScrollRegion({ regionSelector: '.flower-chat-transcript', targetSelector: '.flower-activity-terminal-output', deltaY: direction * 120, preserveScroll });
    };
    content.scrollTop = 200;
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    let outerTop = transcript.scrollTop;
    // Initial hover makes the reading region visible before measuring ownership.
    if (source === 'wheel') transcript.addEventListener('wheel', () => { outerTop = transcript.scrollTop; }, { once: true });
    const innerEnd = new Promise<void>(resolve => content.addEventListener('scrollend', () => resolve(), { once: true }));
    await input(-1);
    await expect.poll(() => content.scrollTop).toBeLessThan(190);
    await innerEnd;
    expect(transcript.scrollTop).toBe(outerTop);
    content.scrollTop = 0;
    const end = new Promise<void>(resolve => transcript.addEventListener('scrollend', () => resolve(), { once: true }));
    await input(-1, true);
    await expect.poll(() => transcript.scrollTop).toBeLessThan(outerTop - 10);
    await end;
    const readingTop = transcript.scrollTop;
    push([...initial, item('thinking-growth', 'assistant', 'Later output.\n\n'.repeat(2))]);
    await waitFor(() => root.textContent?.includes('Later output.') === true);
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    expect(transcript.scrollTop).toBe(readingTop);
    content.scrollTop = content.scrollHeight;
    await input(1);
    await expect.poll(() => transcript.scrollTop).toBeGreaterThan(readingTop + 10);
  });

  it('keeps public output scroll and focus stable across long private reasoning updates', async () => {
    const longThought = Array.from({ length: 100 }, (_, index) => `Reasoning line ${index}.`).join('\n');
    const initial = [terminalOutput('Public output.\n'.repeat(100)), { ...item('bounded-thinking', 'thinking', longThought), live: true }];
    const { root, push } = await mount(initial);
    const content = await openOutput(root);
    expect(content.clientHeight).toBeGreaterThan(100);
    expect(content.clientHeight).toBeLessThanOrEqual(320);
    expect(content.scrollHeight).toBeGreaterThan(content.clientHeight * 2);
    content.scrollTop = 40;
    content.dispatchEvent(new Event('scroll'));
    push([initial[0], { ...initial[1], text: `${longThought}\nNew reasoning.` }]);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(root.textContent).not.toContain('New reasoning.');
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    expect(content.scrollTop).toBe(40);
    content.focus();
    expect(document.activeElement).toBe(content);
    await page.screenshot({ element: root, path: '__screenshots__/flower-bounded-public-output.png' });
    content.scrollTop = content.scrollHeight;
    content.dispatchEvent(new Event('scroll'));
    push([initial[0], { ...initial[1], text: `${longThought}\nLatest reasoning.\nMore reasoning.` }]);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(root.textContent).not.toContain('Latest reasoning.');
    expect(document.activeElement).toBe(content);
    await expect.poll(() => content.scrollHeight - content.clientHeight - content.scrollTop).toBeLessThanOrEqual(1);
  });

  it('keeps a selected trailing public tool expanded when its sequence becomes older', async () => {
    const initial = [tool('a'), tool('b'), item('trailing', 'thinking', 'Private reasoning.')];
    const { root, push } = await mount(initial);
    openGroup(root);
    const content = row(root, 'b').querySelector('.flower-activity-inline-title')!;
    const range = document.createRange(); range.selectNodeContents(content);
    document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
    push([...initial, item('progress', 'assistant', 'A new visible progress message.'), tool('c'), tool('d')]);
    await waitFor(() => Boolean(toggle(root, 'c')));
    expect(root.querySelector('.flower-thinking-disclosure')).toBeNull();
    expect(content.closest('[inert]')).toBeNull();
    expect(document.getSelection()?.toString()).toContain('Execute b');
    expect(toggle(root, 'a').getAttribute('aria-expanded')).toBe('true');
  });

  it('keeps selected output expanded when its sequence becomes older', async () => {
    const initial = [tool('a'), tool('trailing')];
    const { root, push } = await mount(initial);
    openGroup(root);
    const selected = row(root, 'trailing');
    selected.querySelector<HTMLButtonElement>('.flower-activity-inline-button')!.click();
    await waitFor(() => selected.querySelector('.flower-activity-inline-details')?.getAttribute('data-state') === 'open');
    const content = selected.querySelector('.flower-activity-terminal-output pre')!;
    const range = document.createRange(); range.selectNodeContents(content);
    document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
    push([...initial, item('progress', 'assistant', 'A new visible progress message.'), tool('c'), tool('d')]);
    await waitFor(() => Boolean(toggle(root, 'c')));
    expect(row(root, 'trailing')).toBe(selected);
    expect(selected.closest('[inert]')).toBeNull();
    expect(document.getSelection()?.toString()).toBe('trailing output');
    expect(toggle(root, 'a').getAttribute('aria-expanded')).toBe('true');
  });

  it('keeps visible prose and the older sequence stable when more tools arrive', async () => {
    const initial = [tool('a'), tool('b'), item('progress', 'assistant', 'Current progress. '.repeat(90))];
    const { root, push } = await mount(initial);
    const viewport = root.querySelector<HTMLElement>('.flower-chat-transcript')!;
    viewport.style.height = '110px'; viewport.style.maxHeight = '110px'; viewport.style.flex = 'none';
    await waitFor(() => viewport.scrollHeight > viewport.clientHeight + 50);
    viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -30, bubbles: true }));
    const prose = root.querySelector<HTMLElement>('[data-flower-message-id="progress"]')!;
    viewport.scrollTop = prose.offsetTop + 15;
    viewport.dispatchEvent(new Event('scroll'));
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    const top = prose.getBoundingClientRect().top;
    push([...initial, tool('c')]);
    await waitFor(() => Boolean(row(root, 'c')));
    expect(collapsed(root, 'a')).toBe(true);
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    expect(Math.abs(prose.getBoundingClientRect().top - top)).toBeLessThan(2);
  });

  it.each(['paper', 'porcelain-dark', 'hc-light'] as const)('uses existing %s theme contrast and keeps active tools bright at narrow widths', async theme => {
    const html = document.documentElement;
    const previous = ['style', 'class', 'data-floe-shell-theme'].map(key => [key, html.getAttribute(key)] as const);
    const preset = builtInShellThemePresets.find(value => value.name === theme)!;
    try {
      html.classList.toggle('dark', preset.mode === 'dark');
      html.classList.toggle('light', preset.mode === 'light');
      html.dataset.floeShellTheme = theme;
      for (const [key, value] of Object.entries(preset.semanticTokens ?? {})) if (value) html.style.setProperty(key, value);
      const { root } = await mount([tool('finished-one'), tool('finished-two'), item('break', 'assistant', 'Checked the results.'), tool('a'), tool('parallel', 'running'), tool('b', 'running')]);
      await page.viewport(390, 844);
      toggle(root, 'a').click();
      const quiet = row(root, 'a').querySelector<HTMLElement>('.flower-activity-inline-button')!;
      const running = row(root, 'b').querySelector<HTMLElement>('.flower-activity-inline-button')!;
      const reference = document.createElement('span'); reference.style.color = 'var(--foreground)'; root.append(reference);
      expect(getComputedStyle(quiet).color).not.toBe(getComputedStyle(running).color);
      expect(getComputedStyle(running).color).toBe(getComputedStyle(reference).color);
      const finished = toggle(root, 'finished-one');
      const label = () => getComputedStyle(finished.querySelector('.flower-tool-sequence-label > span')!);
      const icon = () => getComputedStyle(finished.querySelector('.flower-tool-sequence-icon')!);
      const ordinary = getComputedStyle(quiet.querySelector('.flower-activity-inline-title')!);
      expect(label().fontWeight).toBe(ordinary.fontWeight);
      expect(label().color).toBe(ordinary.color);
      expect(icon().color).toBe(ordinary.color);
      expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth + 1);
      await page.screenshot({ element: root, path: `__screenshots__/flower-tools-${theme}.png` });
      finished.click();
      expect(Number(label().fontWeight)).toBeGreaterThan(Number(ordinary.fontWeight));
      expect(label().color).toBe(getComputedStyle(reference).color);
    } finally {
      for (const [key, value] of previous) { if (value === null) html.removeAttribute(key); else html.setAttribute(key, value); }
    }
  });
});

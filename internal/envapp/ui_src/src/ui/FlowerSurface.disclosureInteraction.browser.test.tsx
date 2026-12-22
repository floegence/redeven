import '../index.css';
import { openInspectionGroup, withInspectionGroup } from './flowerToolInspection.testHarness';
import './flower-feature.css';

import { commands, page, userEvent } from 'vitest/browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FlowerActivityItem, FlowerLiveStreamEnvelope } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { activityItem, activityTimeline, adapter, liveBootstrap, openThreadStatus, renderSurfaceWithAdapter, runtimeCurrentView, subagentDetail, subagentSummary, thread, waitFor } from './FlowerSurface.navigation.testHarness';

function fixture(items: readonly FlowerActivityItem[]) {
  // Exercise the outer transcript. Consecutive tools have their own bounded
  // sequence scroller, covered by the tool-sequence interaction suite.
  return thread({ thread_id: 'terminal-activity', title: 'SSH GPU diagnostics', status: 'running', active_run_id: 'run-terminal', messages: items.flatMap((item, index) => [{
    id: `terminal-message-${item.item_id}`, turn_id: 'turn-terminal', run_id: 'run-terminal', role: 'assistant' as const, content: '', status: 'streaming' as const, created_at_ms: 10 + index * 2,
    blocks: [activityTimeline({ thread_id: 'terminal-activity', run_id: 'run-terminal', turn_id: 'turn-terminal', status: 'running', items: [item] })],
  }, {
    id: `checkpoint-${item.item_id}`, turn_id: 'turn-terminal', run_id: 'run-terminal', role: 'assistant' as const, content: `Inspection checkpoint ${index + 1}.`, status: 'streaming' as const, created_at_ms: 11 + index * 2,
    blocks: [],
  }]) });
}
function currentFor(items: readonly FlowerActivityItem[], version: number) {
  const current = runtimeCurrentView(fixture(items), version);
  return { ...current, items: current.items?.map((item) => {
    if (!item.activity) return item;
    const { label, description, renderer, payload, chips, target_refs, ...facts } = item.activity;
    return { ...item, activity: { ...facts, presentation: { label, description, renderer, payload, chips, target_refs } } };
  }) };
}

const write = () => activityItem({ item_id: 'write', tool_id: 'write', tool_name: 'command_write_stdin', renderer: 'terminal', label: '向 SSH 登录会话提交密码', status: 'success', payload: { operation: 'write', command: 'ssh udesk26', process_id: 'process-1', input_bytes: 12 } });
const read = () => activityItem({ item_id: 'read', tool_id: 'read', tool_name: 'command_read_output', renderer: 'terminal', label: '检查 GPU/LM Studio 诊断输出', status: 'success', payload: { operation: 'read', command: 'ssh udesk26 nvidia-smi', process_id: 'process-1', output: '', last_seq: 2, latest_seq: 2 } });

function stream(summary: ReturnType<typeof thread>) {
  const queue: FlowerLiveStreamEnvelope[] = [{ schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [summary] }];
  let wake: (() => void) | undefined;
  return {
    push(value: FlowerLiveStreamEnvelope) { queue.push(value); wake?.(); },
    async *connect({ signal }: { signal: AbortSignal }): AsyncIterable<FlowerLiveStreamEnvelope> {
      while (!signal.aborted) {
        const value = queue.shift();
        if (value) { yield value; continue; }
        await new Promise<void>((resolve) => { wake = resolve; signal.addEventListener('abort', () => resolve(), { once: true }); });
      }
    },
  };
}

async function mount(items: readonly FlowerActivityItem[]) {
  const current = fixture(items);
  const peer = thread({ thread_id: 'peer', title: 'Another task' });
  const live = stream(current);
  const base = adapter(true);
  const runtime = renderSurfaceWithAdapter({ ...base, listThreads: vi.fn(async () => [current, peer]), loadThread: vi.fn(async (id) => liveBootstrap(id === peer.thread_id ? peer : current, 1)), connectLiveStream: live.connect });
  runtime.style.height = '780px';
  await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="terminal-activity"] button')));
  (runtime.querySelector('[data-thread-id="terminal-activity"] button') as HTMLButtonElement).click();
  await waitFor(() => Boolean(runtime.querySelector('[data-flower-activity-item-id="write"]')));
  return { runtime, live };
}
const rowFor = (runtime: HTMLElement, id: string) => runtime.querySelector(`[data-flower-activity-item-id="${id}"]`)!;
const toggleFor = (runtime: HTMLElement, id: string) => rowFor(runtime, id).querySelector<HTMLButtonElement>('.flower-activity-inline-button')!;

beforeEach(async () => { await page.viewport(1280, 900); });

describe('Activity disclosure interaction', () => {
  it.each([false, true])('follows short content through overflow with no-op wheel input: %s', async (useWheel) => {
    let items = [write()];
    const { runtime, live } = await mount(items);
    const viewport = runtime.querySelector<HTMLElement>('.flower-chat-transcript')!;
    const distance = () => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop;
    const gap = () => runtime.querySelector('.flower-chat-bottom-dock-track')!.getBoundingClientRect().top
      - rowFor(runtime, items.at(-1)!.item_id).getBoundingClientRect().bottom;
    await waitFor(() => viewport.dataset.flowerTailPreparing !== 'true' && viewport.clientHeight > 0);
    expect(gap()).toBeGreaterThan(200);
    expect(viewport.scrollHeight).toBe(viewport.clientHeight);
    if (useWheel) {
      const wheel = commands as unknown as { wheelScrollRegion: (request: { regionSelector: string; deltaY: number }) => Promise<unknown> };
      await wheel.wheelScrollRegion({ regionSelector: '.flower-chat-transcript', deltaY: -300 });
    }
    for (const [index, count] of [1, 30, 8].entries()) {
      items = [...items, ...Array.from({ length: count }, (_, offset) => activityItem({
        ...read(), item_id: `short-growth-${index}-${offset}`, tool_id: `short-growth-${index}-${offset}`, label: `New tool ${index}-${offset}`,
      }))];
      live.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'terminal-activity', current: currentFor(items, index + 2) });
      await waitFor(() => Boolean(rowFor(runtime, items.at(-1)!.item_id)));
      // A 30-row burst travels about 2,000 px with frame-paced scrolling.
      // Check prompt movement separately from settling at the last pixel.
      const remaining = distance();
      await waitFor(() => distance() <= 1 || distance() < remaining);
      await waitFor(() => Math.abs(distance()) <= 1, 2000);
      expect(runtime.querySelector('.flower-scroll-to-latest-button')).toBeNull();
      if (index === 0) {
        expect(gap()).toBeGreaterThan(200);
        expect(viewport.scrollTop).toBe(0);
        expect(viewport.scrollHeight).toBe(viewport.clientHeight);
      } else {
        expect(viewport.scrollHeight - viewport.clientHeight).toBeGreaterThan(96);
        expect(viewport.scrollTop).toBeGreaterThan(0);
      }
    }
  });

  it('follows live tools after a native click on transcript whitespace', async () => {
    const items = [write(), ...Array.from({ length: 24 }, (_, index) => activityItem({
      ...read(), item_id: `read-${index}`, tool_id: `read-${index}`, label: `Check diagnostic output ${index}`,
    }))];
    const { runtime, live } = await mount(items);
    const viewport = runtime.querySelector<HTMLElement>('.flower-chat-transcript')!;
    const distance = () => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop;
    await waitFor(() => viewport.dataset.flowerTailPreparing !== 'true' && distance() <= 1);
    await userEvent.click(viewport, { position: { x: 24, y: 20 } });
    live.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'terminal-activity', current: currentFor([
      ...items, ...Array.from({ length: 8 }, (_, index) => activityItem({
        ...read(), item_id: `appended-${index}`, tool_id: `appended-${index}`, label: `New tool ${index}`,
      })),
    ], 2) });
    await waitFor(() => Boolean(rowFor(runtime, 'appended-7')));
    await waitFor(() => distance() <= 1);
    expect(runtime.querySelector('.flower-scroll-to-latest-button')).toBeNull();
  });

  it('resumes native scrolling to latest while content grows and still protects reading above it', async () => {
    const items = [write(), ...Array.from({ length: 24 }, (_, index) => activityItem({
      ...read(), item_id: `read-${index}`, tool_id: `read-${index}`, label: `Check diagnostic output ${index}`,
    }))];
    const { runtime, live } = await mount(items);
    const viewport = runtime.querySelector<HTMLElement>('.flower-chat-transcript')!;
    const distance = () => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop;
    await waitFor(() => viewport.dataset.flowerTailPreparing !== 'true' && distance() <= 1);
    const wheel = commands as unknown as { wheelScrollRegion: (request: { regionSelector: string; deltaY: number }) => Promise<unknown> };
    await wheel.wheelScrollRegion({ regionSelector: '.flower-chat-transcript', deltaY: -300 });
    await waitFor(() => distance() > 96);
    viewport.addEventListener('wheel', () => {
      const incoming = document.createElement('div');
      incoming.style.height = '180px';
      incoming.style.flexShrink = '0';
      viewport.firstElementChild!.append(incoming);
    }, { once: true });
    await wheel.wheelScrollRegion({ regionSelector: '.flower-chat-transcript', deltaY: 10000 });
    await waitFor(() => distance() <= 1);
    const appended = [...items, ...Array.from({ length: 8 }, (_, index) => activityItem({
      ...read(), item_id: `appended-${index}`, tool_id: `appended-${index}`, label: `New tool ${index}`,
    }))];
    live.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'terminal-activity', current: currentFor(appended, 2) });
    await waitFor(() => Boolean(rowFor(runtime, 'appended-7')));
    await waitFor(() => distance() <= 1);
    await wheel.wheelScrollRegion({ regionSelector: '.flower-chat-transcript', deltaY: -300 });
    await waitFor(() => distance() > 96);
    const readingTop = viewport.scrollTop;
    live.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'terminal-activity', current: currentFor([
      ...appended, { ...read(), item_id: 'reading-update', tool_id: 'reading-update' },
    ], 3) });
    await waitFor(() => Boolean(rowFor(runtime, 'reading-update')));
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    expect(viewport.scrollTop).toBe(readingTop);
    expect(runtime.querySelector('.flower-scroll-to-latest-button')).not.toBeNull();
  });

  it.each([60, 100, 160])('preserves a real mouse click during a %i ms press and live append', async (pressDuration) => {
    await page.viewport(1280, 900);
    const items = [write(), ...Array.from({ length: 24 }, (_, index) => activityItem({
      ...read(), item_id: `read-${index}`, tool_id: `read-${index}`, label: `Check diagnostic output ${index}`,
    }))];
    const { runtime, live } = await mount(items);
    live.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'terminal-activity', current: currentFor(items, 2) });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const target = toggleFor(runtime, 'read-23');
    await waitFor(() => runtime.querySelector('.flower-chat-transcript')?.getAttribute('data-flower-tail-preparing') !== 'true');
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    let before = 0;
    const activated = vi.fn();
    target.addEventListener('click', activated);
    target.addEventListener('pointerdown', () => {
      before = target.getBoundingClientRect().top;
      setTimeout(() => {
        const nextItems = [...items, ...Array.from({ length: 4 }, (_, index) => activityItem({
          ...read(), item_id: `new-${index}`, tool_id: `new-${index}`, label: `Next diagnostic ${index}`,
        }))];
        live.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'terminal-activity', current: currentFor(nextItems, 3) });
      }, 10);
    }, { once: true });
    await userEvent.click(target, { delay: pressDuration });
    await waitFor(() => Boolean(rowFor(runtime, 'new-3')));
    expect(target).toBe(toggleFor(runtime, 'read-23'));
    expect(Math.abs(target.getBoundingClientRect().top - before)).toBeLessThanOrEqual(1);
    expect(target.getAttribute('aria-expanded')).toBe('true');
    expect(activated).toHaveBeenCalledTimes(1);
    await waitFor(() => rowFor(runtime, 'read-23').getAttribute('data-state') === 'open');
    expect(rowFor(runtime, 'read-23').querySelector('.flower-activity-inline-details')!.getBoundingClientRect().height).toBeGreaterThan(0);
  });

  it('protects content from an already visible float while the composer resizes', async () => {
    const items = [write(), ...Array.from({ length: 24 }, (_, index) => activityItem({
      ...read(), item_id: `read-${index}`, tool_id: `read-${index}`, label: `Check diagnostic output ${index}`,
    }))];
    const { runtime, live } = await mount(items);
    live.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'terminal-activity', current: currentFor(items, 2) });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const wheel = commands as unknown as { wheelScrollRegion: (request: { regionSelector: string; deltaY: number }) => Promise<unknown> };
    await wheel.wheelScrollRegion({ regionSelector: '.flower-chat-transcript', deltaY: -180 });
    await waitFor(() => Boolean(runtime.querySelector('.flower-scroll-to-latest-button')));
    const latest = runtime.querySelector<HTMLButtonElement>('.flower-scroll-to-latest-button')!;
    const latestClick = vi.fn();
    latest.addEventListener('click', latestClick);
    const target = toggleFor(runtime, 'read-16');
    const titleClick = vi.fn();
    target.addEventListener('click', titleClick);
    let wasBlocked = false;
    let titleTop = 0;
    target.addEventListener('pointerdown', () => {
      titleTop = target.getBoundingClientRect().top;
      setTimeout(() => {
        wasBlocked = getComputedStyle(latest).pointerEvents === 'none';
        const composer = runtime.querySelector<HTMLElement>('.flower-chat-bottom-dock-track')!;
        composer.style.minHeight = `${composer.clientHeight + 48}px`;
        live.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'terminal-activity', current: currentFor([...items, { ...read(), item_id: 'new-output', tool_id: 'new-output' }], 3) });
      }, 10);
    }, { once: true });
    await userEvent.click(target, { delay: 160 });
    expect(wasBlocked).toBe(true);
    expect(titleClick).toHaveBeenCalledTimes(1);
    expect(latestClick).not.toHaveBeenCalled();
    expect(target.getAttribute('aria-expanded')).toBe('true');
    expect(Math.abs(target.getBoundingClientRect().top - titleTop)).toBeLessThanOrEqual(1);
    expect(getComputedStyle(latest.parentElement!).position).toBe('absolute');
    await waitFor(() => latest.getAttribute('data-pointer-blocked') !== 'true');

    latest.addEventListener('pointerdown', () => {
      setTimeout(() => {
        const viewport = runtime.querySelector<HTMLElement>('.flower-chat-transcript')!;
        viewport.scrollTop = viewport.scrollHeight;
        viewport.dispatchEvent(new Event('scroll'));
      }, 10);
    }, { once: true });
    await userEvent.click(latest, { delay: 160 });
    expect(latestClick).toHaveBeenCalledTimes(1);
    await waitFor(() => !runtime.querySelector('.flower-scroll-to-latest-button'));
  });

  it('keeps an early tool button and manual choice as safe details and file errors arrive', async () => {
    const early = activityItem({ item_id: 'early', tool_id: 'early', tool_name: 'skill_use', renderer: 'structured', label: 'diagnostic-guide', status: 'running', payload: {} });
    const file = activityItem({ item_id: 'file', tool_id: 'file', tool_name: 'file_read', renderer: 'file', label: 'Read project guide', status: 'error', payload: { operation: 'read', display_name: 'README.md', error: { message: 'Access denied' } } });
    const { runtime, live } = await mount([write(), early, file]);
    live.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'terminal-activity', current: withInspectionGroup(currentFor([write(), early, file], 2), 'early') });
    await openInspectionGroup(runtime, 'early');
    const button = toggleFor(runtime, 'early');
    expect(button.tagName).toBe('BUTTON');
    button.focus();
    await userEvent.keyboard(' ');
    await waitFor(() => rowFor(runtime, 'early').textContent?.includes('Waiting for tool details') === true);
    expect(toggleFor(runtime, 'file').getAttribute('aria-expanded')).toBe('false');
    expect(rowFor(runtime, 'file').textContent).not.toContain('Access denied');
    await userEvent.click(toggleFor(runtime, 'file'));
    await waitFor(() => rowFor(runtime, 'file').textContent?.includes('Access denied') === true);
    await userEvent.click(toggleFor(runtime, 'file'));
    const ready = { ...early, status: 'success' as const, payload: { operation: 'skill_use', rows: [{ title: 'Guide loaded', content: 'Ready for diagnostics', format: 'text' }] } };
    live.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'terminal-activity', current: withInspectionGroup(currentFor([write(), ready, file], 3), 'early') });
    await waitFor(() => rowFor(runtime, 'early').textContent?.includes('Ready for diagnostics') === true);
    expect(toggleFor(runtime, 'early')).toBe(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    await userEvent.click(button);
    const failed = { ...ready, status: 'error' as const, payload: { error: { message: 'Guide refresh failed' } } };
    live.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'terminal-activity', current: withInspectionGroup(currentFor([write(), failed, file], 4), 'early') });
    await waitFor(() => rowFor(runtime, 'early').getAttribute('data-flower-activity-status') === 'error');
    expect(toggleFor(runtime, 'early')).toBe(button);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(button);
    await waitFor(() => rowFor(runtime, 'early').getAttribute('data-state') === 'open');
    expect(rowFor(runtime, 'early').textContent).toContain('Guide refresh failed');
  });


  it.each(['pending', 'waiting', 'running'] as const)('keeps %s tools with attention facts collapsed and shows the running title sweep', async (status) => {
    const tool = activityItem({
      item_id: 'active-command', tool_id: 'active-command', tool_name: 'command_run',
      renderer: 'terminal', label: 'Inspect environment status', status, needs_attention: true,
      payload: { operation: 'exec', command: 'printf READY', output: '' },
    });
    const { runtime, live } = await mount([write(), tool]);
    expect(toggleFor(runtime, tool.item_id).getAttribute('aria-expanded')).toBe('false');
    live.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'terminal-activity', current: currentFor([write(), tool], 2) });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const row = rowFor(runtime, tool.item_id);
    const toggle = toggleFor(runtime, tool.item_id);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(row.querySelector('.flower-activity-inline-details')).toBeNull();
    const running = { ...tool, status: 'running' as const, label: 'Inspecting environment status' };
    live.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'terminal-activity', current: currentFor([write(), running], 3) });
    await waitFor(() => row.textContent?.includes(running.label) === true);
    expect(toggleFor(runtime, tool.item_id)).toBe(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(row.querySelector('.flower-activity-inline-details')).toBeNull();
    const title = row.querySelector<HTMLElement>('.flower-activity-inline-title')!;
    expect(window.getComputedStyle(title, '::after').animationName).toBe('none');
    const focus = title.getAnimations().find(animation => animation.id === 'flower-heading-focus')!;
    expect(focus).toBeDefined();
    expect(getComputedStyle(title, '::after').pointerEvents).toBe('none');
    expect(getComputedStyle(toggle.querySelector('.flower-activity-inline-chevron')!).opacity).toBe('0');
    focus.finish();
    await expect.poll(() => getComputedStyle(title, '::after').content).toBe('none');
    await expect.poll(() => getComputedStyle(toggle.querySelector('.flower-activity-inline-chevron')!).opacity).toBe('1');
    await userEvent.click(toggle);
    await waitFor(() => row.querySelector('.flower-activity-terminal-command')?.textContent === 'printf READY');
    const finished = { ...running, status: 'success' as const, payload: { ...running.payload, exit_code: 0, output: 'Ready' } };
    live.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'terminal-activity', current: currentFor([write(), finished], 4) });
    await waitFor(() => row.getAttribute('data-flower-activity-status') === 'success');
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(window.getComputedStyle(title, '::after').animationName).toBe('none');
  });

  it('keeps waiting tools collapsed without disturbing transcript following', async () => {
    const items = [write(), ...Array.from({ length: 24 }, (_, index) => activityItem({
      ...read(), item_id: `read-${index}`, tool_id: `read-${index}`, label: `Check diagnostic output ${index}`,
    }))];
    const { runtime, live } = await mount(items);
    live.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'terminal-activity', current: currentFor(items, 2) });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const waiting = items.map((item) => item.item_id === 'read-23'
      ? { ...item, status: 'waiting' as const, needs_attention: true }
      : item);
    live.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'terminal-activity', current: currentFor(waiting, 3) });
    await waitFor(() => rowFor(runtime, 'read-23').getAttribute('data-flower-activity-status') === 'waiting');
    expect(toggleFor(runtime, 'read-23').getAttribute('aria-expanded')).toBe('false');
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const viewport = runtime.querySelector<HTMLElement>('.flower-chat-transcript')!;
    expect(viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight).toBeLessThanOrEqual(1);
    expect(runtime.querySelector('.flower-scroll-to-latest-button')).toBeNull();
  });


  it('preserves a native child-tool press during streamed child updates without scrolling the parent', async () => {
    const parent = fixture([write()]);
    const child = subagentSummary({ parent_thread_id: parent.thread_id, thread_id: 'diagnostic-child', status: 'running' });
    const items = Array.from({ length: 24 }, (_, index) => activityItem({
      ...read(), item_id: `child-read-${index}`, tool_id: `child-read-${index}`, status: 'running', label: `Inspect child diagnostic ${index}`,
    }));
    const childCurrent = (rows: typeof items, version: number) => withInspectionGroup({ ...currentFor(rows, version), thread_id: child.thread_id }, 'child-read-23');
    const live = stream(parent);
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true), listThreads: vi.fn(async () => [parent]),
      loadThread: vi.fn(async () => liveBootstrap(parent, 1)), connectLiveStream: live.connect,
      loadSubagentDetail: vi.fn(async () => subagentDetail({ summary: child, current: childCurrent(items, 1) })),
    });
    runtime.style.height = '780px';
    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${parent.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${parent.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-flower-activity-item-id="write"]')));
    live.push({ schema_version: 3, kind: 'thread.batch', thread_id: parent.thread_id, child_change: { thread_id: child.thread_id, summary: child, count: 1 } });
    await openThreadStatus(runtime);
    await waitFor(() => runtime.querySelector('[data-flower-subagent-count]')?.getAttribute('data-flower-subagent-count') === '1');
    await waitFor(() => Boolean(document.querySelector('[data-flower-subagent-row="0"]')));
    document.querySelector<HTMLButtonElement>('[data-flower-subagent-row="0"]')!.click();
    await waitFor(() => Boolean(document.querySelector('[data-flower-activity-item-id="child-read-23"]')));
    const detail = document.querySelector<HTMLElement>('[data-flower-subagent-detail="open"]')!;
    const floatingWindow = detail.closest<HTMLElement>('[data-floe-geometry-surface="floating-window"]')!;
    await waitFor(() => floatingWindow.dataset.floatingPresence === 'open');
    await openInspectionGroup(detail, 'child-read-23');
    const title = toggleFor(detail, 'child-read-23');
    const parentViewport = runtime.querySelector<HTMLElement>('.flower-chat-transcript')!;
    const beforeParent = parentViewport.scrollTop;
    let beforeTitle = 0;
    const clicked = vi.fn();
    title.addEventListener('click', clicked);
    title.addEventListener('pointerdown', () => {
      beforeTitle = title.getBoundingClientRect().top;
      setTimeout(() => {
        const appended = [...items, ...Array.from({ length: 4 }, (_, index) => activityItem({
          ...read(), item_id: `new-child-${index}`, tool_id: `new-child-${index}`, status: 'running',
        }))];
        live.push({ schema_version: 3, kind: 'thread.batch', thread_id: parent.thread_id, subagent_current: childCurrent(appended, 2) });
      }, 10);
    }, { once: true });
    await userEvent.click(title, { delay: 160 });
    await waitFor(() => Boolean(rowFor(detail, 'new-child-3')));
    expect(title).toBe(toggleFor(detail, 'child-read-23'));
    expect(title.getAttribute('aria-expanded')).toBe('true');
    expect(clicked).toHaveBeenCalledTimes(1);
    expect(Math.abs(title.getBoundingClientRect().top - beforeTitle)).toBeLessThanOrEqual(1);
    expect(parentViewport.scrollTop).toBe(beforeParent);
  });

});

import '../index.css';
import './flower-feature.css';

import { expect, it, onTestFinished, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { DEFAULT_FLOWER_SURFACE_COPY as labels } from '../../../../flower_ui/src/copy';
import { streamingFixture } from '../../../../flower_ui/testing/streamingFixture';
import {
  adapter,
  deferred,
  flowerSurfaceNotifications,
  liveBootstrap,
  renderSurfaceWithAdapterProps,
  thread,
  waitFor,
} from './FlowerSurface.navigation.testHarness';

function complete(fixture: ReturnType<typeof streamingFixture>) {
  const current = fixture.current();
  fixture.replace({ ...current, view_version: current.view_version + 1, activity: 'idle', last_outcome: 'completed', run_progress: undefined,
    turns: [{ turn_id: current.turn_id!, run_id: current.run_id!, started_at: '2026-09-09T00:00:00Z', ended_at: '2026-09-09T00:00:01Z',
      outcome: 'completed', elapsed_ms: 1000, waiting_ms: 0, work_duration_ms: 1000, final_item_ids: ['streaming-tail'], final_boundary_complete: true }],
    items: current.items?.map(item => ({ ...item, live: false })),
  });
}

it('copies a continuous native selection across inline code and both message action rows', async () => {
  await page.viewport(1050, 800);
  const first = '使用 `computer_observe`，再查看**结果**。';
  const request = '保留正文里的 02:13 AM。';
  const last = '请查看 `computer_exec`。';
  const snapshot = thread({ turns: ['first', 'last'].map(id => ({
    turn_id: id, run_id: id, started_at: '2026-09-09T00:00:00Z', ended_at: '2026-09-09T00:00:01Z',
    outcome: 'completed', elapsed_ms: 1000, waiting_ms: 0, work_duration_ms: 1000, final_item_ids: [id], final_boundary_complete: true,
  })), messages: [
    { id: 'first', turn_id: 'first', run_id: 'first', role: 'assistant', content: first, status: 'complete', created_at_ms: 1 },
    { id: 'request', turn_id: 'last', run_id: 'last', role: 'user', content: request, status: 'complete', created_at_ms: 2 },
    { id: 'last', turn_id: 'last', run_id: 'last', role: 'assistant', content: last, status: 'complete', created_at_ms: 3 },
  ] });
  const view = liveBootstrap(snapshot);
  const runtime = renderSurfaceWithAdapterProps({ ...adapter(), listThreads: async () => [snapshot],
    loadThread: async () => ({ ...view, current: { ...view.current, items: view.current.items?.map(item => ({ ...item, created_at: '2026-09-09T00:00:00Z' })) } }),
  }, { focusThreadRequest: { request_id: 'selection', thread_id: snapshot.thread_id } });
  await waitFor(() => Boolean(runtime.querySelector('.flower-message-time') && runtime.querySelector('.flower-answer-time')));
  await document.fonts.ready;
  const start = runtime.querySelector('[data-flower-message-id="first"] p')!;
  const end = document.createTreeWalker(runtime.querySelector('[data-flower-message-id="last"] code')!, NodeFilter.SHOW_TEXT).nextNode()!;
  const code = start.querySelector('code')!;
  const text = document.createTreeWalker(start, NodeFilter.SHOW_TEXT);
  const bounds = (node: Node) => {
    const range = new Range();
    range.selectNodeContents(node);
    return range.getBoundingClientRect();
  };
  const previous = bounds(text.nextNode()!);
  const identifier = text.nextNode()!;
  expect(identifier.textContent).toBe('computer_observe');
  const before = bounds(identifier);
  expect.soft(before.left).toBeCloseTo(previous.right, 1);
  expect.soft(before.right).toBeCloseTo(bounds(text.nextNode()!).left, 1);
  const selection = document.getSelection()!;
  const target = document.body.appendChild(document.createElement('textarea'));
  onTestFinished(() => { target.remove(); selection.removeAllRanges(); });
  const lines = ['使用 computer_observe，再查看结果。', request, '请查看 computer'];
  selection.setBaseAndExtent(start, 0, end, 8);
  expect.soft(selection.toString().split(/\n+/)).toEqual(lines);
  expect(bounds(identifier).toJSON()).toEqual(before.toJSON());
  await page.screenshot({ element: runtime, path: '__screenshots__/flower-transcript-selection.png' });
  const modifier = navigator.platform.includes('Mac') ? 'Meta' : 'Control';
  await userEvent.keyboard(`{${modifier}>}c{/${modifier}}`);
  target.focus();
  await userEvent.keyboard(`{${modifier}>}v{/${modifier}}`);
  expect.soft(target.value.split(/\n+/)).toEqual(lines);
  target.blur();
  selection.setBaseAndExtent(end, 8, start, 0);
  expect.soft(selection.toString().split(/\n+/)).toEqual(lines);
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  onTestFinished(() => write.mockRestore());
  code.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 140, clientY: 210 }));
  await userEvent.click(page.getByRole('menuitem', { name: labels.threadList.copySelectedText, exact: true }));
  expect(write.mock.calls[0]?.[0].split(/\n+/)).toEqual(lines);
});

it('copies assistant output and shows a temporary checkmark', async () => {
  const text = 'Inspect the workspace before changing the configuration.';
  const snapshot = thread({ turns: [{
    turn_id: 'turn-copy', run_id: 'run-copy', started_at: '2026-09-09T00:00:00Z', ended_at: '2026-09-09T00:00:01Z',
    outcome: 'completed', elapsed_ms: 1000, waiting_ms: 0, work_duration_ms: 1000, final_item_ids: ['assistant-copy'], final_boundary_complete: true,
  }], messages: [{
    id: 'assistant-copy', turn_id: 'turn-copy', run_id: 'run-copy', role: 'assistant',
    content: text, status: 'complete', created_at_ms: 2,
    blocks: [{ type: 'markdown', content: text }],
  }] });
  const pending = deferred<void>();
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockReturnValue(pending.promise);
  onTestFinished(() => write.mockRestore());
  const runtime = renderSurfaceWithAdapterProps({
    ...adapter(),
    listThreads: vi.fn(async () => [snapshot]),
    loadThread: vi.fn(async () => liveBootstrap(snapshot)),
  }, { focusThreadRequest: { request_id: 'copy', thread_id: snapshot.thread_id } });
  await waitFor(() => Boolean(runtime.querySelector('.flower-message-copy-button-assistant')));
  const button = runtime.querySelector<HTMLButtonElement>('.flower-message-copy-button-assistant')!;
  await userEvent.click(button);
  expect(write).toHaveBeenCalledWith(text);
  expect(button.dataset.copied).toBe('false');
  pending.resolve();
  await waitFor(() => button.dataset.copied === 'true');
  expect(button.getAttribute('aria-label')).toBe('Copied');
  await waitFor(() => getComputedStyle(button.querySelector('.flower-message-copy-icon-copied')!).opacity === '1');
  await waitFor(() => button.dataset.copied === 'false', 2500);
  expect(button.getAttribute('aria-label')).toBe('Copy message');
  await waitFor(() => getComputedStyle(button.querySelector('.flower-message-copy-icon-idle')!).opacity === '1');
});

it('copies the completed streamed text and retains feedback across live refreshes', async () => {
  const fixture = streamingFixture(2, 0);
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  onTestFinished(() => write.mockRestore());
  const runtime = renderSurfaceWithAdapterProps(fixture.adapter, {
    focusThreadRequest: { request_id: 'stream-copy', thread_id: fixture.thread.thread_id },
  });
  const message = () => runtime.querySelector('[data-flower-message-id="streaming-tail"]')!;
  await waitFor(() => Boolean(message()));
  expect(message().querySelector('.flower-message-copy-button')).toBeNull();
  fixture.append('The complete result is ready.');
  await waitFor(() => Boolean(message()?.textContent?.includes('The complete result is ready.')));
  fixture.append(' Continue with verification.');
  await waitFor(() => Boolean(message()?.textContent?.includes('Continue with verification.')));
  complete(fixture);
  await waitFor(() => Boolean(message()?.querySelector('.flower-message-copy-button')));
  const button = message().querySelector<HTMLButtonElement>('.flower-message-copy-button')!;
  await userEvent.click(button);
  expect(write).toHaveBeenLastCalledWith('# Streaming answer\n\nThe complete result is ready. Continue with verification.');
  await waitFor(() => button.dataset.copied === 'true');
  fixture.replace({ ...fixture.current(), view_version: fixture.current().view_version + 1 });
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(message().querySelector('.flower-message-copy-button')).toBe(button);
  expect(button.dataset.copied).toBe('true');
  await waitFor(() => getComputedStyle(button.querySelector('.flower-message-copy-icon-copied')!).opacity === '1');
  await waitFor(() => button.dataset.copied === 'false', 2500);
  await userEvent.click(button);
  expect(write).toHaveBeenLastCalledWith('# Streaming answer\n\nThe complete result is ready. Continue with verification.');
  await waitFor(() => button.dataset.copied === 'true');
});

it('reports clipboard failures without showing a copied checkmark', async () => {
  const fixture = streamingFixture(2, 0);
  complete(fixture);
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('Clipboard permission denied.'));
  const legacy = vi.spyOn(document, 'execCommand').mockReturnValue(false);
  onTestFinished(() => { write.mockRestore(); legacy.mockRestore(); });
  const runtime = renderSurfaceWithAdapterProps(fixture.adapter, {
    focusThreadRequest: { request_id: 'failed-copy', thread_id: fixture.thread.thread_id },
  });
  await waitFor(() => Boolean(runtime.querySelector('.flower-message-copy-button-assistant')));
  const button = runtime.querySelector<HTMLButtonElement>('.flower-message-copy-button-assistant')!;
  await userEvent.click(button);
  await waitFor(() => flowerSurfaceNotifications().some(notice => notice.message === 'Clipboard permission denied.'));
  expect(button.dataset.copied).toBe('false');
  expect(button.getAttribute('aria-label')).toBe('Copy message');
  expect(getComputedStyle(button.querySelector('.flower-message-copy-icon-copied')!).opacity).toBe('0');
});

it('preserves user message copying and keeps feedback scoped to the copied message', async () => {
  const fixture = streamingFixture(2, 0);
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  onTestFinished(() => write.mockRestore());
  const runtime = renderSurfaceWithAdapterProps(fixture.adapter, {
    focusThreadRequest: { request_id: 'user-copy', thread_id: fixture.thread.thread_id },
  });
  await waitFor(() => Boolean(runtime.querySelector('.flower-message-copy-button-user')));
  const userButton = runtime.querySelector<HTMLButtonElement>('.flower-message-copy-button-user')!;
  await userEvent.click(userButton);
  expect(write).toHaveBeenLastCalledWith(fixture.current().items![0].text);
  await waitFor(() => userButton.dataset.copied === 'true');
  fixture.append('Unrelated assistant update.');
  await waitFor(() => Boolean(runtime.textContent?.includes('Unrelated assistant update.')));
  expect(runtime.querySelector('.flower-message-copy-button-user')).toBe(userButton);
  expect(userButton.dataset.copied).toBe('true');
  complete(fixture);
  await waitFor(() => Boolean(runtime.querySelector('.flower-message-copy-button-assistant')));
  const assistantButton = runtime.querySelector<HTMLButtonElement>('.flower-message-copy-button-assistant')!;
  await userEvent.click(assistantButton);
  await waitFor(() => assistantButton.dataset.copied === 'true');
  await waitFor(() => userButton.dataset.copied === 'false', 2500);
  expect(userButton.getAttribute('aria-label')).toBe(labels.chat.copyOriginal);
});

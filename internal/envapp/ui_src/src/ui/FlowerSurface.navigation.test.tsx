// @vitest-environment jsdom
import { openReplyDetails, closeReplyDetails } from './flowerReplyOutcome.testHarness';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  FlowerTurnLaunchInput,
  FlowerPermissionType,
  FlowerRouterDecision,
  FlowerSettingsSnapshot,
} from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { flowerExtensionsAdapter } from '../../../../flower_ui/host/extensionsAdapter';
import { flowerTurnAdmissionError } from '../../../../flower_ui/src/flowerTurnAdmission';
import {
  adapter,
  blockedDecision,
  clearFlowerSurfaceNotifications,
  decision,
  deferred,
  flush,
  flowerSurfaceNotifications,
  launchReceipt,
  liveBootstrap,
  mutableSettingsAdapter,
  renderSurface,
  renderSurfaceWithAdapter,
  renderSurfaceWithAdapterProps,
  retiredHandlerUnavailableCopy,
  runtimeCurrentView,
  settingsSnapshot,
  thread,
  wait,
  waitFor,
} from './FlowerSurface.navigation.testHarness';

const nativeBounds = HTMLElement.prototype.getBoundingClientRect;
beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    // Navigation fixtures use a desktop viewport; jsdom does not perform layout.
    return this.classList.contains('flower-composer-controls-viewport')
      ? new DOMRect(0, 0, 800, 32) : nativeBounds.call(this);
  });
});
afterEach(() => vi.restoreAllMocks());

function attachTranscriptScrollMetrics(transcript: HTMLElement, metrics: {
  clientHeight: number;
  scrollHeight: number;
  scrollTop: number;
}): Readonly<{
  scrollTop: () => number;
  setScrollHeight: (value: number) => void;
}> {
  let scrollTopValue = metrics.scrollTop;
  let scrollHeightValue = metrics.scrollHeight;
  Object.defineProperties(transcript, {
    clientHeight: { configurable: true, value: metrics.clientHeight },
    scrollHeight: {
      configurable: true,
      get: () => scrollHeightValue,
    },
    scrollTop: {
      configurable: true,
      get: () => scrollTopValue,
      set: (value: number) => {
        scrollTopValue = Number(value);
      },
    },
  });
  return {
    scrollTop: () => scrollTopValue,
    setScrollHeight: (value: number) => {
      scrollHeightValue = value;
    },
  };
}

describe('FlowerSurface navigation', () => {
  it('opens Skills·MCP below new chat and preserves the conversation draft and tab', async () => {
    const request = vi.fn(async (_method: string, path: string) => path.endsWith('/sources') ? { items: [] } : path.endsWith('/mcp') ? { servers: [] } : { skills: [], catalog_version: 1 });
    const extensions = flowerExtensionsAdapter(request as Parameters<typeof flowerExtensionsAdapter>[0], { canInteract: () => true, canAdmin: () => true });
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), extensions });
    await waitFor(() => Boolean(runtime.querySelector('textarea')));
    const textarea = runtime.querySelector('textarea') as HTMLTextAreaElement;
    textarea.value = 'Keep this unsent thought';
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const entry = runtime.querySelector<HTMLButtonElement>('.flower-sidebar-extensions-button')!;
    expect(entry.textContent).toBe('Extensions');
    expect(entry.previousElementSibling?.textContent).toContain('New chat');
    entry.click();
    await waitFor(() => Boolean(runtime.querySelector('[data-testid="flower-extensions"]')));
    expect(entry.getAttribute('aria-current')).toBe('page');
    const iconDrawing = (element: Element | null) => element?.querySelector('svg')?.innerHTML;
    const navigationIcons = [
      iconDrawing(entry),
      iconDrawing(runtime.querySelector('[role="tab"][id$="-skills-tab"]')),
      iconDrawing(runtime.querySelector('[role="tab"][id$="-mcp-tab"]')),
    ];
    expect(navigationIcons.every(Boolean)).toBe(true);
    expect(new Set(navigationIcons).size).toBe(3);
    const mcpTab = runtime.querySelector<HTMLButtonElement>('[role="tab"][id$="-mcp-tab"]')!;
    mcpTab.click();
    await waitFor(() => request.mock.calls.some(([, path]) => path.endsWith('/mcp')));
    runtime.querySelector<HTMLButtonElement>('[data-testid="flower-extensions"] [aria-label="Back to chat"]')!.click();
    await waitFor(() => Boolean(runtime.querySelector('textarea')));
    expect(runtime.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('Keep this unsent thought');
    entry.click();
    expect(mcpTab.getAttribute('aria-selected')).toBe('true');
    expect(request.mock.calls.filter(([, path]) => path.endsWith('/mcp'))).toHaveLength(1);
    const newChat = entry.previousElementSibling as HTMLButtonElement;
    newChat.click();
    await waitFor(() => Boolean(runtime.querySelector('textarea')));
    expect(entry.getAttribute('aria-current')).toBeNull();
  });

  it('issues one cold detail request for one selected summary revision', async () => {
    const summary = thread({
      thread_id: 'thread-single-cold-load',
      title: 'Single cold load',
      messages: [],
      updated_at_ms: 20,
    });
    const detail = deferred<ReturnType<typeof liveBootstrap>>();
    const loadThread = vi.fn(() => detail.promise);
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [summary]),
      loadThread,
    });

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${summary.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${summary.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => loadThread.mock.calls.length === 1);
    await wait(40);

    expect(loadThread).toHaveBeenCalledTimes(1);
    detail.resolve(liveBootstrap(thread({
      ...summary,
      messages: [{
        id: 'message-single-cold-load',
        turn_id: 'turn-single-cold-load',
        run_id: 'run-single-cold-load',
        role: 'assistant',
        content: 'Loaded once',
        status: 'complete',
        created_at_ms: 21,
      }],
    }), 20));
    await waitFor(() => runtime.textContent?.includes('Loaded once') ?? false);
    expect(loadThread).toHaveBeenCalledTimes(1);
  });

  it('leaves loading after a malformed detail and retries only on user action', async () => {
    const summary = thread({
      thread_id: 'thread-malformed-detail',
      title: 'Malformed detail',
      messages: [],
      updated_at_ms: 30,
    });
    const validDetail = thread({
      ...summary,
      messages: [{
        id: 'message-with-run',
        turn_id: 'turn-malformed-detail',
        run_id: 'run-malformed-detail',
        role: 'assistant',
        content: 'Recovered history',
        status: 'complete',
        created_at_ms: 32,
      }],
    });
    const loadThread = vi.fn()
      .mockImplementationOnce(() => { throw new Error('Flower contract error: current item requires exact id, turn_id, and run_id.'); })
      .mockResolvedValueOnce(liveBootstrap(validDetail, 31));
    const diagnostic = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [summary]),
      loadThread,
    });

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${summary.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${summary.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('.flower-error-card') !== null);
    await wait(40);

    expect(runtime.querySelector('.flower-thread-loading')).toBeNull();
    expect(runtime.textContent).toContain('Flower contract error: current item requires exact id, turn_id, and run_id.');
    expect(loadThread).toHaveBeenCalledTimes(1);

    const retry = Array.from(runtime.querySelectorAll<HTMLButtonElement>('.flower-error-card button'))
      .find((button) => button.textContent?.includes('Retry'));
    expect(retry).toBeTruthy();
    retry?.click();
    await waitFor(() => runtime.textContent?.includes('Recovered history') ?? false);
    expect(loadThread).toHaveBeenCalledTimes(2);
    diagnostic.mockRestore();
  });

  it('coalesces summary changes during a detail request into one latest request', async () => {
    const initialSummary = thread({
      thread_id: 'thread-coalesced-detail',
      title: 'Coalesced detail',
      messages: [],
      updated_at_ms: 40,
    });
    const updatedSummary = thread({
      ...initialSummary,
      status: 'success',
      updated_at_ms: 80,
      read_status: {
        is_unread: true,
        snapshot: { activity_revision: 80 },
        read_state: { last_seen_activity_revision: 40 },
      },
    });
    const publishUpdate = deferred<void>();
    const firstDetail = deferred<ReturnType<typeof liveBootstrap>>();
    const latestDetail = deferred<ReturnType<typeof liveBootstrap>>();
    const loadThread = vi.fn()
      .mockImplementationOnce(() => firstDetail.promise)
      .mockImplementationOnce(() => latestDetail.promise);
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [initialSummary]),
      loadThread,
      connectLiveStream: async function* ({ signal }) {
        yield { schema_version: 3, kind: 'ready' as const, baseline_complete: true, summaries: [initialSummary] };
        await publishUpdate.promise;
        yield { schema_version: 3, kind: 'summary.batch' as const, summaries: [updatedSummary] };
        yield { schema_version: 3, kind: 'summary.batch' as const, summaries: [updatedSummary] };
        await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }));
      },
    });

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${initialSummary.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${initialSummary.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => loadThread.mock.calls.length === 1);
    publishUpdate.resolve();
    await flush();
    expect(loadThread).toHaveBeenCalledTimes(1);

    firstDetail.resolve(liveBootstrap(initialSummary, 40));
    await waitFor(() => loadThread.mock.calls.length === 2);
    latestDetail.resolve(liveBootstrap(thread({
      ...updatedSummary,
      messages: [{
        id: 'message-coalesced-detail',
        turn_id: 'turn-coalesced-detail',
        run_id: 'run-coalesced-detail',
        role: 'assistant',
        content: 'Latest coalesced detail',
        status: 'complete',
        created_at_ms: 81,
      }],
    }), 80));
    await waitFor(() => runtime.textContent?.includes('Latest coalesced detail') ?? false);
    await wait(40);

    expect(loadThread).toHaveBeenCalledTimes(2);
  });

  it('silently retries a displayed revision after switching conversations', async () => {
    const unreadThread = thread({
      thread_id: 'thread-read-ack-failure',
      status: 'success',
      read_status: {
        is_unread: true,
        snapshot: { activity_revision: 7 },
        read_state: { last_seen_activity_revision: 6 },
      },
    });
    const markThreadRead = vi.fn(async (_threadID: string, _snapshot: { activity_revision: number }) => {
      throw new Error('simulated read acknowledgement failure');
    });
    const otherThread = thread({ thread_id: 'thread-read-ack-other', title: 'Other thread' });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [unreadThread, otherThread]),
      loadThread: vi.fn(async (threadID: string) => liveBootstrap(
        threadID === unreadThread.thread_id ? unreadThread : otherThread,
        threadID === unreadThread.thread_id ? 7 : 1,
      )),
      markThreadRead,
    });

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${unreadThread.thread_id}"] button`)));
    // Read acknowledgement requires a measurable, presented viewport. jsdom
    // does not perform layout, so this test supplies its visible geometry.
    Object.defineProperty(runtime.querySelector('.flower-chat-transcript'), 'clientHeight', { configurable: true, value: 600 });
    (runtime.querySelector(`[data-thread-id="${unreadThread.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => markThreadRead.mock.calls.length === 1);
    await wait(50);

    expect(markThreadRead).toHaveBeenCalledTimes(1);
    expect(markThreadRead).toHaveBeenCalledWith(unreadThread.thread_id, { activity_revision: 7 });

    (runtime.querySelector(`[data-thread-id="${otherThread.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('main')?.getAttribute('data-flower-selected-thread-id') === otherThread.thread_id);
    expect(runtime.querySelector(`[data-thread-id="${unreadThread.thread_id}"]`)?.getAttribute('data-flower-thread-unread-dot')).toBe('false');
    await waitFor(() => markThreadRead.mock.calls.length === 2);

    expect(markThreadRead.mock.calls.map((call) => call[1].activity_revision)).toEqual([7, 7]);
  });

  it('shows actionable thread-menu stop failures and keeps Stop retryable', async () => {
    clearFlowerSurfaceNotifications();
    const diagnostic = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const activeThread = thread({
        thread_id: 'thread-menu-stop-failure',
        status: 'running',
        active_run_id: 'turn-menu-stop-failure',
      });
      const stopThread = vi.fn(async () => { throw new Error('simulated stop failure'); });
      const runtime = renderSurfaceWithAdapter({
        ...adapter(true),
        listThreads: vi.fn(async () => [activeThread]),
        loadThread: vi.fn(async () => liveBootstrap(activeThread, 1)),
        stopThread,
      });
      await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${activeThread.thread_id}"]`)));
      const card = runtime.querySelector(`[data-thread-id="${activeThread.thread_id}"]`) as HTMLElement;
      const openStopMenu = async () => {
        card.dispatchEvent(new MouseEvent('contextmenu', {
          bubbles: true,
          cancelable: true,
          clientX: 40,
          clientY: 40,
        }));
        await waitFor(() => Boolean(document.querySelector('[role="menu"]')));
        const stop = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
          .find((item) => item.textContent?.includes('Stop'));
        expect(stop).toBeTruthy();
        stop!.click();
      };

      await openStopMenu();
      await waitFor(() => stopThread.mock.calls.length === 1);
      expect(flowerSurfaceNotifications().at(-1)?.message).toBe('Stop status is unconfirmed. Resync before trying again.');

      await openStopMenu();
      await waitFor(() => stopThread.mock.calls.length === 2);
      expect(flowerSurfaceNotifications().at(-1)?.message).toBe('Stop status is unconfirmed. Resync before trying again.');
      expect(diagnostic).toHaveBeenCalledTimes(2);
    } finally {
      diagnostic.mockRestore();
    }
  });

  it('follows selected current view updates when the transcript is already at the tail', async () => {
    const initialThread = thread({
      thread_id: 'thread-auto-scroll',
      status: 'running',
      active_run_id: 'run-auto-scroll',
      messages: [
        {
          id: 'user-auto-scroll',
          turn_id: 'turn-auto-scroll',
          role: 'user',
          content: 'Run the command.',
          status: 'complete',
          created_at_ms: 1,
        },
        {
          id: 'assistant-auto-scroll',
          turn_id: 'turn-auto-scroll',
          run_id: 'run-auto-scroll',
          role: 'assistant',
          content: 'Initial output.',
          status: 'streaming',
          created_at_ms: 2,
        },
      ],
    });
    const updatedThread = {
      ...initialThread,
      updated_at_ms: 3,
      messages: initialThread.messages.map((message) => (
        message.id === 'assistant-auto-scroll'
          ? { ...message, content: 'Initial output.\nNew output and tool activity.' }
          : message
      )),
    };
    const publishUpdate = deferred<void>();
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [initialThread]),
      loadThread: vi.fn(async () => liveBootstrap(initialThread, 1)),
      connectLiveStream: async function* ({ signal }) {
        yield { schema_version: 3, kind: 'ready' as const, baseline_complete: true, summaries: [initialThread] };
        await Promise.race([
          publishUpdate.promise,
          new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true })),
        ]);
        if (signal.aborted) return;
        yield {
          schema_version: 3,
          kind: 'thread.batch' as const,
          thread_id: initialThread.thread_id,
          current: runtimeCurrentView(updatedThread, 2),
        };
        await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }));
      },
    });

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-auto-scroll"] button')));
    (runtime.querySelector('[data-thread-id="thread-auto-scroll"] button') as HTMLButtonElement).click();
    await waitFor(() => runtime.textContent?.includes('Initial output.') ?? false);

    const transcript = runtime.querySelector('.flower-chat-transcript') as HTMLElement;
    const metrics = attachTranscriptScrollMetrics(transcript, {
      clientHeight: 100,
      scrollHeight: 520,
      scrollTop: 420,
    });
    transcript.dispatchEvent(new Event('scroll', { bubbles: true }));
    metrics.setScrollHeight(760);
    publishUpdate.resolve();

    await waitFor(() => runtime.textContent?.includes('New output and tool activity.') ?? false);
    await waitFor(() => metrics.scrollTop() === 660);

    expect(metrics.scrollTop()).toBe(660);
    expect(runtime.querySelector('.flower-scroll-to-latest-button')).toBeNull();
  });

  it('focuses Flower settings from a host navigation request', async () => {
    const runtime = renderSurfaceWithAdapterProps(adapter(true), { settingsFocusRequest: 1 });

    await waitFor(() => Boolean(document.querySelector('.flower-settings-providers-section')));

    expect(runtime.querySelector('[data-flower-panel="chat"]')?.hasAttribute('hidden')).toBe(false);
    expect(runtime.querySelector<HTMLElement>('.flower-component-main')?.inert).toBe(true);
    expect(runtime.querySelector('.flower-composer textarea')).not.toBeNull();
    expect(document.querySelector('.flower-settings-dialog')?.textContent).toContain('OpenAI');
  });

  it('closes the settings dialog with an icon-only control', async () => {
    const runtime = renderSurface();
    await flush();
    const editor = runtime.querySelector('.flower-composer textarea');

    (runtime.querySelector('button[aria-label="Flower settings"]') as HTMLButtonElement).click();
    await flush();
    expect(runtime.querySelector('[data-flower-panel="chat"]')?.hasAttribute('hidden')).toBe(false);
    expect(runtime.querySelector('.flower-composer textarea')).toBe(editor);

    await waitFor(() => !!document.querySelector('.flower-settings-dialog'));
    const back = document.querySelector('.flower-settings-dialog button[aria-label="Close"]') as HTMLButtonElement | null;
    expect(back).toBeTruthy();
    expect(back?.textContent?.trim()).toBe('');

    back?.click();
    await flush();

    expect(runtime.querySelector('.flower-chat-shell')).toBeTruthy();
    expect(runtime.querySelector('[data-flower-panel="chat"]')?.hasAttribute('hidden')).toBe(false);
    await waitFor(() => !document.querySelector('.flower-settings-dialog'));
    expect(runtime.querySelector<HTMLElement>('[data-flower-panel="settings"]')?.inert).toBe(true);
    expect(runtime.querySelector('.flower-composer textarea')).toBe(editor);
  });

  it('lets the single flower entry start a new chat from settings', async () => {
    const runtime = renderSurface();
    await flush();

    (runtime.querySelector('[data-thread-id="thread-1"] button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('.flower-chat-header [data-floe-dropdown-trigger]')));
    runtime.querySelector<HTMLElement>('.flower-chat-header [data-floe-dropdown-trigger]')!.click();
    [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(item => item.textContent === 'Flower settings')!.click();
    await flush();

    const newChat = runtime.querySelector('button[aria-label="New chat"]') as HTMLButtonElement | null;
    expect(newChat?.textContent).toContain('New chat');
    newChat?.click();
    await flush();

    expect(runtime.querySelector('.flower-chat-shell')).toBeTruthy();
    expect(runtime.querySelector('.flower-chat-header-title')?.textContent).toBe('Ask Flower');
    expect(runtime.querySelector('.flower-thread-card-active')).toBeNull();
  });

  it('selects a thread from settings and returns to chat', async () => {
    const runtime = renderSurface();
    await flush();

    (runtime.querySelector('button[aria-label="Flower settings"]') as HTMLButtonElement).click();
    await flush();

    (runtime.querySelector('[data-thread-id="thread-1"] button') as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('.flower-chat-header-title')?.textContent === 'Deploy plan');

    expect(runtime.querySelector('.flower-chat-shell')).toBeTruthy();
    expect(runtime.querySelector('.flower-chat-header-title')?.textContent).toBe('Deploy plan');
  });

	it('replaces the visible fallback title from a canonical summary event without an empty flash', async () => {
		const fallback = thread({ thread_id: 'thread-title-live', title: 'Review runtime', title_status: 'pending', title_generation: 1, });
		const provider = thread({ ...fallback, title: 'Runtime review', title_status: 'ready', title_generation: 1, updated_at_ms: fallback.updated_at_ms + 1 });
		const publishProviderTitle = deferred<void>();
		const runtime = renderSurfaceWithAdapter({
			...adapter(true),
			listThreads: vi.fn(async () => [fallback]),
			loadThread: vi.fn(async () => liveBootstrap(fallback)),
			connectLiveStream: async function* ({ signal }) {
				yield { schema_version: 3, kind: 'ready' as const, baseline_complete: true, summaries: [fallback] };
				await publishProviderTitle.promise;
				yield { schema_version: 3, kind: 'summary.batch' as const, summaries: [provider] };
				await new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }));
			},
		});

		await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-title-live"] button')));
		(runtime.querySelector('[data-thread-id="thread-title-live"] button') as HTMLButtonElement).click();
		await waitFor(() => runtime.querySelector('.flower-chat-header-title')?.textContent === 'Review runtime');
		expect(runtime.textContent).not.toContain('Untitled chat');

		publishProviderTitle.resolve(undefined);
		await waitFor(() => runtime.querySelector('.flower-chat-header-title')?.textContent === 'Runtime review');
		expect(runtime.textContent).not.toContain('Untitled chat');
	});

  it('marks a reply interrupted by a runtime restart without showing an error card', async () => {
    const interruptedThread = thread({
      status: 'canceled',
      error: {
        code: 'runtime_restarted',
        message: 'The local runtime restarted before this reply finished.',
      },
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [interruptedThread]),
      loadThread: vi.fn(async () => liveBootstrap(interruptedThread)),
    });
    await flush();
    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-1"] button')));
    (runtime.querySelector('[data-thread-id="thread-1"] button') as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('.flower-runtime-restart-divider') !== null);

    expect(runtime.querySelector('.flower-runtime-restart-divider')?.textContent).toContain('Redeven runtime restarted');
    expect(runtime.querySelector('.flower-error-card')).toBeNull();
  });

  it('hides an interrupted-process error when the restart cause is unknown', async () => {
    const interruptedThread = thread({
      status: 'failed',
      error: {
        code: 'floret_turn_interrupted',
        message: 'turn interrupted during previous process',
      },
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [interruptedThread]),
      loadThread: vi.fn(async () => liveBootstrap(interruptedThread)),
    });
    await flush();
    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-1"] button')));
    (runtime.querySelector('[data-thread-id="thread-1"] button') as HTMLButtonElement).click();
    await flush();

    expect(runtime.querySelector('.flower-error-card')).toBeNull();
    expect(runtime.querySelector('.flower-runtime-restart-divider')).toBeNull();
  });

  function openPermissionSettings() {
    const permissionPage = [...document.querySelectorAll<HTMLButtonElement>('.flower-settings-switcher button')].find(item => item.textContent === 'Permissions');
    expect(permissionPage).toBeDefined();
    permissionPage!.click();
  }

  it('shows the Local AI Profile editor without a separate Flower enable switch', async () => {
    const surfaceAdapter = mutableSettingsAdapter(false);
    const runtime = renderSurfaceWithAdapter(surfaceAdapter);
    await flush();

    (runtime.querySelector('button[aria-label="Flower settings"]') as HTMLButtonElement).click();
    await flush();

    expect(document.querySelector<HTMLElement>('.flower-settings-title-feedback [role="status"]')?.style.visibility).toBe('hidden');
    expect(document.querySelector('.flower-settings-current-model')).toBeTruthy();
    expect(document.querySelector('.flower-settings-policy-card')).toBeNull();
    openPermissionSettings();
    expect(document.querySelector('.flower-settings-dialog')?.textContent).toContain('Default permission');

    const fullAccessButton = Array.from(document.querySelectorAll('.flower-settings-policy-card'))
      .find((button) => button.textContent?.includes('Full access')) as HTMLButtonElement | undefined;
    fullAccessButton?.click();
    await wait(850);
    await flush();

    expect(surfaceAdapter.saveDefaultPermission).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.flower-settings-policy-section [role=status]')?.textContent).toContain('Saved');
  }, 5000);

  it('coalesces rapid default permission changes to the latest selection', async () => {
    const saveDefaultPermission = vi.fn(async (permissionType: FlowerPermissionType) => ({
      ...settingsSnapshot(true),
      defaults: { permission_type: permissionType },
    }));
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      saveDefaultPermission,
    });
    await flush();

    (runtime.querySelector('button[aria-label="Flower settings"]') as HTMLButtonElement).click();
    await flush();
    openPermissionSettings();
    const permissionButtons = Array.from(document.querySelectorAll<HTMLButtonElement>('.flower-settings-policy-card'));
    permissionButtons.find((button) => button.textContent?.includes('Read only'))?.click();
    permissionButtons.find((button) => button.textContent?.includes('Full access'))?.click();

    await wait(850);
    await flush();
    expect(saveDefaultPermission).toHaveBeenCalledTimes(1);
    expect(saveDefaultPermission).toHaveBeenCalledWith('full_access');
  }, 5000);

  it('uses the loaded full-access default for a new conversation without creating an override', async () => {
    const launchTurn = vi.fn(async (input: FlowerTurnLaunchInput) => (
      launchReceipt(input.thread_id ?? 'thread-default-permission', 'turn-default-permission', 'start', input.client_request_id)
    ));
    const surfaceAdapter = {
      ...adapter(true),
      loadSettings: vi.fn(async () => ({
        ...settingsSnapshot(true),
        defaults: { permission_type: 'full_access' as const },
      })),
      launchTurn,
    };
    const runtime = renderSurfaceWithAdapter(surfaceAdapter);

    await waitFor(() => runtime.querySelector('[data-permission-type="full_access"]') !== null);
    const textarea = runtime.querySelector('textarea') as HTMLTextAreaElement;
    textarea.value = 'use the configured default';
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

    await waitFor(() => launchTurn.mock.calls.length === 1);
    expect(launchTurn).toHaveBeenCalledWith(expect.not.objectContaining({ permission_type: expect.anything() }));
  });

  it('keeps an explicitly selected permission while canonical detail is pending', async () => {
    const detail = deferred<ReturnType<typeof liveBootstrap>>();
    const launchTurn = vi.fn(async (input: FlowerTurnLaunchInput) => (
      launchReceipt(input.thread_id ?? 'thread-explicit-permission', 'turn-explicit-permission', 'start', input.client_request_id)
    ));
    const surfaceAdapter = {
      ...adapter(true),
      loadSettings: vi.fn(async () => ({
        ...settingsSnapshot(true),
        defaults: { permission_type: 'full_access' as const },
      })),
      listThreads: vi.fn(async () => []),
      loadThread: vi.fn(() => detail.promise),
      setThreadPermissionType: vi.fn(),
      launchTurn,
    };
    const runtime = renderSurfaceWithAdapter(surfaceAdapter);

    await waitFor(() => runtime.querySelector('[data-permission-type="full_access"]') !== null);
    (runtime.querySelector('.flower-permission-trigger') as HTMLButtonElement).click();
    await waitFor(() => document.querySelector('[data-permission-type="approval_required"].flower-permission-menu-item') !== null);
    (document.querySelector('[data-permission-type="approval_required"].flower-permission-menu-item') as HTMLButtonElement).click();

    const textarea = runtime.querySelector('textarea') as HTMLTextAreaElement;
    textarea.value = 'use an explicit approval override';
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));

    await waitFor(() => launchTurn.mock.calls.length === 1);
    expect(launchTurn).toHaveBeenCalledWith(expect.objectContaining({ permission_type: 'approval_required' }));
    await waitFor(() => runtime.querySelector('#redeven-flower-surface')
      ?.getAttribute('data-flower-selected-thread-id') === 'thread-explicit-permission');
    const permissionTrigger = runtime.querySelector('.flower-permission-trigger') as HTMLButtonElement;
    expect(permissionTrigger.getAttribute('data-permission-type')).toBe('approval_required');
    expect(permissionTrigger.classList.contains('flower-permission-trigger-static')).toBe(true);
    expect(runtime.querySelector('button.flower-permission-trigger')).toBeNull();

    detail.resolve(liveBootstrap(thread({
      thread_id: 'thread-explicit-permission',
      status: 'running',
      active_run_id: 'turn-explicit-permission',
      permission_type: 'approval_required',
    }), 2));
    await waitFor(() => (runtime.querySelector('.flower-permission-trigger') as HTMLButtonElement | null)
      ?.getAttribute('data-permission-type') === 'approval_required');
    await flush();
    await waitFor(() => runtime.querySelector<HTMLButtonElement>('button.flower-permission-trigger')?.disabled === false);
    expect(surfaceAdapter.setThreadPermissionType).not.toHaveBeenCalled();
  });

  it('does not turn the temporary permission fallback into a new-thread override while settings load', async () => {
    const settings = deferred<FlowerSettingsSnapshot>();
    const surfaceAdapter = {
      ...adapter(true),
      loadSettings: vi.fn(() => settings.promise),
    };
    const runtime = renderSurfaceWithAdapter(surfaceAdapter);
    await flush();

    const loadingPermission = runtime.querySelector('.flower-permission-selector');
    expect(loadingPermission).not.toBeNull();
    expect(loadingPermission?.querySelector('button')).toBeNull();

    settings.resolve({
      ...settingsSnapshot(true),
      defaults: { permission_type: 'full_access' as const },
    });
    await waitFor(() => runtime.querySelector('[data-permission-type="full_access"]') !== null);
    expect((runtime.querySelector('.flower-permission-trigger') as HTMLButtonElement).disabled).toBe(false);
  });

  it('does not show the environment default while selected thread settings load', async () => {
    const summary = thread({
      thread_id: 'thread-permission-loading',
      permission_type: undefined,
    });
    const detail = deferred<ReturnType<typeof liveBootstrap>>();
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      loadSettings: vi.fn(async () => ({
        ...settingsSnapshot(true),
        defaults: { permission_type: 'full_access' as const },
      })),
      listThreads: vi.fn(async () => [summary]),
      loadThread: vi.fn(() => detail.promise),
    });

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${summary.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${summary.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('#redeven-flower-surface')
      ?.getAttribute('data-flower-selected-thread-id') === summary.thread_id);

    const permission = runtime.querySelector('.flower-permission-selector') as HTMLElement;
    expect(permission.getAttribute('data-permission-type')).toBeNull();
    expect(permission.textContent?.toLowerCase()).toContain('permission');
    expect(permission.textContent).not.toContain('Full access');
  });

  it('opens provider setup from settings when no model is configured', async () => {
    const surfaceAdapter = mutableSettingsAdapter(false);
    const emptySnapshot: FlowerSettingsSnapshot = {
      ...settingsSnapshot(false),
      model_profile: null,
      provider_secrets: [],
    };
    const runtime = renderSurfaceWithAdapter({
      ...surfaceAdapter,
      loadSettings: vi.fn(async () => emptySnapshot),
      saveModelProfile: vi.fn(async () => emptySnapshot),
    });
    await flush();

    (runtime.querySelector('button[aria-label="Flower settings"]') as HTMLButtonElement).click();
    await flush();

    expect(document.querySelector('.flower-settings-current-model')?.textContent).toContain('No model selected');
    [...document.querySelectorAll<HTMLButtonElement>('.flower-settings-switcher [role=radio]')].find(button => button.textContent?.trim() === 'Providers')!.click();
    await flush();
    (Array.from(document.querySelectorAll('button'))
      .find((button) => button.textContent?.includes('Add provider')) as HTMLButtonElement).click();
    await flush();

    expect(document.querySelector('.flower-provider-dialog')?.textContent).toContain('Provider type');
  });

  it('keeps the remote provider editor visible when Desktop models are also available', async () => {
    const launchTurn = vi.fn(async (input: FlowerTurnLaunchInput) => launchReceipt(input.thread_id ?? 'thread-1', 'turn-desktop-model', 'start', input.client_request_id));
    const desktopSourceSnapshot: FlowerSettingsSnapshot = {
      ...settingsSnapshot(true),
      model_source: {
        kind: 'desktop_model_source',
        state: 'ready',
        current_model_id: `desktop:model_${'e'.repeat(64)}`,
        label: 'Desktop',
        models: [{ id: `desktop:model_${'e'.repeat(64)}`, label: 'Desktop / gpt-5.2' }],
      },
    };
    const saveDefaultPermission = vi.fn(async () => desktopSourceSnapshot);
    const runtime = renderSurfaceWithAdapter({
      ...adapter(false),
      loadSettings: vi.fn(async () => desktopSourceSnapshot),
      saveDefaultPermission,
      launchTurn,
    });
    await flush();

    (runtime.querySelector('button[aria-label="Flower settings"]') as HTMLButtonElement).click();
    await flush();

    await waitFor(() => Boolean(document.querySelector('.flower-settings-model-name')));
    expect(document.querySelector('.flower-settings-model-name')?.textContent).toBe('gpt-5.2');
    expect(document.querySelector('.flower-settings-model-provider')?.textContent).toBe('OpenAI');
    expect(document.querySelector('.flower-settings-policy-card')).toBeNull();
    expect(document.querySelector('.flower-settings-providers-section')).toBeNull();
    [...document.querySelectorAll<HTMLButtonElement>('.flower-settings-switcher [role=radio]')].find(button => button.textContent?.trim() === 'Providers')!.click();
    await flush();
    expect(document.querySelector('.flower-settings-providers-section')).toBeTruthy();
    expect(document.querySelector('.flower-settings-dialog')?.textContent).toContain('Add provider');
    expect(runtime.textContent).toContain('OpenAI');
    expect(runtime.textContent).toContain('gpt-5.2');
    await wait(850);
    await flush();
    expect(saveDefaultPermission).not.toHaveBeenCalled();

    (runtime.querySelector('button[aria-label="New chat"]') as HTMLButtonElement).click();
    await flush();
    const textarea = runtime.querySelector('textarea') as HTMLTextAreaElement | null;
    textarea!.value = 'hello from desktop source';
    textarea!.dispatchEvent(new InputEvent('input', { bubbles: true }));
    textarea!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await flush();

    expect(launchTurn).toHaveBeenCalledTimes(1);
    expect(runtime.querySelector('.flower-setup-guide')).toBeNull();
  });

  it('keeps the normal empty state and compact setup footer when the provider is not ready', async () => {
    const runtime = renderSurface(false);
    await flush();

    (runtime.querySelector('button[aria-label="Flower settings"]') as HTMLButtonElement).click();
    await flush();
    const newChat = runtime.querySelector('button[aria-label="New chat"]') as HTMLButtonElement | null;
    expect(newChat?.textContent).toContain('New chat');
    newChat?.click();
    await flush();

    expect(runtime.querySelector('.flower-chat-shell')).toBeTruthy();
    expect(runtime.querySelector('.flower-chat-header-title')?.textContent).toBe('Ask Flower');
    expect(runtime.querySelector('.flower-empty-state')).toBeTruthy();
    expect(runtime.querySelector('.flower-setup-guide')).toBeNull();
    expect(runtime.querySelector('.flower-setup-inline')?.textContent).toContain('This model provider has no credentials configured.');
    expect(runtime.querySelector('.flower-handler-error')).toBeNull();
    expect(runtime.textContent).not.toContain(retiredHandlerUnavailableCopy());

    const textarea = runtime.querySelector('textarea') as HTMLTextAreaElement | null;
    textarea!.value = 'hello';
    textarea!.dispatchEvent(new InputEvent('input', { bubbles: true }));
    textarea!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await flush();

    expect(runtime.querySelector('.flower-chat-shell')).toBeTruthy();
    expect(runtime.querySelector('.flower-setup-inline')).toBeTruthy();
  });

  it('keeps automatic platform directory failures silent and the composer available', async () => {
    const snapshot: FlowerSettingsSnapshot = {
      ...settingsSnapshot(false), model_profile: null,
      model_directory: {
        current_model_id: 'platform/missing',
        models: [{ id: 'platform/missing', label: 'Selected platform model', source: 'platform', state: 'unavailable', reason: 'catalog_unavailable' }],
        sources: [{ id: 'platform', kind: 'platform', state: 'unavailable', reason: 'catalog_unavailable' }],
      },
    };
    const runtime = renderSurfaceWithAdapter({ ...adapter(false), loadSettings: vi.fn(async () => snapshot) });
    await flush();
    expect(runtime.querySelector('.flower-handler-error-card')).toBeNull();
    expect(runtime.querySelector('textarea')).toBeTruthy();
    expect(runtime.querySelector('.flower-model-reasoning-model-trigger')).toBeTruthy();
  });

  it('loads bound history and resolves the handler before settings finish loading', async () => {
    const settings = deferred<FlowerSettingsSnapshot>();
    const resolveHandler = vi.fn(async () => decision());
    const boundThread = thread({ thread_id: 'thread-before-settings', messages: [{
      id: 'history-before-settings', turn_id: 'turn-before-settings', run_id: 'run-before-settings',
      role: 'assistant', content: 'Bound history is available', status: 'complete', created_at_ms: 21,
    }] });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      loadSettings: vi.fn(() => settings.promise),
      resolveHandler,
      listThreads: vi.fn(async () => [boundThread]),
      loadThread: vi.fn(async () => liveBootstrap(boundThread)),
    });
    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-before-settings"] button')));
    (runtime.querySelector('[data-thread-id="thread-before-settings"] button') as HTMLButtonElement).click();
    await waitFor(() => runtime.textContent?.includes('Bound history is available') === true);

    expect(runtime.querySelector('.flower-model-reasoning-model-trigger')).toBeTruthy();
    expect(runtime.textContent).not.toContain(retiredHandlerUnavailableCopy());
    expect(resolveHandler).toHaveBeenCalledTimes(1);

    settings.resolve(settingsSnapshot(true));
    await waitFor(() => resolveHandler.mock.calls.length === 1);
    expect(runtime.textContent).not.toContain(retiredHandlerUnavailableCopy());
  });

  it('keeps handler resolution pending without showing an unavailable error', async () => {
    const handler = deferred<FlowerRouterDecision>();
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      resolveHandler: vi.fn(() => handler.promise),
    });
    await waitFor(() => Boolean(runtime.querySelector('.flower-model-reasoning-model-label')));

    expect(runtime.querySelector('.flower-model-reasoning-model-label')?.textContent).toContain('OpenAI / gpt-5.2');
    expect(runtime.querySelector('.flower-handler-error-card')).toBeNull();
    expect(runtime.textContent).not.toContain(retiredHandlerUnavailableCopy());

    handler.resolve(decision());
    await flush();
    expect(runtime.textContent).not.toContain('Using Local AI Profile');
    expect(runtime.querySelector('.flower-model-reasoning-model-label')?.textContent).toContain('OpenAI / gpt-5.2');
  });

  it('shows the selected thread model in the composer footer', async () => {
    const selectedModelThread = thread({
      thread_id: 'thread-selected-model',
      title: 'Selected model',
      model_id: 'openai/gpt-5.4-mini',
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      loadSettings: vi.fn(async () => ({
        ...settingsSnapshot(true),
        model_profile: {
          ...settingsSnapshot(true).model_profile!,
          providers: [{
            ...settingsSnapshot(true).model_profile!.providers[0],
            models: [
              ...settingsSnapshot(true).model_profile!.providers[0].models,
              { model_name: 'gpt-5.4-mini', context_window: 400000, input_modalities: ['text'] },
            ],
          }],
        },
      })),
      listThreads: vi.fn(async () => [selectedModelThread]),
      loadThread: vi.fn(async () => liveBootstrap(selectedModelThread)),
    });

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-selected-model"] button')));
    (runtime.querySelector('[data-thread-id="thread-selected-model"] button') as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('.flower-model-reasoning-model-label')?.textContent?.includes('gpt-5.4-mini') ?? false);

    expect(runtime.querySelector('.flower-model-reasoning-model-label')?.textContent).toContain('OpenAI / gpt-5.4-mini');
    expect(runtime.querySelector('.flower-model-reasoning-model-label')?.textContent).not.toContain('gpt-5.2');
  });

  it('shows handler blockers near the composer without pretending a runtime is selected', async () => {
    const failingAdapter = {
      ...adapter(true),
      resolveHandler: vi.fn(async () => blockedDecision()),
    };
    const runtime = renderSurfaceWithAdapter(failingAdapter);
    await flush();

    expect(runtime.querySelector('.flower-model-reasoning-model-label')?.textContent).toContain('OpenAI / gpt-5.2');
    expect(runtime.querySelector('.flower-handler-error-card')?.textContent).toContain('Configure Flower before chatting.');
    expect(runtime.querySelector('.flower-handler-retry')?.textContent).toContain('Retry');
    expect(runtime.textContent).not.toContain(retiredHandlerUnavailableCopy());
    const sendButton = runtime.querySelector('.flower-composer-submit') as HTMLButtonElement | null;
    expect(sendButton?.getAttribute('aria-label')).toBe('Send');
    expect(sendButton?.disabled).toBe(true);
  });

  it('shows startup failures as recoverable Flower start errors', async () => {
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      resolveHandler: vi.fn(async () => {
        throw new Error('Timed out waiting for Flower readiness.');
      }),
    });
    await flush();

    expect(runtime.querySelector('.flower-model-reasoning-model-label')?.textContent).toContain('OpenAI / gpt-5.2');
    expect(runtime.querySelector('.flower-handler-error-card')?.textContent).toContain('Timed out waiting for Flower readiness.');
    expect(runtime.textContent).not.toContain(retiredHandlerUnavailableCopy());
  });

  it('keeps handler choices out of the composer and keeps selected thread sends decision-free', async () => {
    const secondDecision: FlowerRouterDecision = {
      ...decision(),
      decision_id: 'decision-2',
      selected_handler: {
        ...decision().selected_handler!,
        handler_id: 'runtime-2',
        display_name: 'Lab Flower',
        selection_source: 'user_selected',
      },
      available_handlers: [
        decision().selected_handler!,
        {
          ...decision().selected_handler!,
          handler_id: 'runtime-2',
          display_name: 'Lab Flower',
        },
      ],
      handler_selection: {
        can_switch: true,
        requires_user_visible_confirmation: true,
      },
    };
    const resolveHandler = vi.fn(async (input?: any) => (input?.requested_handler_id === 'runtime-2' ? secondDecision : {
      ...decision(),
      available_handlers: secondDecision.available_handlers,
      handler_selection: secondDecision.handler_selection,
    }));
    const launchTurn = vi.fn(async (input: FlowerTurnLaunchInput) => launchReceipt(input.thread_id ?? 'thread-1', 'turn-handler', 'start', input.client_request_id));
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      resolveHandler,
      launchTurn,
    });
    await flush();

    expect(runtime.querySelector('.flower-model-reasoning-model-label')?.textContent).toContain('OpenAI / gpt-5.2');

    (runtime.querySelector('[data-thread-id="thread-1"] button') as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('.flower-chat-header-title')?.textContent === 'Deploy plan');
    const textarea = runtime.querySelector('textarea') as HTMLTextAreaElement;
    textarea.value = 'continue';
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await flush();

    expect(launchTurn).toHaveBeenCalledWith(expect.objectContaining({
      thread_id: 'thread-1',
      prompt: 'continue',
      decision: null,
    }));
  });

  it('keeps the latest A to B to A selection when older detail loads settle late', async () => {
    const summaryA = thread({
      thread_id: 'thread-selection-a',
      title: 'Thread A',
      messages: [],
      created_at_ms: 10,
      updated_at_ms: 12,
    });
    const summaryB = thread({
      thread_id: 'thread-selection-b',
      title: 'Thread B',
      messages: [],
      created_at_ms: 20,
      updated_at_ms: 22,
    });
    const staleA = deferred<ReturnType<typeof liveBootstrap>>();
    const latestA = deferred<ReturnType<typeof liveBootstrap>>();
    const lateB = deferred<ReturnType<typeof liveBootstrap>>();
    let aLoads = 0;
    const loadThread = vi.fn((threadID: string, _signal: AbortSignal) => {
      if (threadID === summaryA.thread_id) {
        aLoads += 1;
        return aLoads === 1 ? staleA.promise : latestA.promise;
      }
      if (threadID === summaryB.thread_id) return lateB.promise;
      throw new Error(`unexpected thread ${threadID}`);
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [summaryA, summaryB]),
      loadThread,
    });
    const button = (threadID: string) => runtime.querySelector(
      `[data-thread-id="${threadID}"] .flower-thread-card-select-button`,
    ) as HTMLButtonElement;
    const activeThreadID = () => runtime.querySelector('.flower-thread-card-active')?.getAttribute('data-thread-id');

    await waitFor(() => Boolean(button(summaryA.thread_id)) && Boolean(button(summaryB.thread_id)));
    button(summaryA.thread_id).click();
    await waitFor(() => loadThread.mock.calls.some(([threadID]) => threadID === summaryA.thread_id));

    button(summaryB.thread_id).click();
    expect(loadThread.mock.calls[0]![1].aborted).toBe(true);
    await flush();
    button(summaryA.thread_id).click();
    staleA.resolve(liveBootstrap(thread({
      ...summaryA,
      messages: [{
        id: 'stale-a-message',
        turn_id: 'turn-stale-a',
        role: 'user',
        content: 'STALE A DETAIL',
        status: 'complete',
        created_at_ms: 11,
      }],
    })));
    await waitFor(() => aLoads >= 2);

    expect(activeThreadID()).toBe(summaryA.thread_id);
    expect(runtime.textContent).not.toContain('STALE A DETAIL');

    latestA.resolve(liveBootstrap(thread({
      ...summaryA,
      messages: [{
        id: 'latest-a-message',
        turn_id: 'turn-latest-a',
        role: 'user',
        content: 'LATEST A DETAIL',
        status: 'complete',
        created_at_ms: 13,
      }],
    })));
    await waitFor(() => runtime.textContent?.includes('LATEST A DETAIL') ?? false);

    button(summaryB.thread_id).click();
    await waitFor(() => loadThread.mock.calls.some(([threadID]) => threadID === summaryB.thread_id));
    button(summaryA.thread_id).click();
    await waitFor(() => runtime.querySelector('main')?.getAttribute('data-flower-selected-thread-id') === summaryA.thread_id);
    lateB.resolve(liveBootstrap(thread({
      ...summaryB,
      messages: [{
        id: 'late-b-message',
        turn_id: 'turn-late-b',
        role: 'user',
        content: 'LATE B DETAIL',
        status: 'complete',
        created_at_ms: 23,
      }],
    })));
    await flush();

    expect(activeThreadID()).toBe(summaryA.thread_id);
    expect(runtime.querySelector('.flower-chat-header-title')?.textContent).toBe('Thread A');
    expect(runtime.textContent).toContain('LATEST A DETAIL');
    expect(runtime.textContent).not.toContain('LATE B DETAIL');
    expect(runtime.querySelectorAll('[data-flower-message-id="latest-a-message"]')).toHaveLength(1);
  });

  it('reorders two canonical queued turns through drag events', async () => {
    const first = { queue_id: 'queue-first', prompt: 'First queued turn', created_at_ms: 10 };
    const second = { queue_id: 'queue-second', prompt: 'Second queued turn', created_at_ms: 11 };
    const queuedThread = thread({
      thread_id: 'thread-queued-reorder',
      title: 'Queued reorder',
      status: 'running',
      queued_turn_count: 2,
      queued_turns: [first, second],
    });
    let current = liveBootstrap(queuedThread, 1);
    const reorderQueuedTurns = vi.fn(async (_threadID: string, orderedQueueIDs: readonly string[]) => { current = liveBootstrap(thread({
      ...queuedThread,
      queued_turns: orderedQueueIDs.map((queueID) => queueID === first.queue_id ? first : second),
      updated_at_ms: queuedThread.updated_at_ms + 1,
    }), 2); });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [queuedThread]),
      loadThread: vi.fn(async () => current),
      reorderQueuedTurns,
    });

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-queued-reorder"] button')));
    (runtime.querySelector('[data-thread-id="thread-queued-reorder"] button') as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelectorAll('[data-flower-queued-turn-dock-id]').length === 2);
    const items = Array.from(runtime.querySelectorAll<HTMLElement>('[data-flower-queued-turn-dock-id]'));
    const dataTransfer = {
      effectAllowed: 'none',
      dropEffect: 'none',
      setData: vi.fn(),
      getData: vi.fn(() => first.queue_id),
    };
    const dragEvent = (type: string, clientY = 0) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(event, {
        dataTransfer: { value: dataTransfer },
        clientY: { value: clientY },
      });
      return event;
    };

    items[0].dispatchEvent(dragEvent('dragstart'));
    items[1].dispatchEvent(dragEvent('dragover', 1));
    items[1].dispatchEvent(dragEvent('drop', 1));

    await waitFor(() => reorderQueuedTurns.mock.calls.length === 1);
    expect(reorderQueuedTurns).toHaveBeenCalledWith(queuedThread.thread_id, [second.queue_id, first.queue_id]);
    await waitFor(() => Array.from(runtime.querySelectorAll('[data-flower-queued-turn-dock-id]')).map((item) => (
      item.getAttribute('data-flower-queued-turn-dock-id')
    )).join(',') === `${second.queue_id},${first.queue_id}`);
  });

  it('renders admitted timeline while loading authoritative thread settings', async () => {
    const acceptedThread = thread({
      thread_id: 'thread-accepted-without-messages',
      title: 'Accepted pending',
      status: 'running',
      messages: [],
    });
    let acceptedTurnID = '';
    const launchTurn = vi.fn(async (input: FlowerTurnLaunchInput) => {
      acceptedTurnID = 'turn-accepted-without-messages';
      const receipt = launchReceipt(acceptedThread.thread_id, acceptedTurnID, 'start', input.client_request_id);
      return {
        ...receipt,
        current: {
          ...receipt.current,
          items: [{
            id: `user:${input.client_request_id}`,
            turn_id: acceptedTurnID,
            run_id: 'run-fixture',
            ordinal: 1,
            kind: 'user' as const,
            text: input.prompt,
          }],
        },
      };
    });
    const loadThread = vi.fn(async () => liveBootstrap(thread({
      ...acceptedThread,
      messages: [{
        id: 'm-accepted-user',
        turn_id: acceptedTurnID,
        role: 'user',
        content: 'follow the accepted thread',
        status: 'complete',
        created_at_ms: 10,
      }],
    })));
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => []),
      loadThread,
      launchTurn,
    });
    await waitFor(() => Boolean(runtime.querySelector('textarea')));

    const textarea = runtime.querySelector('textarea') as HTMLTextAreaElement;
    textarea.value = 'follow the accepted thread';
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
    await waitFor(() => {
      const button = runtime.querySelector('.flower-composer-submit') as HTMLButtonElement | null;
      return Boolean(button && !button.disabled);
    });
    (runtime.querySelector('.flower-composer-submit') as HTMLButtonElement).click();

    await waitFor(() => launchTurn.mock.calls.length > 0);
    await waitFor(() => runtime.textContent?.includes('follow the accepted thread') ?? false);
    expect(runtime.textContent).toContain('follow the accepted thread');
    expect(runtime.querySelectorAll('[data-flower-message-role="user"][data-flower-message-status="complete"]')).toHaveLength(1);
    expect(runtime.querySelector('[data-flower-transport-outbox-id]')).toBeNull();
    expect(runtime.querySelector('.flower-model-status-lane .flower-model-status-indicator')?.textContent).toContain('Preparing');
    expect(runtime.querySelector('.flower-live-progress-placeholder')).toBeNull();
    expect(runtime.querySelector('.flower-model-status-flower')).toBeTruthy();
    expect(runtime.querySelector('.flower-model-status-flower')?.getAttribute('aria-hidden')).toBe('true');
    expect(runtime.querySelector('.flower-model-status-indicator')?.firstElementChild?.className).toContain('flower-model-status-flower');
    expect(loadThread).toHaveBeenCalledOnce();
  });

  it('recovers a newly accepted thread when its receipt has no current view', async () => {
    clearFlowerSurfaceNotifications();
    const threadID = 'thread-new-without-current';
    let acceptedRequestID = '';
    const loadThread = vi.fn(async () => {
      const accepted = thread({
        thread_id: threadID,
        title: 'New accepted thread',
        status: 'running',
        active_run_id: 'run-new-without-current',
        messages: [{
          id: `user:${acceptedRequestID}`,
          turn_id: 'turn-new-without-current',
          run_id: 'run-new-without-current',
          role: 'user',
          content: 'start a new thread',
          status: 'complete',
          created_at_ms: 10,
        }],
      });
      return {
        thread: accepted,
        current: {
          ...runtimeCurrentView(accepted, 1),
          activity: 'active' as const,
          turn_id: 'turn-new-without-current',
          run_id: 'run-new-without-current',
          items: [{
            id: `user:${acceptedRequestID}`,
            turn_id: 'turn-new-without-current',
            run_id: 'run-new-without-current',
            ordinal: 1,
            kind: 'user' as const,
            text: 'start a new thread',
          }],
        },
      };
    });
    const launchTurn = vi.fn(async (input: FlowerTurnLaunchInput) => {
      acceptedRequestID = input.client_request_id;
      return {
        client_request_id: input.client_request_id,
        thread_id: threadID,
      };
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => []),
      loadThread,
      launchTurn,
    });

    await waitFor(() => Boolean(runtime.querySelector('textarea')));
    const textarea = runtime.querySelector('textarea') as HTMLTextAreaElement;
    textarea.value = 'start a new thread';
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
    await waitFor(() => {
      const submit = runtime.querySelector('.flower-composer-submit') as HTMLButtonElement | null;
      return Boolean(submit && !submit.disabled);
    });
    (runtime.querySelector('.flower-composer-submit') as HTMLButtonElement).click();

    await waitFor(() => loadThread.mock.calls.length === 1);
    expect(loadThread).toHaveBeenCalledWith(threadID, expect.any(AbortSignal));
    await waitFor(() => runtime.querySelector(`[data-flower-message-id="user:${acceptedRequestID}"]`) !== null);
    expect(runtime.querySelector(`[data-thread-id="${threadID}"]`)).not.toBeNull();
    expect(runtime.querySelector('[data-flower-transport-outbox-id]')).toBeNull();
    expect((runtime.querySelector('textarea') as HTMLTextAreaElement).value).toBe('');
    expect(flowerSurfaceNotifications().filter((notification) => notification.tone === 'error')).toEqual([]);
  });

  it('recovers canonical detail without reporting an accepted send as failed', async () => {
    clearFlowerSurfaceNotifications();
    const threadID = 'thread-accepted-without-current';
    const initial = thread({
      thread_id: threadID,
      title: 'Accepted without current',
      status: 'idle',
      messages: [],
    });
    let acceptedRequestID = '';
    const loadThread = vi.fn(async () => {
      if (!acceptedRequestID) return liveBootstrap(initial, 1);
      const accepted = thread({
        ...initial,
        status: 'running',
        active_run_id: 'run-accepted-without-current',
        messages: [{
          id: `user:${acceptedRequestID}`,
          turn_id: 'turn-accepted-without-current',
          run_id: 'run-accepted-without-current',
          role: 'user',
          content: 'send once',
          status: 'complete',
          created_at_ms: 10,
        }],
      });
      return {
        thread: accepted,
        current: {
          ...runtimeCurrentView(accepted, 2),
          activity: 'active' as const,
          turn_id: 'turn-accepted-without-current',
          run_id: 'run-accepted-without-current',
          items: [{
            id: `user:${acceptedRequestID}`,
            turn_id: 'turn-accepted-without-current',
            run_id: 'run-accepted-without-current',
            ordinal: 1,
            kind: 'user' as const,
            text: 'send once',
          }],
        },
      };
    });
    const launchTurn = vi.fn(async (input: FlowerTurnLaunchInput) => {
      acceptedRequestID = input.client_request_id;
      return {
        client_request_id: input.client_request_id,
        thread_id: threadID,
      };
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [initial]),
      loadThread,
      launchTurn,
    });

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${threadID}"] button`)));
    (runtime.querySelector(`[data-thread-id="${threadID}"] button`) as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('main')?.getAttribute('data-flower-selected-thread-id') === threadID && !runtime.querySelector('main')?.hasAttribute('data-flower-pending-thread-id') && Boolean(runtime.querySelector('textarea')));
    const textarea = runtime.querySelector('textarea') as HTMLTextAreaElement;
    textarea.value = 'send once';
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
    await waitFor(() => {
      const submit = runtime.querySelector('.flower-composer-submit') as HTMLButtonElement | null;
      return Boolean(submit && !submit.disabled);
    });
    (runtime.querySelector('.flower-composer-submit') as HTMLButtonElement).click();

    await waitFor(() => loadThread.mock.calls.length === 2);
    await waitFor(() => runtime.querySelector(`[data-flower-message-id="user:${acceptedRequestID}"]`) !== null);
    expect(runtime.querySelector('[data-flower-transport-outbox-id]')).toBeNull();
    expect((runtime.querySelector('textarea') as HTMLTextAreaElement).value).toBe('');
    expect(flowerSurfaceNotifications().filter((notification) => notification.tone === 'error')).toEqual([]);
  });

  it('reconciles an unknown send after explicit retry with the same request identity', async () => {
    clearFlowerSurfaceNotifications();
    const threadID = 'thread-response-lost';
    const initial = thread({
      thread_id: threadID,
      title: 'Response lost',
      status: 'idle',
      messages: [],
    });
    let attempts = 0;
    const launchTurn = vi.fn(async (input: FlowerTurnLaunchInput) => {
      attempts += 1;
      if (attempts === 1) {
        throw flowerTurnAdmissionError('unknown', new Error('response lost'));
      }
      const receipt = launchReceipt(threadID, 'turn-response-lost', 'start', input.client_request_id);
      return {
        ...receipt,
        current: {
          ...receipt.current,
          view_version: 2,
          items: [{
            id: `user:${input.client_request_id}`,
            turn_id: 'turn-response-lost',
            run_id: 'turn-response-lost',
            ordinal: 1,
            kind: 'user' as const,
            text: input.prompt,
          }],
        },
      };
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [initial]),
      loadThread: vi.fn(async () => liveBootstrap(initial, 1)),
      launchTurn,
    });

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${threadID}"] button`)));
    (runtime.querySelector(`[data-thread-id="${threadID}"] button`) as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('main')?.getAttribute('data-flower-selected-thread-id') === threadID && !runtime.querySelector('main')?.hasAttribute('data-flower-pending-thread-id') && Boolean(runtime.querySelector('textarea')));
    const textarea = runtime.querySelector('textarea') as HTMLTextAreaElement;
    textarea.value = 'send exactly once';
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
    await waitFor(() => !(runtime.querySelector('.flower-composer-submit') as HTMLButtonElement).disabled);
    (runtime.querySelector('.flower-composer-submit') as HTMLButtonElement).click();

    await waitFor(() => runtime.querySelector('[data-flower-transport-delivery="unknown"]') !== null);
    expect(launchTurn).toHaveBeenCalledTimes(1);
    expect((runtime.querySelector('textarea') as HTMLTextAreaElement).value).toBe('');
    (runtime.querySelector('[aria-label="Retry send"]') as HTMLButtonElement).click();
    await waitFor(() => launchTurn.mock.calls.length === 2);
    expect(launchTurn.mock.calls[0]?.[0].client_request_id).toBe(launchTurn.mock.calls[1]?.[0].client_request_id);
    await waitFor(() => runtime.querySelectorAll('[data-flower-message-role="user"]').length === 1);
    expect(runtime.textContent).toContain('send exactly once');
    expect(runtime.querySelector('[data-flower-transport-outbox-id]')).toBeNull();
    expect((runtime.querySelector('textarea') as HTMLTextAreaElement).value).toBe('');
    expect(flowerSurfaceNotifications().filter((notification) => notification.tone === 'error')).toEqual([]);
  });

  it('retains an explicitly retried rejection in the outbox without overwriting a newer draft', async () => {
    clearFlowerSurfaceNotifications();
    const threadID = 'thread-retry-rejected';
    const initial = thread({
      thread_id: threadID,
      title: 'Retry rejected',
      status: 'idle',
      messages: [],
    });
    let attempts = 0;
    const launchTurn = vi.fn(async (_input: FlowerTurnLaunchInput) => {
      attempts += 1;
      if (attempts === 1) {
        throw flowerTurnAdmissionError('unknown', new Error('response lost'));
      }
      throw flowerTurnAdmissionError('rejected', new Error('request rejected'));
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [initial]),
      loadThread: vi.fn(async () => liveBootstrap(initial, 1)),
      launchTurn,
    });

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${threadID}"] button`)));
    (runtime.querySelector(`[data-thread-id="${threadID}"] button`) as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('main')?.getAttribute('data-flower-selected-thread-id') === threadID
      && Boolean(runtime.querySelector('textarea')));
    const textarea = runtime.querySelector('textarea') as HTMLTextAreaElement;
    textarea.value = 'restore after rejection';
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
    await waitFor(() => !(runtime.querySelector('.flower-composer-submit') as HTMLButtonElement).disabled);
    (runtime.querySelector('.flower-composer-submit') as HTMLButtonElement).click();

    await waitFor(() => runtime.querySelector('[data-flower-transport-delivery="unknown"]') !== null);
    expect(launchTurn).toHaveBeenCalledTimes(1);
    textarea.value = 'New draft after the original send';
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
    (runtime.querySelector('[aria-label="Retry send"]') as HTMLButtonElement).click();
    await waitFor(() => launchTurn.mock.calls.length === 2);
    expect(launchTurn.mock.calls[0]?.[0].client_request_id).toBe(launchTurn.mock.calls[1]?.[0].client_request_id);
    await waitFor(() => runtime.querySelector('[data-flower-transport-delivery="failed"]') !== null);
    const failed = runtime.querySelector('[data-flower-transport-outbox-id]')!;
    expect(failed.closest('[data-flower-message-id]')?.textContent).toContain('restore after rejection');
    expect(failed.getAttribute('aria-description')).toBe('request rejected');
    expect(failed.querySelector('[aria-label="Retry send"]')).not.toBeNull();
    expect((failed.querySelector('[aria-label="Restore to empty editor"]') as HTMLButtonElement).disabled).toBe(true);
    expect((runtime.querySelector('textarea') as HTMLTextAreaElement).value).toBe('New draft after the original send');
    expect((runtime.querySelector('textarea') as HTMLTextAreaElement).disabled).toBe(false);
    expect(flowerSurfaceNotifications()).toEqual([]);
  });

  it('retains an active-turn admission failure and refreshes canonical Stop without overwriting a newer draft', async () => {
    clearFlowerSurfaceNotifications();
    const idleThread = thread({
      thread_id: 'thread-active-turn-admission',
      title: 'Active turn admission',
      status: 'idle',
    });
    const activeThread = thread({
      ...idleThread,
      status: 'running',
      active_run_id: 'turn-still-active',
      updated_at_ms: idleThread.updated_at_ms + 1,
    });
    let detailLoads = 0;
    const activeDetail = deferred<ReturnType<typeof liveBootstrap>>();
    const loadThread = vi.fn(() => {
      detailLoads += 1;
      if (detailLoads === 1) return Promise.resolve(liveBootstrap(idleThread, 1));
      if (detailLoads === 2) return activeDetail.promise;
      return Promise.resolve(liveBootstrap(activeThread, detailLoads));
    });
    const admissionError = Object.assign(new Error('thread already has an active turn'), {
      code: 'floret_thread_admission_blocked',
    });
    const launchTurn = vi.fn(async () => { throw admissionError; });
    const stopResponse = deferred<void>();
    const stopThread = vi.fn(() => stopResponse.promise);
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [idleThread]),
      loadThread,
      launchTurn,
      stopThread,
    });

    await waitFor(() => Boolean(runtime.querySelector(`[data-thread-id="${idleThread.thread_id}"] button`)));
    (runtime.querySelector(`[data-thread-id="${idleThread.thread_id}"] button`) as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('main')?.getAttribute('data-flower-selected-thread-id') === idleThread.thread_id && !runtime.querySelector('main')?.hasAttribute('data-flower-pending-thread-id') && Boolean(runtime.querySelector('.flower-composer textarea')));
    const textarea = runtime.querySelector('.flower-composer textarea') as HTMLTextAreaElement;
    textarea.value = 'Keep this draft while the previous reply stops';
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
    (runtime.querySelector('.flower-composer-submit') as HTMLButtonElement).click();

    await waitFor(() => launchTurn.mock.calls.length === 1);
    await waitFor(() => runtime.querySelector('[data-flower-transport-delivery="failed"]') !== null);
    const rejected = runtime.querySelector('[data-flower-transport-outbox-id]')!;
    expect(rejected.closest('[data-flower-message-id]')?.textContent).toContain('Keep this draft while the previous reply stops');
    expect(rejected.getAttribute('aria-description')).toBe('thread already has an active turn');
    expect(rejected.querySelector('[aria-label="Retry send"]')).not.toBeNull();
    expect((runtime.querySelector('.flower-composer textarea') as HTMLTextAreaElement).value).toBe('');
    expect(loadThread.mock.calls.length).toBeGreaterThanOrEqual(2);
    textarea.value = 'New draft while the previous reply stops';
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
    activeDetail.resolve(liveBootstrap(activeThread, 2));
    await waitFor(() => Boolean(runtime.querySelector('.flower-composer-stop-inline')));
    expect(launchTurn).toHaveBeenCalledTimes(1);
    expect(flowerSurfaceNotifications()).toEqual([]);
    (runtime.querySelector('.flower-composer-stop-inline') as HTMLButtonElement).click();
    (runtime.querySelector('.flower-composer-stop-inline') as HTMLButtonElement).click();
    await waitFor(() => stopThread.mock.calls.length === 1);
    await waitFor(() => (runtime.querySelector('.flower-composer-stop-inline') as HTMLButtonElement).disabled);
    expect((runtime.querySelector('.flower-composer textarea') as HTMLTextAreaElement).value).toBe('New draft while the previous reply stops');
    stopResponse.resolve();
    await waitFor(() => !(runtime.querySelector('.flower-composer-stop-inline') as HTMLButtonElement).disabled);
    expect((runtime.querySelector('.flower-composer textarea') as HTMLTextAreaElement).value).toBe('New draft while the previous reply stops');
  });

  it('keeps admitted messages normal and presents one turn-level failure', async () => {
    const failedThread = thread({
      thread_id: 'thread-failed',
      title: 'Failed reply',
      created_at_ms: 7_000,
      updated_at_ms: 7_500,
      status: 'failed',
      error: {
        code: 'failed',
        message: 'Run failed: provider rejected request.',
      },
      messages: [
        { id: 'm-accepted', role: 'user', content: 'continue', status: 'error', created_at_ms: 7_100 },
        {
          id: 'm-failed',
          role: 'assistant',
          content: 'The provider rejected this request.',
          status: 'error',
          created_at_ms: 7_500,
        },
      ],
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [failedThread]),
      loadThread: vi.fn(async () => liveBootstrap(failedThread)),
    });

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-failed"] button')));
    (runtime.querySelector('[data-thread-id="thread-failed"] button') as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelectorAll('.flower-error-card').length > 0);

    expect(runtime.querySelector('.flower-message-bubble-error')).toBeNull();
    expect(runtime.querySelector('.flower-message-error-kicker')).toBeNull();
    expect(runtime.querySelector('[data-flower-message-id="m-accepted"]')?.textContent).toContain('continue');
    expect(runtime.querySelector('[data-flower-message-id="m-failed"]')?.textContent).toContain('The provider rejected this request.');
    expect(runtime.querySelectorAll('.flower-error-card')).toHaveLength(1);
    expect(runtime.querySelector('.flower-error-card')?.textContent).toContain('Reply incomplete');
    expect((await openReplyDetails(runtime)).textContent).toContain('Run failed: provider rejected request.');
  });

  it('keeps history and navigation available while current facts fail and offers safe retry', async () => {
    const failed = thread({ thread_id: 'thread-context-source', status: 'failed',
      error: { code: 'model_context_unavailable', message: 'collection failed', detail: 'Skill catalog source cannot be read.' } });
    const another = thread({ thread_id: 'thread-context-other', title: 'Another conversation' });
    let current = liveBootstrap(failed);
    const retryThread = vi.fn(async () => { current = liveBootstrap(thread({ ...failed, status: 'success', error: undefined }), 2); });
    const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads: vi.fn(async () => [failed, another]),
      loadThread: vi.fn(async (id: string) => id === failed.thread_id ? current : liveBootstrap(another)), retryThread });
    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-context-source"] button')));
    (runtime.querySelector('[data-thread-id="thread-context-source"] button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('.flower-error-card')));
    const details = await openReplyDetails(runtime);
    expect(details.textContent).toContain('Could not load the current context. Resolve the issue shown in the error details, then retry.');
    expect(details.textContent).toContain('Skill catalog source cannot be read.');
    await closeReplyDetails();
    const retry = [...runtime.querySelectorAll<HTMLButtonElement>('.flower-error-actions button')].find(button => button.textContent?.includes('Retry'));
    expect(retry).toBeDefined(); retry!.click();
    await waitFor(() => retryThread.mock.calls.length === 1);
    (runtime.querySelector('[data-thread-id="thread-context-other"] button') as HTMLButtonElement).click();
    await waitFor(() => runtime.textContent?.includes('Another conversation') ?? false);
    expect((runtime.querySelector('.flower-composer textarea') as HTMLTextAreaElement).disabled).toBe(false);
  });

  it('offers inspection for unknown effects without replaying the failed turn', async () => {
    const failedThread = thread({
      thread_id: 'thread-unknown-effect',
      title: 'Unknown effect',
      status: 'failed',
      error: {
        code: 'floret_effect_outcome_unknown',
        message: 'internal effect outcome detail',
      },
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [failedThread]),
      loadThread: vi.fn(async () => liveBootstrap(failedThread)),
    });

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-unknown-effect"] button')));
    (runtime.querySelector('[data-thread-id="thread-unknown-effect"] button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('.flower-error-card')));

    const errorText = (await openReplyDetails(runtime)).textContent ?? '';
    expect(errorText).toContain('Some operations may have completed, but their results could not be confirmed.');
    expect(errorText).not.toContain('internal effect outcome detail');
    expect(runtime.querySelector('.flower-error-actions')?.textContent).toContain('Inspect and continue');
    expect(runtime.querySelector('[data-flower-effect-retry]')).toBeNull();
    expect((runtime.querySelector('.flower-composer textarea') as HTMLTextAreaElement).disabled).toBe(false);
  });

  it('presents model gateway contract failures without exposing internal tool-call fields', async () => {
    const failedThread = thread({
      thread_id: 'thread-model-gateway-contract',
      title: 'Incomplete model result',
      created_at_ms: 7_600,
      updated_at_ms: 7_700,
      status: 'failed',
      error: {
        code: 'model_gateway_contract_failed',
        message: 'Flower tool call requires id, name, and args',
      },
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [failedThread]),
      loadThread: vi.fn(async () => liveBootstrap(failedThread)),
    });

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-model-gateway-contract"] button')));
    (runtime.querySelector('[data-thread-id="thread-model-gateway-contract"] button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('.flower-error-card')));

    const errorText = (await openReplyDetails(runtime)).textContent ?? '';
    expect(errorText).toContain('The model source returned an incomplete tool call. No tool was run.');
    expect(errorText).not.toContain('requires id, name, and args');
    expect(errorText).not.toContain('Flower tool call');
    expect(runtime.querySelector('.flower-error-actions')?.textContent).toContain('Switch model');
  });

  it('clears global load errors after the thread list recovers', async () => {
    const visibleThread = thread({
      thread_id: 'thread-after-list-recovery',
      title: 'Recovered list',
      created_at_ms: 7_800,
      updated_at_ms: 7_900,
    });
    const listThreads = vi.fn()
      .mockRejectedValueOnce(new Error('Flower waiting input request is incomplete.'))
      .mockResolvedValueOnce([visibleThread]);
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads,
      loadThread: vi.fn(async () => liveBootstrap(visibleThread)),
      disableLiveStream: true,
    });

    await waitFor(() => Boolean(runtime.querySelector('.flower-warmup button')));
    expect(runtime.textContent).not.toContain('Flower waiting input request is incomplete.');

    (runtime.querySelector('.flower-warmup button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-after-list-recovery"] button')));

    expect(runtime.textContent).not.toContain('Flower could not load.');
    expect(runtime.textContent).not.toContain('Flower waiting input request is incomplete.');
    expect(runtime.querySelectorAll('.flower-error-card')).toHaveLength(0);
  });

  it('does not render an empty failed message bubble when the run error already explains the failure', async () => {
    const failedThread = thread({
      thread_id: 'thread-empty-failure',
      title: 'Failed empty reply',
      created_at_ms: 8_000,
      updated_at_ms: 8_500,
      status: 'failed',
      error: {
        code: 'failed',
        message: 'Run failed before any assistant text was produced.',
      },
      messages: [
        {
          id: 'm-empty-failed',
          role: 'assistant',
          content: '',
          status: 'error',
          created_at_ms: 8_500,
        },
      ],
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [failedThread]),
      loadThread: vi.fn(async () => liveBootstrap(failedThread)),
    });

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-empty-failure"] button')));
    (runtime.querySelector('[data-thread-id="thread-empty-failure"] button') as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelectorAll('.flower-error-card').length > 0);

    expect(runtime.querySelector('.flower-message-bubble-error')).toBeNull();
    expect(runtime.querySelectorAll('.flower-error-card')).toHaveLength(1);
    expect((await openReplyDetails(runtime)).textContent).toContain('Run failed before any assistant text was produced.');
  });

  it('uses one turn-level fallback when a failed turn has no error detail', async () => {
    const failedThread = thread({
      thread_id: 'thread-message-only-failure',
      title: 'Message failure',
      created_at_ms: 8_600,
      updated_at_ms: 8_700,
      status: 'failed',
      error: null,
      messages: [
        {
          id: 'm-message-only-failed',
          role: 'assistant',
          content: '',
          status: 'error',
          created_at_ms: 8_700,
        },
      ],
    });
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => [failedThread]),
      loadThread: vi.fn(async () => liveBootstrap(failedThread)),
    });

    await waitFor(() => Boolean(runtime.querySelector('[data-thread-id="thread-message-only-failure"] button')));
    (runtime.querySelector('[data-thread-id="thread-message-only-failure"] button') as HTMLButtonElement).click();
    await waitFor(() => Boolean(runtime.querySelector('.flower-error-card')));

    expect(runtime.querySelector('[data-flower-message-id="m-message-only-failed"]')).toBeNull();
    expect(runtime.querySelectorAll('.flower-error-card')).toHaveLength(1);
    expect(runtime.querySelector('.flower-error-card')?.textContent).toContain('Reply incomplete');
  });

  it('keeps a slow inventory read pending and admits its eventual response once', async () => {
    vi.useFakeTimers();
    try {
      let finish!: (value: ReturnType<typeof thread>[]) => void;
      const listThreads = vi.fn(() => new Promise<ReturnType<typeof thread>[]>(resolve => { finish = resolve; }));
      const runtime = renderSurfaceWithAdapter({ ...adapter(true), listThreads, disableLiveStream: true });

      await Promise.resolve();
      await vi.advanceTimersByTimeAsync(0);
      expect(runtime.querySelector('.flower-warmup-indicator')).not.toBeNull();
      expect(runtime.querySelector('.flower-chat-shell')).toBeNull();

      await vi.advanceTimersByTimeAsync(300_000);
      expect(runtime.querySelector('.flower-warmup-indicator')).not.toBeNull();
      expect(runtime.querySelector('.flower-warmup button')).toBeNull();
      expect(listThreads).toHaveBeenCalledTimes(1);
      finish([]);
      await vi.advanceTimersByTimeAsync(0);
      expect(runtime.querySelector('.flower-warmup')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('recovers the conversation list after a retry succeeds', async () => {
    let attempt = 0;
    const runtime = renderSurfaceWithAdapter({
      ...adapter(true),
      listThreads: vi.fn(async () => {
        attempt += 1;
        if (attempt === 1) throw new Error('temporary inventory failure');
        return [];
      }),
      disableLiveStream: true,
    });

    await waitFor(() => Boolean(runtime.querySelector('.flower-warmup button')));
    const retry = runtime.querySelector<HTMLButtonElement>('.flower-warmup button');
    expect(retry).not.toBeNull();
    retry?.click();
    await waitFor(() => runtime.querySelector('.flower-thread-empty')?.textContent?.includes('No conversations') ?? false);
    expect(attempt).toBe(2);
  });
});

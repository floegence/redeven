// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../flower_ui/src/copy';
import {
  adapter,
  liveBootstrap,
  renderSurfaceWithAdapterProps,
  settingsSnapshot,
  thread,
  waitFor,
} from './FlowerSurface.navigation.testHarness';

const companionCopy = {
  label: 'Switch Flower conversation',
  searchPlaceholder: 'Search conversations...',
  newConversation: 'New conversation',
  empty: 'No matching conversations',
  queued: 'Queued',
  groups: {
    attention: 'Needs attention',
    working: 'Working',
    pinned: 'Pinned',
    recent: 'Recent',
  },
  threadList: DEFAULT_FLOWER_SURFACE_COPY.threadList,
};

function emptyThread() {
  return thread({ messages: [], status: 'idle' });
}

function emptyThreadAdapter() {
  const snapshot = emptyThread();
  return {
    snapshot,
    surfaceAdapter: {
      ...adapter(true),
      listThreads: vi.fn(async () => [snapshot]),
      loadThread: vi.fn(async () => liveBootstrap(snapshot)),
    },
  };
}

describe('Flower empty-state presentation', () => {
  it('keeps first-time setup focused on configuration without sync or task previews', async () => {
    const runtime = renderSurfaceWithAdapterProps({
      ...adapter(), listThreads: async () => [], modelSourceRecovery: undefined,
      loadSettings: async () => ({ ...settingsSnapshot(), model_profile: null }),
    }, { presentation: 'full' });
    await waitFor(() => Boolean(runtime.querySelector('.flower-setup-welcome')));
    const welcome = runtime.querySelector('.flower-setup-welcome')!;
    expect(welcome.querySelector('.flower-setup-refresh')).toBeNull();
    expect(welcome.querySelector('.flower-setup-preview')).toBeNull();
    expect(welcome.querySelectorAll('button')).toHaveLength(1);
    expect(welcome.textContent).not.toContain('Explore this folder');
    expect(welcome.textContent).not.toContain('Sync model list');
  });

  it('uses an icon-only conversation switcher when the companion has no selected thread', async () => {
    let openRequests = 0;
    const runtime = renderSurfaceWithAdapterProps(adapter(true), {
      presentation: 'companion',
      companionOpen: false,
      engaged: true,
      transcriptVisible: true,
      companionPresenceOwner: true,
      companionCopy,
      onCompanionOpenRequest: () => {
        openRequests += 1;
      },
    });

    await waitFor(() => Boolean(runtime.querySelector('.flower-companion-thread-trigger')));

    const trigger = runtime.querySelector('.flower-companion-thread-trigger') as HTMLButtonElement;
    expect(trigger.textContent?.trim()).toBe('');
    expect(trigger.querySelector('.flower-companion-thread-trigger-chevron')).toBeNull();
    expect(trigger.dataset.flowerCompanionEmptySelection).toBe('true');
    expect(trigger.getAttribute('aria-label')).toBe(companionCopy.label);
    expect(trigger.title).toBe(companionCopy.label);
    expect(runtime.querySelector('textarea')?.getAttribute('placeholder')).toMatch(/^Enter to send, (?:⌘|Ctrl)\+Enter to queue$/u);

    trigger.click();

    await waitFor(() => Boolean(runtime.querySelector('.flower-companion-thread-switcher-popover')));
    expect(openRequests).toBe(1);
  });

  it('restores the title and chevron after a thread is selected', async () => {
    const runtime = renderSurfaceWithAdapterProps(adapter(true), {
      presentation: 'companion',
      companionOpen: false,
      engaged: true,
      transcriptVisible: true,
      companionPresenceOwner: true,
      companionCopy,
      focusThreadRequest: { request_id: 'empty-state-select-thread', thread_id: 'thread-1' },
    });

    await waitFor(() => runtime.querySelector('.flower-companion-thread-trigger')?.textContent?.includes('Deploy plan') ?? false);

    const trigger = runtime.querySelector('.flower-companion-thread-trigger') as HTMLButtonElement;
    expect(trigger.textContent).toContain('Deploy plan');
    expect(trigger.querySelector('.flower-companion-thread-trigger-chevron')).not.toBeNull();
    expect(trigger.dataset.flowerCompanionEmptySelection).toBeUndefined();
  });

  it.each([
    ['running', false],
    ['failed', false],
    ['idle', true],
  ] as const)('keeps one left Flower icon for the %s collapsed summary', async (priorityStatus, completion) => {
    const onCompanionOpenRequest = vi.fn();
    const runtime = renderSurfaceWithAdapterProps(adapter(true), {
      presentation: 'companion',
      companionOpen: false,
      engaged: true,
      transcriptVisible: true,
      companionPresenceOwner: true,
      companionCopy,
      companionSummary: {
        visualText: completion ? 'Completed' : priorityStatus === 'failed' ? 'Task failed' : 'Thinking...',
        accessibleText: completion ? 'Flower task completed' : priorityStatus === 'failed' ? 'Flower task failed' : 'Flower task running',
        priorityStatus,
        ...(completion ? { ephemeralKind: 'completion' as const } : {}),
        targetThreadID: 'thread-target',
        running: priorityStatus === 'running',
      },
      onCompanionOpenRequest,
    });

    await waitFor(() => runtime.querySelector('.flower-companion-collapsed-summary') !== null);
    const summary = runtime.querySelector('.flower-companion-collapsed-summary') as HTMLButtonElement;
    expect(runtime.querySelectorAll('.flower-companion-thread-trigger-icon')).toHaveLength(1);
    expect(summary.querySelector('svg')).toBeNull();
    expect(summary.querySelector('.flower-companion-collapsed-status')).not.toBeNull();
    expect(summary.querySelector('.flower-companion-collapsed-summary-text')).not.toBeNull();
    expect(summary.getAttribute('aria-label')).toBe(completion ? 'Flower task completed' : priorityStatus === 'failed' ? 'Flower task failed' : 'Flower task running');

    summary.click();
    expect(onCompanionOpenRequest).toHaveBeenCalledWith('thread-target');
  });

  it('omits starter suggestions from the expanded companion', async () => {
    const { surfaceAdapter } = emptyThreadAdapter();
    const runtime = renderSurfaceWithAdapterProps(surfaceAdapter, {
      presentation: 'companion',
      companionOpen: true,
      engaged: true,
      transcriptVisible: true,
      companionPresenceOwner: true,
    });

    await waitFor(() => Boolean(runtime.querySelector('.flower-empty-state')));

    const emptyState = runtime.querySelector('.flower-empty-state') as HTMLElement;
    expect(emptyState.dataset.flowerEmptySuggestions).toBe('hidden');
    expect(emptyState.querySelector('.flower-empty-hero')).not.toBeNull();
    expect(emptyState.querySelector('.flower-empty-hint')).not.toBeNull();
    expect(emptyState.querySelector('.flower-empty-suggestions')).toBeNull();
  });

  it('fills each complete starter task as an editable draft without launching a turn', async () => {
    const { surfaceAdapter } = emptyThreadAdapter();
    const runtime = renderSurfaceWithAdapterProps(surfaceAdapter, {
      presentation: 'full',
    });

    await waitFor(() => Boolean(runtime.querySelector('.flower-empty-state')));

    const emptyState = runtime.querySelector('.flower-empty-state') as HTMLElement;
    const suggestionButtons = emptyState.querySelectorAll<HTMLButtonElement>('.flower-empty-suggestions button');
    expect(emptyState.dataset.flowerEmptySuggestions).toBe('visible');
    expect(suggestionButtons).toHaveLength(4);
    expect(Array.from(suggestionButtons, (button) => button.textContent)).toEqual([
      'Explore this folder', 'Understand this computer', 'Discover available apps', 'Organize this folder',
    ]);

    const composer = runtime.querySelector('textarea') as HTMLTextAreaElement;
    for (const [index, button] of Array.from(suggestionButtons).entries()) {
      button.focus();
      button.click();

      expect(composer.value).toBe(DEFAULT_FLOWER_SURFACE_COPY.emptyState.suggestions[index]?.prompt);
      await waitFor(() => document.activeElement === composer);
      expect(composer.selectionStart).toBe(composer.value.length);
      expect(composer.selectionEnd).toBe(composer.value.length);
      composer.value += '\nKeep the report concise.';
      composer.dispatchEvent(new Event('input', { bubbles: true }));
      expect(composer.value).toContain('Keep the report concise.');
      expect(surfaceAdapter.launchTurn).not.toHaveBeenCalled();
    }
  });

  it('does not reuse New Chat onboarding for a selected canonical thread', async () => {
    const { snapshot, surfaceAdapter } = emptyThreadAdapter();
    const runtime = renderSurfaceWithAdapterProps(surfaceAdapter, {
      presentation: 'full',
      focusThreadRequest: { request_id: 'focus-full-empty', thread_id: snapshot.thread_id },
    });

    await waitFor(() => runtime.querySelector('[data-flower-thread-active="true"]') !== null);
    await waitFor(() => runtime.querySelector('.flower-thread-empty') !== null);

    expect(runtime.querySelector('.flower-empty-state')).toBeNull();
    expect(runtime.querySelector('.flower-thread-loading')).toBeNull();
    expect(runtime.querySelector('.flower-thread-empty')?.textContent).toContain('This conversation has no content yet.');
    expect(runtime.querySelector('.flower-chat-header-title')?.textContent).toContain(snapshot.title);
  });
});

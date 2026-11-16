import '../index.css';
import './flower-feature.css';

import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { BottomBarCompanion, type BottomBarCompanionPhase } from '@floegence/floe-webapp-core/layout';
import { FlowerSurface, createFlowerComposerDraftCoordinator, type FlowerThreadFocusRequest, type FlowerSurfaceProps } from '../../../../flower_ui/src';
import decisionFixtures from '../../../../flower_ui/src/testdata/decisionCurrentViews.json';
import { applyFlowerRuntimeCurrentView } from '../../../../flower_ui/src/runtimeCurrentView';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../flower_ui/src/copy';
import { withModelDirectoryFixture } from '../../../../flower_ui/testing/modelDirectoryFixture';
import type { FlowerThreadSnapshot, FlowerLiveStreamEnvelope, FlowerRuntimeCurrentView } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { adapter, inputRequest, liveBootstrap, thread, waitFor } from './FlowerSurface.navigation.testHarness';
import { createTestI18nHelpers } from './i18n/locales/testDictionaries';

beforeEach(async () => { await page.viewport(1280, 800); });

const companionCopy = {
  label: 'Switch Flower conversation', searchPlaceholder: 'Search conversations...',
  newConversation: 'New conversation', empty: 'No matching conversations', queued: 'Queued',
  threadList: DEFAULT_FLOWER_SURFACE_COPY.threadList,
};

function choiceThread(mode: 'select' | 'select_or_write' = 'select_or_write'): FlowerThreadSnapshot {
  const request = inputRequest();
  return thread({
    thread_id: 'thread-companion-choice', title: 'Travel questionnaire', status: 'waiting_user',
    input_request: { ...request, questions: request.questions.map((question) => ({ ...question, response_mode: mode })) },
  });
}

function mountCompanion(selected: FlowerThreadSnapshot, summary?: FlowerSurfaceProps['companionSummary'], settingsLoader?: import('../../../../flower_ui/src/contracts/flowerSurfaceContracts').FlowerSurfaceAdapter['loadSettings'], geometry = { width: 360, terminal: false }) {
  const idle = thread({ thread_id: 'thread-idle' });
  const threads = [selected, idle];
  const events: FlowerLiveStreamEnvelope[] = [];
  let wake: (() => void) | undefined;
  const views = new Map(threads.map((snapshot) => [snapshot.thread_id, liveBootstrap(snapshot)]));
  const publishCurrent = (current: FlowerRuntimeCurrentView) => {
    const index = threads.findIndex((value) => value.thread_id === current.thread_id);
    threads[index] = applyFlowerRuntimeCurrentView(threads[index], current);
    views.set(current.thread_id, { thread: threads[index], current });
    events.push({ schema_version: 3, kind: 'thread.batch', thread_id: current.thread_id, current });
    wake?.();
  };
  const surfaceAdapter = {
    ...adapter(true),
    loadSettings: settingsLoader ?? (async () => withModelDirectoryFixture(await adapter(true).loadSettings())),
    loadModelDirectory: async () => withModelDirectoryFixture(await adapter(true).loadSettings()).model_directory!,
    listThreads: vi.fn(async () => threads),
    loadThread: vi.fn(async (id: string) => views.get(id)!),
    connectLiveStream: vi.fn(async function* (input) {
      yield { schema_version: 3 as const, kind: 'ready' as const, baseline_complete: true, summaries: threads };
      while (!input.signal.aborted) {
        if (!events.length) await new Promise<void>((resolve) => {
          const resume = () => { input.signal.removeEventListener('abort', resume); resolve(); };
          wake = resume;
          input.signal.addEventListener('abort', resume, { once: true });
        });
        if (input.signal.aborted) return;
        const event = events.shift();
        if (event) yield event;
      }
    }),
  } satisfies import('../../../../flower_ui/src/contracts/flowerSurfaceContracts').FlowerSurfaceAdapter;
  const runtime = document.createElement('div');
  const anchor = document.createElement('div');
  Object.assign(anchor.style, { position: 'fixed', left: '12px', bottom: '12px', width: `${geometry.width}px`, height: geometry.terminal ? '24px' : '32px' });
  const mount = document.createElement('div');
  const outside = document.createElement('button');
  outside.textContent = 'Outside';
  document.body.append(runtime, anchor, mount, outside);
  const [open, setOpen] = createSignal(false);
  const [phase, setPhase] = createSignal<BottomBarCompanionPhase>('collapsed');
  const [focusRequest, setFocusRequest] = createSignal<FlowerThreadFocusRequest | null>({ request_id: 'initial', thread_id: selected.thread_id });
  const [focusComposerRequest, setFocusComposerRequest] = createSignal(0);
  const [presentedSummary, setSummary] = createSignal(summary);
  let openSequence = 0;
  const requestOpen = vi.fn((threadID?: string) => {
    if (threadID) setFocusRequest({ request_id: `entry-${++openSequence}`, thread_id: threadID });
    setOpen(true);
  });
  const dispose = render(() => (
    <BottomBarCompanion retained visible open={open()} anchor={anchor} mount={mount}
      id="companion-entry-test" label="Flower" class={`flower-activity-companion${geometry.terminal ? ' flower-activity-companion-terminal' : ''}`} expandedWidth={544} onPhaseChange={setPhase}
      onDismiss={(reason) => {
        if (reason !== 'escape') outside.focus();
        setOpen(false);
        if (reason === 'escape') setFocusComposerRequest((value) => value + 1);
      }}>
      <FlowerSurface adapter={surfaceAdapter} draftCoordinator={createFlowerComposerDraftCoordinator()} notify={vi.fn()}
        presentation="companion" companionPresenceOwner engaged={open()} transcriptVisible={open()}
        companionOpen={open() || phase() !== 'collapsed'}
        companionRegionID="companion-entry-test" companionCopy={companionCopy}
        companionActionLabel="Open Flower to continue" onCompanionOpenRequest={requestOpen}
        companionSummary={presentedSummary()}
        focusThreadRequest={focusRequest()} onFocusThreadRequestConsumed={() => setFocusRequest(null)}
        focusComposerRequest={focusComposerRequest()}
      />
    </BottomBarCompanion>
  ), runtime);
  onTestFinished(() => { dispose(); runtime.remove(); anchor.remove(); mount.remove(); outside.remove(); });
  return { mount, outside, open, phase, setOpen, requestOpen, setFocusRequest, surfaceAdapter, publishCurrent, setSummary };
}

type Fixture = ReturnType<typeof mountCompanion>;
it('clears recalled history before Escape dismisses the companion', async () => {
  const fixture = mountCompanion(thread());
  await waitFor(() => Boolean(fixture.mount.querySelector('[data-companion-frame-ready="true"]')));
  fixture.setOpen(true);
  await waitFor(() => fixture.phase() === 'expanded' && fixture.mount.querySelector('main')?.dataset.flowerSelectedThreadLoading === 'false'
    && Boolean(fixture.mount.querySelector('.flower-composer textarea')));
  const editor = fixture.mount.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  editor.focus();
  await userEvent.keyboard('{ArrowUp}');
  expect(editor.value).toBe('Plan deploy');
  await userEvent.keyboard('{Escape}');
  expect(editor.value).toBe('');
  expect(fixture.open()).toBe(true);
  await userEvent.keyboard('{Escape}');
  await waitFor(() => !fixture.open());
});

async function collapsedAction(fixture: Fixture): Promise<HTMLButtonElement> {
  await waitFor(() => fixture.mount.querySelector('main')?.dataset.flowerSelectedThreadLoading === 'false'
    && (fixture.mount.querySelector('.flower-companion-collapsed-action')?.getBoundingClientRect().width ?? 0) > 100);
  return fixture.mount.querySelector<HTMLButtonElement>('.flower-companion-collapsed-action')!;
}

async function closeWithEscape(fixture: Fixture) {
  await userEvent.keyboard('{Escape}');
  await waitFor(() => fixture.phase() === 'collapsed');
}

describe('Flower companion entry with the published shell', () => {
  it.each([
    { targetThreadID: 'thread-idle', title: 'Background review' },
    { targetThreadID: 'thread-idle', title: 'Workspace review' },
    { targetThreadID: undefined, title: 'Workspace review' },
  ])('retains selected identity when task identity is $targetThreadID with title $title', async ({ targetThreadID, title }) => {
    const fixture = mountCompanion(thread({ thread_id: 'thread-selected', title: 'Workspace review' }), {
      visualText: `Working on ${title}`, accessibleText: `Working on ${title}`, running: true,
      priorityStatus: 'running', targetThreadID,
      task: { title, statusLabel: 'Working', additionalCount: 1 },
    });
    await waitFor(() => Boolean(fixture.mount.querySelector('[data-companion-frame-ready="true"]'))
      && fixture.mount.querySelector('main')?.dataset.flowerSelectedThreadLoading === 'false');
    const switcher = fixture.mount.querySelector<HTMLButtonElement>('.flower-companion-collapsed-thread-switcher button')!;
    const entry = fixture.mount.querySelector<HTMLButtonElement>('.flower-companion-collapsed-summary')!;
    expect(switcher.textContent).toContain('Workspace review');
    expect(entry.querySelector('.flower-companion-collapsed-summary-text')?.textContent).toBe(title);
    expect(switcher.querySelector('span')!.getBoundingClientRect().width).toBeGreaterThan(40);
    await page.screenshot({ element: fixture.mount.querySelector('[data-floe-bottom-bar-companion]')!,
      path: `__screenshots__/FlowerSurface.companionEntry.browser.test.tsx/entry-distinct-${targetThreadID ?? 'unknown'}-${title.replaceAll(' ', '-')}.png` });
    switcher.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => fixture.phase() === 'expanded' && Boolean(fixture.mount.querySelector('[role="listbox"]')));
    expect(fixture.mount.querySelector('main')?.dataset.flowerSelectedThreadId).toBe('thread-selected');
    expect(fixture.surfaceAdapter.launchTurn).not.toHaveBeenCalled();
  });

  it.each([false, true].flatMap(terminal => [false, true].map(background => ({ terminal, background }))))(
    'shows failure detail beside the selected identity with terminal=$terminal and background=$background', async ({ terminal, background }) => {
      const selected = thread({ thread_id: 'thread-selected', title: 'Run checks' });
      const reason = 'Model connection interrupted';
      const targetThreadID = background ? 'thread-idle' : selected.thread_id;
      const fixture = mountCompanion(selected, {
        visualText: `Flower failed: ${reason}`, accessibleText: `Run checks failed: ${reason}`, running: false,
        priorityStatus: 'failed', progressKind: 'error', targetThreadID,
        task: { title: selected.title, detail: reason, statusLabel: 'Failed', additionalCount: 0 },
      }, undefined, { width: terminal ? 280 : 360, terminal });
      await waitFor(() => Boolean(fixture.mount.querySelector('[data-companion-frame-ready="true"]'))
        && fixture.mount.querySelector('main')?.dataset.flowerSelectedThreadLoading === 'false');
      const shell = fixture.mount.querySelector<HTMLElement>('[data-floe-bottom-bar-companion]')!;
      const switcher = fixture.mount.querySelector<HTMLButtonElement>('.flower-companion-collapsed-thread-switcher button')!;
      const entry = fixture.mount.querySelector<HTMLButtonElement>('.flower-companion-collapsed-summary')!;
      const detail = entry.querySelector<HTMLElement>('.flower-companion-collapsed-summary-text')!;
      expect(switcher.textContent).toContain('Run checks');
      expect(detail.textContent).toBe(reason);
      expect(detail.getBoundingClientRect().width).toBeGreaterThan(85);
      expect(entry.getBoundingClientRect().bottom).toBeLessThanOrEqual(shell.getBoundingClientRect().bottom);
      await page.screenshot({ element: shell,
        path: `__screenshots__/FlowerSurface.companionEntry.browser.test.tsx/entry-failure-detail-${terminal ? 'terminal' : 'activity'}-${background ? 'background' : 'selected'}.png` });
      entry.focus();
      await userEvent.keyboard('{Enter}');
      await waitFor(() => fixture.phase() === 'expanded');
      expect(fixture.requestOpen).toHaveBeenCalledExactlyOnceWith(targetThreadID);
      expect(fixture.surfaceAdapter.launchTurn).not.toHaveBeenCalled();
    },
  );

  it('preserves task identity and focus cues under reduced motion and forced colors', async () => {
    const media = commands as unknown as { emulateMediaPreferences: (input: { reducedMotion: 'reduce' | 'no-preference'; forcedColors: 'active' | 'none' }) => Promise<void> };
    await media.emulateMediaPreferences({ reducedMotion: 'reduce', forcedColors: 'active' });
    onTestFinished(() => media.emulateMediaPreferences({ reducedMotion: 'no-preference', forcedColors: 'none' }));
    const summary = { visualText: 'Working on workspace review', accessibleText: 'Working on workspace review',
      priorityStatus: 'running' as const, running: true, targetThreadID: 'thread-task',
      task: { title: 'Workspace review', statusLabel: 'Working', additionalCount: 0 } };
    const fixture = mountCompanion(thread({ thread_id: 'thread-task', title: 'Workspace review' }), summary);
    await waitFor(() => Boolean(fixture.mount.querySelector('[data-companion-frame-ready="true"]')));
    const entry = fixture.mount.querySelector<HTMLButtonElement>('.flower-companion-collapsed-summary')!;
    const label = entry.querySelector('.flower-companion-collapsed-summary-text')!;
    const rect = label.getBoundingClientRect();
    entry.focus();
    await userEvent.keyboard('{Tab}{Shift>}{Tab}{/Shift}');
    expect(getComputedStyle(entry).outlineStyle).toBe('solid');
    expect(getComputedStyle(entry).animationName).toBe('none');
    expect(getComputedStyle(entry.querySelector('.flower-companion-task-status')!).outlineStyle).toBe('solid');
    fixture.setSummary({ ...summary, visualText: 'Changing live output', progressKind: 'output', progressIdentity: 'next' });
    expect(label.textContent).toBe('Workspace review');
    expect(label.getBoundingClientRect().toJSON()).toEqual(rect.toJSON());
    expect(entry.querySelector('.flower-companion-collapsed-tail-viewport')).toBeNull();
  });

  it.each(['en-US', 'zh-CN', 'zh-TW', 'ja-JP', 'ko-KR', 'de-DE', 'fr-FR', 'es-ES', 'pt-BR', 'ru-RU'] as const)(
    'keeps one task title and an uncut localized state in %s across compact geometries', async locale => {
      const previousTheme = document.documentElement.className;
      onTestFinished(() => { document.documentElement.className = previousTheme; });
      const i18n = createTestI18nHelpers(locale);
      const title = locale.startsWith('zh') ? '当前目录内容说明' : 'Review workspace structure and prepare the implementation';
      const statusLabel = i18n.t('flowerSurface.threadList.working');
      const accessibleText = i18n.t('shell.flowerCompanion.summary.withTitle', { lead: statusLabel, title });
      const summary = { visualText: accessibleText, accessibleText, running: true, priorityStatus: 'running' as const,
        targetThreadID: 'thread-task', task: { title, statusLabel, additionalCount: 2 } };
      const fixture = mountCompanion(thread({ thread_id: 'thread-task', title }), summary);
      await waitFor(() => Boolean(fixture.mount.querySelector('[data-companion-frame-ready="true"]'))
        && fixture.mount.querySelector('main')?.dataset.flowerSelectedThreadLoading === 'false');
      const shell = fixture.mount.querySelector<HTMLElement>('[data-floe-bottom-bar-companion]')!;
      const entry = fixture.mount.querySelector<HTMLButtonElement>('.flower-companion-collapsed-summary')!;
      const switcher = fixture.mount.querySelector<HTMLButtonElement>('.flower-companion-collapsed-thread-switcher button')!;
      const subject = entry.querySelector<HTMLElement>('.flower-companion-collapsed-summary-text')!;
      const status = entry.querySelector<HTMLElement>('.flower-companion-task-status')!;
      expect(subject.textContent).toBe(title);
      expect(switcher.textContent).not.toContain(title);
      expect(entry.getAttribute('aria-label')).toBe(accessibleText);
      expect(entry.title).toBe(accessibleText);
      expect(entry.querySelector('.flower-companion-task-count')?.textContent).toBe('+2');
      for (const width of [1280, 390]) {
        document.documentElement.classList.toggle('dark', width === 390);
        await page.viewport(width, 800);
        await new Promise(resolve => requestAnimationFrame(resolve));
        const bounds = shell.getBoundingClientRect();
        expect(subject.getBoundingClientRect().width).toBeGreaterThan(150);
        expect(status.lastElementChild!.scrollWidth).toBeLessThanOrEqual(status.lastElementChild!.clientWidth);
        for (const element of [entry, switcher, status]) {
          const rect = element.getBoundingClientRect();
          expect(rect.top).toBeGreaterThanOrEqual(bounds.top);
          expect(rect.bottom).toBeLessThanOrEqual(bounds.bottom);
          expect(rect.right).toBeLessThanOrEqual(bounds.right);
        }
        expect(shell.scrollWidth).toBeLessThanOrEqual(shell.clientWidth);
        if (locale === 'en-US' || locale === 'zh-CN') {
          await page.screenshot({ element: shell, path: `__screenshots__/FlowerSurface.companionEntry.browser.test.tsx/entry-${locale}-${width === 390 ? 'dark' : 'light'}.png` });
        }
        fixture.setSummary({ ...summary, targetThreadID: 'thread-idle' });
        expect(switcher.textContent).toContain(title);
        expect(subject.textContent).toBe(title);
        expect(status.lastElementChild!.scrollWidth).toBeLessThanOrEqual(status.lastElementChild!.clientWidth);
        expect(subject.getBoundingClientRect().width).toBeGreaterThan(60);
        expect(shell.scrollWidth).toBeLessThanOrEqual(shell.clientWidth);
        fixture.setSummary(summary);
      }
      switcher.focus();
      await userEvent.keyboard('{Enter}');
      await waitFor(() => fixture.phase() === 'expanded' && Boolean(fixture.mount.querySelector('[role="listbox"]')));
      expect(fixture.mount.querySelector('.flower-companion-thread-trigger')?.textContent).toContain(title);
      expect(fixture.surfaceAdapter.launchTurn).not.toHaveBeenCalled();
    },
  );

  it.each(['running', 'queued', 'failed', 'completed'] as const)(
    'keeps the %s task entry readable in a narrow Terminal footer and opens its exact target by keyboard', async status => {
      await page.viewport(390, 600);
      const previousTheme = document.documentElement.className;
      document.documentElement.classList.add('dark');
      document.documentElement.style.setProperty('--redeven-terminal-background', '#10151b');
      document.documentElement.style.setProperty('--redeven-terminal-foreground', '#d8dee9');
      onTestFinished(() => { document.documentElement.className = previousTheme;
        document.documentElement.style.removeProperty('--redeven-terminal-background');
        document.documentElement.style.removeProperty('--redeven-terminal-foreground'); });
      const label = { running: 'Working', queued: 'Queued', failed: 'Failed', completed: 'Completed' }[status];
      const fixture = mountCompanion(thread({ thread_id: 'thread-selected', title: 'Selected conversation' }), {
        visualText: `${label}: Background task`, accessibleText: `${label}: Background task`, running: status === 'running',
        priorityStatus: status, targetThreadID: 'thread-idle',
        ...(status === 'completed' ? { ephemeralKind: 'completion' as const } : {}),
        task: { title: 'Background task with a long descriptive name', statusLabel: label, additionalCount: 0 },
      }, undefined, { width: 280, terminal: true });
      await waitFor(() => Boolean(fixture.mount.querySelector('[data-companion-frame-ready="true"]')));
      const shell = fixture.mount.querySelector<HTMLElement>('[data-floe-bottom-bar-companion]')!;
      const entry = fixture.mount.querySelector<HTMLButtonElement>('.flower-companion-collapsed-summary')!;
      const badge = entry.querySelector<HTMLElement>('.flower-companion-task-status')!;
      const bounds = shell.getBoundingClientRect();
      expect(bounds.height).toBe(24);
      expect(badge.getBoundingClientRect().top).toBeGreaterThanOrEqual(bounds.top);
      expect(badge.getBoundingClientRect().bottom).toBeLessThanOrEqual(bounds.bottom);
      expect(badge.lastElementChild!.scrollWidth).toBeLessThanOrEqual(badge.lastElementChild!.clientWidth);
      expect(fixture.mount.querySelector('.flower-companion-task-count')).toBeNull();
      await page.screenshot({ element: shell, path: `__screenshots__/FlowerSurface.companionEntry.browser.test.tsx/entry-terminal-${status}.png` });
      entry.focus();
      await userEvent.keyboard('{Enter}');
      await waitFor(() => fixture.phase() === 'expanded'
        && fixture.mount.querySelector('main')?.dataset.flowerSelectedThreadId === 'thread-idle');
      expect(fixture.requestOpen).toHaveBeenCalledExactlyOnceWith('thread-idle');
      await closeWithEscape(fixture);
      expect(document.activeElement).toBe(fixture.mount.querySelector('.flower-companion-collapsed-summary'));
      expect(fixture.surfaceAdapter.launchTurn).not.toHaveBeenCalled();
    },
  );

  it.each(['click', 'input', 'composition'] as const)('reverses closing on explicit editor %s without replacing the draft', async action => {
    const fixture = mountCompanion(thread());
    await waitFor(() => fixture.mount.querySelector('[data-companion-frame-ready="true"]') !== null);
    fixture.setOpen(true);
    await waitFor(() => fixture.phase() === 'expanded'
      && fixture.mount.querySelector<HTMLElement>('[data-flower-selected-thread-loading]')?.dataset.flowerSelectedThreadLoading === 'false');
    const editor = fixture.mount.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
    await userEvent.fill(editor, 'Retained draft');
    fixture.outside.focus();
    fixture.setOpen(false);
    await waitFor(() => fixture.phase() === 'collapsing');
    // Dispatch during closing instead of letting automation wait for stable geometry.
    if (action === 'click') editor.click();
    else if (action === 'input') {
      editor.value = 'Continue the retained draft';
      editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: 'draft' }));
    } else editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    expect(fixture.open()).toBe(true);
    await waitFor(() => fixture.phase() === 'expanded');
    expect(fixture.mount.querySelector('.flower-composer textarea')).toBe(editor);
    expect(editor.value).toBe(action === 'input' ? 'Continue the retained draft' : 'Retained draft');
    if (action === 'composition') editor.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
    expect(fixture.surfaceAdapter.launchTurn).not.toHaveBeenCalled();
  });

  it.each(['light', 'dark'])('dissolves retained detail in %s before the final compact layout and reverses without replacing the editor', async theme => {
    const previousTheme = document.documentElement.className;
    document.documentElement.classList.toggle('dark', theme === 'dark');
    onTestFinished(() => { document.documentElement.className = previousTheme; });
    const fixture = mountCompanion(thread());
    await waitFor(() => fixture.mount.querySelector('[data-companion-frame-ready="true"]') !== null);
    fixture.setOpen(true);
    await waitFor(() => fixture.phase() === 'expanded'
      && fixture.mount.querySelector<HTMLElement>('[data-flower-selected-thread-loading]')?.dataset.flowerSelectedThreadLoading === 'false');
    const content = fixture.mount.querySelector<HTMLElement>('.flower-surface')!;
    const shell = fixture.mount.querySelector<HTMLElement>('[data-floe-bottom-bar-companion]')!;
    const editor = fixture.mount.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
    await userEvent.fill(editor, 'Retained closing draft');
    editor.setSelectionRange(2, 7);
    fixture.outside.focus();
    fixture.setOpen(false);
    await waitFor(() => fixture.phase() === 'collapsing');
    const tail: number[] = [];
    while (fixture.phase() === 'collapsing') {
      if (shell.getBoundingClientRect().height < 80) tail.push(Number(getComputedStyle(content).opacity));
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    expect(tail.length).toBeGreaterThan(0);
    expect(Math.max(...tail)).toBeLessThan(0.05);
    expect(Number(getComputedStyle(content).opacity)).toBeLessThan(0.2);
    await waitFor(() => Number(getComputedStyle(content).opacity) > 0.99);
    expect(fixture.mount.querySelector('.flower-composer textarea')).toBe(editor);
    expect(editor.value).toBe('Retained closing draft');
    expect([editor.selectionStart, editor.selectionEnd]).toEqual([2, 7]);
    expect(document.activeElement).toBe(fixture.outside);

    fixture.setOpen(true);
    await waitFor(() => fixture.phase() === 'expanded');
    fixture.setOpen(false);
    await waitFor(() => fixture.phase() === 'collapsing' && Number(getComputedStyle(content).opacity) < 0.6);
    editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    fixture.setOpen(true);
    await waitFor(() => fixture.phase() === 'expanded' && Number(getComputedStyle(content).opacity) > 0.99);
    expect(fixture.mount.querySelector('.flower-composer textarea')).toBe(editor);
    expect(editor.value).toBe('Retained closing draft');
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));
    expect(fixture.surfaceAdapter.launchTurn).not.toHaveBeenCalled();
    editor.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
  });

  it.each([1280, 390].flatMap(width => ['idle', 'running'].map(status => ({ width, status }))))(
    'places short and multiline text above bottom-aligned tools at $width with $status status', async ({ width, status }) => {
      await page.viewport(width, 800);
      const fixture = mountCompanion(thread({ status: status as 'idle' | 'running' }));
      await waitFor(() => fixture.mount.querySelector('[data-companion-frame-ready="true"]') !== null);
      fixture.setOpen(true);
      await waitFor(() => fixture.phase() === 'expanded'
        && Boolean(fixture.mount.querySelector('[data-flower-companion-compact="true"]')));
      const editor = fixture.mount.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
      const composer = fixture.mount.querySelector<HTMLElement>('.flower-composer')!;
      const footer = fixture.mount.querySelector<HTMLElement>('.flower-composer-footer')!;
      for (const text of ['Short input', 'First line\nSecond line\nThird line']) {
        await userEvent.fill(editor, text);
        await new Promise(resolve => requestAnimationFrame(resolve));
        const style = getComputedStyle(composer);
        const bounds = composer.getBoundingClientRect();
        const tools = footer.getBoundingClientRect();
        expect(tools.top).toBeGreaterThanOrEqual(editor.getBoundingClientRect().bottom);
        expect(bounds.bottom - tools.bottom).toBeCloseTo(parseFloat(style.paddingBottom) + parseFloat(style.borderBottomWidth), 0);
        expect(composer.scrollWidth).toBeLessThanOrEqual(composer.clientWidth + 1);
        if (text === 'Short input') {
          await page.screenshot({ element: fixture.mount.querySelector('[data-floe-bottom-bar-companion]')!, path: `__screenshots__/companion-composer-${width}-${status}.png` });
        }
      }
      expect(fixture.mount.querySelector('.flower-composer textarea')).toBe(editor);
    },
  );

  it('opens the selected choice request from the collapsed entry without submitting it', async () => {
    await page.viewport(1280, 800);
    const fixture = mountCompanion(choiceThread());
    const action = await collapsedAction(fixture);
    expect(action, 'a choice request must leave a visible drawer entry').not.toBeNull();
    expect(action!.getBoundingClientRect().width).toBeGreaterThan(100);
    await userEvent.click(action!);
    await waitFor(() => fixture.phase() === 'expanded');
    expect(fixture.mount.querySelector('.flower-input-request-surface')!.getBoundingClientRect().height).toBeGreaterThan(0);
    expect(fixture.requestOpen).toHaveBeenCalledTimes(1);
    expect(fixture.surfaceAdapter.submitInput).not.toHaveBeenCalled();
    expect(fixture.surfaceAdapter.launchTurn).not.toHaveBeenCalled();
    expect(fixture.surfaceAdapter.stopThread).not.toHaveBeenCalled();
    await closeWithEscape(fixture);
    expect(document.activeElement === await collapsedAction(fixture)).toBe(true);
  });

  it.each(['{Enter}', ' '])('opens a choice request with %s and restores keyboard focus on Escape', async (key) => {
    const fixture = mountCompanion(choiceThread('select'));
    const action = await collapsedAction(fixture);
    action.focus();
    await userEvent.keyboard(key);
    await waitFor(() => fixture.phase() === 'expanded');
    expect(document.activeElement?.getAttribute('role')).toBe('radio');
    await closeWithEscape(fixture);
    expect(document.activeElement === await collapsedAction(fixture)).toBe(true);
    await userEvent.keyboard(key);
    await waitFor(() => fixture.phase() === 'expanded');
    expect(fixture.requestOpen).toHaveBeenCalledTimes(2);
    expect(fixture.surfaceAdapter.submitInput).not.toHaveBeenCalled();
  });

  it('opens from composer padding without requiring an input and keeps title switching independent', async () => {
    const fixture = mountCompanion(choiceThread());
    await collapsedAction(fixture);
    const composer = fixture.mount.querySelector<HTMLElement>('.flower-composer')!;
    await userEvent.click(composer, { position: { x: 2, y: 10 } });
    await waitFor(() => fixture.phase() === 'expanded');
    expect(fixture.requestOpen).toHaveBeenCalledTimes(1);
    await userEvent.click(fixture.outside);
    await waitFor(() => fixture.phase() === 'collapsed');
    expect(document.activeElement).toBe(fixture.outside);
    await userEvent.click(fixture.mount.querySelector('.flower-companion-thread-trigger')!);
    await waitFor(() => fixture.phase() === 'expanded');
    expect(fixture.mount.querySelector('.flower-companion-thread-switcher-popover')).not.toBeNull();
    expect(fixture.requestOpen).toHaveBeenCalledTimes(2);
  });

  it('keeps the selected question ahead of another thread running and exposes the complete public summary', async () => {
    const selected = choiceThread();
    const fixture = mountCompanion(selected, {
      visualText: 'Working on another conversation', accessibleText: 'Other task', running: true,
      priorityStatus: 'running', targetThreadID: 'thread-idle',
    });
    const action = await collapsedAction(fixture);
    expect(action.textContent).toBe(selected.input_request!.public_summary);
    expect(action.title).toBe(selected.input_request!.public_summary);
    expect(action.getAttribute('aria-label')).toBe(selected.input_request!.public_summary);
    expect(fixture.mount.querySelector('.flower-companion-collapsed-summary')).toBeNull();
    const content = fixture.mount.querySelector<HTMLElement>('.flower-composer-content')!;
    expect(content.inert).toBe(true);
    expect(content.getAttribute('aria-hidden')).toBe('true');
    action.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => fixture.phase() === 'expanded');
    expect(fixture.mount.querySelector('main')!.dataset.flowerSelectedThreadId).toBe(selected.thread_id);
    expect(fixture.requestOpen.mock.calls[0]).toEqual([undefined]);
  });

  it('retains a chosen option and the custom editor draft through collapse and reopening', async () => {
    const fixture = mountCompanion(choiceThread());
    await userEvent.click(await collapsedAction(fixture));
    await waitFor(() => fixture.phase() === 'expanded');
    const option = fixture.mount.querySelector<HTMLElement>('.flower-input-request-choice')!;
    await userEvent.click(option);
    await closeWithEscape(fixture);
    await userEvent.keyboard('{Enter}');
    await waitFor(() => fixture.phase() === 'expanded');
    expect(document.activeElement === fixture.mount.querySelector('input[role="radio"]:checked')).toBe(true);
    expect(fixture.mount.querySelector<HTMLInputElement>('input[role="radio"]')!.checked).toBe(true);
    await userEvent.click(fixture.mount.querySelector('.flower-input-request-choice-custom')!);
    await waitFor(() => Boolean(fixture.mount.querySelector('.flower-composer textarea')));
    const editor = fixture.mount.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
    await userEvent.fill(editor, 'An alternative destination');
    editor.setSelectionRange(3, 8);
    await closeWithEscape(fixture);
    expect(await collapsedAction(fixture)).not.toBeNull();
    expect(editor.closest<HTMLElement>('.flower-composer-content')!.inert).toBe(true);
    expect(fixture.mount.querySelector('.flower-composer textarea')).toBe(editor);
    expect(editor.value).toBe('An alternative destination');
    expect(editor.selectionStart).toBe(3);
    await userEvent.keyboard('{Enter}');
    await waitFor(() => fixture.phase() === 'expanded');
    expect(fixture.mount.querySelector('.flower-composer textarea')).toBe(editor);
    expect(fixture.surfaceAdapter.submitInput).not.toHaveBeenCalled();
  });

  it('keeps the entry usable after switching from chat to a question and quickly back again', async () => {
    const fixture = mountCompanion(choiceThread());
    await collapsedAction(fixture);
    fixture.setFocusRequest({ request_id: 'idle', thread_id: 'thread-idle' });
    await waitFor(() => fixture.mount.querySelector('main')?.dataset.flowerSelectedThreadId === 'thread-idle');
    fixture.setFocusRequest({ request_id: 'choice', thread_id: 'thread-companion-choice' });
    fixture.setFocusRequest({ request_id: 'back', thread_id: 'thread-idle' });
    fixture.setFocusRequest({ request_id: 'final', thread_id: 'thread-companion-choice' });
    await waitFor(() => fixture.mount.querySelector('main')?.dataset.flowerSelectedThreadId === 'thread-companion-choice');
    await userEvent.click(fixture.outside);
    await waitFor(() => fixture.phase() === 'collapsed');
    await userEvent.click(await collapsedAction(fixture));
    await waitFor(() => fixture.phase() === 'expanded');
    expect(fixture.mount.querySelector('main')!.dataset.flowerSelectedThreadId).toBe('thread-companion-choice');
    expect(fixture.surfaceAdapter.submitInput).not.toHaveBeenCalled();
  });

  it.each(['secret', 'computer', 'approval'] as const)('retains an accessible generic action for %s requests', async (kind) => {
    const selected = kind === 'approval' ? thread({ status: 'waiting_approval', approval_actions: [{
      action_id: 'approval-entry', origin: 'main_tool', run_id: 'run-entry', tool_id: 'tool-entry', tool_name: 'terminal_exec',
      state: 'requested', status: 'pending', requested_at_ms: 1, can_approve: true, surface_role: 'primary_action',
      summary: { label: 'Review command', command: 'pwd' },
    }] }) : thread({ status: 'waiting_user', input_request: inputRequest({
      ...(kind === 'computer' ? { prompt_id: 'tool-input:historical-computer', computer_assistance: { kind: 'inspection', target_id: 'browser-main', tool_call_id: 'historical-capture' } } : {}),
      tool_name: kind === 'computer' ? 'computer_capture_screenshot' : 'ask_user',
      public_summary: 'This detail should stay inside the drawer',
      questions: [{ id: kind === 'computer' ? 'computer_control' : 'password', header: 'Action', question: 'Private question',
        response_mode: kind === 'computer' ? 'select' : 'write', is_secret: kind === 'secret', choices: [] }],
    }) });
    const fixture = mountCompanion(selected);
    const action = await collapsedAction(fixture);
    expect(action.textContent).toBe('Open Flower to continue');
    action.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => fixture.phase() === 'expanded');
    expect(fixture.mount.querySelector('.flower-composer-content')?.contains(document.activeElement)).toBe(true);
    await closeWithEscape(fixture);
    expect(document.activeElement === await collapsedAction(fixture)).toBe(true);
    expect(fixture.surfaceAdapter.submitInput).not.toHaveBeenCalled();
    expect(fixture.surfaceAdapter.submitApproval).not.toHaveBeenCalled();
    expect(fixture.surfaceAdapter.stopThread).not.toHaveBeenCalled();
  });

  it.each(['button', 'padding'] as const)('opens the visible summary target through %s', async (source) => {
    const fixture = mountCompanion(thread({ thread_id: 'thread-selected' }), {
      visualText: 'Working elsewhere', accessibleText: 'Working elsewhere', running: true,
      priorityStatus: 'running', targetThreadID: 'thread-idle',
    });
    await waitFor(() => Boolean(fixture.mount.querySelector('.flower-companion-collapsed-summary')));
    const target = source === 'button' ? fixture.mount.querySelector('.flower-companion-collapsed-summary')!
      : fixture.mount.querySelector('.flower-composer')!;
    await userEvent.click(target, source === 'padding' ? { position: { x: 2, y: 10 } } : undefined);
    await waitFor(() => fixture.phase() === 'expanded'
      && fixture.mount.querySelector('main')?.dataset.flowerSelectedThreadId === 'thread-idle');
    expect(fixture.requestOpen).toHaveBeenCalledExactlyOnceWith('thread-idle');
    expect(document.activeElement === fixture.mount.querySelector('main')).toBe(true);
    await closeWithEscape(fixture);
    expect(document.activeElement === fixture.mount.querySelector('.flower-companion-collapsed-summary')).toBe(true);
  });

  it('restores the ordinary editor without reopening and preserves drafts ahead of status', async () => {
    const fixture = mountCompanion(thread({ thread_id: 'thread-chat' }));
    await waitFor(() => fixture.mount.querySelector('main')?.dataset.flowerSelectedThreadLoading === 'false');
    await waitFor(() => Boolean(fixture.mount.querySelector('[data-companion-frame-ready="true"]')));
    fixture.setOpen(true);
    await waitFor(() => fixture.phase() === 'expanded');
    const editor = fixture.mount.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
    await waitFor(() => fixture.mount.querySelector('main')?.dataset.flowerSelectedThreadId === 'thread-chat'
      && fixture.mount.querySelector('main')?.dataset.flowerSelectedThreadLoading === 'false');
    await userEvent.fill(editor, 'Keep this draft');
    editor.setSelectionRange(2, 6);
    fixture.setSummary({ visualText: 'Other work', accessibleText: 'Other work', running: true,
      priorityStatus: 'running', targetThreadID: 'thread-idle' });
    await closeWithEscape(fixture);
    await expect.poll(() => document.activeElement === editor).toBe(true);
    expect(editor.getBoundingClientRect().width).toBeGreaterThan(100);
    expect(editor.getBoundingClientRect().height).toBeGreaterThan(10);
    expect(fixture.open()).toBe(false);
    expect(editor.value).toBe('Keep this draft');
    expect([editor.selectionStart, editor.selectionEnd]).toEqual([2, 6]);
    expect(fixture.mount.querySelector('.flower-companion-collapsed-summary')).toBeNull();
    const opens = fixture.requestOpen.mock.calls.length;
    await userEvent.click(editor);
    await waitFor(() => fixture.phase() === 'expanded');
    expect(fixture.requestOpen).toHaveBeenCalledTimes(opens + 1);
    expect(fixture.mount.querySelector('.flower-composer textarea') === editor).toBe(true);
  });

  it('keeps collapsed question controls out of keyboard navigation', async () => {
    const fixture = mountCompanion(choiceThread());
    (await collapsedAction(fixture)).focus();
    await userEvent.keyboard('{Tab}');
    expect(document.activeElement === fixture.outside).toBe(true);
    expect(fixture.open()).toBe(false);
  });

  it('does not reclaim outside focus during opening or closing', async () => {
    const fixture = mountCompanion(choiceThread());
    const action = await collapsedAction(fixture);
    action.focus();
    action.click();
    fixture.outside.focus();
    await waitFor(() => fixture.phase() === 'expanded');
    expect(document.activeElement === fixture.outside).toBe(true);
    fixture.mount.querySelector<HTMLElement>('main')!.focus();
    await userEvent.keyboard('{Escape}');
    fixture.outside.focus();
    await waitFor(() => fixture.phase() === 'collapsed');
    expect(document.activeElement === fixture.outside).toBe(true);
  });

  it('cancels Escape restoration when closing reverses', async () => {
    const fixture = mountCompanion(choiceThread());
    await userEvent.click(await collapsedAction(fixture));
    await waitFor(() => fixture.phase() === 'expanded');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => fixture.phase() === 'collapsing');
    fixture.setOpen(true);
    await waitFor(() => fixture.phase() === 'expanded');
    expect(fixture.open()).toBe(true);
    expect(fixture.mount.querySelector('.flower-companion-collapsed-action')).toBeNull();
    expect(fixture.surfaceAdapter.submitInput).not.toHaveBeenCalled();
  });

  it('does not revive an opening handoff after outside focus returns to the document', async () => {
    const fixture = mountCompanion(choiceThread());
    const action = await collapsedAction(fixture);
    action.focus();
    action.click();
    fixture.outside.focus();
    fixture.outside.blur();
    await waitFor(() => fixture.phase() === 'expanded');
    expect(document.activeElement === document.body).toBe(true);
  });

  it.each(['question', 'approval'] as const)('keeps background %s arrival and replacement from opening or taking focus', async (kind) => {
    const selected = thread({ thread_id: 'thread-background' });
    const fixture = mountCompanion(selected);
    await waitFor(() => fixture.mount.querySelector('main')?.dataset.flowerSelectedThreadLoading === 'false');
    fixture.outside.focus();
    const current = { ...(kind === 'question' ? decisionFixtures.ask_rich : decisionFixtures.approval_date),
      thread_id: selected.thread_id, view_version: 2 } as FlowerRuntimeCurrentView;
    fixture.publishCurrent(current);
    await collapsedAction(fixture);
    expect(fixture.open()).toBe(false);
    expect(document.activeElement === fixture.outside).toBe(true);
    expect(fixture.requestOpen).not.toHaveBeenCalled();
    fixture.publishCurrent({ ...current, view_version: 3,
      interactions: current.interactions!.map((interaction) => ({ ...interaction, id: 'replacement',
        ...(interaction.input ? { input: { ...interaction.input, summary: 'Replacement question' } } : {}),
      })),
    });
    await waitFor(() => kind === 'question'
      ? fixture.mount.querySelector('.flower-companion-collapsed-action')?.textContent === 'Replacement question'
      : Boolean(fixture.mount.querySelector('[data-flower-approval-action-id="replacement"]')));
    expect(document.activeElement === fixture.outside).toBe(true);
    expect(fixture.open()).toBe(false);
  });

  it('keeps a read-only conversation inspectable from the content and padding', async () => {
    const fixture = mountCompanion(thread({ thread_id: 'thread-read-only', read_only_reason: 'View only' }));
    const action = await collapsedAction(fixture);
    expect(action.disabled).toBe(false);
    await userEvent.click(fixture.mount.querySelector('.flower-composer')!, { position: { x: 2, y: 10 } });
    await waitFor(() => fixture.phase() === 'expanded');
    expect(fixture.requestOpen).toHaveBeenCalledTimes(1);
    await closeWithEscape(fixture);
    expect(document.activeElement === await collapsedAction(fixture)).toBe(true);
  });

  it('cancels question focus when selection changes before the next paint', async () => {
    const fixture = mountCompanion(choiceThread());
    const action = await collapsedAction(fixture);
    action.focus();
    action.click();
    fixture.setFocusRequest({ request_id: 'interrupt-entry', thread_id: 'thread-idle' });
    fixture.outside.focus();
    await waitFor(() => fixture.phase() === 'expanded'
      && fixture.mount.querySelector('main')?.dataset.flowerSelectedThreadId === 'thread-idle');
    expect(document.activeElement === fixture.outside).toBe(true);
    expect(fixture.surfaceAdapter.submitInput).not.toHaveBeenCalled();
  });

  it('cancels focus restoration when a new prompt replaces the closing question', async () => {
    const current = decisionFixtures.ask_rich as FlowerRuntimeCurrentView;
    const selected = applyFlowerRuntimeCurrentView(thread({ thread_id: current.thread_id }), current);
    const fixture = mountCompanion(selected);
    await userEvent.click(await collapsedAction(fixture));
    await waitFor(() => fixture.phase() === 'expanded');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => fixture.phase() === 'collapsing');
    fixture.publishCurrent({ ...current, view_version: 4,
      interactions: current.interactions!.map((interaction) => ({ ...interaction, id: 'new-prompt',
        input: { ...interaction.input!, summary: 'A different question' },
      })),
    });
    await waitFor(() => fixture.phase() === 'collapsed');
    const action = await collapsedAction(fixture);
    expect(action.textContent).toBe('A different question');
    expect(document.activeElement === action).toBe(false);
    expect(fixture.open()).toBe(false);
    await userEvent.click(action);
    await waitFor(() => fixture.phase() === 'expanded');
    expect(fixture.surfaceAdapter.submitInput).not.toHaveBeenCalled();
  });

  it.each([1440, 390].flatMap((width) => [false, true].map((dark) => ({ width, dark }))))('fits the $width viewport with dark=$dark', async ({ width, dark }) => {
    await page.viewport(width, 800);
    const previousTheme = document.documentElement.className;
    document.documentElement.classList.toggle('dark', dark);
    onTestFinished(() => { document.documentElement.className = previousTheme; });
    const fixture = mountCompanion(choiceThread());
    await userEvent.click(await collapsedAction(fixture));
    await waitFor(() => fixture.phase() === 'expanded');
    const bounds = fixture.mount.querySelector('[data-floe-bottom-bar-companion]')!.getBoundingClientRect();
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(width);
    const composer = fixture.mount.querySelector<HTMLElement>('.flower-composer')!;
    expect(composer.scrollWidth).toBeLessThanOrEqual(composer.clientWidth + 1);
  });

  it('opens immediately under reduced motion and supports reversing a close', async () => {
    const media = commands as unknown as { emulateMediaPreferences: (preferences: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void> };
    await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
    onTestFinished(() => media.emulateMediaPreferences({ reducedMotion: 'no-preference' }));
    const fixture = mountCompanion(choiceThread());
    await userEvent.click(await collapsedAction(fixture));
    await waitFor(() => fixture.phase() === 'expanded');
    expect(getComputedStyle(fixture.mount.querySelector('.flower-surface')!).opacity).toBe('1');
    expect(getComputedStyle(fixture.mount.querySelector('.flower-surface')!).transitionDuration).toBe('0s');
    fixture.setOpen(false);
    fixture.setOpen(true);
    await waitFor(() => fixture.phase() === 'expanded');
    expect(fixture.mount.querySelector('.flower-input-request-surface')!.getBoundingClientRect().height).toBeGreaterThan(0);
  });

  it('opens a write question through the pending entry and preserves its editor through animated reversal', async () => {
    const selected = thread({ status: 'waiting_user', input_request: inputRequest({
      questions: [{ id: 'reply', header: 'Reply', question: 'Describe the destination', response_mode: 'write', choices: [] }],
    }) });
    const fixture = mountCompanion(selected, { visualText: 'Another running task', accessibleText: 'Other work',
      priorityStatus: 'running', running: true, targetThreadID: 'thread-idle' });
    await waitFor(() => Boolean(fixture.mount.querySelector('.flower-composer textarea')));
    const editor = fixture.mount.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
    const action = await collapsedAction(fixture);
    action.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => fixture.phase() === 'expanded');
    await userEvent.fill(editor, 'A quiet destination');
    editor.setSelectionRange(2, 7);
    editor.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
    fixture.setOpen(false);
    await waitFor(() => fixture.phase() === 'collapsing');
    fixture.setOpen(true);
    await waitFor(() => fixture.phase() === 'expanded');
    expect(fixture.mount.querySelector('.flower-composer textarea')).toBe(editor);
    expect(editor.value).toBe('A quiet destination');
    expect(editor.selectionStart).toBe(2);
    expect(editor.selectionEnd).toBe(7);
    editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true }));
    expect(fixture.surfaceAdapter.submitInput).not.toHaveBeenCalled();
    editor.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
  });
});


it.each(['idle', 'running'] as const)('keeps compact settings recovery and the %s composer inside the published shell', async status => {
  const loadSettings = vi.fn().mockRejectedValueOnce(new Error('Settings unavailable')).mockImplementation(async () => withModelDirectoryFixture(await adapter(true).loadSettings()));
  const fixture = mountCompanion(thread({ status }), undefined, loadSettings);
  await waitFor(() => Boolean(fixture.mount.querySelector('[data-companion-frame-ready="true"]'))
    && fixture.mount.querySelector('main')?.dataset.flowerSelectedThreadLoading === 'false');
  const notice = fixture.mount.querySelector<HTMLElement>('.flower-settings-read-status')!;
  const retry = notice.querySelector<HTMLButtonElement>('button')!;
  const shell = fixture.mount.querySelector<HTMLElement>('[data-floe-bottom-bar-companion]')!;
  await expect.poll(() => retry.getBoundingClientRect().width).toBeGreaterThan(20);
  const frame = shell.getBoundingClientRect(), button = retry.getBoundingClientRect();
  expect(button.left).toBeGreaterThanOrEqual(frame.left);
  expect(button.right).toBeLessThanOrEqual(frame.right);
  expect(button.top).toBeGreaterThanOrEqual(frame.top);
  expect(button.bottom).toBeLessThanOrEqual(frame.bottom);
  if (status === 'running') {
    const stop = fixture.mount.querySelector<HTMLButtonElement>('[data-flower-primary-action="stop"]')!;
    expect(stop.disabled).toBe(false);
    expect(stop.getBoundingClientRect().right).toBeLessThanOrEqual(frame.right);
  }
  await userEvent.click(retry);
  await waitFor(() => !fixture.mount.querySelector('.flower-settings-read-status'));
  expect(fixture.open()).toBe(false);
  expect(loadSettings).toHaveBeenCalledTimes(2);
  expect(fixture.surfaceAdapter.launchTurn).not.toHaveBeenCalled();
});

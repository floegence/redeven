import '../index.css';
import { expectFlowerColumn } from './flowerConversationLayout.test-support';
import './flower-feature.css';
import './flower/flower-header-island.css';
import './activity-flower-shell.css';
import './automation/automation.css';
import './automation/automation-changes.css';
import { I18nProvider } from './i18n';
import { AppCreationWorkspace } from './apps/AppCreationWorkspace';
import { AutomationFlowerPanel } from './automation/AutomationFlowerPanel';
import '../../../../tessiven_ui/src/tessiven.css';
import { createSignal, onCleanup, type Component, type JSX } from 'solid-js';
import { render } from 'solid-js/web';
import { FloeConfigProvider, LayoutProvider } from '@floegence/floe-webapp-core';
import { builtInShellThemePresets } from '@floegence/floe-webapp-core/themes';
import { commands, page } from 'vitest/browser';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FlowerSurface, createFlowerComposerDraftCoordinator, type FlowerLiveStreamEnvelope, type FlowerSurfaceAdapter } from '../../../../flower_ui/src';
import { TessivenFlowerPanel, type CanvasFlowerRequest } from '../../../../tessiven_ui/src/TessivenFlowerPanel';
import { tessivenText } from '../../../../tessiven_ui/src/i18n';
import { canvasFlowerAdapter } from '../styles/tessiven-flower.test-support';

let host: HTMLDivElement;
let dispose: (() => void) | undefined;
beforeEach(async () => {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('redeven-flower-transport');
    request.onsuccess = () => resolve(); request.onerror = () => reject(request.error);
  });
});
afterEach(() => {
  dispose?.(); host?.remove();
  document.documentElement.removeAttribute('style');
  document.documentElement.classList.remove('dark', 'light');
});

function mount(embedded: boolean, wrap?: (Surface: Component<Partial<Parameters<typeof FlowerSurface>[0]>>, drafts: ReturnType<typeof createFlowerComposerDraftCoordinator>) => JSX.Element) {
  host = document.createElement('div');
  host.className = embedded ? 'tessiven' : '';
  host.style.cssText = 'position:absolute;inset:20px;width:calc(100% - 40px);height:700px';
  document.body.append(host);
  const base = canvasFlowerAdapter();
  const pending: Array<{ accept: (value: Awaited<ReturnType<FlowerSurfaceAdapter['launchTurn']>>) => void; reject: (error: unknown) => void }> = [];
  let preparation = Promise.resolve('storage-generation');
  let resumePreparation = () => {};
  const sent = vi.fn((_input: Parameters<FlowerSurfaceAdapter['launchTurn']>[0]) => new Promise<Awaited<ReturnType<FlowerSurfaceAdapter['launchTurn']>>>((resolve, fail) => {
    pending.push({ accept: resolve, reject: fail });
  }));
  const queued: FlowerLiveStreamEnvelope[] = [];
  let wake = () => {};
  const adapter: FlowerSurfaceAdapter = { ...base, launchTurn: sent, resolveStorageGeneration: () => preparation, connectLiveStream: async function* ({ signal }) {
    yield { schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [] };
    while (!signal.aborted) {
      const value = queued.shift();
      if (value) { yield value; continue; }
      await new Promise<void>(resolve => { wake = resolve; signal.addEventListener('abort', () => resolve(), { once: true }); });
    }
  } };
  const drafts = createFlowerComposerDraftCoordinator();
  const Surface = (props: Partial<Parameters<typeof FlowerSurface>[0]>) => {
    onCleanup(() => drafts.dispose());
    return <FlowerSurface adapter={adapter} draftCoordinator={drafts} notify={() => {}} {...props} />;
  };
  const [request, setRequest] = createSignal<CanvasFlowerRequest>({
    selection: { canvas_id: 'commerce', version_id: 1, object_refs: [] }, labels: {}, nonce: 0,
  });
  dispose = render(() => <FloeConfigProvider><LayoutProvider>
    {wrap ? wrap(Surface, drafts) : embedded ? <TessivenFlowerPanel request={request()} visible t={tessivenText('en-US')}
      onRemoveReference={() => {}}
      renderSurface={props => <Surface {...props} presentation="companion" />} /> : <Surface />}
  </LayoutProvider></FloeConfigProvider>, host);
  let version = 0;
  const canonicalQueue: Array<{ id: string; request_key: string; input: { text: string }; created_at: string }> = [];
  return { sent, setRequest, pausePreparation: () => {
    preparation = new Promise(resolve => { resumePreparation = () => resolve('storage-generation'); });
  }, resumePreparation: () => resumePreparation(), accept: (index = 0, queued = false) => {
    const input = sent.mock.calls[index][0];
    const first = sent.mock.calls[0][0];
    if (queued) canonicalQueue.push({ id: `queue:${input.client_request_id}`, request_key: input.client_request_id, input: { text: input.prompt }, created_at: new Date().toISOString() });
    pending[index].accept({ client_request_id: input.client_request_id, thread_id: 'canvas-thread', current: {
      thread_id: 'canvas-thread', view_version: ++version, activity: 'active', turn_id: 'turn', run_id: 'run',
      run_progress: { phase: 'waiting_response' }, queue: [...canonicalQueue], interactions: [],
      items: [{ id: `user:${first.client_request_id}`, turn_id: 'turn', run_id: 'run', ordinal: 1, kind: 'user', text: first.prompt }],
    } });
  }, reject: (index = 0) => pending[index].reject(new Error('Runtime unavailable')), push: (event: FlowerLiveStreamEnvelope) => { queued.push(event); wake(); } };
}

const editor = () => page.getByRole('textbox').last();
for (const embedded of [false, true]) {
  it.each([
    { name: 'Enter', keys: {}, mode: 'steer' },
    { name: 'Command+Enter', keys: { metaKey: true }, mode: 'queue' },
    { name: 'Control+Enter', keys: { ctrlKey: true }, mode: 'queue' },
  ])('sends $name as $mode with the frozen draft', async ({ keys, mode }) => {
    await page.viewport(1200, 800);
    const runtime = mount(embedded);
    await expect.element(editor()).toBeVisible();
    await editor().fill('Start work');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect.poll(() => runtime.sent.mock.calls.length).toBe(1);
    runtime.accept();
    await expect.element(editor()).toHaveValue('');
    await editor().fill('Change the direction');
    document.querySelector('textarea')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...keys }));
    await expect.poll(() => runtime.sent.mock.calls.length).toBe(2);
    expect(runtime.sent.mock.calls[1][0]).toMatchObject({ prompt: 'Change the direction', submission_mode: mode });
    if (mode === 'steer') {
      expect(document.querySelector('[data-flower-pending-message]')?.textContent).toContain('Change the direction');
      expect(document.querySelector('[data-flower-queued-turn-dock-id]')).toBeNull();
      const pendingRow = document.querySelector('[data-flower-pending-message]');
      const key = runtime.sent.mock.calls[1][0].client_request_id;
      runtime.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'canvas-thread', current: {
        thread_id: 'canvas-thread', view_version: 2, activity: 'active', turn_id: 'turn', run_id: 'run',
        run_progress: { phase: 'waiting_response' }, queue: [], interactions: [], items: [
          { id: `user:${runtime.sent.mock.calls[0][0].client_request_id}`, ordinal: 1, kind: 'user', turn_id: 'turn', run_id: 'run', text: 'Start work' },
          { id: `steer:${key}`, ordinal: 2, kind: 'steering', turn_id: 'turn', run_id: 'run', text: 'Change the direction', steering: { status: 'applied' } },
        ],
      } });
      await expect.poll(() => document.querySelectorAll('[data-flower-pending-message]').length).toBe(0);
      expect(document.querySelector(`[data-flower-message-id="steer:${key}"]`)?.textContent).toContain('Change the direction');
      expect(document.querySelector(`[data-flower-message-id="steer:${key}"]`)).toBe(pendingRow);

    }

  });

  it(`preserves edits made before ordinary admission in ${embedded ? 'canvas replies' : 'full Flower'}`, async () => {
    await page.viewport(1200, 800);
    const runtime = mount(embedded);
    await expect.element(editor()).toBeVisible();
    await editor().fill('Original request');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect.poll(() => runtime.sent.mock.calls.length).toBe(1);
    await editor().fill('Newer draft');
    document.querySelector('textarea')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(runtime.sent).toHaveBeenCalledTimes(1);
    runtime.accept();
    await expect.poll(() => document.querySelector('.flower-composer-submit')?.getAttribute('aria-busy')).not.toBe('true');
    await expect.element(editor()).toHaveValue('Newer draft');
    expect(runtime.sent.mock.calls[0][0].prompt).toBe('Original request');
  });

  it(`shows successive guidance immediately while delivery waits in ${embedded ? 'canvas replies' : 'full Flower'}`, async () => {
    await page.viewport(1200, 800);
    const runtime = mount(embedded);
    await expect.element(editor()).toBeVisible();
    await editor().fill('Start work');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect.poll(() => runtime.sent.mock.calls.length).toBe(1);
    runtime.accept();
    await expect.element(editor()).toHaveValue('');
    runtime.pausePreparation();
    for (const text of ['Guidance A', 'Guidance B']) {
      await editor().fill(text);
      document.querySelector('textarea')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      await expect.element(editor()).toHaveValue('');
    }
    const pending = () => [...document.querySelectorAll<HTMLElement>('[data-flower-pending-message]')];
    expect(pending().map(row => row.querySelector('.flower-message-bubble')?.textContent?.trim())).toEqual(['Guidance A', 'Guidance B']);
    expect(runtime.sent).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-flower-queued-turn-dock-id]')).toBeNull();
    runtime.resumePreparation();
    await expect.poll(() => runtime.sent.mock.calls.length).toBe(2);
    const key = runtime.sent.mock.calls[1][0].client_request_id;
    runtime.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'canvas-thread', current: {
      thread_id: 'canvas-thread', view_version: 2, activity: 'active', turn_id: 'turn', run_id: 'run', run_progress: { phase: 'waiting_response' }, queue: [], interactions: [], items: [
        { id: `user:${runtime.sent.mock.calls[0][0].client_request_id}`, ordinal: 1, kind: 'user', turn_id: 'turn', run_id: 'run', text: 'Start work' },
        { id: `steer:${key}`, ordinal: 2, kind: 'steering', turn_id: 'turn', run_id: 'run', text: 'Guidance A', steering: { status: 'pending' } },
      ],
    } });
    await expect.poll(() => runtime.sent.mock.calls.length).toBe(3);
    expect(runtime.sent.mock.calls.slice(1).map(([input]) => [input.prompt, input.submission_mode])).toEqual([['Guidance A', 'steer'], ['Guidance B', 'steer']]);
    expect(pending()).toHaveLength(1);
    const status = document.querySelector('[data-flower-steering-status="pending"]');
    expect(status?.closest('.flower-message-action-row-user')).not.toBeNull();
    expect(status!.checkVisibility({ opacityProperty: true })).toBe(true);
    await page.screenshot({ element: host, path: `__screenshots__/flower-steering-${embedded ? 'canvas' : 'full'}.png` });
  });

  it(`captures successive queued drafts before preparation or HTTP settles in ${embedded ? 'canvas replies' : 'full Flower'}`, async () => {
    await page.viewport(1200, 800);
    const runtime = mount(embedded);
    await expect.element(editor()).toBeVisible();
    await editor().fill('Start work');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect.poll(() => runtime.sent.mock.calls.length).toBe(1);
    runtime.accept();
    await expect.element(editor()).toHaveValue('');
    runtime.pausePreparation();
    await editor().fill('Queued A');
    document.querySelector('textarea')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true, cancelable: true }));
    const rows = () => [...document.querySelectorAll<HTMLElement>('[data-flower-queued-turn-dock-id]')];
    await expect.poll(() => rows().length).toBe(1);
    const firstRow = rows()[0];
    expect(firstRow.textContent).toContain('Waiting to queue');
    expect(firstRow.querySelector('.animate-spin, .motion-safe\\:animate-spin')).toBeNull();
    await expect.element(editor()).toHaveValue('');
    await editor().fill('Queued B');
    document.querySelector('textarea')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: true, bubbles: true, cancelable: true }));
    await expect.poll(() => rows().length).toBe(2);
    expect(rows().map(row => row.querySelector('.flower-queued-turn-label')?.textContent)).toEqual(['Queued A', 'Queued B']);
    expect(runtime.sent).toHaveBeenCalledTimes(1);
    await editor().fill('Keep editing');
    runtime.resumePreparation();
    await expect.poll(() => runtime.sent.mock.calls.length).toBe(2);
    runtime.accept(1, true);
    await expect.poll(() => runtime.sent.mock.calls.length).toBe(3);
    expect(rows()[0]).toBe(firstRow);
    expect(firstRow.getAttribute('data-flower-transport-outbox-id')).toBeNull();
    expect(firstRow.getAttribute('aria-label')).toBe('Queued: Queued A');
    runtime.accept(2, true);
    await expect.poll(() => document.querySelectorAll('[data-flower-transport-outbox-id]').length).toBe(0);
    await expect.element(editor()).toHaveValue('Keep editing');
  });

  it(`shows immediate delivery feedback and continuous canonical progress in ${embedded ? 'canvas replies' : 'full Flower'}`, async () => {
    await page.viewport(1200, 800);
    const runtime = mount(embedded);
    await expect.element(editor()).toBeVisible();
    await editor().fill('Draw a service architecture');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect.poll(() => runtime.sent.mock.calls.length).toBe(1);
    const boundary = '.flower-chat-bottom-dock';
    const indicator = () => document.querySelector<HTMLElement>(`${boundary} .flower-model-status-indicator`);
    await expect.element(editor()).toHaveValue('');
    expect(document.querySelector('[data-flower-pending-message]')?.textContent).toContain('Draw a service architecture');
    expect(document.querySelector('.flower-composer-submit')?.getAttribute('aria-busy')).toBe('true');
    expect(document.querySelector('[data-flower-transport-outbox-id]')).toBeNull();
    expect(indicator()).toBeNull();
    runtime.accept();
    const userID = `user:${runtime.sent.mock.calls[0][0].client_request_id}`;
    await expect.poll(() => indicator()?.dataset.flowerProgressRunId).toBe('run');
    expect(indicator()?.textContent).toContain('Waiting for model response');
    await expectFlowerColumn(document);
    const retained = indicator();
    runtime.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'canvas-thread', current: {
      thread_id: 'canvas-thread', view_version: 2, activity: 'active', turn_id: 'turn', run_id: 'run',
      run_progress: { phase: 'streaming' }, queue: [], interactions: [],
      items: [{ id: userID, turn_id: 'turn', run_id: 'run', ordinal: 1, kind: 'user', text: 'Draw a service architecture' }],
    } });
    await expect.poll(() => indicator()?.dataset.flowerProgressKind).toBe('streaming');
    expect(indicator()).toBe(retained);
    if (embedded) {
      expect(document.querySelector('.tessiven-flower-conversation .flower-model-status-lane')).toBeNull();
      const window = document.querySelector<HTMLElement>('[data-floe-geometry-surface="floating-window"]')!;
      const rect = indicator()!.getBoundingClientRect(), bounds = window.getBoundingClientRect();
      expect(rect.top).toBeGreaterThan(bounds.top);
      expect(rect.bottom).toBeLessThanOrEqual(bounds.bottom);
      for (const name of ['porcelain-light', 'porcelain-dark']) {
        const preset = builtInShellThemePresets.find(item => item.name === name)!;
        document.documentElement.classList.toggle('dark', preset.mode === 'dark');
        for (const [token, value] of Object.entries(preset.semanticTokens ?? {}))
          if (value) document.documentElement.style.setProperty(token, value);
        await page.screenshot({ element: window, path: `__screenshots__/flower-send-feedback-${name}.png` });
      }
      await page.viewport(390, 800);
      await expect.poll(() => window.getBoundingClientRect().right).toBeLessThanOrEqual(390);
      expect(indicator()!.scrollWidth).toBe(indicator()!.clientWidth);
      await page.screenshot({ element: window, path: '__screenshots__/flower-send-feedback-narrow.png' });
      const media = commands as unknown as { emulateMediaPreferences: (preferences: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void> };
      try {
        await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
        expect(indicator()?.getAnimations({ subtree: true }).some(animation => animation.playState === 'running')).toBe(false);
        expect(indicator()?.textContent).toContain('Generating');
      } finally {
        await media.emulateMediaPreferences({ reducedMotion: 'no-preference' });
      }
    }
    runtime.push({ schema_version: 3, kind: 'thread.batch', thread_id: 'canvas-thread', current: {
      thread_id: 'canvas-thread', view_version: 3, activity: 'idle', queue: [], interactions: [],
      items: [{ id: userID, turn_id: 'turn', run_id: 'run', ordinal: 1, kind: 'user', text: 'Draw a service architecture' },
        { id: 'reply', turn_id: 'turn', run_id: 'run', ordinal: 2, kind: 'assistant', text: 'The canvas is ready.' }],
    } });
    await expect.poll(indicator).toBeNull();
    await expect.element(page.getByText('The canvas is ready.')).toBeVisible();
  });
}

it('clears delivery feedback after a rejected send without leaving an endless animation', async () => {
  await page.viewport(1200, 800);
  const runtime = mount(true);
  await expect.element(editor()).toBeVisible();
  await editor().fill('Draw this canvas');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect.poll(() => runtime.sent.mock.calls.length).toBe(1);
  await expect.poll(() => document.querySelector('.flower-composer-submit')?.getAttribute('aria-busy')).toBe('true');
  runtime.reject();
  await expect.poll(() => document.querySelector('.flower-model-status-indicator')).toBeNull();
  await expect.element(editor()).toHaveValue('');
  expect(document.querySelector('[data-flower-pending-message]')?.textContent).toContain('Draw this canvas');
  expect(document.querySelector('.flower-composer-submit')?.getAttribute('aria-busy')).not.toBe('true');
  await expect.element(page.getByRole('button', { name: 'Retry send', exact: true })).toBeEnabled();
});

it('keeps pending delivery scoped to the originating canvas while another canvas remains editable', async () => {
  await page.viewport(1200, 800);
  const runtime = mount(true);
  await expect.element(editor()).toBeVisible();
  await editor().fill('Draw commerce');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect.poll(() => runtime.sent.mock.calls.length).toBe(1);
  await expect.poll(() => document.querySelector('.flower-composer-submit')?.getAttribute('aria-busy')).toBe('true');
  runtime.setRequest({ selection: { canvas_id: 'analytics', version_id: 1, object_refs: [] }, labels: {}, nonce: 1 });
  await expect.poll(() => document.querySelector('.flower-model-status-indicator')).toBeNull();
  await editor().fill('Analytics draft');
  runtime.setRequest({ selection: { canvas_id: 'commerce', version_id: 1, object_refs: [] }, labels: {}, nonce: 2 });
  await expect.poll(() => document.querySelector('.flower-composer-submit')?.getAttribute('aria-busy')).toBe('true');
  await expect.element(editor()).toHaveValue('');
  expect(document.querySelector('[data-flower-pending-message]')?.textContent).toContain('Draw commerce');
  expect(runtime.sent).toHaveBeenCalledTimes(1);
  runtime.reject();
  await expect.poll(() => document.querySelector('.flower-model-status-indicator')).toBeNull();
  runtime.setRequest({ selection: { canvas_id: 'analytics', version_id: 1, object_refs: [] }, labels: {}, nonce: 3 });
  await expect.element(editor()).toHaveValue('Analytics draft');
});

for (const embedded of [false, true]) {

  it.each([1200, 390])(`keeps Send geometry and accessible loading stable in ${embedded ? 'canvas replies' : 'full Flower'} at %s px`, async width => {
    await page.viewport(width, 800);
    const runtime = mount(embedded);
    await expect.element(editor()).toBeVisible();
    await editor().fill('Preserve button size');
    const button = () => document.querySelector<HTMLButtonElement>('.flower-composer-submit')!;
    const size = () => { const rect = button().getBoundingClientRect(); return [rect.width, rect.height]; };
    const originalSize = size();
    expect(originalSize[0]).toBeGreaterThanOrEqual(28);
    expect(originalSize[1]).toBeGreaterThanOrEqual(28);
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect.poll(() => runtime.sent.mock.calls.length).toBe(1);
    expect(size()).toEqual(originalSize);
    expect(button().getAttribute('aria-busy')).toBe('true');
    expect(button().disabled).toBe(true);
    expect(button().getAttribute('aria-label')).toBe('Sending');
    await editor().fill('New editable draft');
    expect(document.activeElement).toBe(document.querySelector('.flower-composer textarea'));
    runtime.accept();
    await expect.poll(() => button().getAttribute('aria-busy')).not.toBe('true');
    expect(size()).toEqual(originalSize);
    expect(button().disabled).toBe(false);
    expect(button().getAttribute('aria-label')).toBe('Send');
    await expect.element(editor()).toHaveValue('New editable draft');
    if (width === 390) await page.screenshot({ element: host, path: `__screenshots__/flower-send-button-${embedded ? 'canvas' : 'full'}-narrow.png` });
  });
}

it('keeps Shift+Enter and IME input unsent and explains shortcuts at desktop and narrow sizes', async () => {
  const runtime = mount(false);
  await expect.element(editor()).toBeVisible();
  const field = document.querySelector('textarea')!;
  expect(field.placeholder).toContain('Enter to send');
  expect(field.placeholder).toContain(/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘+Enter to queue' : 'Ctrl+Enter to queue');
  for (const width of [1200, 390]) {
    await page.viewport(width, 800);
    await page.screenshot({ element: document.querySelector<HTMLElement>('.flower-chat-bottom-dock')!, path: `__screenshots__/flower-send-shortcuts-${width}.png` });
    expect(field.getBoundingClientRect().right).toBeLessThanOrEqual(width);
  }
  await editor().fill('Keep composing');
  for (const modifiers of [{ shiftKey: true }, { isComposing: true }, { keyCode: 229 }]) {
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...modifiers }));
  }
  expect(runtime.sent).not.toHaveBeenCalled();
  expect(field.value).toBe('Keep composing');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect.poll(() => runtime.sent.mock.calls.length).toBe(1);
  expect(runtime.sent.mock.calls[0][0]).toMatchObject({ submission_mode: 'steer' });
});

async function startWorking(runtime: ReturnType<typeof mount>) {
  await expect.element(editor()).toBeVisible();
  await editor().fill('Adjust the layout');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect.poll(() => runtime.sent.mock.calls.length).toBe(1);
  runtime.accept();
  await expect.poll(() => document.querySelector<HTMLElement>('.flower-model-status-indicator')?.dataset.flowerProgressRunId).toBe('run');
  await expectFlowerColumn(document);
  expect(document.querySelectorAll('.flower-model-status-lane')).toHaveLength(1);
}

it('keeps Studio progress with its editor across split resizing and mobile preview', async () => {
  await page.viewport(1280, 800);
  const runtime = mount(false, (Surface, drafts) => <I18nProvider><AppCreationWorkspace draftCoordinator={drafts} draftID="new" visible canManage
    onBack={() => {}} onSaved={() => {}} onInstalled={() => {}} renderFlower={options => {
      // Exercise the actual landing transition without saving a draft to a server.
      const embedded = Object.create(options.embeddedConversation, {
        onDraftPresence: { value: undefined }, onDraftChange: { value: undefined }, onAccepted: { value: undefined },
      });
      return <div class="ai-readiness-boundary h-full min-h-0" data-embedded="true">
        <div class="h-full min-h-0" data-ai-readiness-content>
          <Surface embeddedConversation={embedded} engaged transcriptVisible={options.transcriptVisible} />
        </div>
      </div>;
    }} /></I18nProvider>);
  await expect.element(editor()).toBeVisible();
  const input = host.querySelector('textarea')!;
  expect(host.querySelector('.flower-model-status-lane')!.getBoundingClientRect().height).toBe(0);
  await startWorking(runtime);
  const handle = host.querySelector<HTMLElement>('[data-app-conversation-resizer]')!;
  for (const key of ['Home', 'End']) {
    handle.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    await expectFlowerColumn(host);
  }
  await page.screenshot({ element: host.querySelector('.flower-embedded-layout')!, path: '__screenshots__/flower-studio-layout.png' });
  await page.viewport(390, 800);
  await editor().fill('First line\nSecond line\nThird line');
  await expectFlowerColumn(host);
  await page.getByRole('tab', { name: 'Preview', exact: true }).click();
  await page.getByRole('tab', { name: 'Conversation', exact: true }).click();
  await expectFlowerColumn(host);
  expect(host.querySelector('textarea')).toBe(input);
  expect(input.value).toContain('Third line');
  expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);
});

it('keeps workflow changes above progress as the receipt comes and goes', async () => {
  await page.viewport(1200, 800);
  const [changed, setChanged] = createSignal(false);
  const runtime = mount(false, Surface => <I18nProvider><AutomationFlowerPanel workflowID="design" threadID="" open canvasActive
    initialComposer={false} locale="en-US" t={key => key} storageKey="flow" directory="/work" boundary={host}
    changeSummary={changed() && <div class="automation-edit-receipt"><div><span>Workflow updated</span><small>r3</small></div></div>}
    onChanged={() => {}} onOpenChange={() => {}} prepareTurnRoute={async () => ''}
    renderSurface={props => <Surface presentation="companion" engaged={props.engaged} transcriptVisible={props.transcriptVisible}
      embeddedConversation={props.embeddedConversation} />} /></I18nProvider>);
  await startWorking(runtime);
  const line = document.querySelector('.flower-model-status-indicator')!;
  setChanged(true);
  await expectFlowerColumn(document);
  expect(document.querySelector('.automation-edit-receipt')!.getBoundingClientRect().bottom).toBeLessThanOrEqual(line.getBoundingClientRect().top);
  setChanged(false);
  await expectFlowerColumn(document);
  expect(document.querySelector('.flower-model-status-indicator')).toBe(line);
});

it.each(['companion', 'island'])('aligns the expanded %s with the transcript', async presentation => {
  await page.viewport(1200, 800);
  const runtime = mount(false, Surface => presentation === 'companion'
    ? <div class="flower-activity-companion" data-companion-phase="expanded" style={{ width: '480px', height: '680px' }}><Surface presentation="companion" /></div>
    : <div class="flower-island-chat" style={{ width: '420px', height: '620px' }}><Surface presentation="companion" islandOverlay /></div>);
  await startWorking(runtime);
});

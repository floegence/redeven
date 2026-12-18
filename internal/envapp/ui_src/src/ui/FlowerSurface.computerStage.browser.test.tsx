import '../index.css';
import './flower-feature.css';

import { describe, expect, it, vi } from 'vitest';
import { commands, page } from 'vitest/browser';
import type { JSX } from 'solid-js';
import { createSignal } from 'solid-js';
import { FloeConfigProvider, LayoutProvider } from '@floegence/floe-webapp-core';
import { render } from 'solid-js/web';
import type { FlowerThreadSnapshot, FlowerComputerUserInput, FlowerLiveStreamEnvelope } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { applyFlowerRuntimeCurrentView } from '../../../../flower_ui/src/runtimeCurrentView';
import { FlowerComputerStage } from '../../../../flower_ui/src/FlowerComputerStage';
import type { FlowerIslandActions } from '../../../../flower_ui/src/flowerIslandOverview';
import { activityItem, activityTimeline, adapter, disposeRenderedSurface, renderSurfaceWithAdapterProps, runtimeCurrentView, thread, waitFor } from './FlowerSurface.navigation.testHarness';

const STAGE_STATES = { awaiting_control: 'Waiting for you to take control', historical: 'Historical screenshot', stopped: 'Computer task stopped', disconnected: 'Connection lost', taking_control:'Taking control', user_control:'You are controlling', checking: 'Checking page', paused:'Viewing paused', running: 'Computer running', awaiting_user: 'Waiting for input or approval', completed: 'Computer task completed', failed: 'Computer task failed' };

function computerBootstrap(snapshot: FlowerThreadSnapshot) {
  const base = runtimeCurrentView(snapshot, 1);
  const current = { ...base, run_id: base.run_id ?? snapshot.messages.at(-1)?.run_id, items: base.items?.map(item => {
    if (!item.activity) return item;
    const { label, description, renderer, payload, chips, target_refs, ...facts } = item.activity;
    return { ...item, activity: { ...facts, presentation: { label, description, renderer, payload, chips, target_refs } } };
  }) };
  return { thread: applyFlowerRuntimeCurrentView(snapshot, current), current };
}

const FRAME_REF = `computer://browser-main/${'a'.repeat(64)}`;
const ONE_PIXEL_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

function renderWithFloeLayout(factory: () => JSX.Element, host: HTMLElement): () => void {
  return render(() => <FloeConfigProvider><LayoutProvider>{factory()}</LayoutProvider></FloeConfigProvider>, host);
}

describe('Redi computer stage', () => {
  for (const historical of [false, true]) {
    it(`distinguishes connection management and lets the viewer move across all of Redi (historical=${historical})`, async () => {
      await page.viewport(1440, 1000);
      const threadID = 'surface-viewer';
      const current = thread({ thread_id: threadID, title: 'Review browser results', status: historical ? 'success' : 'running',
        active_run_id: historical ? undefined : 'surface-run', messages: [{
          id: 'surface-message', turn_id: 'surface-turn', run_id: 'surface-run', role: 'assistant', content: '', status: historical ? 'complete' : 'streaming', created_at_ms: 10,
          blocks: [activityTimeline({ thread_id: threadID, run_id: 'surface-run', turn_id: 'surface-turn', status: historical ? 'success' : 'running',
            items: [activityItem({ item_id: 'surface-frame', tool_id: 'surface-frame', tool_name: 'computer_capture_screenshot', renderer: 'structured', status: 'success', label: 'Review browser results',
              target_refs: [{ kind: 'computer_frame', label: 'Chrome', resource_ref: FRAME_REF }], payload: { operation: 'screenshot', status: 'success' },
            })],
          })],
        }],
      });
      const listCandidates = vi.fn(async () => ({ current_target_id: '', candidates: [] }));
      const [presentation, setPresentation] = createSignal<'full' | 'companion'>('full');
      let islandActions: FlowerIslandActions | undefined;
      const runtime = renderSurfaceWithAdapterProps({ ...adapter(true),
        loadComputerFrame: async () => new Blob([Uint8Array.from(atob(ONE_PIXEL_PNG), value => value.charCodeAt(0))], { type: 'image/png' }),
        computerManagement: { openExtension: vi.fn(), loadExtensionStatus: vi.fn(async () => ({ installations: [{ id: "browser-aaaaaaaaaaaaaaaaaaaaaaaa", kind: "google_chrome" as const, name: "Google Chrome", installed: true, prepared: true, connected: false }], profiles: [] })), setupExtension: vi.fn(),
          listCandidates, selectCandidate: vi.fn(),
          loadAccess: vi.fn(async () => ({ origins: [], apps: [], allow_foreground: false })), saveAccess: vi.fn(),

        },
        listThreads: vi.fn(async () => [current]), loadThread: vi.fn(async () => computerBootstrap(current)),
      }, { focusThreadRequest: { request_id: 'focus-surface-viewer', thread_id: threadID }, layout: true,
        get presentation() { return presentation(); }, companionOpen: true, registerIslandActions: actions => { islandActions = actions; } });
      runtime.style.cssText = 'width: 1200px; height: 800px; margin: 32px;';
      await waitFor(() => Boolean(runtime.querySelector('.flower-computer-entry')));
      setPresentation('companion');
      expect(islandActions?.tools().map(action => action.id)).toContain('new-conversation');
      expect(islandActions?.tools().some(action => ['subagents', 'connections', 'computer-stage'].includes(action.id))).toBe(false);
      expect(document.querySelector('[data-computer-launcher="true"], .flower-computer-stage, [aria-label="Restore viewer"]')).toBeNull();
      setPresentation('full');
      const viewerEntry = runtime.querySelector<HTMLButtonElement>('.flower-computer-entry')!;
      const more = page.getByRole('button', { name: 'More actions', exact: true });
      expect(runtime.querySelector('.flower-chat-header-actions [aria-label="Browser and desktop"]')).toBeNull();
      viewerEntry.click();
      await waitFor(() => document.querySelector<HTMLImageElement>('.flower-computer-stage img')?.naturalWidth === 1);
      const exercise = commands as unknown as { exerciseComputerViewerSurface: (scenario: string) => Promise<{ crossesTranscript: boolean }> };
      expect((await exercise.exerciseComputerViewerSurface(historical ? 'historical' : 'live')).crossesTranscript).toBe(true);
      document.querySelector<HTMLButtonElement>('[data-floe-floating-window-control="close"]')!.click();
      await waitFor(() => !document.querySelector('.flower-computer-stage'));
      expect(document.activeElement).toBe(viewerEntry);
      await more.click();
      await page.getByRole('menuitem', { name: 'Browser and desktop', exact: true }).click();
      await waitFor(() => !!document.querySelector('[data-flower-computer-panel="overview"]'));
      expect(listCandidates).not.toHaveBeenCalled();
      expect(more.element().getAttribute('aria-expanded')).toBe('false');
      expect(document.querySelector('[role="dialog"]')).not.toBeNull();
      expect(document.querySelector('.flower-computer-stage')).toBeNull();
    });
  }
  it('commits real IME, native text and clipboard paste once without exposing drafts or losing key order', async () => {
    const host = document.createElement('div'); document.body.append(host);
    const input = vi.fn(() => { document.querySelector('.flower-computer-stage')?.setAttribute('data-input-count', String(input.mock.calls.length)); });
    const dispose = renderWithFloeLayout(() => <FlowerComputerStage
      snapshot={{ item: activityItem({ item_id: 'ime' }), status: 'waiting', targetID: 'browser-main', target: 'Managed browser', action: 'Sign in' }}
      frame={{ thread_id: 'fixture', target_id: 'browser-main', resource_ref: FRAME_REF, sha256: 'a'.repeat(64) }} loadFrame={async () => new Blob([Uint8Array.from(atob(ONE_PIXEL_PNG), (value) => value.charCodeAt(0))], { type: 'image/png' })}
      copy={{ frameRate: 'Frame rate', frameRateHint: 'Higher frame rates use more bandwidth.', receivedFrameRate: 'Receiving {fps} FPS', title: 'Computer', close: 'Close', maximize: 'Maximize', restoreSize: 'Restore', zoomIn: 'Actual size', zoomOut: 'Fit to window', restore: 'Restore viewer', move: 'Move viewer', noFrame: 'Loading', loading: 'Loading the view…', retry: 'Retry', resumeControl: 'Resume control', state: STAGE_STATES }}
      open sessionState="awaiting_user" onRestore={() => undefined} onClose={() => undefined} onInput={input}
    />, host);
    try {
      await waitFor(() => (document.querySelector<HTMLImageElement>('.flower-computer-stage img') as HTMLImageElement | null)?.naturalWidth === 1);
      // Unicode is intentional: use native Chromium composition, not synthetic
      // CompositionEvents that incorrectly succeed on non-editable images.
      const text = '\u79c1\u5bc6\u8f93\u5165';
      const compose = commands as unknown as { composeComputerStageText: (text: string) => Promise<{ beforeCommit: string | null }> };
      expect((await compose.composeComputerStageText(text)).beforeCommit).toBeNull();
      expect(input.mock.calls).toEqual([
        [{ action: 'type', text }], [{ action: 'type', text: 'a' }], [{ action: 'type', text: 'b' }],
        [{ action: 'key', key: 'Tab' }], [{ action: 'type', text: 'paste' }],
      ]);
      expect(document.querySelector<HTMLTextAreaElement>('.flower-computer-stage textarea')?.value).toBe('');
      const stageText = document.querySelector<HTMLElement>('.flower-computer-stage')!.innerText;
      expect(stageText).toContain('Computer');
      expect(stageText).not.toContain(text);
    } finally { dispose(); host.remove(); }
  });
  it('keeps decoded pixels during status updates and replacement frame loading', async () => {
    const host = document.createElement('div'); document.body.append(host);
    const png = () => new Blob([Uint8Array.from(atob(ONE_PIXEL_PNG), (value) => value.charCodeAt(0))], { type: 'image/png' });
    let finishFrame: (blob: Blob) => void = () => undefined;
    const loadFrame = vi.fn(() => new Promise<Blob>((resolve) => { finishFrame = resolve; }));
    const [status, setStatus] = createSignal<'running' | 'success'>('running');
    const [frame, setFrame] = createSignal(FRAME_REF);
    const [owner, setOwner] = createSignal('thread');
    const dispose = renderWithFloeLayout(() => <FlowerComputerStage
      snapshot={{ item: activityItem({ item_id: 'frame', status: status() }), status: status(), targetID: 'browser-main', target: 'Managed browser', action: 'Screenshot' }}
      threadID={owner()} frame={{ thread_id: owner(), target_id: 'browser-main', resource_ref: frame(), sha256: frame().split('/').at(-1)! }} loadFrame={loadFrame}
      copy={{ frameRate: 'Frame rate', frameRateHint: 'Higher frame rates use more bandwidth.', receivedFrameRate: 'Receiving {fps} FPS', title: 'Computer', close: 'Close', maximize: 'Maximize', restoreSize: 'Restore', zoomIn: 'Actual size', zoomOut: 'Fit to window', restore: 'Restore viewer', move: 'Move viewer', noFrame: 'Loading', loading: 'Loading the view…', retry: 'Retry', resumeControl: 'Resume control', state: STAGE_STATES }}
      open sessionState={status() === 'success' ? 'completed' : 'running'} onRestore={() => undefined} onClose={() => undefined}
    />, host);
    try {
      await waitFor(() => loadFrame.mock.calls.length === 1);
      finishFrame(png());
      await waitFor(() => (document.querySelector<HTMLImageElement>('.flower-computer-stage img') as HTMLImageElement | null)?.naturalWidth === 1);
      const originalURL = document.querySelector<HTMLImageElement>('.flower-computer-stage img')!.src;
      setStatus('success');
      await new Promise((resolve) => requestAnimationFrame(resolve));
      expect(loadFrame).toHaveBeenCalledTimes(1);
      expect(document.querySelector<HTMLImageElement>('.flower-computer-stage img')!.src).toBe(originalURL);
      setFrame(`computer://browser-main/${'b'.repeat(64)}`);
      await waitFor(() => loadFrame.mock.calls.length === 2);
      expect(document.querySelector<HTMLImageElement>('.flower-computer-stage img')!.src).toBe(originalURL);
      finishFrame(png());
      await waitFor(() => document.querySelector<HTMLImageElement>('.flower-computer-stage img')?.src !== originalURL);
      expect((document.querySelector<HTMLImageElement>('.flower-computer-stage img') as HTMLImageElement).naturalWidth).toBe(1);
      expect(document.querySelector<HTMLElement>('.flower-computer-stage')!.innerText).toContain('Computer');
      setOwner('another-thread');
      await waitFor(() => loadFrame.mock.calls.length === 3);
      expect(document.querySelector<HTMLImageElement>('.flower-computer-stage img')).toBeNull();
    } finally { dispose(); host.remove(); }
  });

  it('resolves opaque computer frames into an image in the floating stage', async () => {
    const threadID = 'computer-stage-thread';
    const current = thread({
      thread_id: threadID,
      title: 'Open test page',
      status: 'running',
      active_run_id: 'computer-run',
      messages: [{
        id: 'computer-message', turn_id: 'computer-turn', run_id: 'computer-run', role: 'assistant', content: '', status: 'streaming', created_at_ms: 10,
        blocks: [activityTimeline({
          thread_id: threadID, run_id: 'computer-run', turn_id: 'computer-turn', status: 'running',
          items: [activityItem({
            item_id: 'computer-screenshot', tool_id: 'computer-screenshot', tool_name: 'computer_observe',
            renderer: 'structured', status: 'running', label: 'Reading test page',
            target_refs: [{ kind: 'computer_frame', label: 'Redeven Managed Browser', resource_ref: FRAME_REF }],
            payload: { operation: 'screenshot', status: 'success' },
          })],
        })],
      }],
    });
    const loadComputerFrame = vi.fn(async () => new Blob([
      Uint8Array.from(atob(ONE_PIXEL_PNG), (value) => value.charCodeAt(0)),
    ], { type: 'image/png' })).mockRejectedValueOnce(new Error('FRAME_UNAVAILABLE'));
    let deliver: (envelope: FlowerLiveStreamEnvelope) => void = () => undefined;
    const setComputerViewer = vi.fn(async (_request: { revision: number }) => undefined);
    const runtime = renderSurfaceWithAdapterProps({
      ...adapter(true),
      loadComputerFrame,
      setComputerViewer,
      connectLiveStream: async function* ({ signal }) {
        yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'observer-1', summaries: [current] };
        while (!signal.aborted) {
          const envelope = await new Promise<FlowerLiveStreamEnvelope | undefined>((resolve) => {
            const abort = () => resolve(undefined);
            deliver = (value) => { signal.removeEventListener('abort', abort); resolve(value); };
            signal.addEventListener('abort', abort, { once: true });
          });
          if (envelope) yield envelope;
        }
      },
      listThreads: vi.fn(async () => [current]),
      loadThread: vi.fn(async () => computerBootstrap(current)),
    }, { focusThreadRequest: { request_id: 'focus-computer-stage', thread_id: threadID }, layout: true });

    await waitFor(() => Boolean(document.querySelector('.flower-computer-entry')));
    expect(document.querySelector('.flower-computer-stage')).toBeNull();
    document.querySelector<HTMLButtonElement>('.flower-computer-entry')!.click();
    await waitFor(() => document.querySelector('.flower-computer-stage') !== null);
    await waitFor(() => loadComputerFrame.mock.calls.length === 1);
    await waitFor(() => document.querySelector('.flower-computer-stage-no-frame button') !== null);
    (document.querySelector('.flower-computer-stage-no-frame button') as HTMLButtonElement).click();
    await waitFor(() => (document.querySelector('.flower-computer-stage-frame') as HTMLImageElement | null)?.naturalWidth === 1);
    expect(document.querySelector('.flower-computer-stage')?.closest('[role="dialog"]')).not.toBeNull();
    expect(document.querySelector('[data-floe-floating-window-titlebar]')).not.toBeNull();
    const rate = document.querySelector<HTMLSelectElement>('.flower-computer-frame-rate select')!;
    expect(rate.value).toBe('3');
    const rateControl = document.querySelector<HTMLButtonElement>('.flower-computer-frame-rate [role="combobox"]')!;
    rateControl.click();
    await waitFor(() => document.querySelectorAll('[role="listbox"] [role="option"]').length === 5);
    expect([...document.querySelectorAll('[role="listbox"] [role="option"]')].map(option => option.textContent?.trim())).toEqual(['3 FPS', '5 FPS', '10 FPS', '15 FPS', '30 FPS']);
    rateControl.click();
    expect([...document.querySelectorAll('[data-floe-floating-window-footer] .flower-computer-zoom')].map(button => button.textContent)).toEqual(['Fit to window', 'Actual size']);
    expect(document.querySelector('.flower-computer-stage-frame')).not.toBeNull();
    expect(loadComputerFrame).toHaveBeenCalledWith(expect.objectContaining({
      thread_id: threadID, target_id: 'browser-main', resource_ref: FRAME_REF, sha256: 'a'.repeat(64),
    }));
    expect(loadComputerFrame).toHaveBeenCalledTimes(2);
    await waitFor(() => setComputerViewer.mock.calls.length > 0);
    expect(setComputerViewer).toHaveBeenCalledWith(expect.objectContaining({ observer_id: 'observer-1', thread_id: threadID, target_id: 'browser-main' }));
    const frame = { viewport_key: 'v'.repeat(36), viewer_revision: setComputerViewer.mock.calls.at(-1)![0].revision, session_id: 'observer-1', target_id: 'browser-main', resource_ref: `computer://browser-main/${'b'.repeat(64)}`, sha256: 'b'.repeat(64), mime_type: 'image/png', sequence: 2 };
    deliver({ schema_version: 3, kind: 'computer.frame', thread_id: 'another-thread', computer_frame: frame });
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(loadComputerFrame).toHaveBeenCalledTimes(2);
    deliver({ schema_version: 3, kind: 'computer.frame', thread_id: threadID, computer_frame: frame });
    await waitFor(() => loadComputerFrame.mock.calls.length === 3);
    await waitFor(() => (document.querySelector('.flower-computer-stage-frame') as HTMLImageElement | null)?.naturalWidth === 1);
    expect(loadComputerFrame).toHaveBeenLastCalledWith(expect.objectContaining({ resource_ref: frame.resource_ref }));
    expect(document.querySelector('.flower-computer-stage')?.textContent).toContain('Computer');
    const pointer = { kind: 'release' as const, x: 0.4, y: 0.3, viewport_key: frame.viewport_key };
    const point = async (sequence: number, viewport_key = pointer.viewport_key, session_id = frame.session_id) => {
      const previousDelivery = deliver;
      deliver({ schema_version: 3, kind: 'computer.frame', thread_id: threadID, computer_frame: {
        ...frame, session_id, sequence, pointer: { ...pointer, viewport_key }, mime_type: '', resource_ref: undefined, sha256: undefined,
      } });
      await waitFor(() => previousDelivery !== deliver);
    };
    await point(4, 'z'.repeat(36)); await point(5, undefined, 'another viewer');
    expect(document.querySelector('.flower-agent-pointer')).toBeNull();
    await point(3);
    await waitFor(() => Boolean(document.querySelector('.flower-agent-pointer[data-kind="release"]')));
    expect(loadComputerFrame).toHaveBeenCalledTimes(3);
    const glyph = document.querySelector('.flower-agent-pointer');
    await point(2);
    expect(document.querySelector('.flower-agent-pointer')).toBe(glyph);
    // An unchanged sampled image must still be read, releasing the next sample.
    deliver({ schema_version: 3, kind: 'computer.frame', thread_id: threadID, computer_frame: { ...frame, sequence: 4 } });
    await waitFor(() => loadComputerFrame.mock.calls.length === 4);
    const lastPixels = document.querySelector<HTMLImageElement>('.flower-computer-stage img')!.src;
    deliver({ schema_version: 3, kind: 'computer.frame', thread_id: threadID, computer_frame: { ...frame, sequence: 5, error_code: 'computer_view_unavailable' } });
    await waitFor(() => document.querySelector('.flower-computer-stage .flower-computer-state')?.getAttribute('data-session-state') === 'paused');
    expect(document.querySelector('.flower-agent-pointer')).toBeNull();
    expect(document.querySelector<HTMLImageElement>('.flower-computer-stage img')?.src).toBe(lastPixels);
    expect(loadComputerFrame).toHaveBeenCalledTimes(4);
    expect(document.querySelector('.flower-computer-stage')?.textContent).not.toContain('Resume control');
    expect(document.querySelector('.flower-computer-stage [aria-label="Resume control"]')).toBeNull();
    const viewerCommandsBeforeRetry = setComputerViewer.mock.calls.length;
    document.querySelector<HTMLButtonElement>('.flower-computer-header-actions button[aria-label="Retry"]')!.click();
    await waitFor(() => loadComputerFrame.mock.calls.length === 5);
    expect(setComputerViewer.mock.calls.length).toBeGreaterThan(viewerCommandsBeforeRetry);
    // Completion retires the ephemeral sampler. A reopened viewer must load
    // the durable keyframe, never the expired last live sample.
    const completedBase = runtimeCurrentView({ ...current, status: 'success', run_progress: undefined }, 2);
    const completed = { ...completedBase, items: completedBase.items?.map((item) => {
      if (!item.activity) return item;
      const { label, description, renderer, payload, chips, target_refs, ...facts } = item.activity;
      return { ...item, activity: { ...facts, status: 'success', presentation: { label, description, renderer, payload, chips, target_refs } } };
    }) };
    deliver({ schema_version: 3, kind: 'thread.batch', thread_id: threadID, current: completed });
    await waitFor(() => document.querySelector('.flower-computer-stage') === null);
    expect(document.querySelector('.flower-computer-stage-ball')).toBeNull();
    await waitFor(() => !('thread_id' in setComputerViewer.mock.calls.at(-1)![0]));
    runtime.querySelector<HTMLButtonElement>('.flower-computer-entry')!.click();
    await waitFor(() => document.querySelector<HTMLImageElement>('.flower-computer-stage img')?.naturalWidth === 1);
    expect(loadComputerFrame).toHaveBeenLastCalledWith(expect.objectContaining({ resource_ref: FRAME_REF }));
    expect(document.querySelector('.flower-computer-frame-rate')).toBeNull();
    (document.querySelector('.flower-computer-stage [data-floe-floating-window-control="close"]') as HTMLButtonElement).click();
    await waitFor(() => document.querySelector('.flower-computer-stage') === null);
    expect(document.querySelector('.flower-computer-stage-ball')).toBeNull();
    runtime.querySelector<HTMLButtonElement>('.flower-computer-entry')!.click();
    await waitFor(() => document.querySelector<HTMLImageElement>('.flower-computer-stage img')?.naturalWidth === 1);
    (document.querySelector('.flower-computer-stage [data-floe-floating-window-control="close"]') as HTMLButtonElement).click();
    await waitFor(() => document.querySelector('.flower-computer-stage') === null);
    (runtime.querySelector('.flower-activity-inline-button[aria-expanded="false"]') as HTMLButtonElement).click();
    await waitFor(() => runtime.querySelector('.chat-media-image-button') !== null);
    (runtime.querySelector('.chat-media-image-button') as HTMLButtonElement).click();
    await waitFor(() => document.querySelector('[aria-label="Close preview"]') !== null);
    (document.querySelector('[aria-label="Close preview"]') as HTMLButtonElement).click();
    runtime.querySelector<HTMLButtonElement>('.flower-computer-entry')!.click();
    await waitFor(() => (document.querySelector('.flower-computer-stage-frame') as HTMLImageElement | null)?.naturalWidth === 1);
    expect(loadComputerFrame).toHaveBeenLastCalledWith(expect.objectContaining({ resource_ref: FRAME_REF }));

    // A new run still displays the historical keyframe, but it cannot start
    // capturing a shared target until this run has actually observed it.
    const viewerCommandsBeforeNextRun = setComputerViewer.mock.calls.length;
    const nextRun = { ...completed, view_version: 3, activity: 'active' as const, last_outcome: undefined,
      run_id: 'next-run', turn_id: 'next-turn', run_progress: { phase: 'preparing' as const } };
    deliver({ schema_version: 3, kind: 'thread.batch', thread_id: threadID, current: nextRun });
    await waitFor(() => runtime.querySelector('.flower-surface')?.getAttribute('data-flower-selected-thread-status') === 'running');
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(setComputerViewer).toHaveBeenCalledTimes(viewerCommandsBeforeNextRun);
    (document.querySelector('.flower-computer-stage [data-floe-floating-window-control="close"]') as HTMLButtonElement).click();
    await waitFor(() => document.querySelector('.flower-computer-stage') === null);
    expect(document.querySelector('.flower-computer-stage-ball')).toBeNull();
    runtime.querySelector<HTMLButtonElement>('.flower-computer-entry')!.click();
    await waitFor(() => document.querySelector('.flower-computer-stage') !== null);
    expect(setComputerViewer).toHaveBeenCalledTimes(viewerCommandsBeforeNextRun);

    const nextFrame = `computer://browser-main/${'c'.repeat(64)}`;
    const observed = completed.items!.find((item) => item.activity)!;
    deliver({ schema_version: 3, kind: 'thread.batch', thread_id: threadID, current: { ...nextRun, view_version: 4,
      items: [...nextRun.items!, { ...observed, id: 'next-observation', ordinal: 100, run_id: 'next-run', turn_id: 'next-turn',
        activity: { ...observed.activity, item_id: 'next-observation', tool_id: 'next-observation', status: 'success', presentation: {
          label: 'Screenshot', renderer: 'structured', payload: { operation: 'screenshot', status: 'success' },
          target_refs: [{ kind: 'computer_frame', label: 'Managed browser', resource_ref: nextFrame }],
        } },
      }],
    } });
    await waitFor(() => setComputerViewer.mock.calls.length === viewerCommandsBeforeNextRun + 1);
    expect(setComputerViewer).toHaveBeenLastCalledWith(expect.objectContaining({ thread_id: threadID, target_id: 'browser-main', resource_ref: nextFrame }));
    // A failed sampler belongs to this run. A later, explicitly started run
    // can watch its own confirmed observation without retrying the old sampler.
    deliver({ schema_version: 3, kind: 'computer.frame', thread_id: threadID, computer_frame: {
      ...frame, viewer_revision: setComputerViewer.mock.calls.at(-1)![0].revision, sequence: 1, error_code: 'computer_view_unavailable',
    } });
    await waitFor(() => document.querySelector('.flower-computer-stage .flower-computer-state')?.getAttribute('data-session-state') === 'paused');
    const viewerCommandsAfterFailure = setComputerViewer.mock.calls.length;
    const laterRun = { ...nextRun, view_version: 5, run_id: 'later-run', turn_id: 'later-turn' };
    deliver({ schema_version: 3, kind: 'thread.batch', thread_id: threadID, current: laterRun });
    await new Promise(resolve => requestAnimationFrame(resolve));
    expect(setComputerViewer).toHaveBeenCalledTimes(viewerCommandsAfterFailure);
    deliver({ schema_version: 3, kind: 'thread.batch', thread_id: threadID, current: { ...laterRun, view_version: 6,
      items: [...laterRun.items!, { ...observed, id: 'later-observation', ordinal: 100, run_id: 'later-run', turn_id: 'later-turn',
        activity: { ...observed.activity, item_id: 'later-observation', tool_id: 'later-observation', status: 'success', presentation: {
          label: 'Screenshot', renderer: 'structured', payload: { operation: 'screenshot', status: 'success' },
          target_refs: [{ kind: 'computer_frame', label: 'Managed browser', resource_ref: nextFrame }],
        } },
      }],
    } });
    await waitFor(() => setComputerViewer.mock.calls.length === viewerCommandsAfterFailure + 1);
    expect(setComputerViewer).toHaveBeenLastCalledWith(expect.objectContaining({ thread_id: threadID, target_id: 'browser-main', resource_ref: nextFrame }));
    (document.querySelector('.flower-computer-stage [data-floe-floating-window-control="close"]') as HTMLButtonElement).click();
    await waitFor(() => setComputerViewer.mock.calls.length === viewerCommandsAfterFailure + 2);
    deliver({ schema_version: 3, kind: 'thread.batch', thread_id: threadID, current: { ...laterRun, view_version: 7,
      items: [...laterRun.items!, { ...observed, id: 'hidden-observation', ordinal: 101, run_id: 'later-run', turn_id: 'later-turn',
        activity: { ...observed.activity, item_id: 'hidden-observation', tool_id: 'hidden-observation', status: 'success', presentation: {
          label: 'Screenshot', renderer: 'structured', payload: { operation: 'screenshot', status: 'success' },
          target_refs: [{ kind: 'computer_frame', label: 'Managed browser', resource_ref: nextFrame }],
        } },
      }],
    } });
    await waitFor(() => runtime.querySelector('[data-flower-activity-item-id="hidden-observation"]') !== null);
    await waitFor(() => document.querySelector('.flower-computer-stage') === null);
    expect(setComputerViewer).toHaveBeenCalledTimes(viewerCommandsAfterFailure + 2);
  });

  it('keeps a provider failure attached to the Computer session after its active run clears', async () => {
    const threadID = 'computer-provider-failed';
    const failedThread = thread({
      thread_id: threadID,
      title: 'Open test page',
      status: 'failed',
      active_run_id: undefined,
      run_progress: undefined,
      messages: [{
        id: 'failed-computer-message', turn_id: 'failed-turn', run_id: 'failed-run', role: 'assistant', content: '', status: 'error', created_at_ms: 10,
        blocks: [activityTimeline({
          thread_id: threadID, run_id: 'failed-run', turn_id: 'failed-turn', status: 'error',
          items: [activityItem({
            item_id: 'failed-frame', tool_id: 'failed-frame', tool_name: 'computer_capture_screenshot',
            renderer: 'structured', status: 'success', label: 'Observed test page',
            target_refs: [{ kind: 'computer_frame', label: 'Redeven Managed Browser', resource_ref: FRAME_REF }],
            payload: { operation: 'screenshot', status: 'success' },
          })],
        })],
      }],
    });
    renderSurfaceWithAdapterProps({
      ...adapter(true),
      loadComputerFrame: vi.fn(async () => new Blob([
        Uint8Array.from(atob(ONE_PIXEL_PNG), (value) => value.charCodeAt(0)),
      ], { type: 'image/png' })),
      listThreads: vi.fn(async () => [failedThread]),
      loadThread: vi.fn(async () => computerBootstrap(failedThread)),
    }, { focusThreadRequest: { request_id: 'focus-provider-failed', thread_id: threadID }, layout: true });
    await waitFor(() => document.querySelector('.flower-computer-entry') !== null);
    expect(document.querySelector('.flower-computer-stage')).toBeNull();
    document.querySelector<HTMLButtonElement>('.flower-computer-entry')!.click();
    await waitFor(() => document.querySelector<HTMLImageElement>('.flower-computer-stage img')?.naturalWidth === 1);
    expect(document.querySelector('.flower-computer-stage .flower-computer-state')?.getAttribute('data-session-state')).toBe('failed');
    document.querySelector<HTMLButtonElement>('[data-floe-floating-window-control="close"]')!.click();
    await waitFor(() => document.querySelector('.flower-computer-stage') === null);
    expect(document.querySelector('.flower-computer-stage-ball')).toBeNull();
  });
});

it('opens user-only pixels for canonical takeover without submitting typing as conversation input', async () => {
  const threadID = 'takeover-ui';
  const paused = thread({ thread_id: threadID, title: 'Sign in', status: 'waiting_user', active_run_id: 'run-control', messages: [{
    id: 'paused-message', turn_id: 'turn-control', run_id: 'run-control', role: 'assistant', content: '', status: 'complete', created_at_ms: 10,
    blocks: [activityTimeline({ thread_id: threadID, run_id: 'run-control', turn_id: 'turn-control', status: 'success', items: [activityItem({
      item_id: 'control-item', tool_id: 'control-call', tool_name: 'browser_navigate', renderer: 'structured', status: 'success',
      target_refs: [{ kind: 'computer_control', label: 'Managed Browser', resource_ref: 'browser-main' }], payload: { operation: 'navigate', status: 'success' },
    })] })],
  }] });
  const base = runtimeCurrentView(paused, 1);
  const canonical = { ...base, items: base.items?.map((item) => {
    if (!item.activity) return item;
    const { label, description, renderer, payload, chips, target_refs, ...facts } = item.activity;
    return { ...item, activity: { ...facts, presentation: { label, description, renderer, payload, chips, target_refs } } };
  }), interactions: [{
    computer_assistance: { kind: 'login', target_id: 'browser-main', tool_call_id: 'control-call', continuation: { question_id: 'computer_control', value: 'Return control to Redi' } }, id: 'tool-input:result-control', turn_id: 'turn-control', run_id: 'run-control', kind: 'input' as const, tool_call_id: 'control-call',
    input: { summary: 'External sign-in', questions: [{ id: 'computer_control', prompt: 'Return control', kind: 'select', options: ['Return control to Redi'] }] },
  }] };
  const png = () => new Blob([Uint8Array.from(atob(ONE_PIXEL_PNG), (value) => value.charCodeAt(0))], { type: 'image/png' });
  const inputComputerControl = vi.fn(async (_input: FlowerComputerUserInput) => undefined);
  const submitInput = vi.fn(async () => ({ thread_id: threadID, consumed_prompt_id: 'tool-input:result-control', current: { ...canonical, view_version: 3, activity: 'idle' as const, interactions: [], last_outcome: 'completed' as const } }));
  const saveRate = vi.fn();
  let observeRate: ((fps: number) => void) | undefined;
  const stopRateObservation = vi.fn();
  let deliver: (envelope: FlowerLiveStreamEnvelope) => void = () => undefined;
  let autoFrame = true;
  let sequence = 0;
  const setComputerViewer = vi.fn(async (request: { observer_id: string; revision: number; thread_id?: string; target_id?: string; interaction_id?: string; fps?: number }) => {
    if (request.interaction_id && autoFrame) setTimeout(() => deliver({ schema_version: 3, kind: 'computer.frame', thread_id: threadID, computer_frame: {
      session_id: request.observer_id, viewer_revision: request.revision, target_id: 'browser-main', interaction_id: request.interaction_id, frame_id: String(++sequence), mime_type: 'image/png', sequence,
    } }), 20);
  });
  const surface = renderSurfaceWithAdapterProps({ ...adapter(true), computerFrameRate: { read: () => 5, write: saveRate, subscribe: listener => { observeRate = listener; return stopRateObservation; } }, inputComputerControl, submitInput, setComputerViewer, loadComputerFrame: vi.fn(async () => png()),
    connectLiveStream: async function* ({ signal }) {
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'takeover-observer', summaries: [paused] };
      while (!signal.aborted) {
        const envelope = await new Promise<FlowerLiveStreamEnvelope | undefined>((resolve) => {
          const abort = () => resolve(undefined);
          deliver = (value) => { signal.removeEventListener('abort', abort); resolve(value); };
          signal.addEventListener('abort', abort, { once: true });
        });
        if (envelope) yield envelope;
      }
    },
    listThreads: vi.fn(async () => [paused]), loadThread: vi.fn(async () => ({ thread: applyFlowerRuntimeCurrentView(paused, canonical), current: canonical })),
  }, { focusThreadRequest: { request_id: 'takeover-focus', thread_id: threadID }, layout: true });
  const controlButton = () => Array.from(surface.querySelectorAll('button')).find((button) => button.textContent === 'Open page');
  await waitFor(() => Boolean(controlButton()));
  expect(surface.querySelector('.flower-composer-continue')).toBeNull();
  const controls = Array.from(surface.querySelectorAll<HTMLButtonElement>('[data-computer-control-action]'));
  expect(controls).toHaveLength(2);
  for (const control of controls) {
    expect(control.scrollWidth).toBeLessThanOrEqual(control.clientWidth);
    expect(control.scrollHeight).toBeLessThanOrEqual(control.clientHeight);
    expect(getComputedStyle(control).cursor).toBe('pointer');
  }
  expect(document.querySelector('.flower-computer-stage')).toBeNull();
  expect(observeRate).toBeTypeOf('function');
  observeRate!(10);
  await Promise.resolve();
  expect(document.querySelector('.flower-computer-stage')).toBeNull();
  expect(setComputerViewer).not.toHaveBeenCalled();
  expect(inputComputerControl).not.toHaveBeenCalled();
  expect(saveRate).not.toHaveBeenCalled();
  controlButton()!.click();
  await waitFor(() => (document.querySelector<HTMLImageElement>('.flower-computer-stage img') as HTMLImageElement | null)?.naturalWidth === 1);
  const rate = document.querySelector<HTMLSelectElement>('.flower-computer-frame-rate select')!;
  expect(rate.value).toBe('10');
  observeRate!(15);
  await waitFor(() => setComputerViewer.mock.calls.at(-1)?.[0].fps === 15);
  expect(rate.value).toBe('15');
  expect(saveRate).not.toHaveBeenCalled();
  rate.value = '30'; rate.dispatchEvent(new Event('change', { bubbles: true }));
  await waitFor(() => setComputerViewer.mock.calls.at(-1)?.[0].fps === 30);
  expect(saveRate).toHaveBeenLastCalledWith(30);
  await waitFor(() => Boolean(document.querySelector('.flower-computer-stage textarea')));
  const sendKey = (key: string) => {
    const keyboard = document.querySelector('.flower-computer-stage textarea') as HTMLTextAreaElement | null;
    if (!keyboard) return;
    if (key.length === 1) {
      keyboard.value = key;
      keyboard.dispatchEvent(new InputEvent('input', { inputType: 'insertText', data: key, bubbles: true }));
    } else keyboard.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  };
  let finishFirstInput!: () => void;
  inputComputerControl.mockImplementationOnce(() => new Promise<undefined>(resolve => { finishFirstInput = () => resolve(undefined); }));
  sendKey('s');
  await waitFor(() => inputComputerControl.mock.calls.length === 1);
  const viewerBeforeRateChange = setComputerViewer.mock.calls.length;
  observeRate!(3); observeRate!(10);
  await Promise.resolve();
  expect(setComputerViewer).toHaveBeenCalledTimes(viewerBeforeRateChange);
  expect(rate.value).toBe('30');
  finishFirstInput();
  await waitFor(() => setComputerViewer.mock.calls.at(-1)?.[0].fps === 10);
  expect(rate.value).toBe('10');
  expect(saveRate).toHaveBeenCalledExactlyOnceWith(30);
  expect(inputComputerControl).toHaveBeenLastCalledWith(expect.objectContaining({ thread_id: threadID, interaction_id: 'tool-input:result-control', action: 'type', text: 's' }));
  expect(submitInput).not.toHaveBeenCalled();
  const firstURL = document.querySelector<HTMLImageElement>('.flower-computer-stage img')!.src;
  const viewer = setComputerViewer.mock.calls.at(-1)![0];
  deliver({ schema_version: 3, kind: 'computer.frame', thread_id: threadID, computer_frame: { session_id: viewer.observer_id, viewer_revision: viewer.revision, target_id: 'browser-main', interaction_id: 'tool-input:result-control', frame_id: String(++sequence), sequence, mime_type: 'image/png' } });
  await waitFor(() => document.querySelector<HTMLImageElement>('.flower-computer-stage img')!.src !== firstURL);
  expect(inputComputerControl).toHaveBeenCalledTimes(1);
  expect(document.querySelector('.flower-computer-stage')?.textContent).toContain('Computer');
  autoFrame = false;
  deliver({ schema_version: 3, kind: 'computer.status', thread_id: 'another-thread', computer_status: { thread_id: threadID, interaction_id: 'tool-input:result-control', target_id: 'browser-main', state: 'unavailable', reason_code: 'target_closed', at_unix_ms: 10 } });
  await new Promise(resolve => setTimeout(resolve, 20));
  deliver({ schema_version: 3, kind: 'computer.status', thread_id: threadID, computer_status: { thread_id: threadID, interaction_id: 'old-interaction', target_id: 'browser-main', state: 'unavailable', reason_code: 'target_closed', at_unix_ms: 10 } });
  await new Promise(resolve => setTimeout(resolve, 20));
  deliver({ schema_version: 3, kind: 'computer.status', thread_id: threadID, computer_status: { thread_id: threadID, interaction_id: 'tool-input:result-control', target_id: 'other-target', state: 'unavailable', reason_code: 'target_closed', at_unix_ms: 10 } });
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(document.querySelector('.flower-computer-state')?.getAttribute('data-session-state')).toBe('user_control');
  deliver({ schema_version: 3, kind: 'computer.status', thread_id: threadID, computer_status: { thread_id: threadID, interaction_id: 'tool-input:result-control', target_id: 'browser-main', state: 'unavailable', reason_code: 'target_closed', at_unix_ms: 20 } });
  await waitFor(() => document.querySelector('.flower-computer-state')?.getAttribute('data-session-state') === 'disconnected');
  const inputCountBeforeRecovery = inputComputerControl.mock.calls.length;
  deliver({ schema_version: 3, kind: 'computer.status', thread_id: threadID, computer_status: { thread_id: threadID, interaction_id: 'tool-input:result-control', target_id: 'browser-main', state: 'available', at_unix_ms: 19 } });
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(document.querySelector('.flower-computer-state')?.getAttribute('data-session-state')).toBe('disconnected');
  deliver({ schema_version: 3, kind: 'computer.status', thread_id: threadID, computer_status: { thread_id: threadID, interaction_id: 'tool-input:result-control', target_id: 'browser-main', state: 'available', at_unix_ms: 21 } });
  await waitFor(() => setComputerViewer.mock.calls.length > 2);
  const recoveredViewer = setComputerViewer.mock.calls.at(-1)![0];
  expect(recoveredViewer.revision).toBeGreaterThan(viewer.revision);
  expect(document.querySelector('.flower-computer-stage textarea')).toBeNull();
  await new Promise(resolve => setTimeout(resolve, 20));
  expect(inputComputerControl).toHaveBeenCalledTimes(inputCountBeforeRecovery);
  deliver({ schema_version: 3, kind: 'computer.frame', thread_id: threadID, computer_frame: { session_id: recoveredViewer.observer_id, viewer_revision: recoveredViewer.revision, target_id: 'browser-main', interaction_id: 'tool-input:result-control', frame_id: String(++sequence), sequence, mime_type: 'image/png' } });
  await waitFor(() => document.querySelector('.flower-computer-state')?.getAttribute('data-session-state') === 'user_control');
  await waitFor(() => document.querySelector('.flower-computer-stage textarea') !== null);
  const handback = Array.from(surface.querySelectorAll('button')).find((button) => button.textContent === 'Continue check')!;
  await new Promise(resolve => setTimeout(resolve, 50));
  const privateURL = document.querySelector<HTMLImageElement>('.flower-computer-stage img')!.src;
  deliver({ schema_version: 3, kind: 'thread.batch', thread_id: threadID, current: { ...canonical, view_version: 2 } });
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(document.querySelector<HTMLImageElement>('.flower-computer-stage img')?.src).toBe(privateURL);
  expect(inputComputerControl).toHaveBeenCalledTimes(1);
  const rapidText = 'A'.repeat(80);
  for (const key of rapidText) sendKey(key);
  await new Promise(resolve => setTimeout(resolve, 50));
  const forwarded = inputComputerControl.mock.calls.slice(1).map(([call]) => call.action === 'type' ? call.text : '').join('');
  expect(forwarded).toBe(rapidText);
  expect(submitInput).not.toHaveBeenCalled();
  const orderedStart = inputComputerControl.mock.calls.length;
  for (const key of ['a', 'b', 'Tab', 'c', 'd', 'Enter']) {
    sendKey(key);
  }
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(inputComputerControl.mock.calls.slice(orderedStart).map(([call]) => ({ action: call.action, value: call.text ?? call.key }))).toEqual([
    { action: 'type', value: 'ab' }, { action: 'key', value: 'Tab' }, { action: 'type', value: 'cd' }, { action: 'key', value: 'Enter' },
  ]);
  const beforeOverflow = inputComputerControl.mock.calls.length;
  for (let index = 0; index < 40; index++) sendKey('ArrowRight');
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(inputComputerControl).toHaveBeenCalledTimes(beforeOverflow);
  expect(surface.querySelector('.flower-input-request [role="alert"]') ?? surface.querySelector('[role="alert"]')).not.toBeNull();
  sendKey('x');
  await new Promise((resolve) => requestAnimationFrame(resolve));
  expect(inputComputerControl).toHaveBeenCalledTimes(beforeOverflow);
  controlButton()!.click();
  await new Promise(resolve => setTimeout(resolve, 50));
  expect(setComputerViewer).toHaveBeenLastCalledWith(expect.objectContaining({ interaction_id: 'tool-input:result-control' }));
  handback.click();
  await waitFor(() => submitInput.mock.calls.length === 1);
  expect(submitInput).toHaveBeenCalledWith(expect.objectContaining({ answers: { computer_control: { choice_id: 'Return control to Redi' } } }));
  await waitFor(() => document.querySelector('.flower-computer-stage') === null);
  disposeRenderedSurface(surface);
  expect(stopRateObservation).toHaveBeenCalledOnce();
  const viewerCallsAfterDispose = setComputerViewer.mock.calls.length;
  observeRate!(3); await Promise.resolve();
  expect(setComputerViewer).toHaveBeenCalledTimes(viewerCallsAfterDispose);
});

async function expandCaptureSequence() {
  const toggle = () => document.querySelector<HTMLButtonElement>('.flower-chat-transcript .flower-tool-sequence-toggle');
  await waitFor(() => toggle()?.getAttribute('aria-expanded') === 'false');
  expect(document.querySelector('.flower-activity-image-thumbnail')).toBeNull();
  toggle()!.click();
  await waitFor(() => toggle()?.getAttribute('aria-expanded') === 'true');
}

it.each([1440, 390])('shows compact historical screenshot thumbnails with saved-image preview at %s px', async (width) => {
  await page.viewport(width, 1000);
  const threadID = 'historical-computer-frame';
  const newerFrame = `computer://browser-main/${'b'.repeat(64)}`;
  const current = thread({ thread_id: threadID, status: 'success', active_run_id: 'history-run', messages: [{
    id: 'history-message', role: 'assistant', content: '', status: 'complete', created_at_ms: 10,
    turn_id: 'history-turn', run_id: 'history-run', blocks: [activityTimeline({
      thread_id: threadID, turn_id: 'history-turn', run_id: 'history-run', status: 'success', items: [
        ...[FRAME_REF, newerFrame].map((frame, index) => activityItem({
          item_id: `history-frame-${index}`, tool_id: `history-frame-${index}`, tool_name: 'computer_capture_screenshot',
          status: 'success', renderer: 'structured', payload: { operation: 'screenshot', status: 'success' },
          target_refs: [{ kind: 'computer_frame', label: 'Managed browser', resource_ref: frame }],
        })),
        activityItem({ item_id: 'latest-observation', tool_id: 'latest-observation', tool_name: 'computer_observe',
          status: 'success', renderer: 'structured', payload: { operation: 'observe', status: 'success' },
          target_refs: [{ kind: 'computer_target', label: 'Managed browser', resource_ref: 'browser-main' }],
        }),
      ],
    })],
  }] });
  const loadComputerFrame = vi.fn(async () => new Blob([Uint8Array.from(atob(ONE_PIXEL_PNG), value => value.charCodeAt(0))], { type: 'image/png' }));
  const setComputerViewer = vi.fn(async () => undefined);
  renderSurfaceWithAdapterProps({ ...adapter(true), loadComputerFrame, setComputerViewer,
    listThreads: vi.fn(async () => [current]), loadThread: vi.fn(async () => computerBootstrap(current)),
  }, { focusThreadRequest: { request_id: 'history-focus', thread_id: threadID }, layout: true });
  await waitFor(() => Boolean(document.querySelector('.flower-computer-entry')));
  document.querySelector<HTMLButtonElement>('.flower-computer-entry')!.click();
  await waitFor(() => document.querySelector<HTMLImageElement>('.flower-computer-stage-frame')?.naturalWidth === 1);
  expect(loadComputerFrame).toHaveBeenCalledWith(expect.objectContaining({ resource_ref: newerFrame }));
  document.querySelector<HTMLButtonElement>('[data-floe-floating-window-control="close"]')!.click();
  await waitFor(() => document.querySelector('.flower-computer-stage') === null);
  const row = (index: number) => document.querySelector<HTMLElement>(`[data-flower-activity-item-id="history-frame-${index}"]`);
  await expandCaptureSequence();
  const wheel = commands as unknown as { wheelScrollRegion: (request: { regionSelector: string; targetSelector: string; deltaY: number }) => Promise<unknown> };
  const revealPreview = (index: number) => wheel.wheelScrollRegion({
    regionSelector: '.flower-chat-transcript',
    targetSelector: `[data-flower-activity-item-id="history-frame-${index}"] .flower-activity-image-thumbnail`,
    deltaY: -1,
  });
  for (const [index, frame] of [FRAME_REF, newerFrame].entries()) {
    await waitFor(() => Boolean(row(index)));
    await waitFor(() => Boolean(row(index)?.querySelector('.flower-activity-image-thumbnail')));
    await revealPreview(index);
    await waitFor(() => Boolean(row(index)?.querySelector('.chat-media-image-button')));
    await waitFor(() => row(index)!.querySelector<HTMLImageElement>('.chat-media-image')?.naturalWidth === 1);
    const thumbnail = row(index)!.querySelector<HTMLElement>('.flower-activity-image-thumbnail')!;
    const viewport = thumbnail.querySelector<HTMLElement>('.chat-media-viewport')!;
    expect(thumbnail.getBoundingClientRect().width).toBeLessThanOrEqual(320);
    expect(viewport.getBoundingClientRect().height).toBeLessThanOrEqual(180);
    expect(getComputedStyle(viewport).padding).toBe('0px');
    expect(getComputedStyle(viewport).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(getComputedStyle(viewport, '::before').display).toBe('none');
    expect(getComputedStyle(thumbnail.querySelector('.chat-media-header')!).display).toBe('none');
    expect(loadComputerFrame).toHaveBeenCalledWith(expect.objectContaining({ thread_id: threadID, resource_ref: frame }));
    row(index)!.querySelector<HTMLButtonElement>('.chat-media-image-button')!.click();
    await waitFor(() => Boolean(document.querySelector('.chat-media-full-image')));
    document.querySelector<HTMLButtonElement>('[aria-label="Close preview"]')!.click();
    await waitFor(() => document.querySelector('.chat-media-full-image') === null);
    row(index)!.querySelector<HTMLButtonElement>('[data-flower-disclosure-trigger]')!.click();
    await waitFor(() => row(index)!.dataset.state === 'closed');
    expect(row(index)!.querySelector('.flower-activity-image-thumbnail')).toBeNull();
    row(index)!.querySelector<HTMLButtonElement>('[data-flower-disclosure-trigger]')!.click();
    await waitFor(() => row(index)!.dataset.state === 'open');
    await revealPreview(index);
    await waitFor(() => row(index)!.querySelector<HTMLImageElement>('.chat-media-image')?.naturalWidth === 1);
  }
  expect(setComputerViewer).not.toHaveBeenCalled();
});

it.each([false, true])('retires semantic viewing at completion and reopens only saved captures (saved capture: %s)', async (savedCapture) => {
  const threadID = 'semantic-view';
  const earlierCapture = `computer://browser-main/${'b'.repeat(64)}`;
  const current = thread({ thread_id: threadID, status: 'running', active_run_id: 'semantic-run', messages: [{
    id: 'semantic-message', role: 'assistant', content: '', status: 'streaming', created_at_ms: 10,
    turn_id: 'semantic-turn', run_id: 'semantic-run', blocks: [activityTimeline({
      thread_id: threadID, turn_id: 'semantic-turn', run_id: 'semantic-run', status: 'running', items: [
        ...(savedCapture ? [activityItem({ item_id: 'earlier-capture', tool_id: 'earlier-capture', tool_name: 'computer_capture_screenshot',
          status: 'success', renderer: 'structured', payload: { operation: 'screenshot' },
          target_refs: [{ kind: 'computer_frame', label: 'Work tab', resource_ref: earlierCapture }],
        })] : []), activityItem({
        item_id: 'semantic-call', tool_id: 'semantic-call', tool_name: 'computer_exec', status: 'success', renderer: 'structured',
        label: 'Fill search and verify results', target_refs: [{ kind: 'computer_target', label: 'Work tab', resource_ref: 'browser-main' }],
        chips: [{ kind: 'execution_mode', label: 'Execution mode', value: 'background' }], payload: { operation: 'exec' },
      })],
    })],
  }] });
  let deliver: (envelope: FlowerLiveStreamEnvelope) => void = () => undefined;
  const view = vi.fn(async (request: { observer_id: string; revision: number; target_id?: string; resource_ref?: string }) => {
    if (request.target_id) setTimeout(() => deliver({ schema_version: 3, kind: 'computer.frame', thread_id: threadID, computer_frame: {
      session_id: request.observer_id, viewer_revision: request.revision, target_id: 'browser-main', resource_ref: FRAME_REF,
      sha256: 'a'.repeat(64), mime_type: 'image/png', sequence: 1,
    } }), 10);
  });
  const stop = vi.fn();
  const loadComputerFrame = vi.fn(async () => new Blob([Uint8Array.from(atob(ONE_PIXEL_PNG), value => value.charCodeAt(0))], { type: 'image/png' }));
  renderSurfaceWithAdapterProps({ ...adapter(true), setComputerViewer: view, stopThread: stop,
    loadComputerFrame,
    listThreads: async () => [current], loadThread: async () => computerBootstrap(current),
    connectLiveStream: async function* ({ signal }) {
      yield { schema_version: 3, kind: 'ready', baseline_complete: true, observer_id: 'semantic-observer', summaries: [current] };
      while (!signal.aborted) {
        const envelope = await new Promise<FlowerLiveStreamEnvelope | undefined>(resolve => {
          const abort = () => resolve(undefined);
          deliver = value => { signal.removeEventListener('abort', abort); resolve(value); };
          signal.addEventListener('abort', abort, { once: true });
        });
        if (envelope) yield envelope;
      }
    },
  }, { focusThreadRequest: { request_id: 'semantic-focus', thread_id: threadID }, layout: true });
  await waitFor(() => Boolean(document.querySelector('.flower-computer-entry')));
  expect(view).not.toHaveBeenCalled();
  expect(document.querySelector('.flower-computer-stage')).toBeNull();
  expect(document.querySelector('.flower-computer-entry')?.textContent).toContain('Running in background');
  if (savedCapture) {
    await expandCaptureSequence();
    await waitFor(() => document.querySelector<HTMLImageElement>('[data-flower-activity-item-id="earlier-capture"] .chat-media-image')?.naturalWidth === 1);
    expect(loadComputerFrame).toHaveBeenCalledWith(expect.objectContaining({ thread_id: threadID, resource_ref: earlierCapture }));
  }
  document.querySelector<HTMLButtonElement>('.flower-computer-entry')!.click();
  await waitFor(() => document.querySelector<HTMLImageElement>('.flower-computer-stage img')?.naturalWidth === 1);
  expect(view).toHaveBeenCalledWith(expect.objectContaining({ target_id: 'browser-main', resource_ref: savedCapture ? earlierCapture : undefined }));
  const initialFrames = savedCapture ? 3 : 1;
  await waitFor(() => loadComputerFrame.mock.calls.length === initialFrames);
  const finished = runtimeCurrentView({ ...current, status: 'success', run_progress: undefined }, 2);
  deliver({ schema_version: 3, kind: 'thread.batch', thread_id: threadID, current: { ...finished, items: finished.items?.map(item => {
    if (!item.activity) return item;
    const { label, description, renderer, payload, chips, target_refs, ...facts } = item.activity;
    return { ...item, activity: { ...facts, status: 'success', presentation: { label, description, renderer, payload, chips, target_refs } } };
  }) } });
  await waitFor(() => document.querySelector('.flower-surface')?.getAttribute('data-flower-selected-thread-status') === 'success');
  await waitFor(() => !view.mock.calls.at(-1)?.[0].target_id);
  await new Promise(resolve => requestAnimationFrame(resolve));
  expect(loadComputerFrame).toHaveBeenCalledTimes(initialFrames);
  await waitFor(() => document.querySelector('.flower-computer-stage') === null);
  expect(document.querySelector('.flower-computer-stage-ball')).toBeNull();
  if (savedCapture) {
    expect(document.querySelector('.flower-computer-stage-ball')).toBeNull();
    document.querySelector<HTMLButtonElement>('.flower-computer-entry')!.click();
    await waitFor(() => loadComputerFrame.mock.calls.length === initialFrames + 1);
    expect(loadComputerFrame).toHaveBeenLastCalledWith(expect.objectContaining({ resource_ref: earlierCapture }));
  } else {
    expect(document.querySelector('.flower-computer-entry')).toBeNull();
  }
  expect(stop).not.toHaveBeenCalled();
});

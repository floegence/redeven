import '../index.css';
import './flower-feature.css';
import { describe, expect, it, vi, beforeEach, onTestFinished } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { render } from 'solid-js/web';
import { FloeConfigProvider, LayoutProvider } from '@floegence/floe-webapp-core';
import { FlowerSurface, createFlowerComposerDraftCoordinator } from '../../../../flower_ui/src';
import type { FlowerLiveStreamEnvelope, FlowerMessageEditDraft, FlowerMessageEditInput, FlowerSurfaceAdapter, FlowerThreadView, FlowerTurnLaunchInput } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { applyFlowerRuntimeCurrentView } from '../../../../flower_ui/src/runtimeCurrentView';
import { flowerTurnAdmissionError } from '../../../../flower_ui/src/flowerTurnAdmission';
import { adapter, thread, liveBootstrap, renderSurfaceWithAdapter, waitFor } from './FlowerSurface.media.test-support';
import { withModelDirectoryFixture } from '../../../../flower_ui/testing/modelDirectoryFixture';
import { deferred, openThreadStatus, renderSurfaceWithAdapterProps } from './FlowerSurface.navigation.testHarness';
import { liveStream, publishedItem, publishedTranscript } from './FlowerSurface.publishedTranscript.testFixture';

beforeEach(async () => {
 await new Promise<void>((resolve, reject) => { const request = indexedDB.deleteDatabase('redeven-flower-transport'); request.onsuccess = () => resolve(); request.onerror = () => reject(request.error); });
});
const initial = thread({ thread_id: 'edit-message', model_id: 'openai/gpt-5.2', status: 'idle', working_dir: '/workspace', project_dir: '/workspace' });
const draft: FlowerMessageEditDraft = { storage_generation: 'generation', item_id: 'user:old', turn_id: 'old', input_fingerprint: 'a'.repeat(64), prompt: 'Original input', references: [{ kind: 'reference_snapshot', reference_snapshot: { kind: 'text', label: 'Captured context', text: 'Full captured body' } }], reference_ids: ['ref-old'], attachments: [] };
function view(active = false): FlowerThreadView {
 const result = liveBootstrap(initial, 2);
 const current: FlowerThreadView['current'] = { ...result.current!, activity: active ? 'active' : 'idle', turn_id: 'old', run_id: 'old-run', ...(active ? { run_progress: { phase: 'waiting_response' as const } } : {}),
  items: [{ id: 'user:old', turn_id: 'old', run_id: 'old-run', ordinal: 1, kind: 'user', text: 'Original input', created_at: '2026-11-09T00:00:00Z' }], queue: [] };
 return { thread: applyFlowerRuntimeCurrentView(result.thread, current), current };
}
async function mount(extra: Partial<FlowerSurfaceAdapter> = {}, active = false, pane = 'main') {
 await page.viewport(pane === 'private' ? 1400 : 900, 800);
 const stop = vi.fn(async () => undefined);
 const runtime = { ...adapter(true), loadSettings: async () => withModelDirectoryFixture(await adapter(true).loadSettings()), listThreads: async () => [initial], loadThread: async () => view(active), prepareMessageEdit: vi.fn(async () => draft), editLastMessage: vi.fn(async () => {}), stopThread: stop, ...extra };
 const parent = thread({ thread_id: 'parent', persistent_side_threads: 'create' });
 const surface = pane === 'private' ? renderSurfaceWithAdapterProps({ ...adapter(true), ...publishedTranscript(parent, [], 0), listThreads: async () => [parent],
  sideConversations: {
   list: async () => ({ threads: [initial] }), open: (_parent, id, req, signal) => extra.loadHistory!(id, req, signal),
   connect: (_parent, _id, signal) => extra.connectLiveStream!({ signal }),
   reading: () => ({ ...extra.reading!, loadHistoryBody: vi.fn() }),
   messageEditor: () => ({ prepareMessageEdit: runtime.prepareMessageEdit, editLastMessage: runtime.editLastMessage, loadMessageEditHistory: vi.fn() }),
   start: vi.fn(), stop: vi.fn(), send: vi.fn(), remove: vi.fn(), reviewDeletion: vi.fn(), deleteFamily: vi.fn(),
  } }, { focusThreadRequest: { request_id: 'open', thread_id: parent.thread_id } })
  : pane !== 'main' ? renderSurfaceWithAdapterProps(runtime, { presentation: 'companion', engaged: true, transcriptVisible: true,
   embeddedConversation: { scope: pane + ':test', threadID: initial.thread_id, allowFork: pane !== 'plugin-creation',
    render: parts => <div class="flower-surface flower-surface-companion" style={{ display: 'grid', height: '600px' }}><div class="flower-chat-main">{parts.conversation}</div></div> },
  }) : extra.connectLiveStream ? renderSurfaceWithAdapterProps(runtime, { layout: true }) : renderSurfaceWithAdapter(runtime);
 surface.style.height = '760px';
 if (pane === 'private') {
  await openThreadStatus(surface);
  await userEvent.click(surface.querySelector('.flower-side-trigger')!);
  await waitFor(() => !!surface.querySelector('.flower-side-row'));
  await userEvent.click(surface.querySelector('.flower-side-row')!);
 } else if (pane === 'main') {
  await waitFor(() => !!surface.querySelector('[data-thread-id="edit-message"] button'));
  (surface.querySelector('[data-thread-id="edit-message"] button') as HTMLButtonElement).click();
 }
 await waitFor(() => !!surface.querySelector('[data-flower-message-id="user:old"] .flower-message-copy-button-user'));
 surface.querySelector<HTMLButtonElement>('[data-flower-message-id="user:old"] .flower-message-copy-button-user')!.focus();
 await waitFor(() => !!surface.querySelector('[data-flower-message-edit="user:old"][aria-busy="false"]'));
 return { surface, stop };
}
function composerScope(surface: HTMLElement): HTMLElement {
 return surface.querySelector<HTMLElement>('[data-flower-message-editing]') ?? surface.querySelector<HTMLElement>('.flower-chat-bottom-dock') ?? surface;
}
function setText(surface: HTMLElement, value: string) {
 const textarea = composerScope(surface).querySelector('textarea') as HTMLTextAreaElement;
 textarea.focus(); textarea.value = value; textarea.setSelectionRange(value.length, value.length); textarea.dispatchEvent(new InputEvent('input', { bubbles: true })); return textarea;
}
async function open(surface: HTMLElement) {
 surface.querySelector<HTMLButtonElement>('[data-flower-message-edit="user:old"]')!.click();
 await waitFor(() => !!surface.querySelector('[data-flower-message-editing]'));
 await waitFor(() => surface.querySelector<HTMLTextAreaElement>('[data-flower-message-id="user:old"] textarea')?.value === draft.prompt);
}
function send(surface: HTMLElement) { composerScope(surface).querySelector<HTMLButtonElement>('[data-flower-primary-action="send"]')!.click(); }

describe('Redi latest message editing', () => {
 it.each([
  ...['main', 'private', 'project', 'tessiven', 'automation', 'plugin-creation', 'terminal'].flatMap(pane => ['tool first', 'text first'].map(mode => ({ pane, mode }))),
  ...['reopen turn', 'selection', 'cleared selection', 'wheel at padded end', 'End at padded end', 'small gap'].map(mode => ({ pane: 'main', mode })),
 ])('keeps the latest reading intent through edit admission, publication and continued output ($pane, $mode)', async ({ pane, mode }) => {
   const selection = mode.includes('selection');
   const padded = mode.includes('padded') || mode === 'small gap';
   const tools = mode !== 'text first';
   const earlier = publishedItem({ id: 'past', turn_id: 'past', run_id: 'past-run', ordinal: 1, canonical_ordinal: 1,
    kind: 'assistant', text: 'Previous conversation.\n\n'.repeat(29) }, true);
   const old = [earlier, publishedItem({ ...view().current!.items![0]!, ordinal: 2, canonical_ordinal: 2 }),
    publishedItem({ id: 'prior', turn_id: 'old', run_id: 'old-run', ordinal: 3, canonical_ordinal: 3,
     kind: 'assistant', text: 'Superseded paragraph.\n\n'.repeat(35) }, true)];
   const run = { turn_id: 'new', run_id: 'new-run', created_at: '2026-12-10T00:00:00Z' };
   let next = '', paragraphs = 0, subscription: number | undefined;
   const history = () => !next ? publishedTranscript(initial, old, 0) : publishedTranscript(initial, [earlier,
    publishedItem({ ...run, id: next, kind: 'user', ordinal: 2, canonical_ordinal: 2, text: 'Edited question' }),
    { ...run, key: { kind: 'process', id: 'new' }, revision: 1 + paragraphs, tool_count: Number(tools) },
   ], 0, {
    leaf: 'replaced-' + paragraphs, current: { view_version: 3 + paragraphs, activity: 'active', turn_id: 'new', run_id: 'new-run', run_progress: { phase: 'streaming' } },
    turns: { new: { run_id: run.run_id, started_at: run.created_at, elapsed_ms: 0, waiting_ms: 0, work_duration_ms: 0 } },
    children: new Map([['new', [
     ...(tools ? [{ ...run, key: { kind: 'item' as const, id: 'work' }, revision: 1,
      tool: { name: 'terminal_exec', renderer: 'terminal', description: 'Inspect folder', status: 'running' } }] : []),
     ...Array.from({ length: paragraphs + Number(!tools) }, (_, i) => publishedItem({ ...run, id: 'paragraph-' + i,
      kind: 'assistant', ordinal: 4 + i, canonical_ordinal: 4 + i, text: 'New output ' + i })),
    ]]]),
   });
   const snapshot = async () => (await history().loadHistory(initial.thread_id, { reading_tail: true }, AbortSignal.timeout(5000))).current;
   const stream = liveStream(await snapshot());
   const release = deferred<void>();
   const { surface } = await mount({
    async *connectLiveStream(input) {
     yield { schema_version: 3, kind: 'ready', observer_id: crypto.randomUUID(), baseline_complete: true, summaries: [initial] };
     yield* stream.connect(input);
    },
    async editLastMessage(_id, command) { next = 'user:edit-message:' + command.client_request_id; },
    async loadHistory(id, request, signal) {
     if (request.observer_id) subscription = request.reading_revision;
     if (next) await release.promise;
     return history().loadHistory(id, request, signal);
    },
    reading: { ...history().reading, page: (...args) => history().reading.page(...args) },
   }, false, pane);
   const regionSelector = pane === 'private' ? '.flower-side-transcript' : '.flower-chat-transcript';
   const viewport = surface.querySelector<HTMLElement>(regionSelector)!;
   const wheel = (deltaY: number) => (commands as unknown as { wheelScrollRegion: (input: { regionSelector: string; deltaY: number; preserveScroll: boolean }) => Promise<unknown> })
    .wheelScrollRegion({ regionSelector, deltaY, preserveScroll: true });
   const source = viewport.querySelector<HTMLElement>('[data-flower-message-id="user:old"]')!;
   await wheel(source.getBoundingClientRect().top - viewport.getBoundingClientRect().top - 180);
   await open(surface);
   const field = setText(surface, 'Edited question');
   const previous = () => viewport.querySelector('[data-flower-message-id="past"]')!.getBoundingClientRect().bottom;
   const paint = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
   await paint();
   field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
   try {
    await waitFor(() => !!next && !surface.querySelector('[data-flower-message-editing]'));
    await paint();
    const top = viewport.scrollTop;
    if (selection) {
     const paragraph = [...viewport.querySelectorAll<HTMLElement>('[data-flower-message-id="past"] p')].find(p => {
      const y = p.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
      return y > 35 && y < 130;
     })!;
     const range = document.createRange(); range.selectNodeContents(paragraph);
     document.getSelection()!.removeAllRanges(); document.getSelection()!.addRange(range);
     onTestFinished(() => document.getSelection()?.removeAllRanges());
     await paint();
     if (mode === 'cleared selection') document.getSelection()!.removeAllRanges();
    } else {
     const delta = padded ? mode === 'small gap' ? -180 : -80 : tools ? -0.05 : 0.05;
     await wheel(delta);
     expect(viewport.scrollTop).toBe(padded ? top + delta : top);
    }
   } finally { release.resolve(); }
   const position = previous();
   const space = () => parseFloat(viewport.style.getPropertyValue('--flower-reading-tail-space')) || 0;
   const atTail = () => !space() && viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 1;
   await expect.poll(() => viewport.innerText).toContain(tools ? 'Inspect folder' : 'New output 0');
   if (padded) {
    await expect.poll(space).toBeGreaterThan(1);
    if (mode === 'small gap') {
     expect(space()).toBeLessThan(96);
     await expect.poll(() => surface.querySelector('[data-flower-scroll-to-latest]')).toBeTruthy();
    }
    if (mode === 'End at padded end') {
     viewport.focus({ preventScroll: true }); await userEvent.keyboard('{End}');
    } else await wheel(3000);
   }
   if (!selection) await expect.poll(atTail).toBe(true);
   if (mode === 'reopen turn') {
    const toggle = () => viewport.querySelector<HTMLButtonElement>('.flower-turn-summary-button')!;
    // A tool-only turn starts with its compact preview. Exercise both directions.
    for (const expanded of ['true', 'false', 'true']) {
     await userEvent.click(toggle());
     await expect.poll(() => toggle()?.getAttribute('aria-expanded')).toBe(expanded);
     await paint();
    }
   }
   const top = viewport.scrollTop;
   for (paragraphs of [4, 10, 22]) {
    const current = await snapshot();
    stream.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: initial.thread_id, reading_revision: subscription, window: current.window, current });
    await expect.poll(() => viewport.innerText).toContain('New output ' + (paragraphs - 1));
   }
   if (selection) {
    expect(Math.abs(previous() - position)).toBeLessThanOrEqual(1);
    expect(atTail()).toBe(false);
    if (mode === 'selection') expect(document.getSelection()?.toString()).toContain('Previous conversation');
   } else {
    await expect.poll(atTail).toBe(true);
    expect(viewport.scrollTop).toBeGreaterThan(top + 300);
    expect(surface.querySelector('[data-flower-scroll-to-latest]')).toBeNull();
   }
  },
 );

 it.each(['receipt first', 'publication first', 'reader interruption', 'reduced motion'])('returns from a long superseded reply only when its edited replacement is published (%s)', async mode => {
  if (mode === 'reduced motion') {
   const media = commands as unknown as { emulateMediaPreferences: (input: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void> };
   await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
   onTestFinished(() => media.emulateMediaPreferences({ reducedMotion: 'no-preference' }));
  }
  const earlier = publishedItem({ id: 'past', turn_id: 'past', run_id: 'past-run', ordinal: 1, canonical_ordinal: 1, kind: 'assistant',
   text: 'Previous conversation.\n\n'.repeat(29) }, true);
  const question = publishedItem({ ...view().current!.items![0]!, ordinal: 2, canonical_ordinal: 2 });
  const old = publishedItem({ id: 'prior-reply', turn_id: 'old', run_id: 'old-run', ordinal: 3, canonical_ordinal: 3, kind: 'assistant',
   text: 'Superseded paragraph.\n\n'.repeat(37) }, true);
  const release = deferred<void>();
  let next = '';
  const history = () => publishedTranscript(initial, next ? [earlier, publishedItem({ id: next, turn_id: 'new', run_id: 'new-run',
   kind: 'user', ordinal: 2, canonical_ordinal: 2, text: 'Edited question' })] : [earlier, question, old], 0, {
   leaf: next ? 'replaced' : 'original', current: next ? { view_version: 3, activity: 'active', turn_id: 'new', run_id: 'new-run',
    run_progress: { phase: 'preparing' } } : { view_version: 2, activity: 'idle' },
  });
  const snapshot = async () => (await history().loadHistory(initial.thread_id, { reading_tail: true }, AbortSignal.timeout(5000))).current;
  const stream = liveStream(await snapshot());
  stream.envelope({ schema_version: 3, kind: 'ready', observer_id: 'reader', baseline_complete: true, summaries: [initial] });
  let subscription: number | undefined;
  const { surface } = await mount({
   connectLiveStream: stream.connect,
   async editLastMessage(_id, command) {
    next = 'user:edit-message:' + command.client_request_id;
    if (mode !== 'publication first') return;
    const current = await snapshot();
    stream.envelope({ schema_version: 3, kind: 'thread.batch', thread_id: initial.thread_id, reading_revision: subscription, window: current.window, current });
    await release.promise;
   },
   async loadHistory(id, request, signal) {
    if (request.observer_id) subscription = request.reading_revision;
    if (next) await release.promise;
    return history().loadHistory(id, request, signal);
   },
   reading: { ...history().reading, page: (...args) => history().reading.page(...args) },
  });
  const viewport = surface.querySelector<HTMLElement>('.flower-chat-transcript')!;
  const previous = () => viewport.querySelector<HTMLElement>('[data-flower-message-id="past"]')!.getBoundingClientRect().bottom;
  const paint = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  const wheel = commands as unknown as { wheelScrollRegion: (input: { regionSelector: string; deltaY: number; preserveScroll: boolean }) => Promise<unknown> };
  await wheel.wheelScrollRegion({ regionSelector: '.flower-chat-transcript', deltaY: viewport.getBoundingClientRect().top + 180 - previous(), preserveScroll: true });
  await paint(); await paint();
  await open(surface);
  setText(surface, 'Edited question');
  await paint(); await paint();
  expect(previous()).toBeGreaterThan(viewport.getBoundingClientRect().top);
  expect(previous()).toBeLessThan(viewport.getBoundingClientRect().bottom - 200);
  const samples = [previous()];
  const replacement = () => viewport.querySelector('[data-flower-message-id="' + next + '"]');
  send(surface);
  try {
   for (let tick = 0; tick < 8; tick++) { await paint(); samples.push(previous()); }
   expect(next).not.toBe('');
   expect(Boolean(replacement())).toBe(mode === 'publication first');
   expect.soft(Math.max(...samples) - Math.min(...samples), samples.join(',')).toBeLessThanOrEqual(1);
   if (mode === 'reader interruption') {
    await wheel.wheelScrollRegion({ regionSelector: '.flower-chat-transcript', deltaY: -430, preserveScroll: true });
    await paint(); await paint();
    expect(previous()).toBeGreaterThan(samples[0] + 300);
    samples.splice(0, samples.length, previous());
   }
  } finally { release.resolve(); }
  const atTail = () => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop <= 1
   && !viewport.style.getPropertyValue('--flower-reading-tail-space');
  for (let frame = 0; frame < 60; frame++) {
   await paint(); samples.push(previous());
   if (replacement() && atTail()) break;
  }
  expect(replacement()?.textContent).toContain('Edited question');
  expect(viewport.querySelector('[data-flower-message-id="prior-reply"]')).toBeNull();
  if (mode === 'reader interruption') {
   expect(atTail()).toBe(false);
   expect(Math.max(...samples) - Math.min(...samples)).toBeLessThanOrEqual(1);
   return;
  }
  expect(atTail()).toBe(true);
  const steps = samples.slice(1).map((position, index) => position - samples[index]);
  const distance = samples.at(-1)! - samples[0];
  expect(distance).toBeGreaterThan(120);
  expect(Math.min(...steps), samples.join(',')).toBeGreaterThanOrEqual(-1);
  if (mode === 'reduced motion') {
   expect(steps.filter(step => step > 1)).toHaveLength(1);
   return;
  }
  expect(Math.max(...steps), samples.join(',')).toBeLessThan(distance / 3);
  expect(new Set(samples).size).toBeGreaterThan(5);
 });

 it.each([900, 390])('keeps both inputs independent and sends the ordinary draft at %ipx', async width => {
  const launch = vi.fn(async (input: FlowerTurnLaunchInput) => ({ client_request_id: input.client_request_id, thread_id: initial.thread_id }));
  const edit = vi.fn(async () => {});
  const { surface } = await mount({ launchTurn: launch, editLastMessage: edit, resolveStorageGeneration: async () => 'generation' });
  await page.viewport(width, 800);
  const dock = surface.querySelector<HTMLElement>('.flower-chat-bottom-dock')!;
  const ordinary = setText(dock, 'Ordinary next message');
  ordinary.setSelectionRange(2, 7);
  await open(surface);
  const inline = surface.querySelector<HTMLElement>('[data-flower-message-editing]')!;
  const revision = setText(inline, 'My revision');
  expect(dock.querySelector('textarea')).toBe(ordinary);
  expect([ordinary.selectionStart, ordinary.selectionEnd]).toEqual([2, 7]);
  setText(dock, 'An independent next message');
  expect(revision.value).toBe('My revision');
  expect(inline.querySelector('textarea')).toBe(revision);
  ordinary.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(inline.isConnected).toBe(true);
  ordinary.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await waitFor(() => launch.mock.calls.length === 1);
  expect(launch.mock.calls[0]![0]).toMatchObject({ thread_id: initial.thread_id, prompt: 'An independent next message' });
  expect(edit).not.toHaveBeenCalled();
  expect(revision.value).toBe('My revision');
  expect(revision.isConnected).toBe(true);
  inline.querySelector<HTMLButtonElement>('[data-flower-message-edit-cancel]')!.click();
  expect(dock.querySelector('textarea')).toBe(ordinary);
 });

 it('keeps the bottom draft editable while an unknown edit retries its frozen request', async () => {
  let settle!: () => void;
  const edit = vi.fn(async (_thread: string, _input: FlowerMessageEditInput) => {})
   .mockRejectedValueOnce(flowerTurnAdmissionError('unknown', new Error('Lost acknowledgement')))
   .mockImplementationOnce(() => new Promise<void>(resolve => { settle = resolve; }));
  const launch = vi.fn(async (input: FlowerTurnLaunchInput) => ({ client_request_id: input.client_request_id, thread_id: initial.thread_id }));
  const { surface } = await mount({ editLastMessage: edit, launchTurn: launch, resolveStorageGeneration: async () => 'generation' });
  const dock = surface.querySelector<HTMLElement>('.flower-chat-bottom-dock')!;
  const ordinary = setText(dock, 'First ordinary draft');
  await open(surface); setText(surface, 'Exact correction'); send(surface);
  await waitFor(() => surface.textContent!.includes('Submission could not be confirmed'));
  expect(ordinary.disabled || ordinary.readOnly).toBe(false);
  setText(dock, 'Send while edit is unknown'); send(dock);
  await waitFor(() => launch.mock.calls.length === 1);
  expect(launch.mock.calls[0]![0].prompt).toBe('Send while edit is unknown');
  expect(edit).toHaveBeenCalledTimes(1);
  const inline = surface.querySelector<HTMLElement>('[data-flower-message-editing]')!;
  const frozenField = inline.querySelector('textarea');
  send(inline); await waitFor(() => edit.mock.calls.length === 2);
  expect(surface.querySelector('[data-flower-message-editing] textarea')).toBe(frozenField);
  expect(edit.mock.calls[1]).toEqual(edit.mock.calls[0]);
  expect(inline.querySelector<HTMLTextAreaElement>('textarea')!.readOnly).toBe(true);
  setText(dock, 'Typed during retry'); ordinary.setSelectionRange(3, 8);
  settle(); await waitFor(() => !surface.querySelector('[data-flower-message-editing]'));
  expect(dock.querySelector('textarea')).toBe(ordinary);
  expect(ordinary.value).toBe('Typed during retry');
  expect([ordinary.selectionStart, ordinary.selectionEnd]).toEqual([3, 8]);
 });

 it('keeps file references and newly uploaded attachments with their own input', async () => {
  const capability = { model_id: 'openai/gpt-5.2', revision: 'dual', enabled: true, supports_long_text: true, max_attachments: 10, max_file_size_bytes: 1000000, max_total_size_bytes: 2000000, routes: { 'text/plain': 'tool_read' as const } };
  const edit = vi.fn(async (_thread: string, _input: FlowerMessageEditInput) => {});
  const preview = vi.fn<NonNullable<FlowerSurfaceAdapter['loadStagedAttachmentPreview']>>(async () => new Blob(['Preview'], { type: 'text/plain' }));
  const scopes = vi.fn(async (targetID?: string) => ({ staging_scope_id: crypto.randomUUID(), target_id: targetID!, capability: 'secret', expires_at_unix_ms: Date.now() + 60000 }));
  const { surface } = await mount({ editLastMessage: edit, loadAttachmentCapability: async () => capability, createAttachmentStagingScope: scopes,
   uploadAttachment: async ({ file }) => ({ attachment_id: file.name, name: file.name, mime_type: file.type, size_bytes: file.size, digest_sha256: 'b'.repeat(64), locator: 'staged', source: 'file' as const, capability_revision: capability.revision }),
   loadStagedAttachmentPreview: preview,
   listWorkingDirectoryEntries: async ({ path }) => path === '/workspace' ? [{ name: 'main.ts', path: '/workspace/main.ts', isDirectory: false, modifiedAt: 2 }, { name: 'src', path: '/workspace/src', isDirectory: true, modifiedAt: 1 }] : [],
  });
  const dock = surface.querySelector<HTMLElement>('.flower-chat-bottom-dock')!;
  setText(dock, 'Ordinary draft'); await open(surface);
  const inline = surface.querySelector<HTMLElement>('[data-flower-message-editing]')!;
  for (const [scope, text, name] of [[dock, 'Next @main', 'ordinary.txt'], [inline, 'Edit @src', 'edit.txt']] as const) {
   setText(scope, text);
   await waitFor(() => !!document.querySelector('.flower-composer-reference-option'));
   await userEvent.keyboard('[Enter]');
   await waitFor(() => scope.querySelectorAll('.flower-composer-reference-chip').length === (scope === dock ? 1 : 2));
   const picker = scope.querySelector<HTMLInputElement>('input[type="file"]')!;
   Object.defineProperty(picker, 'files', { configurable: true, value: [new File(['test'], name, { type: 'text/plain' })] });
   picker.dispatchEvent(new Event('change', { bubbles: true }));
   await waitFor(() => !!scope.querySelector('[data-attachment-status="staged_ready"]'));
   scope.querySelector<HTMLButtonElement>('.flower-attachment-preview-trigger')!.click();
   await waitFor(() => preview.mock.calls.length === (scope === dock ? 1 : 2));
   expect(preview.mock.calls.at(-1)).toEqual([expect.objectContaining({ attachment_id: name }), await scopes.mock.results[scope === dock ? 0 : 1]!.value, expect.any(AbortSignal)]);
   document.querySelector<HTMLButtonElement>('.flower-attachment-preview-window [aria-label="Close"]')!.click();
  }
  expect(dock.textContent).toContain('main.ts'); expect(dock.textContent).not.toContain('Captured context'); expect(dock.textContent).not.toContain('edit.txt');
  expect(inline.textContent).toContain('src'); expect(inline.textContent).not.toContain('ordinary.txt');
  setText(dock, 'Preserve bottom resources');
  setText(inline, 'Replace with edit resources'); send(inline);
  await waitFor(() => edit.mock.calls.length === 1);
  expect(edit.mock.calls[0]![1]).toMatchObject({ prompt: 'Replace with edit resources', attachment_ids: ['edit.txt'], retained_reference_ids: ['ref-old'], context_action: { context: [{ kind: 'file_path', path: '/workspace/src', is_directory: true }] }, staging_scope: { staging_scope_id: (await scopes.mock.results[1]!.value).staging_scope_id } });
  await waitFor(() => !inline.isConnected);
  expect(dock.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('Preserve bottom resources');
  expect(dock.textContent).toContain('ordinary.txt'); expect(dock.textContent).toContain('main.ts');
 });

 it('adds sidebar thread references to the last focused input', async () => {
  const other = thread({ thread_id: 'other', title: 'Related conversation', model_id: 'openai/gpt-5.2' });
  const { surface } = await mount({ listThreads: async () => [initial, other] });
  await page.viewport(1280, 800);
  const dock = surface.querySelector<HTMLElement>('.flower-chat-bottom-dock')!;
  setText(dock, 'Ordinary draft'); await open(surface);
  const inline = surface.querySelector<HTMLElement>('[data-flower-message-editing]')!;
  const field = setText(inline, 'Revision with context');
  const reference = async () => {
   await userEvent.click(surface.querySelector<HTMLButtonElement>('[data-thread-id="other"] .flower-thread-card-menu-button')!);
   await waitFor(() => !!document.querySelector('[role="menuitem"]'));
   const action = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(button => button.textContent?.includes('Reference'))!;
   expect(action.getAttribute('aria-disabled')).not.toBe('true');
   await userEvent.click(action);
  };
  await reference();
  await waitFor(() => !!inline.querySelector('[data-reference-kind="thread"]'));
  expect(dock.querySelector('[data-reference-kind="thread"]')).toBeNull();
  expect(field.value).toBe('Revision with context');
  await waitFor(() => document.activeElement === field);
  const ordinary = setText(dock, 'Ordinary with its own context');
  await reference();
  await waitFor(() => !!dock.querySelector('[data-reference-kind="thread"]'));
  expect(inline.querySelectorAll('[data-reference-kind="thread"]')).toHaveLength(1);
  await waitFor(() => document.activeElement === ordinary);
  inline.querySelector<HTMLButtonElement>('[data-flower-message-edit-cancel]')!.click();
  expect(dock.querySelector('[data-reference-kind="thread"]')).not.toBeNull();
 });

 it.each(['file', 'paste', 'drop'] as const)('retries an inline %s upload in its original scope without touching the bottom draft', async source => {
  const capability = { model_id: 'openai/gpt-5.2', revision: 'retry', enabled: true, supports_long_text: true, max_attachments: 10, max_file_size_bytes: 1000000, max_total_size_bytes: 2000000, routes: { 'text/plain': 'tool_read' as const } };
  const scopes = vi.fn(async (targetID?: string) => ({ staging_scope_id: 'edit-retry', target_id: targetID!, capability: 'secret', expires_at_unix_ms: Date.now() + 60000 }));
  const upload = vi.fn<NonNullable<FlowerSurfaceAdapter['uploadAttachment']>>(async input => ({ attachment_id: 'retry.txt', name: input.file.name, mime_type: input.file.type, size_bytes: input.file.size, digest_sha256: 'b'.repeat(64), locator: 'staged', source: input.source, capability_revision: capability.revision }))
   .mockRejectedValueOnce(new Error('Upload interrupted'));
  const { surface } = await mount({ loadAttachmentCapability: async () => capability, createAttachmentStagingScope: scopes, uploadAttachment: upload });
  const dock = surface.querySelector<HTMLElement>('.flower-chat-bottom-dock')!;
  const ordinary = setText(dock, 'My other draft'); await open(surface);
  const inline = surface.querySelector<HTMLElement>('[data-flower-message-editing]')!;
  const field = setText(inline, 'Edit draft');
  const picker = inline.querySelector<HTMLInputElement>('input[type="file"]')!;
  picker.dispatchEvent(new Event('change', { bubbles: true }));
  expect(scopes).not.toHaveBeenCalled();
  const transfer = new DataTransfer(); transfer.items.add(new File(['data'], 'retry.txt', { type: 'text/plain' }));
  if (source === 'file') { Object.defineProperty(picker, 'files', { configurable: true, value: transfer.files }); picker.dispatchEvent(new Event('change', { bubbles: true })); }
  else if (source === 'paste') field.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
  else inline.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
  await waitFor(() => !!inline.querySelector('[data-attachment-status="upload_error"]'));
  inline.querySelector<HTMLButtonElement>('[data-attachment-status="upload_error"] [aria-label="Retry upload"]')!.click();
  await waitFor(() => !!inline.querySelector('[data-attachment-status="staged_ready"]'));
  expect(upload).toHaveBeenCalledTimes(2); expect(scopes).toHaveBeenCalledTimes(1);
  expect(upload.mock.calls[1]![0].staging_scope).toEqual(upload.mock.calls[0]![0].staging_scope);
  expect(upload.mock.calls[1]![0].source).toBe(source);
  expect(dock.querySelector('.flower-attachment-item')).toBeNull(); expect(ordinary.value).toBe('My other draft');
 });

 it('does not move focus back after an inline file picker returns to another input', async () => {
  const capability = { model_id: 'openai/gpt-5.2', revision: 'picker', enabled: true, supports_long_text: true, max_attachments: 10, max_file_size_bytes: 1000000, max_total_size_bytes: 2000000, routes: { 'text/plain': 'tool_read' as const } };
  const { surface } = await mount({ loadAttachmentCapability: async () => capability,
   uploadAttachment: async ({ file }) => ({ attachment_id: file.name, name: file.name, mime_type: file.type, size_bytes: file.size, digest_sha256: 'b'.repeat(64), locator: 'staged', source: 'file' as const, capability_revision: capability.revision }),
  });
  await open(surface);
  const inline = surface.querySelector<HTMLElement>('[data-flower-message-editing]')!;
  const picker = inline.querySelector<HTMLInputElement>('input[type="file"]')!;
  const openPicker = vi.spyOn(picker, 'click').mockImplementation(() => {});
  onTestFinished(() => openPicker.mockRestore());
  const trigger = inline.querySelector<HTMLButtonElement>('.flower-composer-attachment-button')!;
  trigger.focus(); trigger.click(); expect(openPicker).toHaveBeenCalledOnce();
  const ordinary = setText(surface.querySelector<HTMLElement>('.flower-chat-bottom-dock')!, 'Continue typing here');
  ordinary.setSelectionRange(1, 6);
  Object.defineProperty(picker, 'files', { configurable: true, value: [new File(['data'], 'edit-only.txt', { type: 'text/plain' })] });
  picker.dispatchEvent(new Event('change', { bubbles: true }));
  await waitFor(() => !!inline.querySelector('[data-attachment-status="staged_ready"]'));
  expect(document.activeElement).toBe(ordinary);
  expect([ordinary.selectionStart, ordinary.selectionEnd]).toEqual([1, 6]);
  expect(surface.querySelector('.flower-chat-bottom-dock .flower-attachment-item')).toBeNull();
 });

 it('keeps asynchronous long-paste conversion and restore scoped to the inline input', async () => {
  const payload = 'Long captured text.\n'.repeat(3000);
  const capability = { model_id: 'openai/gpt-5.2', revision: 'long-paste', enabled: true, supports_long_text: true, max_attachments: 10, max_file_size_bytes: 1000000, max_total_size_bytes: 2000000, routes: { 'text/plain': 'tool_read' as const } };
  let finish!: () => void;
  const upload = vi.fn<NonNullable<FlowerSurfaceAdapter['uploadAttachment']>>(async input => {
   await new Promise<void>(resolve => { finish = resolve; });
   return { attachment_id: 'pasted', name: input.file.name, mime_type: input.file.type, size_bytes: input.file.size, digest_sha256: 'a'.repeat(64), locator: 'staged', source: input.source, capability_revision: capability.revision };
  });
  const { surface } = await mount({ loadAttachmentCapability: async () => capability, uploadAttachment: upload });
  const dock = surface.querySelector<HTMLElement>('.flower-chat-bottom-dock')!;
  const ordinary = setText(dock, 'Keep the next draft');
  await open(surface);
  const inline = surface.querySelector<HTMLElement>('[data-flower-message-editing]')!;
  const field = setText(inline, 'Edit prefix: ');
  const data = new DataTransfer(); data.setData('text/plain', payload);
  field.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
  await waitFor(() => upload.mock.calls.length === 1);
  expect(field.value).toBe('Edit prefix: ' + payload);
  expect(inline.querySelector<HTMLButtonElement>('.flower-composer-submit')!.disabled).toBe(true);
  setText(dock, 'Typing while the edit uploads'); ordinary.setSelectionRange(2, 5);
  finish(); await waitFor(() => field.value === 'Edit prefix: ');
  expect(dock.querySelector('.flower-attachment-item')).toBeNull();
  expect(document.activeElement).toBe(ordinary);
  expect([ordinary.selectionStart, ordinary.selectionEnd]).toEqual([2, 5]);
  const restore = inline.querySelector<HTMLButtonElement>('[aria-label="Restore to editor"]')!;
  expect(restore).not.toBeNull(); restore.click();
  await waitFor(() => field.value === 'Edit prefix: ' + payload);
  expect(inline.querySelector('.flower-attachment-item')).toBeNull();
  expect(ordinary.value).toBe('Typing while the edit uploads');
 });

 it.each([
  { width: 900, input: 'mouse', resources: false },
  { width: 390, input: 'mouse', resources: false },
  { width: 390, input: 'touch', resources: false },
  { width: 900, input: 'keyboard', resources: false },
  { width: 390, input: 'keyboard', resources: true },
 ] as const)('keeps content above the editor fixed at $width px with $input and resources=$resources', async ({ width, input, resources }) => {
  if (input === 'touch') {
   const touch = commands as unknown as { emulateTouchInput: (enabled: boolean) => Promise<void> };
   await touch.emulateTouchInput(true);
   onTestFinished(() => touch.emulateTouchInput(false));
  }
  const current = { ...view().current!, items: [
   { id: 'user:earlier', turn_id: 'earlier', run_id: 'earlier-run', ordinal: 1, kind: 'user' as const, text: 'Explain this project' },
   { id: 'answer:earlier', turn_id: 'earlier', run_id: 'earlier-run', ordinal: 2, kind: 'assistant' as const, text: Array.from({ length: 18 }, (_, i) => `Earlier paragraph ${i + 1}: Keep this reading position stable.`).join('\n\n') },
   { ...view().current!.items![0]!, ordinal: 3 },
   { id: 'answer:old', turn_id: 'old', run_id: 'old-run', ordinal: 4, kind: 'assistant' as const, text: 'A short reply below the editable input.' },
  ] };
  const prepared = resources ? { ...draft, prompt: 'Complete canonical input\n'.repeat(30), attachments: [{ attachment_id: 'file', thread_id: 'edit-message', turn_id: 'old', name: 'notes.txt', mime_type: 'text/plain', size_bytes: 4 }] } : draft;
  const { surface } = await mount({ prepareMessageEdit: async () => prepared, loadThread: async () => ({ current, thread: applyFlowerRuntimeCurrentView(initial, current) }) });
  await page.viewport(width, 800);
  setText(surface, 'Keep my ordinary draft.\n'.repeat(8));
  const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  for (let i = 0; i < 12; i++) await frame();
  const viewport = surface.querySelector<HTMLElement>('.flower-chat-transcript')!;
  const row = surface.querySelector<HTMLElement>('[data-flower-message-id="user:old"]')!;
  const wheel = commands as unknown as { wheelScrollRegion: (input: { regionSelector: string; deltaY: number; preserveScroll: boolean }) => Promise<unknown> };
  await wheel.wheelScrollRegion({ regionSelector: '.flower-chat-transcript', deltaY: 10000, preserveScroll: true });
  for (let i = 0; i < 4; i++) await frame();
  const above = [...surface.querySelectorAll<HTMLElement>('[data-flower-message-id="answer:earlier"] p')].at(-1)!;
  expect(viewport.scrollTop).toBeGreaterThan(0);
  expect(above.getBoundingClientRect().bottom).toBeGreaterThan(viewport.getBoundingClientRect().top);
  const ordinary = surface.querySelector<HTMLTextAreaElement>('.flower-chat-bottom-dock textarea')!;
  const dock = surface.querySelector<HTMLElement>('.flower-chat-bottom-dock')!;
  const initialPosition = { above: above.getBoundingClientRect().top, row: row.getBoundingClientRect().top, dock: dock.getBoundingClientRect().top, dockHeight: dock.getBoundingClientRect().height, viewport: viewport.clientHeight };
  let maximumDrift = 0;
  for (let cycle = 0; cycle < 2; cycle++) {
   for (const opening of [true, false]) {
    const samples: { above: number; row: number; scroll: number; viewport: number; dock: number; dockHeight: number }[] = [];
    const sample = () => samples.push({ above: above.getBoundingClientRect().top - initialPosition.above, row: row.getBoundingClientRect().top - initialPosition.row, scroll: viewport.scrollTop, viewport: viewport.clientHeight, dock: dock.getBoundingClientRect().top - initialPosition.dock, dockHeight: dock.getBoundingClientRect().height - initialPosition.dockHeight });
    const collecting = (async () => { for (let i = 0; i < 18; i++) { await frame(); sample(); } })();
    const selector = opening ? '[data-flower-message-edit="user:old"]' : '[data-flower-message-edit-cancel]';
    if (input === 'keyboard') {
     if (opening) row.querySelector<HTMLButtonElement>(selector)!.focus({ preventScroll: true });
     await userEvent.keyboard(opening ? '[Enter]' : '[Escape]');
    } else {
     const bounds = row.querySelector<HTMLElement>(selector)!.getBoundingClientRect();
     expect(bounds.top).toBeGreaterThanOrEqual(viewport.getBoundingClientRect().top);
     expect(bounds.bottom).toBeLessThanOrEqual(viewport.getBoundingClientRect().bottom);
     await (commands as unknown as { clickVisibleControl: (selector: string, input: 'mouse' | 'touch') => Promise<void> }).clickVisibleControl(selector, input);
    }
    await collecting;
    maximumDrift = Math.max(maximumDrift, ...samples.flatMap(value => [Math.abs(value.above), Math.abs(value.row)]));
    expect(samples, JSON.stringify({ width, input, resources, cycle, opening, samples })).toSatisfy((values: typeof samples) => values.every(value => Math.abs(value.above) <= 1 && Math.abs(value.row) <= 1 && Math.abs(value.dock) <= 1 && Math.abs(value.dockHeight) <= 1 && value.viewport === initialPosition.viewport));
    expect(dock.querySelector('textarea')).toBe(ordinary);
    expect(ordinary.value).toBe('Keep my ordinary draft.\n'.repeat(8));
    if (opening) {
     expect(row.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe(prepared.prompt);
     expect(row.textContent).toContain('Captured context');
     if (resources) expect(row.textContent).toContain('notes.txt');
    }
    if (cycle === 0 && input === 'mouse') await page.screenshot({ element: surface, path: `__screenshots__/flower-edit-stable-${width}-${opening ? 'open' : 'cancel'}.png` });
    expect(document.activeElement).toBe(row.querySelector(opening ? 'textarea' : '[data-flower-message-edit]'));
   }
  }
  expect(surface.querySelector<HTMLTextAreaElement>('.flower-chat-bottom-dock textarea')?.value).toBe('Keep my ordinary draft.\n'.repeat(8));
  console.info('Redi edit stability', JSON.stringify({ width, input, resources, frames: 72, maximumDrift }));
 });

 it.each([900, 390])('opens the complete prepared input immediately at %ipx without another network read', async width => {
  const complete = { ...draft, prompt: 'Complete canonical input\n'.repeat(30), attachments: [{ attachment_id: 'file', thread_id: 'edit-message', turn_id: 'old', name: 'notes.txt', mime_type: 'text/plain', size_bytes: 4 }] };
  const prepare = vi.fn(async () => complete);
  const { surface } = await mount({ prepareMessageEdit: prepare });
  await page.viewport(width, 800);
  const reads = prepare.mock.calls.length;
  // Any extra read hangs: a visible edit action already has the full canonical input.
  prepare.mockImplementation(() => new Promise(() => {}));
  setText(surface, 'Independent draft');
  surface.querySelector<HTMLButtonElement>('[data-flower-message-edit="user:old"]')!.click();
  const field = surface.querySelector<HTMLTextAreaElement>('[data-flower-message-id="user:old"] textarea');
  expect(field).not.toBeNull();
  expect(field!.value).toBe(complete.prompt);
  expect(prepare).toHaveBeenCalledTimes(reads);
  expect(surface.querySelector('[data-flower-message-editing]')!.textContent).toContain('notes.txt');
  expect(surface.querySelector('[data-flower-message-editing]')!.textContent).toContain('Captured context');
  await Promise.resolve();
  expect(document.activeElement).toBe(field);
  await new Promise(resolve => requestAnimationFrame(resolve));
  const height = field!.getBoundingClientRect().height;
  expect(height).toBeGreaterThan(24);
  expect(field!.scrollHeight).toBeGreaterThan(height);
  await new Promise(resolve => requestAnimationFrame(resolve));
  expect(field!.getBoundingClientRect().height).toBe(height);
  field!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(surface.querySelector<HTMLTextAreaElement>('.flower-chat-bottom-dock textarea')?.value).toBe('Independent draft');
 });

 it('uses matching copy, edit and version controls with mobile touch targets', async () => {
  const { surface } = await mount({ prepareMessageEdit: async () => ({ ...draft, revision_request_key: 'previous' }), loadMessageEditHistory: vi.fn() });
  const actions = surface.querySelector<HTMLElement>('.flower-message-action-row-user')!;
  const buttons = [...actions.querySelectorAll<HTMLButtonElement>('button')];
  expect(buttons).toHaveLength(4);
  const visual = (button: HTMLButtonElement) => {
   const style = getComputedStyle(button);
   const icon = getComputedStyle(button.querySelector('svg')!);
   return { width: style.width, height: style.height, color: style.color, opacity: style.opacity, border: style.border, radius: style.borderRadius, background: style.backgroundColor, iconWidth: icon.width, iconHeight: icon.height, stroke: icon.strokeWidth };
  };
  // mount prepares via keyboard focus; compare all buttons in the same idle state.
  buttons[0]!.blur();
  await vi.waitFor(() => { for (const button of buttons.slice(1)) expect(visual(button)).toEqual(visual(buttons[0]!)); });
  buttons[1]!.focus({ preventScroll: true });
  expect(getComputedStyle(buttons[1]!).outlineStyle).toBe('solid');
  buttons[1]!.blur();
  await page.screenshot({ element: surface, path: '__screenshots__/flower-message-actions-desktop.png' });
  await page.viewport(375, 844);
  const rects = [...buttons, actions.querySelector('time')!].map(el => el.getBoundingClientRect());
  expect(Math.max(...rects.map(r => r.top))).toBeLessThan(Math.min(...rects.map(r => r.bottom)));
  expect(Math.min(...rects.map(r => r.left))).toBeGreaterThanOrEqual(0);
  expect(Math.max(...rects.map(r => r.right))).toBeLessThanOrEqual(375);
  for (const button of buttons) {
   expect(button.getBoundingClientRect().width).toBeGreaterThanOrEqual(44);
   expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  }
  await page.screenshot({ element: surface, path: '__screenshots__/flower-message-actions-mobile.png' });
 });

 it.each(['no-preference', 'reduce'] as const)('reveals an immediately usable editor with %s motion', async reducedMotion => {
  const media = commands as unknown as { emulateMediaPreferences: (value: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void> };
  await media.emulateMediaPreferences({ reducedMotion });
  onTestFinished(() => media.emulateMediaPreferences({ reducedMotion: 'no-preference' }));
  const { surface } = await mount();
  surface.querySelector<HTMLButtonElement>('[data-flower-message-edit="user:old"]')!.click();
  await Promise.resolve();
  const editor = surface.querySelector<HTMLElement>('[data-flower-message-editing]')!;
  expect(editor).not.toBeNull();
  const field = editor.querySelector<HTMLTextAreaElement>('textarea')!;
  expect(document.activeElement).toBe(field);
  expect(field.disabled || field.readOnly).toBe(false);
  const motion = getComputedStyle(editor);
  expect(motion.transitionProperty).toBe(reducedMotion === 'reduce' ? 'none' : 'opacity');
  expect(motion.transitionDuration).toBe(reducedMotion === 'reduce' ? '0s' : '0.12s');
  expect(Number(motion.opacity)).toBeGreaterThanOrEqual(0.85);
  expect(motion.transform).toBe('none');
  const arrival = editor.getAnimations()[0];
  if (arrival) expect(arrival.effect?.getTiming().duration).toBe(120);
  setText(editor, 'Typing before the transition finishes');
  if (arrival) expect(editor.getAnimations()[0]).toBe(arrival);
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(field.value).toBe('Typing before the transition finishes');
  expect(editor.getBoundingClientRect().height).toBeGreaterThan(0);
 });

 it('settles editor motion during direct manipulation without replacing the input', async () => {
  const { surface } = await mount();
  document.documentElement.setAttribute('data-floe-hot-interaction', 'resize');
  onTestFinished(() => document.documentElement.removeAttribute('data-floe-hot-interaction'));
  await Promise.resolve();
  await open(surface);
  const editor = surface.querySelector<HTMLElement>('[data-flower-message-editing]')!;
  const field = setText(editor, 'Keep typing');
  expect(getComputedStyle(editor).transitionProperty).toBe('none');
  expect(document.activeElement).toBe(field);
  expect(field.value).toBe('Keep typing');
  document.documentElement.removeAttribute('data-floe-hot-interaction');
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(getComputedStyle(editor).opacity).toBe('1');
  expect(editor.getAnimations()).toHaveLength(0);
  expect(editor.querySelector('textarea')).toBe(field);
 });

 it('submits the prepared source authority and keeps the draft when that source is stale', async () => {
  const prepare = vi.fn(async () => draft);
  const edit = vi.fn(async (_thread: string, _input: FlowerMessageEditInput) => { throw flowerTurnAdmissionError('rejected', new Error('Source changed')); });
  const { surface } = await mount({ prepareMessageEdit: prepare, editLastMessage: edit });
  const reads = prepare.mock.calls.length;
  // The server has moved on since eligibility. Only Send decides admission.
  prepare.mockResolvedValue({ ...draft, item_id: 'user:new', input_fingerprint: 'b'.repeat(64) });
  await open(surface); setText(surface, 'My correction'); send(surface);
  await waitFor(() => surface.textContent!.includes('Source changed'));
  expect(prepare).toHaveBeenCalledTimes(reads);
  expect(edit.mock.calls[0]![1]).toMatchObject({ item_id: draft.item_id, storage_generation: draft.storage_generation, expected_input_fingerprint: draft.input_fingerprint, prompt: 'My correction', retained_reference_ids: ['ref-old'] });
  expect(surface.querySelector<HTMLTextAreaElement>('[data-flower-message-editing] textarea')?.value).toBe('My correction');
  expect(surface.querySelector<HTMLTextAreaElement>('[data-flower-message-editing] textarea')?.readOnly).toBe(false);
 });

 it('opens without stopping, preserves the ordinary draft and cancels with Escape', async () => {
  const { surface, stop } = await mount({}, true);
  const ordinary = setText(surface, 'Unsent next message'); await open(surface);
  expect(stop).not.toHaveBeenCalled();
  const row = surface.querySelector('[data-flower-message-id="user:old"]')!;
  expect(row.querySelector('textarea')).not.toBeNull();
  expect(row.querySelector('textarea')!.value).toBe('Original input');
  expect(surface.querySelector('.flower-chat-bottom-dock textarea')).toBe(ordinary);
  expect(ordinary.value).toBe('Unsent next message');
  expect(ordinary.disabled || ordinary.readOnly).toBe(false);
  expect(document.activeElement).toBe(row.querySelector('textarea'));
  expect(surface.querySelector('[data-flower-message-editing]')!.querySelector('h1,h2,h3,.flower-message-edit-notice')).toBeNull();
  expect(surface.textContent).toContain('Captured context');
  const field = setText(surface, 'Changed draft');
  field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await waitFor(() => !surface.querySelector('[data-flower-message-editing]'));
  expect(surface.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!.value).toBe('Unsent next message');
  expect(stop).not.toHaveBeenCalled();
  await waitFor(() => document.activeElement === row.querySelector('[data-flower-message-edit]'));
 });
 it('sends a frozen complete input, handles active turns, and restores the ordinary draft', async () => {
  const edit = vi.fn(async (_thread: string, _input: FlowerMessageEditInput) => {});
  const { surface, stop } = await mount({ editLastMessage: edit }, true);
  setText(surface, 'Keep my draft'); await open(surface); setText(surface, '/goal literal replacement'); send(surface);
  await waitFor(() => edit.mock.calls.length === 1);
  const [threadID, input] = edit.mock.calls[0]!;
  expect(threadID).toBe('edit-message'); expect(input).toMatchObject({ storage_generation: 'generation', item_id: 'user:old', prompt: '/goal literal replacement', stop_active: true, retained_reference_ids: ['ref-old'] });
  expect(stop).not.toHaveBeenCalled();
  await waitFor(() => !surface.querySelector('[data-flower-message-editing]'));
  expect(surface.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!.value).toBe('Keep my draft');
 });
 it('freezes unknown submission and retries exactly the same request', async () => {
  const edit = vi.fn(async (_thread: string, _input: FlowerMessageEditInput) => {}).mockRejectedValueOnce(flowerTurnAdmissionError('unknown', new Error('lost response')));
  const { surface } = await mount({ editLastMessage: edit }); await open(surface); setText(surface, 'Replacement'); send(surface);
  await waitFor(() => surface.textContent!.includes('Submission could not be confirmed'));
  expect(surface.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!.readOnly).toBe(true);
  expect(surface.querySelector<HTMLButtonElement>('.flower-composer-reference-chip-remove')!.disabled).toBe(true);
  const field=surface.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;field.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  expect(surface.querySelector('[data-flower-message-editing]')).not.toBeNull();
  send(surface); await waitFor(() => edit.mock.calls.length === 2);
  expect(edit.mock.calls[1]).toEqual(edit.mock.calls[0]);
  await waitFor(() => !surface.querySelector('[data-flower-message-editing]'));
 });
 it('keeps IME Enter local and lets touch users view and reuse the previous version without running it', async () => {
  const edit = vi.fn(async () => {});
  const previous = { ...draft, prompt: 'Earlier input' };
  const { surface } = await mount({ prepareMessageEdit: async () => ({ ...draft, revision_request_key: 'edit-message:previous' }), editLastMessage: edit,
   loadMessageEditHistory: async () => ({ draft: previous, items: [{ id: 'earlier', turn_id: 'old', ordinal: 1, kind: 'user', text: 'Earlier input' }, { id: 'answer', turn_id: 'old', ordinal: 2, kind: 'assistant', text: 'Earlier reply' }] }) });
  await page.viewport(390, 844);
  surface.querySelector<HTMLButtonElement>('[aria-label="Previous version"]')!.click();
  await waitFor(() => !!document.querySelector('.flower-message-version-dialog'));
  expect(document.querySelector('.flower-message-version-dialog')!.textContent).toContain('Earlier reply');
  [...document.querySelectorAll<HTMLButtonElement>('.flower-message-version-dialog button')].find(button => button.textContent === 'Use this version')!.click();
  await waitFor(() => surface.querySelector<HTMLTextAreaElement>('.flower-composer textarea')?.value === 'Earlier input');
  expect(edit).not.toHaveBeenCalled();
  const field = setText(surface, '输入'); field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true })); expect(edit).not.toHaveBeenCalled();
  await page.screenshot({ element: surface, path: '__screenshots__/flower-message-edit-mobile.png' });
 });
 it('uses Enter to replace a waiting turn without answering its pending question',async()=>{
  const base=view(true);const current:FlowerThreadView['current']={...base.current!,interactions:[{id:'question',turn_id:'old',run_id:'old-run',kind:'input',input:{summary:'Choose',questions:[{id:'choice',prompt:'Choose',kind:'select_or_write',options:['One','Two']}]}}]};const waiting:FlowerThreadView={current,thread:applyFlowerRuntimeCurrentView(base.thread,current)};
  const edit=vi.fn(async()=>{}),answer=vi.fn(async()=>{throw new Error('edit must not answer a question');});
  const {surface}=await mount({loadThread:async()=>waiting,editLastMessage:edit,submitInput:answer});
  await open(surface);const field=setText(surface,'Revised request');field.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
  await waitFor(()=>edit.mock.calls.length===1);expect(answer).not.toHaveBeenCalled();
 });
 it('retains admitted attachments and lets users remove context before sending',async()=>{
  const edit=vi.fn(async(_thread:string,_input:FlowerMessageEditInput)=>{});
  const {surface}=await mount({prepareMessageEdit:async()=>({...draft,attachments:[{attachment_id:'image',thread_id:'edit-message',turn_id:'old',name:'diagram.png',mime_type:'image/png',size_bytes:4}]}),editLastMessage:edit});
  await open(surface);expect(surface.textContent).toContain('diagram.png');
  surface.querySelector<HTMLButtonElement>('.flower-composer-reference-chip-remove')!.click();
  await waitFor(()=>!surface.querySelector('.flower-composer-reference-chip-remove'));setText(surface,'Keep image');send(surface);
  await waitFor(()=>edit.mock.calls.length===1);expect(edit.mock.calls[0]![1]).toMatchObject({retained_attachment_ids:['image'],retained_reference_ids:[]});
 });
 it('keeps a delayed edit response scoped to its original thread',async()=>{
  let finish!:()=>void;const pending=new Promise<void>(resolve=>{finish=resolve;});
  const other=thread({thread_id:'other',title:'Other conversation',model_id:'openai/gpt-5.2'});
  const {surface}=await mount({listThreads:async()=>[initial,other],loadThread:async id=>id==='other'?liveBootstrap(other,2):view(),editLastMessage:async()=>pending});
  await open(surface);setText(surface,'Replacement');send(surface);
  surface.querySelector<HTMLButtonElement>('[data-thread-id="other"] .flower-thread-card-select-button')!.click();
  await waitFor(()=>surface.querySelector('[data-thread-id="other"]')?.getAttribute('data-flower-thread-active')==='true');
  await waitFor(()=>!surface.querySelector('[data-flower-message-editing]') && surface.querySelector<HTMLTextAreaElement>('.flower-composer textarea')?.disabled === false);
  const otherField=setText(surface,'Other draft');
  expect(otherField.value).toBe('Other draft');finish();
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  await waitFor(()=>!surface.querySelector('[data-flower-message-editing]'));
  expect(surface.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!.value).toBe('Other draft');
 });

 it('stages newly added attachments against the thread while preserving the edit identity',async()=>{
  const capability={model_id:'openai/gpt-5.2',revision:'edit-capability',enabled:true,supports_long_text:true,max_attachments:10,max_file_size_bytes:1000000,max_total_size_bytes:2000000,routes:{'text/plain':'tool_read' as const}};
  const scope=vi.fn(async(targetID?:string)=>({staging_scope_id:'edit-scope',target_id:targetID ?? '',capability:'secret',expires_at_unix_ms:Date.now()+60000}));
  const upload=vi.fn(async()=>({attachment_id:'added',name:'notes.txt',mime_type:'text/plain',size_bytes:4,digest_sha256:'b'.repeat(64),locator:'staged',source:'file' as const,capability_revision:capability.revision}));
  const edit=vi.fn(async(_thread:string,_input:FlowerMessageEditInput)=>{});
  const {surface}=await mount({loadAttachmentCapability:async()=>capability,createAttachmentStagingScope:scope,uploadAttachment:upload,editLastMessage:edit});
  await open(surface);
  const picker=composerScope(surface).querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(picker,'files',{configurable:true,value:[new File(['test'],'notes.txt',{type:'text/plain'})]});picker.dispatchEvent(new Event('change',{bubbles:true}));
  await waitFor(()=>!!surface.querySelector('[data-attachment-status="staged_ready"]'));send(surface);
  await waitFor(()=>edit.mock.calls.length===1);
  expect(scope).toHaveBeenCalledWith('edit-message', { kind: 'thread' });expect(upload).toHaveBeenCalledOnce();
  expect(edit.mock.calls[0]![1]).toMatchObject({item_id:'user:old',attachment_ids:['added'],retained_reference_ids:['ref-old'],staging_scope:{staging_scope_id:'edit-scope',target_id:'edit-message'}});
 });

 it('preserves ordinary attachments and releases only new edit uploads when cancelled', async () => {
  const capability = { model_id: 'openai/gpt-5.2', revision: 'edit-capability', enabled: true, supports_long_text: true, max_attachments: 10, max_file_size_bytes: 1000000, max_total_size_bytes: 2000000, routes: { 'text/plain': 'tool_read' as const } };
  const remove = vi.fn(async () => {}), release = vi.fn(async () => {}), edit = vi.fn(async () => {});
  const scopes = vi.fn(async (targetID?: string) => ({ staging_scope_id: crypto.randomUUID(), target_id: targetID!, capability: 'secret', expires_at_unix_ms: Date.now() + 60000 }));
  const { surface } = await mount({ loadAttachmentCapability: async () => capability,
   createAttachmentStagingScope: scopes,
   uploadAttachment: async ({ file }) => ({ attachment_id: file.name, name: file.name, mime_type: file.type, size_bytes: file.size, digest_sha256: 'b'.repeat(64), locator: 'staged', source: 'file' as const, capability_revision: capability.revision }),
   deleteStagedAttachment: remove, releaseAttachmentStagingScope: release, editLastMessage: edit,
  });
  const add = async (name: string) => {
   const picker = composerScope(surface).querySelector<HTMLInputElement>('input[type="file"]')!;
   Object.defineProperty(picker, 'files', { configurable: true, value: [new File(['test'], name, { type: 'text/plain' })] });
   picker.dispatchEvent(new Event('change', { bubbles: true }));
   await waitFor(() => [...composerScope(surface).querySelectorAll('[data-attachment-status="staged_ready"]')].some(item => item.textContent?.includes(name)));
  };
  setText(surface, 'Next draft'); await add('ordinary.txt'); await open(surface); await add('edit.txt');
  surface.querySelector<HTMLButtonElement>('[data-flower-message-edit-cancel]')!.click();
  await vi.waitFor(() => expect(release).toHaveBeenCalledTimes(1));
  expect(scopes).toHaveBeenCalledTimes(2);
  expect(release).toHaveBeenCalledWith(await scopes.mock.results[1]!.value);
  expect(release).not.toHaveBeenCalledWith(await scopes.mock.results[0]!.value);
  expect(remove).not.toHaveBeenCalled();
  expect(surface.querySelector('.flower-chat-bottom-dock')!.textContent).toContain('ordinary.txt');
  expect(surface.querySelector<HTMLTextAreaElement>('.flower-chat-bottom-dock textarea')!.value).toBe('Next draft');
  expect(edit).not.toHaveBeenCalled();
 });

 it('retains the inline editor when canonical replacement arrives before an unknown response', async () => {
  await page.viewport(900, 800);
  const events: FlowerLiveStreamEnvelope[] = [];
  let wake: (() => void) | undefined;
  let reject!: (error: unknown) => void;
  const pending = new Promise<void>((_resolve, fail) => { reject = fail; });
  let current = view().current!;
  const edit = vi.fn(async (_thread: string, _input: FlowerMessageEditInput) => {}).mockImplementationOnce(() => pending);
  const runtime: FlowerSurfaceAdapter = { ...adapter(true),
   loadSettings: async () => withModelDirectoryFixture(await adapter(true).loadSettings()),
   listThreads: async () => [initial], loadThread: async () => ({ current, thread: applyFlowerRuntimeCurrentView(initial, current) }),
   prepareMessageEdit: async () => draft, editLastMessage: edit,
   async *connectLiveStream({ signal }) {
    yield { schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [initial] };
    const abort = () => wake?.(); signal.addEventListener('abort', abort, { once: true });
    try { while (!signal.aborted) {
     const event = events.shift(); if (event) yield event; else await new Promise<void>(resolve => { wake = resolve; });
    } } finally { signal.removeEventListener('abort', abort); }
   },
  };
  const surface = document.createElement('div'); surface.style.height = '760px'; document.body.append(surface);
  const dispose = render(() => <FloeConfigProvider><LayoutProvider><FlowerSurface adapter={runtime} draftCoordinator={createFlowerComposerDraftCoordinator()} notify={notification => { throw new Error(notification.message); }} /></LayoutProvider></FloeConfigProvider>, surface);
  onTestFinished(() => { dispose(); surface.remove(); });
  await waitFor(() => !!surface.querySelector('[data-thread-id="edit-message"] button'));
  surface.querySelector<HTMLButtonElement>('[data-thread-id="edit-message"] button')!.click();
  await waitFor(() => !!surface.querySelector('[data-flower-message-id="user:old"] .flower-message-copy-button-user'));
  surface.querySelector<HTMLButtonElement>('[data-flower-message-id="user:old"] .flower-message-copy-button-user')!.focus();
  await waitFor(() => !!surface.querySelector('[data-flower-message-edit="user:old"][aria-busy="false"]'));
  setText(surface, 'Ordinary draft'); await open(surface); setText(surface, 'Replacement'); send(surface);
  await waitFor(() => edit.mock.calls.length === 1);
  const key = edit.mock.calls[0]![1].client_request_id;
  current = { ...current, view_version: 3, turn_id: 'new', run_id: 'new-run', items: [{ id: `user:${key}`, ordinal: 2, kind: 'user', turn_id: 'new', run_id: 'new-run', text: 'Replacement' }] };
  events.push({ schema_version: 3, kind: 'thread.batch', thread_id: initial.thread_id, current }); wake?.();
  await waitFor(() => !!surface.querySelector(`[data-flower-message-id="user:${key}"]`));
  expect(surface.querySelector<HTMLTextAreaElement>('[data-flower-message-editing] textarea')?.value).toBe('Replacement');
  reject(flowerTurnAdmissionError('unknown', new Error('Lost acknowledgement')));
  await waitFor(() => surface.textContent!.includes('Submission could not be confirmed'));
  send(surface); await waitFor(() => edit.mock.calls.length === 2);
  expect(edit.mock.calls[1]).toEqual(edit.mock.calls[0]);
  await waitFor(() => !surface.querySelector('[data-flower-message-editing]'));
  expect(surface.querySelector('[data-flower-message-id="user:old"]')).toBeNull();
  expect(surface.querySelector<HTMLTextAreaElement>('.flower-chat-bottom-dock textarea')!.value).toBe('Ordinary draft');
 });

 it('keeps a rejected draft editable at the source row', async () => {
  const edit = vi.fn(async () => {}).mockRejectedValueOnce(flowerTurnAdmissionError('rejected', new Error('Source changed')));
  const { surface } = await mount({ editLastMessage: edit });
  await open(surface); setText(surface, 'My revision'); send(surface);
  await waitFor(() => surface.textContent!.includes('Source changed'));
  const row = surface.querySelector<HTMLElement>('[data-flower-message-id="user:old"]')!;
  expect(row.querySelector<HTMLTextAreaElement>('textarea')!.readOnly).toBe(false);
  expect(row.querySelector<HTMLTextAreaElement>('textarea')!.value).toBe('My revision');
  expect(row.querySelector<HTMLButtonElement>('[data-flower-message-edit-cancel]')!.disabled).toBe(false);
 });

 it('previews and removes retained resources in place without changing the original on cancel', async () => {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64;
  const context = canvas.getContext('2d')!; context.fillStyle = '#39a'; context.fillRect(0, 0, 64, 64);
  const image = await new Promise<Blob>(resolve => canvas.toBlob(blob => resolve(blob!), 'image/png'));
  const attachment = { attachment_id: 'image', thread_id: 'edit-message', turn_id: 'old', name: 'diagram.png', mime_type: 'image/png', size_bytes: image.size, url: '/uploads/diagram.png' };
  const edit = vi.fn(async () => {}), remove = vi.fn(async () => {});
  const { surface } = await mount({ prepareMessageEdit: async () => ({ ...draft, attachments: [attachment] }),
   loadMessageAttachment: async () => image, deleteStagedAttachment: remove, editLastMessage: edit });
  setText(surface, 'Unsent draft'); await open(surface);
  const row = surface.querySelector<HTMLElement>('[data-flower-message-id="user:old"]')!;
  await waitFor(() => !!row.querySelector<HTMLImageElement>('.flower-attachment-item img')?.naturalWidth);
  row.querySelector<HTMLButtonElement>('.flower-attachment-preview-trigger')!.click();
  await waitFor(() => !!document.querySelector<HTMLImageElement>('.flower-attachment-preview-window img')?.naturalWidth);
  document.querySelector<HTMLButtonElement>('.flower-attachment-preview-window [aria-label="Close"]')!.click();
  row.querySelector<HTMLButtonElement>('.flower-composer-reference-chip-preview')!.click();
  await waitFor(() => document.body.textContent!.includes('Full captured body'));
  document.querySelector<HTMLButtonElement>('.flower-chat-context-preview-window [aria-label="Close"]')!.click();
  row.querySelector<HTMLButtonElement>('.flower-attachment-item [aria-label="Remove attachment"]')!.click();
  row.querySelector<HTMLButtonElement>('.flower-composer-reference-chip-remove')!.click();
  expect(row.querySelector('.flower-attachment-item')).toBeNull();
  expect(row.querySelector('.flower-composer-reference-chip')).toBeNull();
  row.querySelector<HTMLButtonElement>('[data-flower-message-edit-cancel]')!.click();
  await waitFor(() => !row.querySelector('textarea'));
  expect(surface.querySelector<HTMLTextAreaElement>('.flower-chat-bottom-dock textarea')!.value).toBe('Unsent draft');
  expect(edit).not.toHaveBeenCalled(); expect(remove).not.toHaveBeenCalled();
  await open(surface);
  expect(row.textContent).toContain('Captured context'); expect(row.querySelector('.flower-attachment-item')).not.toBeNull();
 });

 it.each([900, 390])('adds file and directory references at the source row at %ipx', async width => {
  const edit = vi.fn(async (_thread: string, _input: FlowerMessageEditInput) => {});
  const { surface } = await mount({ editLastMessage: edit,
   getWorkingDirectoryPathContext: async () => ({ agentHomePathAbs: '/workspace', homePathAbs: '/workspace', defaultRootId: 'workspace', roots: [{ id: 'workspace', label: 'Workspace', pathAbs: '/workspace', kind: 'workspace', permissions: { read: true, write: true } }] }),
   listWorkingDirectoryEntries: async () => [{ name: 'main.ts', path: '/workspace/main.ts', isDirectory: false, modifiedAt: 2 }, { name: 'src', path: '/workspace/src', isDirectory: true, modifiedAt: 1 }],
  });
  await page.viewport(width, 800);
  await open(surface);
  const row = surface.querySelector<HTMLElement>('[data-flower-message-id="user:old"]')!;
  for (const name of ['main', 'src']) {
   const field = setText(row, `Update @${name}`);
   await waitFor(() => !!document.querySelector('.flower-composer-reference-option'));
   const menu = document.querySelector<HTMLElement>('.flower-composer-reference-menu')!;
   expect(menu.getBoundingClientRect().left).toBeGreaterThanOrEqual(0);
   expect(menu.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
   await userEvent.keyboard('{Enter}');
   await waitFor(() => row.querySelectorAll('.flower-composer-reference-chip').length === (name === 'main' ? 2 : 3));
   expect(document.activeElement).toBe(field);
  }
  expect(edit).not.toHaveBeenCalled();
  setText(row, 'Update both'); send(row); await waitFor(() => edit.mock.calls.length === 1);
  expect(edit.mock.calls[0]![1]).toMatchObject({ retained_reference_ids: ['ref-old'], context_action: { context: [
   { kind: 'file_path', path: '/workspace/main.ts', is_directory: false }, { kind: 'file_path', path: '/workspace/src', is_directory: true },
  ] } });
 });

 it('keeps an edit at the original row across thread switches', async () => {
  const other = thread({ thread_id: 'other', title: 'Other conversation', model_id: 'openai/gpt-5.2' });
  const current = { ...view().current!, items: [...view().current!.items!, { id: 'answer:long', turn_id: 'old', run_id: 'old-run', ordinal: 2, kind: 'assistant' as const, text: 'Long response paragraph.\n\n'.repeat(60) }] };
  const history = vi.fn<NonNullable<FlowerSurfaceAdapter['loadHistory']>>(async (id, input) => {
   if (id === 'other') return liveBootstrap(other, 2);
   const window = input.anchor_id === draft.item_id
    ? { ...current, items: [current.items[0]!], window: { first_item_id: draft.item_id, last_item_id: draft.item_id, has_before: false, has_after: true } } : current;
   return { current: window, thread: applyFlowerRuntimeCurrentView(initial, window) };
  });
  const { surface } = await mount({ listThreads: async () => [initial, other], loadHistory: history, loadThread: async id => id === 'other' ? liveBootstrap(other, 2) : { current, thread: applyFlowerRuntimeCurrentView(initial, current) } });
  setText(surface, 'Next message'); await open(surface); setText(surface, 'Local revision');
  surface.querySelector<HTMLButtonElement>('[data-thread-id="other"] .flower-thread-card-select-button')!.click();
  await waitFor(() => !surface.querySelector('[data-flower-message-editing]'));
  setText(surface, 'Other draft');
  surface.querySelector<HTMLButtonElement>('[data-thread-id="edit-message"] .flower-thread-card-select-button')!.click();
  await waitFor(() => surface.querySelector<HTMLTextAreaElement>('[data-flower-message-id="user:old"] textarea')?.value === 'Local revision');
  expect(history.mock.calls.some(([id, input]) => id === 'edit-message' && input.anchor_id === draft.item_id && input.direction === 'around')).toBe(true);
  const resumed = surface.querySelector<HTMLElement>('[data-flower-message-editing]')!;
  await waitFor(() => resumed.getBoundingClientRect().top >= surface.querySelector('.flower-chat-transcript')!.getBoundingClientRect().top);
  expect(resumed.getBoundingClientRect().bottom).toBeLessThan(surface.querySelector('.flower-chat-transcript')!.getBoundingClientRect().bottom);
  surface.querySelector<HTMLButtonElement>('[data-flower-message-edit-cancel]')!.click();
  await waitFor(() => surface.querySelector<HTMLTextAreaElement>('.flower-chat-bottom-dock textarea')?.value === 'Next message');
 });

 it('keeps the source row in view above a long response and sizes the editor for desktop and mobile', async () => {
  let current: NonNullable<FlowerThreadView['current']> = { ...view().current!, items: [
   { id: 'user:earlier', turn_id: 'earlier', run_id: 'earlier-run', ordinal: 1, kind: 'user' as const, text: 'Summarize this project' },
   { id: 'answer:earlier', turn_id: 'earlier', run_id: 'earlier-run', ordinal: 2, kind: 'assistant' as const, text: 'The project contains a web application and an agent runtime.' },
   { ...view().current!.items![0]!, ordinal: 3 },
   { id: 'answer:old', turn_id: 'old', run_id: 'old-run', ordinal: 4, kind: 'assistant' as const, text: Array.from({ length: 30 }, (_, i) => `Paragraph ${i + 1}: A detailed explanation of the implementation and its validation.`).join('\n\n') },
  ] };
  const { surface } = await mount({ loadThread: async () => ({ current, thread: applyFlowerRuntimeCurrentView(initial, current) }),
   editLastMessage: async (_id, command) => {
    current = { ...current, view_version: 3, turn_id: 'new', run_id: 'new-run', items: [...current.items!.slice(0, 2),
     { id: 'user:edit-message:' + command.client_request_id, ordinal: 3, kind: 'user', turn_id: 'new', run_id: 'new-run', text: command.prompt },
     { id: 'answer:new', ordinal: 4, kind: 'assistant', turn_id: 'new', run_id: 'new-run', text: 'Replacement paragraph. '.repeat(130) }] };
   },
   prepareMessageEdit: async () => ({ ...draft, attachments: [{ attachment_id: 'file', thread_id: 'edit-message', turn_id: 'old', name: 'implementation-notes.txt', mime_type: 'text/plain', size_bytes: 400 }] }),
  });
  surface.style.height = '760px';
  const viewport = surface.querySelector<HTMLElement>('.flower-chat-transcript')!;
  const row = surface.querySelector<HTMLElement>('[data-flower-message-id="user:old"]')!;
  const wheel = commands as unknown as { wheelScrollRegion: (input: { regionSelector: string; deltaY: number; preserveScroll: boolean }) => Promise<unknown> };
  await wheel.wheelScrollRegion({ regionSelector: '.flower-chat-transcript', deltaY: -10000, preserveScroll: true });
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const before = row.getBoundingClientRect().top;
  expect(before).toBeGreaterThanOrEqual(viewport.getBoundingClientRect().top);
  expect(before).toBeLessThan(viewport.getBoundingClientRect().bottom - 100);
  await open(surface);
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(Math.abs(row.getBoundingClientRect().top - before)).toBeLessThanOrEqual(2);
  expect(row.querySelector('textarea')).toBe(document.activeElement);
  expect(viewport.scrollTop + viewport.clientHeight).toBeLessThan(viewport.scrollHeight - 100);
  const editor = row.querySelector<HTMLElement>('[data-flower-message-editing]')!;
  expect(editor.scrollWidth).toBeLessThanOrEqual(editor.clientWidth);
  expect(editor.querySelector('.flower-composer-controls-viewport')).toBeNull();
  await page.screenshot({ element: surface, path: '__screenshots__/flower-message-edit-desktop.png' });
  await page.viewport(390, 844); surface.style.height = '800px';
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(editor.scrollWidth).toBeLessThanOrEqual(editor.clientWidth);
  expect(editor.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
  expect(editor.querySelector<HTMLButtonElement>('.flower-composer-submit')!.offsetWidth).toBeGreaterThanOrEqual(44);
  expect(editor.querySelector<HTMLButtonElement>('[data-flower-message-edit-cancel]')!.offsetWidth).toBeGreaterThanOrEqual(44);
  expect(getComputedStyle(editor.querySelector('.flower-attachment-remove')!).opacity).toBe('1');
  await page.screenshot({ element: surface, path: '__screenshots__/flower-message-edit-mobile.png' });
  setText(surface, 'Resend from this row'); send(surface);
  await waitFor(() => !surface.querySelector('[data-flower-message-editing]'));
  await waitFor(() => !!viewport.querySelector('[data-flower-message-id="answer:new"]'));
  expect(viewport.querySelector('[data-flower-message-id="answer:old"]')).toBeNull();
  expect(viewport.querySelector('[data-flower-message-id^="user:edit-message:"]')?.textContent).toContain('Resend from this row');
  await waitFor(() => viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 5);
 });

});


describe('Redi edit read navigation ownership', () => {
 it('cancels superseded eligibility and never waits for it to reveal the destination', async () => {
  await page.viewport(900, 800);
  const other = thread({ thread_id: 'other', title: 'Other conversation', model_id: 'openai/gpt-5.2' });
  const reads: Array<{ id: string; signal?: AbortSignal; resolve: (draft: FlowerMessageEditDraft) => void }> = [];
  const surface = renderSurfaceWithAdapter({ ...adapter(true), loadSettings: async () => withModelDirectoryFixture(await adapter(true).loadSettings()),
   listThreads: async () => [initial, other], loadThread: async id => id === initial.thread_id ? view() : liveBootstrap(other, 2),
   prepareMessageEdit: (id: string, signal?: AbortSignal) => new Promise(resolve => reads.push({ id, signal, resolve })), editLastMessage: async () => {},
  });
  surface.style.height = '760px';
  await waitFor(() => !!surface.querySelector('[data-thread-id="edit-message"] button'));
  surface.querySelector<HTMLButtonElement>('[data-thread-id="edit-message"] .flower-thread-card-select-button')!.click();
  await vi.waitFor(() => expect(surface.querySelector('[data-flower-message-id="user:old"]'), 'source row revealed').not.toBeNull());
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(reads).toHaveLength(0);
  const actions = surface.querySelector<HTMLButtonElement>('[data-flower-message-id="user:old"] .flower-message-copy-button-user')!;
  actions.focus();
  await vi.waitFor(() => expect(reads.some(read => read.id === 'edit-message'), 'eligibility requested').toBe(true));
  const active = reads.filter(read => read.id === 'edit-message').at(-1)!;
  surface.querySelector<HTMLButtonElement>('[data-thread-id="other"] .flower-thread-card-select-button')!.click();
  await vi.waitFor(() => expect(surface.querySelector('[data-thread-id="other"]')?.getAttribute('data-flower-thread-active'), 'destination active').toBe('true'));
  expect(active.signal?.aborted).toBe(true);
  active.resolve(draft);
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(surface.querySelector('[data-flower-message-edit="user:old"]')).toBeNull();
 });
});

import { openReplyDetails, closeReplyDetails } from './flowerReplyOutcome.testHarness';
import '../index.css';
import './flower-feature.css';
import { watchSolidOwnership } from '../test/solidOwnership';
import { createSignal } from 'solid-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../flower_ui/src/copy';
import { createFlowerComposerDraftCoordinator } from '../../../../flower_ui/src';
import { createLocalizedFlowerSurfaceCopy } from '../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import { createI18nHelpers } from './i18n/createI18n';
import { loadEnvAppDictionary, type EnvAppTranslationKey } from './i18n/locales';
import type { FlowerLiveStreamConnectInput, FlowerLiveStreamEnvelope, FlowerSettingsDraft, FlowerSettingsSnapshot } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import { adapter, deferred, flush, disposeRenderedSurface, flowerSurfaceNotifications, liveBootstrap, openThreadStatus, renderSurfaceWithAdapterProps, renderSurfaceWithDraftCoordinator, settingsSnapshot, subagentSummary, subagentDetail, runtimeCurrentView, thread, waitFor } from './FlowerSurface.navigation.testHarness';

const copy = DEFAULT_FLOWER_SURFACE_COPY;
beforeEach(watchSolidOwnership);
beforeEach(() => page.viewport(1100, 900));
afterEach(() => vi.restoreAllMocks());

it.each([390, 1100])('inspects a terminal exit without mutating the failed turn at width %s', async width => {
  await page.viewport(width, 900);
  const code = 'floret_effect_outcome_unknown';
  const failed = thread({ status: 'failed', error: { code, message: 'Unconfirmed' } });
  const loadTurnError = vi.fn(async () => ({ code, message: 'Unconfirmed', terminal_exits: [{ process_id: 'process', exit_code: 7 }] }));
  const readTerminalProcess = vi.fn(async ({ after_seq }: { after_seq: number }) => ({ process_id: 'process', status: 'error', output: after_seq ? 'second page' : 'first page', first_seq: after_seq + 1, last_seq: after_seq + 1, latest_seq: 2, has_more: after_seq === 0 }));
  const view = liveBootstrap(failed);
  const base = { ...adapter(true), canMutate: false, listThreads: vi.fn(async () => [failed]), loadThread: vi.fn(async () => ({ ...view, thread: { ...failed, current_execution: { turn_id: 'turn-1', run_id: 'run-fixture', status: failed.status } }, current: { ...view.current!, run_id: 'run-fixture' } })), loadTurnError, readTerminalProcess };
  renderSurfaceWithAdapterProps(base, { focusThreadRequest: { request_id: 'inspect-result', thread_id: failed.thread_id } });
  const trigger = page.getByRole('button', { name: copy.chat.viewExecutionResult, exact: true });
  await expect.element(trigger).toBeVisible();
  expect(loadTurnError).not.toHaveBeenCalled(); expect(readTerminalProcess).not.toHaveBeenCalled();
  await userEvent.click(trigger);
  await expect.element(page.getByText('Exit code 7', { exact: true })).toBeVisible();
  await expect.element(page.getByText('first page', { exact: true })).toBeVisible();
  expect(loadTurnError).toHaveBeenCalledWith('thread-1', 'turn-1', 'run-fixture', expect.any(AbortSignal));
  await userEvent.click(page.getByRole('button', { name: copy.chat.toolActivity.outputNext }));
  await expect.element(page.getByText('second page', { exact: true })).toBeVisible();
  expect(readTerminalProcess).toHaveBeenLastCalledWith({ thread_id: 'thread-1', run_id: 'run-fixture', process_id: 'process', after_seq: 1 }, expect.any(AbortSignal));
  readTerminalProcess.mockImplementationOnce(async () => ({ process_id: 'different', status: 'success', output: 'wrong process output', first_seq: 1, last_seq: 1, latest_seq: 1, has_more: false }));
  await userEvent.click(page.getByRole('button', { name: copy.chat.toolActivity.outputPrevious }));
  await expect.element(page.getByText(copy.chat.toolActivity.outputUnavailable, { exact: true })).toBeVisible();
  expect(document.body.textContent).not.toContain('wrong process output');
  expect(base.launchTurn).not.toHaveBeenCalled(); expect(base.retryThread).not.toHaveBeenCalled();
});

it.each([390, 1100])('shows immediate retry feedback through preflight and dispatch at width %s', async width => {
  await page.viewport(width, 900);
  const state = await mount({ code: 'provider_request_failed' });
  await document.fonts.ready;
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  const failed = await state.loadThread('thread-1');
  const preflight = deferred<ReturnType<typeof liveBootstrap>>();
  const pending = deferred<void>();
  state.loadThread.mockImplementationOnce(() => preflight.promise);
  state.retryThread.mockImplementationOnce(() => pending.promise);
  const retry = () => [...state.surface.querySelectorAll<HTMLButtonElement>('.flower-error-card button')]
    .find(button => button.textContent === copy.chat.retryReply)!;
  const geometry = () => [retry(), state.surface.querySelector('.flower-error-actions button[aria-expanded]')!]
    .map(element => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    });
  const idleGeometry = geometry();
  retry().click();
  expect(retry().getAttribute('aria-busy')).toBe('true');
  await expect.element(page.getByRole('status').filter({ hasText: 'Preparing to retry…' })).toBeVisible();
  expect(retry().disabled).toBe(true);
  const spinner = retry().querySelector<SVGElement>('svg.animate-spin');
  expect(spinner).not.toBeNull();
  expect(getComputedStyle(spinner!).animationName).not.toBe('none');
  expect(spinner!.getBoundingClientRect().width).toBeGreaterThan(0);
  expect(geometry()).toEqual(idleGeometry);
  expect(state.retryThread).not.toHaveBeenCalled();
  retry().click();
  preflight.resolve(failed);
  await waitFor(() => state.retryThread.mock.calls.length === 1);
  await expect.element(page.getByRole('status').filter({ hasText: 'Preparing to retry…' })).toBeVisible();
  expect(retry().getAttribute('aria-busy')).toBe('true');
  expect(retry().querySelector('svg.animate-spin')).not.toBeNull();
  expect(geometry()).toEqual(idleGeometry);
  pending.reject(new Error('retry unavailable'));
  await waitFor(() => !retry().disabled);
  expect(state.surface.textContent).not.toContain('Preparing to retry…');
  expect(retry().hasAttribute('aria-busy')).toBe(false);
  expect(retry().querySelector('svg.animate-spin')).toBeNull();
  expect(geometry()).toEqual(idleGeometry);
  await userEvent.click(retry());
  await waitFor(() => !state.surface.querySelector('.flower-error-card'));
  expect(state.retryThread).toHaveBeenCalledTimes(2);
});

it.each([320, 1100])('recovers only the retained project report with the selected model at width %s', async width => {
  await page.viewport(width, 900);
  const locale = 'zh-CN';
  const i18n = createI18nHelpers(locale, await loadEnvAppDictionary(locale));
  const localized = createLocalizedFlowerSurfaceCopy({ locale, t: (key, params) => i18n.t(key as EnvAppTranslationKey, params),
    tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) });
  const state = await mount({ code: 'floret_engine_failed', report: true, detail: '', copy: localized });
  const card = state.surface.querySelector<HTMLElement>('.flower-run-error')!;
  expect(card.textContent).toContain(localized.workerReport.pending);
  expect(card.textContent).not.toContain(localized.chat.retryReply);
  expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
  await page.screenshot();
  await openReplyDetails(card);
  expect(document.body.textContent).toContain(localized.workerReport.detail);
  await closeReplyDetails();
  const action = page.getByRole('button', { name: localized.workerReport.summarize, exact: true });
  await action.click();
  await waitFor(() => state.retryThread.mock.calls.length === 1);
  expect(state.retryThread).toHaveBeenCalledWith('thread-1', { turn_id: 'turn-fixture', run_id: 'run-fixture',
    worker_report: { model_id: 'openai/gpt-5.2', settings_revision: 1 } });
});

it('does not offer a Worker retry when an effect is uncertain', async () => {
  const state = await mount({ code: 'floret_effect_outcome_unknown', report: true });
  expect(state.surface.textContent).not.toContain(copy.workerReport.summarize);
  expect(state.surface.textContent).toContain(copy.chat.inspectAndContinue);
});

it('does not send a retained report if the selection changed during preflight', async () => {
  const state = await mount({ code: 'provider_model_unavailable', report: true });
  const previous = await state.loadThread('thread-1');
  state.loadThread.mockResolvedValueOnce({ ...previous, thread: { ...previous.thread, settings_revision: 2 } });
  const action = page.getByRole('button', { name: copy.workerReport.summarize, exact: true });
  await action.click();
  await waitFor(() => !(action.element() as HTMLButtonElement).disabled);
  expect(state.retryThread).not.toHaveBeenCalled();
});

it('aligns localized recovery labels and keeps the disclosure in place when details open', async () => {
  const locale = 'zh-CN';
  const i18n = createI18nHelpers(locale, await loadEnvAppDictionary(locale));
  const localized = createLocalizedFlowerSurfaceCopy({ locale, t: (key, params) => i18n.t(key as EnvAppTranslationKey, params),
    tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) });
  const { surface, retryThread } = await mount({ code: 'floret_tool_argument_correction_exhausted', copy: localized });
  const card = surface.querySelector<HTMLElement>('.flower-run-error')!;
  const controls = [localized.chat.retryReply, localized.chat.runErrorActions.configureCurrentModel, localized.chat.runErrorDetails]
    .map(label => page.getByRole('button', { name: label, exact: true }).element() as HTMLButtonElement);
  const labelBounds = (control: HTMLElement) => {
    const walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT, { acceptNode: node =>
      node.textContent?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP });
    const range = document.createRange();
    range.selectNodeContents(walker.nextNode()!);
    return range.getBoundingClientRect();
  };
  await document.fonts.ready;
  for (const width of [450, 200]) {
    card.style.width = `${width}px`;
    const [retry, configure, details] = controls;
    expect(details.getAttribute('aria-expanded')).toBe('false');
    const boxes = () => controls.map(control => control.getBoundingClientRect());
    const initial = boxes();
    const positions = () => boxes().map(box => [box.left, box.top - card.getBoundingClientRect().top]);
    const initialPositions = positions();
    expect(new Set(initial.map(box => box.height)).size).toBe(1);
    if (width === 450) {
      expect(Math.abs(labelBounds(retry).top - labelBounds(configure).top)).toBeLessThan(1);
      expect(initial[0].top).toBe(initial[1].top);
    } else {
      expect(initial.at(-1)!.top).toBeGreaterThanOrEqual(initial[0].bottom);
    }
    await page.screenshot({ element: surface, path: `__screenshots__/recovery-actions-zh-${width}.png` });
    details.focus();
    await userEvent.keyboard('{Enter}');
    expect(details.getAttribute('aria-expanded')).toBe('true');
    await expect.element(page.getByRole('dialog')).toBeVisible();
    const panel = document.querySelector<HTMLElement>('.flower-turn-error-content')!;
    const payload = panel.querySelector('pre')!;
    expect(payload.checkVisibility()).toBe(true);
    expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);
    expect(payload.getBoundingClientRect().left).toBe(panel.querySelector('.flower-error-message')!.getBoundingClientRect().left);
    expect(positions()).toEqual(initialPositions);
    expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => !payload.isConnected);
    expect(document.activeElement).toBe(details);
  }
  expect(retryThread).not.toHaveBeenCalled();
});

it('gives the usage link and recovery buttons equal touch targets', async () => {
  const touch = commands as unknown as { emulateTouchInput: (enabled: boolean) => Promise<void> };
  await touch.emulateTouchInput(true);
  try {
    const { surface } = await mount({ code: 'chatgpt_usage_unavailable' });
    const row = surface.querySelector<HTMLElement>('.flower-run-error .flower-error-actions')!;
    const link = row.querySelector('a')!;
    expect(link.href).toBe('https://chatgpt.com/settings/usage');
    const boxes = [...row.querySelectorAll('a, button')].map(control => control.getBoundingClientRect());
    expect(Math.min(...boxes.map(box => box.height))).toBeGreaterThanOrEqual(44);
    expect(new Set(boxes.map(box => box.height)).size).toBe(1);
    expect(new Set(boxes.map(box => box.top)).size).toBe(1);
  } finally { await touch.emulateTouchInput(false); }
});

it.each(['resolve', 'reject'])('ignores correction retry %s after navigation without touching the new target', async outcome => {
  const state = await mount({ code: 'floret_tool_argument_correction_exhausted' });
  const pending = deferred<void>();
  state.retryThread.mockImplementationOnce(() => pending.promise);
  await userEvent.click(page.getByRole('button', { name: copy.chat.retryReply, exact: true }));
  await waitFor(() => state.retryThread.mock.calls.length === 1);
  state.setFocusThreadRequest({ request_id: 'leave-pending-retry', thread_id: 'thread-2' });
  await waitFor(() => state.surface.textContent?.includes('Other chat') === true);
  const reads = state.loadThread.mock.calls.length;
  const notices = flowerSurfaceNotifications().length;
  if (outcome === 'resolve') pending.resolve();
  else pending.reject(new Error('superseded retry failure'));
  await new Promise(resolve => setTimeout(resolve, 30));
  expect(state.loadThread.mock.calls.length).toBe(reads);
  expect(flowerSurfaceNotifications().length).toBe(notices);
  expect(state.surface.textContent).toContain('Other chat');
  expect(state.surface.querySelector('.flower-error-card')).toBeNull();
});

it.each(['resolve', 'reject'])('ignores correction retry %s after the conversation window closes', async outcome => {
  const failed = thread({ status: 'failed', error: { code: 'floret_tool_argument_correction_exhausted', message: 'stopped' } });
  const pending = deferred<void>();
  const retryThread = vi.fn(() => pending.promise);
  const loadThread = vi.fn(async () => liveBootstrap(failed));
  const surface = renderSurfaceWithDraftCoordinator({ ...adapter(), retryThread, loadThread, listThreads: async () => [failed] },
    createFlowerComposerDraftCoordinator(), { focusThreadRequest: { request_id: 'closing-correction', thread_id: failed.thread_id } });
  await waitFor(() => Boolean(surface.querySelector('.flower-error-card')));
  await userEvent.click(page.getByRole('button', { name: copy.chat.retryReply, exact: true }));
  await waitFor(() => retryThread.mock.calls.length === 1);
  disposeRenderedSurface(surface);
  const reads = loadThread.mock.calls.length;
  const notices = flowerSurfaceNotifications().length;
  if (outcome === 'resolve') pending.resolve();
  else pending.reject(new Error('closed conversation retry'));
  await new Promise(resolve => setTimeout(resolve, 30));
  expect(loadThread.mock.calls.length).toBe(reads);
  expect(flowerSurfaceNotifications().length).toBe(notices);
  expect(surface.children).toHaveLength(0);
});

async function mountChildProviderRecovery(code = 'provider_missing_key') {
  const child = subagentSummary({ status: 'failed', can_interrupt: false });
  const parent = thread({ thread_id: child.parent_thread_id, title: 'Parent provider chat', subagents: [child] });
  const failed = thread({ thread_id: child.thread_id, title: child.title, model_id: 'child-provider/child-model', status: 'failed', error: { code, message: 'missing key' } });
  const initial = settingsSnapshot();
  const snapshot: FlowerSettingsSnapshot = { ...initial, provider_secrets: [...initial.provider_secrets, { provider_id: 'child-provider', provider_api_key_configured: true, web_search_api_key_configured: false }], model_profile: { ...initial.model_profile!, providers: [
    ...initial.model_profile!.providers,
    { id: 'child-provider', name: 'Child Provider', type: 'openai', models: [{ model_name: 'child-model', context_window: 128000, input_modalities: ['text'] }] },
  ] } };
  const base = adapter();
  const loadThread = vi.fn(async (id: string) => liveBootstrap(id === parent.thread_id ? parent : failed));
  const loadSubagentDetail = vi.fn(async () => subagentDetail({ summary: child, current: { ...runtimeCurrentView(failed, 7), run_id: 'failed-child-run' } }));
  const surface = renderSurfaceWithAdapterProps({ ...base, loadSettings: async () => snapshot, loadThread, listThreads: async () => [parent],
    loadSubagentDetail },
  { focusThreadRequest: { request_id: 'child-provider', thread_id: parent.thread_id } });
  await openThreadStatus(surface);
  await waitFor(() => surface.querySelector('[data-flower-subagent-row]') !== null);
  await waitFor(() => document.querySelector('[data-flower-subagent-row]') !== null);
  document.querySelector<HTMLButtonElement>('[data-flower-subagent-row]')!.click();
  await waitFor(() => document.querySelector('.flower-subagent-detail-window .flower-run-error') !== null);
  const configure = () => [...document.querySelectorAll<HTMLButtonElement>('.flower-subagent-detail-window .flower-run-error button')].find(button => button.textContent === (code === 'floret_tool_argument_correction_exhausted' ? copy.chat.runErrorActions.configureCurrentModel : copy.settings.dialog.catalog.searchConfigure))!;
  return { surface, child, parent, failed, loadThread, loadSubagentDetail, configure, base };
}

it.each(['provider_missing_key', 'floret_tool_argument_correction_exhausted'])('configures the failed child for %s and retains an explicit return to its parent', async code => {
  const state = await mountChildProviderRecovery(code);
  await userEvent.click(state.configure());
  await waitFor(() => document.querySelector('.flower-provider-dialog') !== null);
  expect(state.loadThread).toHaveBeenCalledWith(state.child.thread_id, expect.any(AbortSignal));
  expect(document.querySelector('.flower-settings-current-model')).toBeNull();
  expect(document.querySelector('.flower-settings-provider-add')).not.toBeNull();
  expect(document.querySelector('.flower-provider-dialog')?.textContent).toContain('Child Provider');
  await waitFor(() => document.querySelector<HTMLInputElement>('.flower-provider-dialog input[placeholder="model-name"]')?.value === 'child-model');
  await userEvent.click(page.getByRole('button', { name: copy.settings.dialog.discard, exact: true }));
  await waitFor(() => !document.querySelector('.flower-provider-dialog') && Boolean(state.surface.querySelector('.flower-run-error')));
  expect(state.surface.textContent).toContain(state.child.title);
  const returnToParent = [...state.surface.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === copy.chat.subagentReturnParent)!;
  expect(returnToParent).toBeDefined();
  returnToParent.click();
  await waitFor(() => state.surface.textContent?.includes(state.parent.title) === true);
  expect(state.base.retryThread).not.toHaveBeenCalled();
});

it('ignores a late child settings read after returning to the parent', async () => {
  const state = await mountChildProviderRecovery();
  const pending = deferred<ReturnType<typeof liveBootstrap>>();
  state.loadThread.mockImplementationOnce(() => pending.promise);
  state.configure().click();
  await waitFor(() => state.loadThread.mock.calls.some(call => call[0] === state.child.thread_id));
  const returnToParent = [...state.surface.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === copy.chat.subagentReturnParent)!;
  expect(returnToParent).toBeDefined();
  returnToParent.click();
  await waitFor(() => state.surface.textContent?.includes(state.parent.title) === true);
  pending.resolve(liveBootstrap(state.failed));
  await Promise.resolve(); await Promise.resolve();
  expect(document.querySelector('.flower-provider-dialog')).toBeNull();
  expect(state.surface.textContent).toContain(state.parent.title);
});

async function mount(options: { report?: boolean; missingProvider?: boolean; code?: string; deepseek?: boolean; disconnectable?: boolean; detail?: string; copy?: typeof copy } = {}) {
  const failed = thread({ messages: [
    { id: 'accepted-user', role: 'user', content: 'continue', status: 'error', created_at_ms: 1 },
    { id: 'accepted-assistant', role: 'assistant', content: 'I will inspect the runtime.', status: 'error', created_at_ms: 2 },
  ], status: 'failed', error: { code: options.code ?? 'provider_request_rejected', message: 'private protocol error', detail: options.detail ?? '{"provider":"unknown","code":"provider_request_rejected","response_shape":"empty"}' } });
  const initial = settingsSnapshot();
  const provider = { ...initial.model_profile!.providers[0], ...(options.deepseek ? { type: 'deepseek' as const, base_url: 'https://api.deepseek.com' } : {}), web_search: { enabled: false, source: 'native' as const } };
  const policy = { editable: true, default_enabled: true, default_model_enabled: true, default_fetch_source: 'direct' as const, enabled: false, source: 'native' as const, supported_sources: ['native'] as const };
  const snapshot: FlowerSettingsSnapshot = { ...initial, model_profile: { ...initial.model_profile!, providers: options.missingProvider ? [] : [provider] }, model_directory: {
    current_model_id: 'openai/gpt-5.2', models: [{ id: 'openai/gpt-5.2', label: 'OpenAI', source: 'runtime_config' as const, state: 'ready' as const, provider_id: 'openai', model_name: 'gpt-5.2' }],
    sources: [{ id: 'openai', kind: 'runtime_config' as const, state: 'ready' as const }], search_policies: { openai: policy }, provider_search_policies: { openai: policy },
  } };
  const saveModelProfile = vi.fn(async (draft: FlowerSettingsDraft): Promise<FlowerSettingsSnapshot> => ({ ...snapshot, model_profile: draft.model_profile }));
  let current = liveBootstrap(failed);
  if (options.report) {
    const execution = { turn_id: 'turn-fixture', run_id: 'run-fixture', turn_kind: 'host_work_continuation' as const };
    current = { ...current, current: { ...current.current!, ...execution }, thread: { ...failed, current_execution: { ...execution, status: 'failed' } } };
  }
  const retryThread = vi.fn(async () => { current = liveBootstrap(thread({ status: 'idle', error: undefined }), 2); });
  const [focusThreadRequest, setFocusThreadRequest] = createSignal({ request_id: 'provider-recovery', thread_id: failed.thread_id });
  const other = thread({ thread_id: 'thread-2', title: 'Other chat' });
  const disconnected = deferred<void>();
  const connectLiveStream = options.disconnectable ? async function* (input: FlowerLiveStreamConnectInput): AsyncIterable<FlowerLiveStreamEnvelope> {
    yield { schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [failed, other] };
    await Promise.race([disconnected.promise, new Promise<void>(resolve => input.signal.addEventListener('abort', () => resolve(), { once: true }))]);
    if (!input.signal.aborted) throw Object.assign(new Error('connection permission changed'), { status: 403 });
  } : undefined;
  const loadSettings = vi.fn(async () => snapshot);
  const loadThread = vi.fn(async (id: string) => id === other.thread_id ? liveBootstrap(other) : current);
  const [canMutate, setCanMutate] = createSignal(true);
  const surface = renderSurfaceWithAdapterProps({ ...adapter(), ...(connectLiveStream ? { connectLiveStream } : {}), loadSettings, loadModelDirectory: vi.fn(async () => snapshot.model_directory!),
    supportsWorkerReportRetry: options.report,
    get canMutate() { return canMutate(); },
    saveModelProfile, retryThread, listThreads: vi.fn(async () => [failed, other]), loadThread },
  { copy: options.copy, get focusThreadRequest() { return focusThreadRequest(); } });
  surface.style.cssText = 'width:100%;height:850px;position:relative;';
  await waitFor(() => Boolean(surface.querySelector('.flower-error-card')));
  const labels = options.copy ?? copy;
  const configure = () => [...document.querySelectorAll<HTMLButtonElement>('.flower-error-card button, .flower-turn-error-content button')].find(button => button.textContent === (options.code === 'floret_tool_argument_correction_exhausted' ? labels.chat.runErrorActions.configureCurrentModel : labels.settings.dialog.catalog.searchConfigure))!;
  return { surface, configure, saveModelProfile, retryThread, snapshot, setFocusThreadRequest, setCanMutate, loadSettings, loadThread, disconnect: () => disconnected.resolve() };
}

it.each(['resolve', 'reject'])('releases a correction retry %s after disconnect and ignores the superseded response', async outcome => {
  const state = await mount({ code: 'floret_tool_argument_correction_exhausted', disconnectable: true });
  const pending = deferred<void>();
  state.retryThread.mockImplementationOnce(() => pending.promise);
  const retry = () => [...state.surface.querySelectorAll<HTMLButtonElement>('.flower-error-card button')].find(button => button.textContent === copy.chat.retryReply)!;
  retry().click();
  await waitFor(() => state.retryThread.mock.calls.length === 1);
  state.disconnect();
  await waitFor(() => state.surface.querySelector('[data-flower-sync-state=failed]') !== null);
  const reads = state.loadThread.mock.calls.length;
  const notices = flowerSurfaceNotifications().length;
  if (outcome === 'resolve') pending.resolve();
  else pending.reject(new Error('superseded disconnected retry'));
  await waitFor(() => !retry().disabled);
  expect(state.loadThread.mock.calls.length).toBe(reads);
  expect(flowerSurfaceNotifications().length).toBe(notices);
  expect(state.surface.querySelector('.flower-error-card')).not.toBeNull();
  expect(state.retryThread).toHaveBeenCalledTimes(1);
});

it('opens the current provider and model and returns to the failed chat on cancel', async () => {
  const { surface, configure, retryThread } = await mount();
  await userEvent.click(configure());
  await expect.element(page.getByRole('dialog', { name: `${copy.settings.dialog.editTitle} · OpenAI`, exact: true })).toBeVisible();
  expect(document.querySelector('[data-flower-model-search]')).not.toBeNull();
  await userEvent.click(page.getByRole('button', { name: copy.settings.dialog.discard, exact: true }));
  await waitFor(() => !document.querySelector('.flower-provider-dialog') && Boolean(surface.querySelector('.flower-error-card')));
   expect(retryThread).not.toHaveBeenCalled();
  expect(surface.querySelector('.flower-composer-submit')).not.toBeNull();
});

it.each(['provider_request_too_large', 'provider_request_rejected', 'provider_stream_interrupted', 'provider_request_failed', 'floret_tool_argument_correction_exhausted'])('retains a failed save for %s, saves once on repeated clicks, then retries manually with the saved preference', async (code) => {
  const { surface, configure, saveModelProfile, retryThread, snapshot } = await mount({ code });
  saveModelProfile.mockRejectedValueOnce(new Error('settings save unavailable'));
  if (code === 'provider_stream_interrupted' || code === 'provider_request_failed') {
    expect(configure()).toBeUndefined();
    await openReplyDetails(surface);
  }
  await userEvent.click(configure());
  await waitFor(() => Boolean(document.querySelector('[data-flower-provider-search] input')));
  await userEvent.click(document.querySelector('[data-flower-provider-search] label')!);
  await userEvent.click(page.getByRole('button', { name: copy.settings.dialog.saveProvider, exact: true }));
  await waitFor(() => document.querySelector('.flower-provider-dialog')?.textContent?.includes('settings save unavailable') === true);
   expect(retryThread).not.toHaveBeenCalled();
  const saving = deferred<typeof snapshot>();
  saveModelProfile.mockImplementationOnce(() => saving.promise);
  const save = page.getByRole('button', { name: copy.settings.dialog.saveProvider, exact: true }).element() as HTMLButtonElement;
  save.click(); save.click();
  await waitFor(() => saveModelProfile.mock.calls.length === 2);
  expect(save.disabled).toBe(true);
  const draft = saveModelProfile.mock.calls[1][0];
  expect(draft.model_profile!.providers[0].web_search?.enabled).toBe(true);
  saving.resolve({ ...snapshot, model_profile: draft.model_profile! });
  await waitFor(() => !document.querySelector('.flower-provider-dialog') && Boolean(surface.querySelector('.flower-error-card')));
   expect(retryThread).not.toHaveBeenCalled();
  const pending = deferred<void>();
  retryThread.mockImplementationOnce(() => pending.promise);
  const retry = [...document.querySelectorAll<HTMLButtonElement>('.flower-error-card button, .flower-turn-error-content button')].find(button => button.textContent === copy.chat.retryReply)!;
  retry.click(); retry.click();
  await waitFor(() => retryThread.mock.calls.length === 1);
  expect(retry.disabled).toBe(true);
  pending.reject(new Error('retry unavailable'));
  await waitFor(() => !retry.disabled);
  expect(flowerSurfaceNotifications().some(item => JSON.stringify(item).includes('retry unavailable'))).toBe(true);
  retry.click();
  await waitFor(() => retryThread.mock.calls.length === 2 && !surface.querySelector('.flower-error-card'));
});

it('can leave a pending save and ignores its late dialog completion', async () => {
  const { surface, configure, saveModelProfile, snapshot } = await mount();
  const saving = deferred<typeof snapshot>();
  saveModelProfile.mockImplementationOnce(() => saving.promise);
  await userEvent.click(configure());
  await userEvent.click(page.getByRole('button', { name: copy.settings.dialog.saveProvider, exact: true }));
  await waitFor(() => saveModelProfile.mock.calls.length === 1);
  await userEvent.click(document.querySelector('.flower-provider-dialog button[data-flower-skip-discovery]')!);
  await waitFor(() => !document.querySelector('.flower-provider-dialog') && Boolean(surface.querySelector('.flower-error-card')));
  expect(surface.querySelector('.flower-composer-submit')).not.toBeNull();
  await userEvent.click(configure());
  await expect.element(page.getByRole('dialog', { name: `${copy.settings.dialog.editTitle} · OpenAI`, exact: true })).toBeVisible();
  saving.resolve(snapshot);
  await waitFor(() => !(page.getByRole('button', { name: copy.settings.dialog.saveProvider, exact: true }).element() as HTMLButtonElement).disabled);
  await expect.element(page.getByRole('dialog', { name: `${copy.settings.dialog.editTitle} · OpenAI`, exact: true })).toBeVisible();
  await userEvent.click(page.getByRole('button', { name: copy.settings.dialog.discard, exact: true }));
  await waitFor(() => !document.querySelector('.flower-provider-dialog'));
});

it('keeps the new chat selected when a provider save finishes after navigation', async () => {
  const { surface, configure, saveModelProfile, snapshot, setFocusThreadRequest } = await mount();
  const saving = deferred<typeof snapshot>();
  saveModelProfile.mockImplementationOnce(() => saving.promise);
  await userEvent.click(configure());
  await userEvent.click(page.getByRole('button', { name: copy.settings.dialog.saveProvider, exact: true }));
  await waitFor(() => saveModelProfile.mock.calls.length === 1);
  setFocusThreadRequest({ request_id: 'other-chat', thread_id: 'thread-2' });
  await waitFor(() => !document.querySelector('.flower-provider-dialog') && surface.textContent?.includes('Other chat') === true);
  saving.resolve(snapshot);
  await waitFor(() => document.querySelector('[data-flower-panel=settings]')?.hasAttribute('hidden') === true);
  expect(surface.querySelector('.flower-error-card')).toBeNull();
  expect(surface.querySelector('.flower-composer-submit')).not.toBeNull();
});

it('retains back navigation when the failed provider has been removed', async () => {
  const { surface, configure } = await mount({ missingProvider: true });
  await userEvent.click(configure());
  await waitFor(() => document.querySelector('.flower-settings-dialog')?.textContent?.includes(copy.settings.dialog.providerRemoved) === true);
  expect(document.querySelector('.flower-provider-dialog')).toBeNull();
  await userEvent.click(page.getByRole('button', { name: copy.computer.close, exact: true }));
  await waitFor(() => Boolean(surface.querySelector('.flower-error-card')));
});

it('refreshes canonical settings before opening recovery after an uncertain save', async () => {
  const { configure, loadSettings, snapshot } = await mount();
  const reload = deferred<typeof snapshot>();
  loadSettings.mockImplementationOnce(() => reload.promise);
  await userEvent.click(configure());
  expect(document.querySelector('.flower-provider-dialog')).toBeNull();
  reload.resolve(snapshot);
  await expect.element(page.getByRole('dialog', { name: `${copy.settings.dialog.editTitle} · OpenAI`, exact: true })).toBeVisible();
  expect(loadSettings).toHaveBeenLastCalledWith(true, expect.any(AbortSignal));
});


for (const width of [1100, 420]) {
  it('offers historical engine recovery after canonical confirmation at width ' + width, async () => {
    await page.viewport(width, 900);
    const { surface, retryThread } = await mount({ code: 'floret_engine_failed' });
    expect(surface.querySelectorAll('.flower-error-card')).toHaveLength(1);
    expect(surface.querySelector('.flower-message-bubble-error')).toBeNull();
    expect(surface.querySelector('.flower-message-error-kicker')).toBeNull();
    await expect.element(page.getByText('continue', { exact: true })).toBeVisible();
    await expect.element(page.getByText('I will inspect the runtime.', { exact: true })).toBeVisible();
    const retry = page.getByRole('button', { name: copy.chat.retryReply, exact: true });
    await expect.element(retry).toBeVisible();
    const rect = retry.element().getBoundingClientRect();
    expect(rect.left).toBeGreaterThanOrEqual(0);
    expect(rect.right).toBeLessThanOrEqual(width);
    await userEvent.click(retry);
    await waitFor(() => retryThread.mock.calls.length === 1 && !surface.querySelector('.flower-error-card'));
  });
}

it('does not offer retry for an unknown effect outcome', async () => {
  const { surface, retryThread } = await mount({ code: 'floret_effect_outcome_unknown' });
  expect([...surface.querySelectorAll('button')].some(button => button.textContent === copy.chat.retryReply)).toBe(false);
   expect(retryThread).not.toHaveBeenCalled();
});

it('explains context restoration failure and waits for explicit retry', async () => {
  const { surface, retryThread } = await mount({ code: 'floret_context_prefix_drift' });
  expect((await openReplyDetails(surface)).textContent).toContain(copy.chat.runErrors.floretContextPrefixDrift);
  await closeReplyDetails();
  expect(retryThread).not.toHaveBeenCalled();
  await userEvent.click(page.getByRole('button', { name: copy.chat.retryReply, exact: true }));
  await waitFor(() => retryThread.mock.calls.length === 1 && !surface.querySelector('.flower-error-card'));
});


it('releases failed canonical preflight and refuses a newly unknown effect', async () => {
  const { surface, retryThread, loadThread } = await mount({ code: 'floret_engine_failed' });
  loadThread.mockRejectedValueOnce(new Error('canonical detail unavailable'));
  const retry = () => [...document.querySelectorAll<HTMLButtonElement>('.flower-error-card button, .flower-turn-error-content button')].find(button => button.textContent === copy.chat.retryReply)!;
  retry().click();
  await waitFor(() => !retry().disabled);
  const syncFailure = page.getByRole('button', { name: copy.chat.syncStatusFailed, exact: true });
  await expect.element(syncFailure).toBeVisible();
  await userEvent.click(syncFailure);
  await expect.element(page.getByText(copy.chat.threadSyncFailed, { exact: true })).toBeVisible();
  expect(retryThread).not.toHaveBeenCalled();
  loadThread.mockResolvedValueOnce(liveBootstrap(thread({ status: 'failed', error: { code: 'floret_effect_outcome_unknown', message: 'unconfirmed operation' } }), 3));
  retry().click();
  await waitFor(() => ![...surface.querySelectorAll('button')].some(button => button.textContent === copy.chat.retryReply));
   expect(retryThread).not.toHaveBeenCalled();
});

it('clears the unconfirmed notice when a read verifies the unchanged cached conversation', async () => {
  const { surface, retryThread, loadThread } = await mount({ code: 'floret_engine_failed' });
  loadThread.mockRejectedValueOnce(new Error('Temporary detail failure'));
  await userEvent.click(page.getByRole('button', { name: copy.chat.retryReply, exact: true }));
  const retryRead = () => surface.querySelector<HTMLButtonElement>('.flower-thread-sync-error .flower-failure-retry');
  await waitFor(() => !!retryRead());
  const reads = loadThread.mock.calls.length;
  const row = surface.querySelector('[data-flower-message-id="accepted-user"]');
  retryRead()!.click();
  await waitFor(() => loadThread.mock.calls.length === reads + 1 && !retryRead());
  expect(surface.querySelector('[data-flower-message-id="accepted-user"]')).toBe(row);
  expect(retryThread).not.toHaveBeenCalled();
});

it.each(['floret_engine_failed', 'floret_context_prefix_drift', 'provider_stream_interrupted', 'provider_request_failed', 'floret_tool_argument_correction_exhausted'])('releases a timed out %s retry, ignores its late result, and confirms canonical state before recovery', async (code) => {
  const { surface, retryThread, loadThread, setFocusThreadRequest } = await mount({ code });
  const pending = deferred<void>();
  retryThread.mockImplementationOnce(() => pending.promise);
  let expire!: () => void;
  const nativeSetTimeout = globalThis.setTimeout;
  vi.spyOn(globalThis, 'setTimeout').mockImplementation((handler, timeout, ...args) => {
    if (timeout === 120_000) expire = () => (handler as () => void)();
    return nativeSetTimeout(handler, timeout, ...args);
  });
  const retry = () => [...document.querySelectorAll<HTMLButtonElement>('.flower-error-card button, .flower-turn-error-content button')].find(button => button.textContent === copy.chat.retryReply)!;
  retry().click();
  await waitFor(() => retryThread.mock.calls.length === 1 && Boolean(expire));
  expire();
  await waitFor(() => !retry().disabled);
  pending.resolve();
  await Promise.resolve();
  expect(surface.querySelector('.flower-error-card')).not.toBeNull();
  loadThread.mockResolvedValueOnce(liveBootstrap(thread({ status: 'running', error: undefined }), 6));
  retry().click();
  await waitFor(() => !surface.querySelector('.flower-error-card'));
  expect(retryThread).toHaveBeenCalledTimes(1);
  setFocusThreadRequest({ request_id: 'after-timeout', thread_id: 'thread-2' });
  await waitFor(() => surface.textContent?.includes('Other chat') === true);
});


it('does not dispatch recovery when navigation supersedes canonical preflight', async () => {
  const { surface, retryThread, loadThread, setFocusThreadRequest } = await mount({ code: 'floret_engine_failed' });
  const preflight = deferred<ReturnType<typeof liveBootstrap>>();
  loadThread.mockImplementationOnce(() => preflight.promise);
  const reads = loadThread.mock.calls.length;
  await userEvent.click(page.getByRole('button', { name: copy.chat.retryReply, exact: true }));
  await waitFor(() => loadThread.mock.calls.length > reads);
  setFocusThreadRequest({ request_id: 'leave-preflight', thread_id: 'thread-2' });
  await waitFor(() => surface.textContent?.includes('Other chat') === true);
  preflight.resolve(liveBootstrap(thread({ status: 'failed', error: { code: 'floret_engine_failed', message: 'late failure' } }), 9));
  await Promise.resolve();
   expect(retryThread).not.toHaveBeenCalled();
  expect(surface.querySelector('.flower-error-card')).toBeNull();
  expect(surface.textContent).toContain('Other chat');
});

it('keeps an unknown provider failure actionable without guessing rejection', async () => {
  const { surface, retryThread } = await mount({ code: 'provider_request_failed' });
  await waitFor(() => Boolean(surface.querySelector('.flower-error-card')));
  const panel = await openReplyDetails(surface);
  expect(panel.querySelector('.flower-error-message')?.textContent).toBe(copy.chat.runErrors.providerRequestFailed);
  expect(panel.textContent).toContain(copy.settings.dialog.catalog.searchConfigure);
  expect(retryThread).not.toHaveBeenCalled();
});

it('retains the DeepSeek page reader after a failed save and allows cancel and retry', async () => {
  const { configure, saveModelProfile, snapshot, retryThread } = await mount({ deepseek: true });
  saveModelProfile.mockRejectedValueOnce(new Error('settings save unavailable'));
  await userEvent.click(configure());
  await waitFor(() => Boolean(document.querySelector('[data-flower-provider-fetch] [role=combobox]')));
  await userEvent.click(document.querySelector('[data-flower-provider-fetch] [role=combobox]')!);
  await userEvent.click(page.getByRole('option', { name: copy.settings.dialog.catalog.fetchDeepSeek, exact: true }));
  await userEvent.click(page.getByRole('button', { name: copy.settings.dialog.saveProvider, exact: true }));
  await waitFor(() => document.querySelector('.flower-provider-dialog')?.textContent?.includes('settings save unavailable') === true);
  expect(saveModelProfile.mock.calls[0][0].model_profile!.providers[0].web_fetch).toEqual({ source: 'deepseek' });
  expect(retryThread).not.toHaveBeenCalled();
  await userEvent.click(page.getByRole('button', { name: copy.settings.dialog.saveProvider, exact: true }));
  await waitFor(() => !document.querySelector('.flower-provider-dialog'));
  expect(saveModelProfile.mock.calls[1][0].model_profile!.providers[0].web_fetch).toEqual({ source: 'deepseek' });
  expect(snapshot.model_profile!.providers[0].web_fetch).toBeUndefined();
  await userEvent.click(configure());
  await expect.element(page.getByRole('dialog', { name: `${copy.settings.dialog.editTitle} · DeepSeek`, exact: true })).toBeVisible();
  await userEvent.click(page.getByRole('button', { name: copy.settings.dialog.discard, exact: true }));
  await waitFor(() => !document.querySelector('.flower-provider-dialog'));
});


it.each([390, 1100])('keeps correction recovery accessible at width %s without replaying work', async width => {
  await page.viewport(width, 900);
  const { surface, configure, retryThread } = await mount({ code: 'floret_tool_argument_correction_exhausted' });
  const card = surface.querySelector<HTMLElement>('.flower-error-card')!;
  expect(surface.querySelectorAll('.flower-error-card')).toHaveLength(1);
  expect((await openReplyDetails(card)).textContent).toContain(copy.chat.runErrors.toolArgumentCorrectionExhausted);
  await closeReplyDetails();
  expect(surface.textContent).toContain('I will inspect the runtime.');
  expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
  await page.screenshot({ element: surface, path: '__screenshots__/tool-correction-recovery-' + width + '.png' });
  configure().focus();
  expect(document.activeElement).toBe(configure());
  await userEvent.keyboard('{Enter}');
  await waitFor(() => document.querySelector('.flower-provider-dialog') !== null);
  await userEvent.click(page.getByRole('button', { name: copy.settings.dialog.discard, exact: true }));
  await waitFor(() => !document.querySelector('.flower-provider-dialog') && Boolean(surface.querySelector('.flower-error-card')));
  expect(retryThread).not.toHaveBeenCalled();
});

it('retries a failed child explicitly without resuming its parent or admitting child input', async () => {
  const state = await mountChildProviderRecovery('floret_tool_argument_correction_exhausted');
  expect(state.child.can_send_input).toBe(false);
  const retry = [...document.querySelectorAll<HTMLButtonElement>('.flower-subagent-detail-window .flower-run-error button')].find(button => button.textContent === copy.chat.retryReply)!;
  expect(retry.disabled).toBe(false);
  const reads = state.loadSubagentDetail.mock.calls.length;
  await userEvent.click(retry);
  await waitFor(() => vi.mocked(state.base.retryThread).mock.calls.length === 1 && !retry.disabled);
  expect(state.base.retryThread).toHaveBeenCalledWith(state.child.thread_id, { turn_id: 'turn-1', run_id: 'failed-child-run' });
  expect(state.loadSubagentDetail.mock.calls.length).toBeGreaterThan(reads);
  expect(state.base.launchTurn).not.toHaveBeenCalled();
  expect(state.surface.textContent).toContain(state.parent.title);
});

it('releases correction preflight when mutation permission is revoked and permits explicit recovery after restoration', async () => {
  const state = await mount({ code: 'floret_tool_argument_correction_exhausted' });
  const preflight = deferred<ReturnType<typeof liveBootstrap>>();
  state.loadThread.mockImplementationOnce(() => preflight.promise);
  const reads = state.loadThread.mock.calls.length;
  const retry = () => [...state.surface.querySelectorAll<HTMLButtonElement>('.flower-error-card button')].find(button => button.textContent === copy.chat.retryReply)!;
  retry().click();
  await waitFor(() => state.loadThread.mock.calls.length > reads);
  state.setCanMutate(false);
  const failed = liveBootstrap(thread({ status: 'failed', error: { code: 'floret_tool_argument_correction_exhausted', message: 'stopped' } }), 9);
  preflight.resolve(failed);
  await flush();
  expect(state.retryThread).not.toHaveBeenCalled();
  expect(state.configure().disabled).toBe(true);
  state.setCanMutate(true);
  await waitFor(() => !retry().disabled && !state.configure().disabled);
  const recovered = liveBootstrap(thread({ status: 'idle', error: undefined }), 10);
  state.loadThread.mockResolvedValue(failed);
  state.retryThread.mockImplementationOnce(async () => { state.loadThread.mockResolvedValue(recovered); });
  await userEvent.click(retry());
  await waitFor(() => state.retryThread.mock.calls.length === 1 && !state.surface.querySelector('.flower-error-card'));
});

it('refuses correction retry when canonical preflight makes the root conversation read-only', async () => {
  const state = await mount({ code: 'floret_tool_argument_correction_exhausted' });
  state.loadThread.mockResolvedValueOnce(liveBootstrap(thread({ status: 'failed', read_only_reason: 'Conversation access is read-only.',
    error: { code: 'floret_tool_argument_correction_exhausted', message: 'stopped' } }), 9));
  const retry = page.getByRole('button', { name: copy.chat.retryReply, exact: true });
  await userEvent.click(retry);
  await expect.element(retry).toBeDisabled();
  expect(state.retryThread).not.toHaveBeenCalled();
  state.setFocusThreadRequest({ request_id: 'leave-read-only-correction', thread_id: 'thread-2' });
  await waitFor(() => state.surface.textContent?.includes('Other chat') === true);
  expect(state.surface.querySelector('.flower-error-card')).toBeNull();
});


it.each([390, 1100])('shows numeric image limits without unsafe unchanged retry at width %s', async width => {
  await page.viewport(width, 900);
  const {surface, retryThread} = await mount({code: 'provider_request_too_large', detail: JSON.stringify({code: 'image_limit_exceeded', media_kind: 'dimension', actual: 5120, limit: 4096, stage: 'image_preparation'})});
  const card = surface.querySelector<HTMLElement>('.flower-error-card')!;
  const panel = await openReplyDetails(card);
  expect(panel.textContent).toContain('5120');
  expect(panel.textContent).toContain('4096');
  expect(panel.textContent).toContain(copy.chat.runErrors.providerRequestTooLarge);
  expect([...card.querySelectorAll('button')].some(button => button.textContent === copy.chat.retryReply)).toBe(false);
  expect(card.scrollWidth).toBeLessThanOrEqual(card.clientWidth + 1);
  await page.screenshot({ element: surface, path: '__screenshots__/image-limit-' + width + '.png' });
  expect(retryThread).not.toHaveBeenCalled();
});

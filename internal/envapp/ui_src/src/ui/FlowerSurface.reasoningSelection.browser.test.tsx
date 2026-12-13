import '../index.css';
import './flower-feature.css';

import { page, userEvent } from 'vitest/browser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createFlowerComposerDraftCoordinator } from '../../../../flower_ui/src/composer/createFlowerComposerDraftCoordinator';
import { createLocalizedFlowerSurfaceCopy } from '../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import { createTestI18nHelpers } from './i18n/locales/testDictionaries';
import type { EnvAppTranslationKey } from './i18n';
import type { FlowerAttachmentUploadInput, FlowerReasoningCapability, FlowerThreadView } from '../../../../flower_ui/src/contracts/flowerSurfaceContracts';
import {
  adapter, deferred, disposeRenderedSurface, inputRequest, liveBootstrap, launchReceipt,
  renderSurfaceWithDraftCoordinator, renderSurfaceWithFocusController, settingsSnapshot, thread, waitFor, flowerSurfaceNotifications,
} from './FlowerSurface.navigation.testHarness';

const capability: FlowerReasoningCapability = {
  kind: 'effort', supported_levels: ['high', 'max'], default_level: 'high', disable_supported: true,
};
const offThread = () => thread({ reasoning_selection: { level: 'off' }, reasoning_capability: capability });

function settings(modelCapability: FlowerReasoningCapability = capability) {
  const value = settingsSnapshot();
  return { ...value, model_profile: {
    ...value.model_profile!, providers: value.model_profile!.providers.map((provider) => ({
      ...provider, models: provider.models.map((model) => ({ ...model, reasoning_capability: modelCapability })),
    })),
  } };
}
let fixtureID = 0;
function fixture() {
  const drafts = createFlowerComposerDraftCoordinator();
  const base = {
    ...adapter(true),
    runtime: { ...adapter(true).runtime, runtime_id: `reasoning-${++fixtureID}` },
    launchTurn: vi.fn(async (input: Parameters<ReturnType<typeof adapter>['launchTurn']>[0]) => (
      launchReceipt(input.thread_id ?? 'created-thread', 'turn-launch', 'start', input.client_request_id)
    )),
    loadSettings: vi.fn(async () => settings()),
    listThreads: vi.fn(async () => [offThread()]),
    loadThread: vi.fn(async () => liveBootstrap(offThread())),
    setThreadReasoningSelection: vi.fn(async () => liveBootstrap(offThread())),
  };
  return { drafts, base };
}
const control = (surface: HTMLElement) => surface.querySelector<HTMLElement>('[data-flower-composer-control="model_reasoning"] .flower-reasoning-control-segment');
async function revealModelControls(surface: HTMLElement) {
  const selector = '[data-flower-composer-control="model_reasoning"]';
  await waitFor(() => Boolean(surface.querySelector(selector) || surface.querySelector('.flower-composer-more-button')));
  // Width measurement can move the loaded control into More, including after
  // a draft remount. Exercise that public path before inspecting its choices.
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  if (!surface.querySelector(selector)) {
    await userEvent.click(surface.querySelector<HTMLButtonElement>('.flower-composer-more-button')!);
    await waitFor(() => Boolean(surface.querySelector(selector)));
  }
}
async function select(surface: HTMLElement, id = 'thread-1', waitForDetail = true) {
  await waitFor(() => Boolean(surface.querySelector(`[data-thread-id="${id}"] button`)));
  surface.querySelector<HTMLButtonElement>(`[data-thread-id="${id}"] button`)!.click();
  if (!waitForDetail) return;
  await waitFor(() => surface.querySelector('main')?.dataset.flowerSelectedThreadId === id
    && surface.querySelector('main')?.dataset.flowerSelectedThreadLoading === 'false');
}

beforeEach(async () => { await page.viewport(1280, 900); });

describe('Flower reasoning settings authority', () => {
  it.each([1400, 620, 320])('keeps the actual toolbar text stationary through first-send admission, running and stop at %i px', async width => {
    await page.viewport(width, 875);
    const { drafts, base } = fixture();
    const locale = 'zh-CN';
    const i18n = createTestI18nHelpers(locale);
    const copy = createLocalizedFlowerSurfaceCopy({ locale, t: (key, params) => i18n.t(key as EnvAppTranslationKey, params), tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params) });
    const cap: FlowerReasoningCapability = { kind: 'effort', supported_levels: ['xhigh'], default_level: 'xhigh' };
    const configured = settings(cap);
    const model = configured.model_profile!.providers[0]!.models[0]!;
    configured.model_profile!.providers[0]!.models.push({ ...model, model_name: 'second-model' });
    const modelID = 'openai/second-model';
    drafts.open('__new_thread__').mutate(value => ({ ...value, model_id_override: modelID, permission_type_override: 'full_access' }));
    const detail = deferred<FlowerThreadView>();
    const threadID = 'toolbar-thread';
    let current: FlowerThreadView | undefined;
    const loadThread = vi.fn(async () => current ?? detail.promise);
    const launch = vi.fn(async (input: Parameters<typeof base.launchTurn>[0]) => ({ client_request_id: input.client_request_id, thread_id: threadID }));
    const sendView = (status: 'running' | 'idle', revision: number) => liveBootstrap(thread({ thread_id: threadID,
      model_id: modelID, permission_type: 'full_access', reasoning_capability: cap, reasoning_selection: { level: 'xhigh' }, status,
      messages: launch.mock.calls.map(([input], index) => ({ id: `user:${input.client_request_id}`, turn_id: `turn-${index}`, role: 'user', content: input.prompt, status: 'complete', created_at_ms: index + 1 })),
    }), revision);
    const stop = vi.fn(async () => { current = sendView('idle', 3); });
    const surface = renderSurfaceWithDraftCoordinator({ ...base, loadSettings: async () => configured, listThreads: async () => [],
      launchTurn: launch, loadThread, stopThread: stop, setThreadPermissionType: async () => current!,
    }, drafts, { copy });
    surface.style.cssText = 'width:100%;height:850px';
    const inline = () => surface.querySelector<HTMLElement>('.flower-composer-controls-inline')!;
    const sample = () => {
      const nodes = ['.flower-permission-label', '.flower-model-reasoning-model-label', '.flower-reasoning-segment-button > span, .flower-reasoning-segment-static > span, .flower-reasoning-loading'].map(selector => inline()?.querySelector(selector));
      return { more: !!surface.querySelector('.flower-composer-more-button'), labels: nodes.map(node => node?.textContent), positions: nodes.map(node => {
        if (!node) return null;
        const range = document.createRange(); range.selectNodeContents(node);
        return range.getBoundingClientRect().left;
      }) };
    };
    const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    const submit = () => surface.querySelector<HTMLButtonElement>('.flower-composer-submit')!;
    const send = async (text: string) => {
      const editor = surface.querySelector('textarea')!;
      editor.value = text; editor.dispatchEvent(new InputEvent('input', { bubbles: true }));
      await waitFor(() => !submit().disabled && submit().dataset.flowerPrimaryAction === 'send'); submit().click();
    };
    await waitFor(() => !!inline()?.querySelector('.flower-reasoning-segment-button') || width === 320 && !!surface.querySelector('.flower-composer-more-button'));
    await document.fonts.ready; await nextFrame(); await nextFrame();
    const baseline = sample();
    if (width > 320) {
      expect(baseline.labels[1]).toContain('second-model');
      expect(baseline.labels[2]).toBe(copy.reasoningControl.xhigh);
    } else expect(baseline.labels).toEqual([undefined, undefined, undefined]);
    expect(baseline.more).toBe(width < 768);
    const frames: ReturnType<typeof sample>[] = [];
    let frame = 0;
    const record = () => { frames.push(sample()); frame = requestAnimationFrame(record); };
    record();
    try {
      await send('Start');
      await waitFor(() => loadThread.mock.calls.length > 0 && surface.querySelector('main')?.dataset.flowerSelectedThreadId === threadID);
      await nextFrame();
      expect(inline().querySelector('button.flower-reasoning-segment-button,button.flower-permission-trigger')).toBeNull();
      expect(sample().labels).toEqual(baseline.labels);
      if (width === 320) {
        surface.querySelector<HTMLButtonElement>('.flower-composer-more-button')!.click();
        await waitFor(() => Boolean(document.querySelector('[data-flower-composer-more-panel] .flower-reasoning-segment-static')));
        const panel = document.querySelector('[data-flower-composer-more-panel]')!;
        expect(panel.querySelector('.flower-permission-trigger-static')?.textContent).toBe(copy.settings.permissionTypes.full_access.label);
        expect(panel.querySelector('.flower-reasoning-segment-static')?.textContent).toBe(copy.reasoningControl.xhigh);
        surface.querySelector<HTMLButtonElement>('.flower-composer-more-button')!.click();
      }
      current = sendView('running', 2); detail.resolve(current);
      await waitFor(() => submit().dataset.flowerPrimaryAction === 'stop' && !submit().disabled);
      await nextFrame(); submit().click();
      await waitFor(() => stop.mock.calls.length === 1 && (width === 320 ? submit().dataset.flowerPrimaryAction === 'send' : !!inline().querySelector('button.flower-reasoning-segment-button')));
      await nextFrame();
      await send('Continue');
      await waitFor(() => launch.mock.calls.length === 2);
      await nextFrame();
    } finally { cancelAnimationFrame(frame); }
    for (const result of frames) {
      expect(result.labels).toEqual(baseline.labels);
      expect(result.more).toBe(baseline.more);
      result.positions.forEach((position, index) => { if (position !== null) expect(Math.abs(position - baseline.positions[index]!)).toBeLessThanOrEqual(1); });
    }
  });

  it('replaces first-send display values with confirmed settings without writing them back', async () => {
    const { drafts, base } = fixture();
    const detail = deferred<FlowerThreadView>();
    const loadThread = vi.fn(() => detail.promise);
    drafts.open('__new_thread__').mutate(value => ({ ...value, permission_type_override: 'full_access', reasoning_selection: { level: 'max' } }));
    const surface = renderSurfaceWithDraftCoordinator({ ...base, listThreads: async () => [], loadThread,
      launchTurn: async input => ({ thread_id: 'confirmed', client_request_id: input.client_request_id }),
    }, drafts);
    surface.style.cssText = 'width:100%;height:850px';
    const permission = () => surface.querySelector<HTMLElement>('.flower-composer-controls-inline .flower-permission-trigger')?.dataset.permissionType;
    await waitFor(() => permission() === 'full_access' && control(surface)?.textContent === 'Max');
    const editor = surface.querySelector('textarea')!;
    editor.value = 'Start'; editor.dispatchEvent(new InputEvent('input', { bubbles: true }));
    surface.querySelector<HTMLButtonElement>('.flower-composer-submit')!.click();
    await waitFor(() => loadThread.mock.calls.length > 0);
    expect(permission()).toBe('full_access');
    expect(control(surface)?.textContent).toBe('Max');
    detail.resolve(liveBootstrap(thread({ ...offThread(), thread_id: 'confirmed', permission_type: 'readonly' }), 2));
    await waitFor(() => permission() === 'readonly' && control(surface)?.textContent === 'Off');
    expect(base.setThreadReasoningSelection).not.toHaveBeenCalled();
  });
  it.each([
    { name: 'declared effort', cap: { kind: 'effort', supported_levels: ['low', 'medium', 'xhigh'], disable_supported: true, default_level: 'default' }, labels: ['Default', 'Off', 'Low', 'Med', 'XHigh'], choice: 'XHigh', level: 'xhigh', width: 1280 },
    { name: 'persistent gateway effort on a narrow screen', cap: { kind: 'effort', supported_levels: ['low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent'] }, labels: ['Default', 'Low', 'Med', 'High', 'XHigh', 'Max', 'Ultra', 'Persistent'], choice: 'Persistent', level: 'persistent', width: 390 },
    { name: 'boolean toggle on a narrow screen', cap: { kind: 'toggle', supported_levels: ['on'], disable_supported: true, default_level: 'default' }, labels: ['Default', 'Off', 'On'], choice: 'On', level: 'on', width: 390 },
  ] as const)('preserves $name through remount and launch', async ({ cap, labels, choice, level, width }) => {
    await page.viewport(width, 900);
    const { drafts, base } = fixture();
    base.loadSettings = vi.fn(async () => settings(cap));
    let surface = renderSurfaceWithDraftCoordinator(base, drafts);
    await revealModelControls(surface);
    await waitFor(() => control(surface)?.textContent?.includes('Default') === true);
    control(surface)!.querySelector('button')!.click();
    const items = Array.from(document.querySelectorAll<HTMLButtonElement>('.flower-reasoning-menu:not([inert]) [role="menuitemradio"]'));
    expect(items.map((item) => item.textContent?.trim())).toEqual(labels);
    items.find((item) => item.textContent?.trim() === choice)!.click();
    expect(drafts.read('__new_thread__').value.reasoning_selection).toEqual({ level });
    disposeRenderedSurface(surface);
    surface.remove();
    const reloadedSettings = deferred<ReturnType<typeof settings>>();
    base.loadSettings = vi.fn(() => reloadedSettings.promise);
    surface = renderSurfaceWithDraftCoordinator(base, drafts);
    expect(drafts.read('__new_thread__').value.reasoning_selection).toEqual({ level });
    reloadedSettings.resolve(settings(cap));
    await revealModelControls(surface);
    await waitFor(() => control(surface)?.textContent?.includes(choice) === true);
    const textarea = surface.querySelector<HTMLTextAreaElement>('textarea')!;
    textarea.value = 'Use the selected reasoning mode';
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const submit = surface.querySelector<HTMLButtonElement>('.flower-composer-submit')!;
    await waitFor(() => !submit.disabled);
    submit.click();
    await waitFor(() => base.launchTurn.mock.calls.length === 1);
    expect(base.launchTurn.mock.calls[0]![0].reasoning_selection).toEqual({ level });
  });

  it.each([
    { kind: 'always_on', label: 'Always on' },
    { kind: 'dynamic', label: 'Model controlled' },
    { kind: 'none', label: '' },
  ])('presents $kind without inventing editable controls', async ({ kind, label }) => {
    await page.viewport(390, 900);
    const { drafts, base } = fixture();
    base.loadSettings = vi.fn(async () => settings({ kind }));
    const surface = renderSurfaceWithDraftCoordinator(base, drafts);
    await revealModelControls(surface);
    if (label) {
      await waitFor(() => control(surface)?.textContent?.includes(label) === true);
      expect(control(surface)?.querySelector('button')).toBeNull();
      expect(control(surface)!.getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
    } else {
      expect(control(surface)).toBeNull();
    }
    expect(drafts.read('__new_thread__')?.value.reasoning_selection).toBeUndefined();
  });

  it('shows an unspecified effort model as Default and submits an explicit return to Default', async () => {
    const { drafts, base } = fixture();
    const cap: FlowerReasoningCapability = { kind: 'effort', supported_levels: ['low', 'high', 'max'], disable_supported: true };
    const modelSettings = settings();
    for (const provider of modelSettings.model_profile!.providers) {
      for (const model of provider.models) {
        model.reasoning_capability = cap;
        delete model.default_reasoning_selection;
      }
    }
    base.loadSettings = vi.fn(async () => modelSettings);
    const surface = renderSurfaceWithDraftCoordinator(base, drafts);
    await waitFor(() => control(surface)?.textContent?.includes('Default') === true);
    expect(getComputedStyle(control(surface)!.querySelector('button')!).fontSize).toBe('10px');
    expect(base.setThreadReasoningSelection).not.toHaveBeenCalled();
    const choose = (text: string) => {
      control(surface)!.querySelector('button')!.click();
      Array.from(document.querySelectorAll<HTMLButtonElement>('.flower-reasoning-menu:not([inert]) [role="menuitemradio"]'))
        .find((item) => item.textContent === text)!.click();
    };
    choose('High');
    expect(control(surface)?.textContent).toContain('High');
    choose('Default');
    expect(control(surface)?.textContent).toContain('Default');
    const textarea = surface.querySelector<HTMLTextAreaElement>('textarea')!;
    textarea.value = 'Use the model default';
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const submit = surface.querySelector<HTMLButtonElement>('.flower-composer-submit')!;
    await waitFor(() => !submit.disabled);
    submit.click();
    await waitFor(() => base.launchTurn.mock.calls.length === 1);
    expect(base.launchTurn.mock.calls[0]![0].reasoning_selection).toEqual({ level: 'default' });
  });

  it('keeps saved Off after a cold detail load without promoting High into the draft', async () => {
    const { drafts, base } = fixture();
    const detail = deferred<FlowerThreadView>();
    base.loadThread = vi.fn(() => detail.promise);
    const surface = renderSurfaceWithDraftCoordinator(base, drafts);
    await select(surface, 'thread-1', false);
    await waitFor(() => base.loadThread.mock.calls.length > 0);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(control(surface)?.textContent).toContain('Off');
    detail.resolve(liveBootstrap(offThread()));
    await waitFor(() => Boolean(control(surface)));
    expect(control(surface)?.textContent).toContain('Off');
    expect(drafts.read('thread-1')?.value.reasoning_selection).toBeUndefined();
    expect(base.setThreadReasoningSelection).not.toHaveBeenCalled();
  });

  it('shows a non-interactive placeholder when focusing a task whose settings are not loaded', async () => {
    const { base } = fixture();
    const detail = deferred<FlowerThreadView>();
    const focused = renderSurfaceWithFocusController({ ...base,
      listThreads: vi.fn(async () => []), loadThread: vi.fn(() => detail.promise),
    }, null);
    const surface = focused.runtime;
    await waitFor(() => control(surface)?.textContent?.includes('High') === true);
    focused.setFocusThreadRequest({ request_id: 'cold-focus', thread_id: 'thread-1' });
    await waitFor(() => Boolean(surface.querySelector('.flower-reasoning-loading')));
    const placeholder = surface.querySelector<HTMLElement>('.flower-reasoning-loading')!;
    expect(placeholder.getAttribute('aria-label')).toBe('Loading reasoning setting…');
    expect(placeholder.querySelector('button')).toBeNull();
    expect(placeholder.getBoundingClientRect().width).toBeGreaterThan(40);
    expect(control(surface)).toBeNull();
    detail.resolve(liveBootstrap(offThread()));
    await waitFor(() => control(surface)?.textContent?.includes('Off') === true);
    expect(surface.querySelector('.flower-reasoning-loading')).toBeNull();
  });

  it('does not let an old draft mask saved settings after remounting', async () => {
    const { drafts, base } = fixture();
    drafts.open('thread-1').mutate((value) => ({ ...value, reasoning_selection: { level: 'high' } }));
    for (let mount = 0; mount < 2; mount += 1) {
      const surface = renderSurfaceWithDraftCoordinator(base, drafts);
      await select(surface);
      await waitFor(() => base.loadThread.mock.calls.length > mount);
      expect(control(surface)?.textContent).toContain('Off');
      control(surface)!.querySelector('button')!.click();
      Array.from(document.querySelectorAll<HTMLButtonElement>('.flower-reasoning-menu:not([inert]) [role="menuitemradio"]'))
        .find((item) => item.textContent?.trim() === 'Off')!.click();
      expect(control(surface)?.textContent).toContain('Off');
      disposeRenderedSurface(surface);
      surface.remove();
    }
    expect(base.setThreadReasoningSelection).not.toHaveBeenCalled();
  });

  it('shows the new-task default without making it an explicit draft choice', async () => {
    const { drafts, base } = fixture();
    const surface = renderSurfaceWithDraftCoordinator(base, drafts);
    await waitFor(() => control(surface)?.textContent?.includes('High') === true);
    expect(drafts.read('__new_thread__')?.value.reasoning_selection).toBeUndefined();
  });

  it.each(['ordinary', 'attachment', 'long_text'])('preserves explicit Off across remounts and %s submission', async (kind) => {
    const { drafts, base } = fixture();
    const upload = vi.fn(async (input: FlowerAttachmentUploadInput) => ({
      attachment_id: 'upl_reasoning', name: input.file.name, mime_type: input.file.type,
      size_bytes: input.file.size, digest_sha256: 'e'.repeat(64),
      locator: `attachment://v1/upl_reasoning/${input.file.name}`, source: input.source,
      capability_revision: 'reasoning-attachments',
    }));
    const configured = { ...base,
      loadAttachmentCapability: vi.fn(async () => ({
        model_id: 'openai/gpt-5.2', revision: 'reasoning-attachments', enabled: true,
        supports_long_text: true, max_attachments: 4, max_file_size_bytes: 1_000_000,
        max_total_size_bytes: 2_000_000, routes: { 'text/plain': 'tool_read' as const },
      })), uploadAttachment: upload,
    };
    let surface = renderSurfaceWithDraftCoordinator(configured, drafts);
    await waitFor(() => Boolean(control(surface)?.querySelector('button')));
    control(surface)!.querySelector('button')!.click();
    const off = Array.from(document.querySelectorAll<HTMLButtonElement>('.flower-reasoning-menu:not([inert]) [role="menuitemradio"]'))
      .find((item) => item.textContent?.trim() === 'Off');
    expect(off).toBeDefined();
    off!.click();
    expect(drafts.read('__new_thread__').value.reasoning_selection).toEqual({ level: 'off' });
    disposeRenderedSurface(surface);
    surface.remove();
    surface = renderSurfaceWithDraftCoordinator(configured, drafts);
    await waitFor(() => control(surface)?.textContent?.includes('Off') === true);
    const textarea = surface.querySelector('textarea')!;
    if (kind === 'attachment') {
      const picker = surface.querySelector<HTMLInputElement>('input[type="file"]')!;
      const files = new DataTransfer();
      files.items.add(new File(['Attachment'], 'notes.txt', { type: 'text/plain' }));
      Object.defineProperty(picker, 'files', { configurable: true, value: files.files });
      picker.dispatchEvent(new Event('change', { bubbles: true }));
      await waitFor(() => upload.mock.calls.length === 1);
    }
    textarea.value = kind === 'long_text' ? 'Long text. '.repeat(5001) : 'Keep reasoning disabled';
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const submit = surface.querySelector<HTMLButtonElement>('.flower-composer-submit')!;
    await waitFor(() => !submit.disabled);
    submit.click();
    await waitFor(() => base.launchTurn.mock.calls.length === 1);
    expect(base.launchTurn.mock.calls[0]![0]).toMatchObject({ reasoning_selection: { level: 'off' } });
    if (kind !== 'ordinary') {
      expect(upload).toHaveBeenCalledTimes(1);
      expect(base.launchTurn.mock.calls[0]![0].attachment_ids).toEqual(['upl_reasoning']);
    }
    expect(base.launchTurn.mock.calls[0]![0].thread_id).toBeUndefined();
    await waitFor(() => surface.querySelector('textarea')?.value === '');
  });

  it('retains Off after a failed save and ignores a late save response when another task is selected', async () => {
    const { drafts, base } = fixture();
    const peer = thread({ ...offThread(), thread_id: 'peer', reasoning_selection: { level: 'max' } });
    const patch = deferred<FlowerThreadView>();
    const save = vi.fn().mockRejectedValueOnce(new Error('Unable to save reasoning')).mockImplementationOnce(() => patch.promise);
    const surface = renderSurfaceWithDraftCoordinator({ ...base,
      listThreads: vi.fn(async () => [offThread(), peer]),
      loadThread: vi.fn(async (id) => liveBootstrap(id === 'peer' ? peer : offThread())),
      setThreadReasoningSelection: save,
    }, drafts);
    await select(surface);
    const chooseHigh = async () => {
      await waitFor(() => control(surface)?.querySelector<HTMLButtonElement>('button')?.disabled === false);
      control(surface)!.querySelector('button')!.click();
      const high = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')).find(item => item.textContent?.trim() === 'High');
      await waitFor(() => Boolean(high()));
      high()!.click();
    };
    await chooseHigh();
    await waitFor(() => flowerSurfaceNotifications().some((notice) => notice.message === 'Unable to save reasoning'));
    expect(control(surface)?.textContent).toContain('Off');
    await chooseHigh();
    await select(surface, 'peer');
    patch.resolve(liveBootstrap(thread({ ...offThread(), reasoning_selection: { level: 'high' }, settings_revision: 2 })));
    await waitFor(() => control(surface)?.textContent?.includes('Max') === true);
    await select(surface);
    await waitFor(() => control(surface)?.textContent?.includes('High') === true);
    expect(drafts.read('peer').value.reasoning_selection).toBeUndefined();
  });

  it('does not include a stale reasoning draft in an existing-task send', async () => {
    const { drafts, base } = fixture();
    drafts.open('thread-1').mutate((value) => ({ ...value, reasoning_selection: { level: 'high' } }));
    const surface = renderSurfaceWithDraftCoordinator(base, drafts);
    await select(surface);
    await waitFor(() => control(surface)?.textContent?.includes('Off') === true);
    const textarea = surface.querySelector('textarea')!;
    textarea.value = 'Continue this task';
    textarea.dispatchEvent(new InputEvent('input', { bubbles: true }));
    const submit = surface.querySelector<HTMLButtonElement>('.flower-composer-submit')!;
    await waitFor(() => !submit.disabled);
    submit.click();
    await waitFor(() => base.launchTurn.mock.calls.length === 1);
    expect(base.launchTurn.mock.calls[0]![0]).toMatchObject({ thread_id: 'thread-1' });
    expect(base.launchTurn.mock.calls[0]![0]).not.toHaveProperty('reasoning_selection');
    await waitFor(() => surface.querySelector('textarea')?.value === '');
  });

  it.each(['running', 'waiting_user'] as const)('keeps reasoning read-only in %s', async (status) => {
    const { drafts, base } = fixture();
    const waiting = thread({ ...offThread(), status, ...(status === 'waiting_user' ? { input_request: inputRequest() } : {}) });
    base.listThreads = vi.fn(async () => [waiting]);
    base.loadThread = vi.fn(async () => liveBootstrap(waiting));
    const surface = renderSurfaceWithDraftCoordinator(base, drafts);
    await select(surface);
    await waitFor(() => base.loadThread.mock.calls.length > 0);
    if (status === 'waiting_user') await waitFor(() => Boolean(surface.querySelector('[data-flower-input-request-prompt]')));
    else await waitFor(() => control(surface)?.textContent?.includes('Off') === true);
    expect(surface.querySelector('[data-flower-composer-control="model_reasoning"] .flower-reasoning-segment-button')).toBeNull();
  });
});

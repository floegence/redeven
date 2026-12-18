import '../../index.css';
import '../flower-feature.css';
import { render } from 'solid-js/web';
import { createSignal, onCleanup } from 'solid-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { FloeConfigProvider, LayoutProvider } from '@floegence/floe-webapp-core';
import { FlowerSurface, createFlowerComposerDraftCoordinator, type FlowerSurfaceAdapter } from '../../../../../flower_ui/src';
import { I18nProvider } from '../i18n';
import { REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY } from '../i18n/storageKey';
import { checkFlowerComputationOwnership, deferred, liveBootstrap, thread } from '../FlowerSurface.navigation.testHarness';
import { fixtureChunk, liveStream, publishedItem, publishedTranscript } from '../FlowerSurface.publishedTranscript.testFixture';
import { AppCreationWorkspace } from './AppCreationWorkspace';
import { canvasFlowerAdapter } from '../../styles/tessiven-flower.test-support';

beforeEach(checkFlowerComputationOwnership);

let dispose: (() => void) | undefined;
let host: HTMLDivElement;
afterEach(() => { dispose?.(); host?.remove(); localStorage.removeItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY); });

it.each([897, 390])('keeps a real embedded composer usable at %ipx without a conversation rail', async width => {
  await page.viewport(width, 800);
  host = document.createElement('div');
  host.style.cssText = 'height:720px;width:100%;min-width:0';
  document.body.append(host);
  dispose = render(() => {
    const coordinator = createFlowerComposerDraftCoordinator();
    const adapter = canvasFlowerAdapter();
    onCleanup(() => coordinator.dispose());
    return <FloeConfigProvider><LayoutProvider><FlowerSurface adapter={adapter} draftCoordinator={coordinator}
      embeddedConversation={{ scope: 'plugin-layout', render: parts => <div style={{ display: 'flex', 'flex-direction': 'column', 'min-width': 0, height: '100%' }}>
        <div style={{ flex: 1, 'min-height': 0 }}>{parts.conversation}</div>{parts.composer}
      </div> }} notify={() => {}} /></LayoutProvider></FloeConfigProvider>;
  }, host);
  await expect.element(page.getByRole('textbox')).toBeVisible();
  const composer = host.querySelector<HTMLElement>('.flower-composer')!;
  const rect = composer.getBoundingClientRect();
  expect(rect.width).toBeGreaterThan(Math.min(width - 80, 650));
  expect(rect.right).toBeLessThanOrEqual(width);
  expect(host.querySelector('.flower-component-rail-resizer')).toBeNull();
  await page.getByRole('textbox').fill('Create a focused task timer');
  await expect.element(page.getByRole('button', { name: 'Send', exact: true })).toBeEnabled();
});

it.each([
  { width: 1280, theme: 'light' },
  { width: 1280, theme: 'dark' },
  { width: 390, theme: 'light' },
  { width: 390, theme: 'dark' },
  { width: 1280, theme: 'light', locale: 'zh-CN' },
  { width: 390, theme: 'dark', locale: 'zh-CN' },
  { width: 320, theme: 'light', locale: 'zh-CN' },
  { width: 1280, theme: 'light', started: true },
  { width: 1280, theme: 'dark', locale: 'zh-CN', started: true },
  { width: 390, theme: 'dark', locale: 'zh-CN', started: true },
  { width: 320, height: 480, theme: 'light', locale: 'zh-CN', started: true },
])('integrates the actual Redi composer in the $width px $theme $locale workspace (started: $started)', async ({ width, height = 800, theme, locale, started }) => {
  localStorage.setItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY, locale ?? 'en-US');
  await page.viewport(width, height);
  document.documentElement.classList.remove('light', 'dark');
  document.documentElement.classList.add(theme);
  host = document.createElement('div');
  host.style.cssText = `height:${height}px;width:100%;min-width:0`;
  document.body.append(host);
  let begin: (() => void) | undefined;
  dispose = render(() => {
    const coordinator = createFlowerComposerDraftCoordinator();
    const adapter = canvasFlowerAdapter();
    onCleanup(() => coordinator.dispose());
    return <FloeConfigProvider><LayoutProvider><I18nProvider><AppCreationWorkspace
      draftCoordinator={coordinator} draftID="new" visible canManage onBack={() => {}} onSaved={() => {}} onInstalled={() => {}}
      renderFlower={options => {
        begin = () => { options.embeddedConversation.onSubmit?.(); };
        return <div class="ai-readiness-boundary h-full min-h-0" data-embedded="true">
        <div class="h-full min-h-0" data-ai-readiness-content>
          <FlowerSurface adapter={adapter} draftCoordinator={coordinator} embeddedConversation={options.embeddedConversation} transcriptVisible={options.transcriptVisible} notify={() => {}} />
        </div>
      </div>; }}
    /></I18nProvider></LayoutProvider></FloeConfigProvider>;
  }, host);
  await expect.element(page.getByRole('textbox')).toBeVisible();
  if (started) begin?.();
  const composer = host.querySelector<HTMLElement>('.flower-composer')!;
  const main = host.querySelector<HTMLElement>('.plugin-creation-main')!;
  const rect = composer.getBoundingClientRect();
  expect(rect.width).toBeGreaterThan(Math.min(started ? 260 : 300, width - 40));
  expect(rect.right).toBeLessThanOrEqual(main.getBoundingClientRect().right);
  expect(host.querySelectorAll('textarea')).toHaveLength(1);
  // The real EnvAIPage readiness boundary intentionally passes through canvas
  // input. This page must opt its complete embedded interaction region back in.
  expect(getComputedStyle(composer).pointerEvents).toBe('auto');
  expect(host.querySelector('.plugin-creation-flower-composer')!.children).toHaveLength(1);
  const background = host.querySelector<HTMLElement>(started ? '.plugin-creation-empty-preview .plugin-creation-atmosphere' : '.plugin-creation-main > .plugin-creation-atmosphere')!;
  expect(background.getAttribute('aria-hidden')).toBe('true');
  expect(getComputedStyle(background).pointerEvents).toBe('none');
  expect(host.scrollWidth).toBeLessThanOrEqual(width);
  if (locale === 'zh-CN') {
    await expect.element(page.getByRole('button', { name: '返回创建历史', exact: true })).toBeVisible();
    await expect.element(page.getByPlaceholder('告诉 Redi 你希望应用实现什么功能…')).toBeVisible();
  }
  const toolbar = host.querySelector<HTMLElement>('.plugin-creation-toolbar')!;
  expect(toolbar.scrollWidth).toBeLessThanOrEqual(toolbar.clientWidth);
  await page.screenshot({ path: `__screenshots__/workspace-${width}-${theme}${locale ? '-'+locale : ''}${started ? '-generating' : ''}.png` });
  if (started && width === 1280) {
    const animations = host.querySelector('.plugin-creation-composition')!.getAnimations({ subtree: true });
    for (const animation of animations) animation.pause();
    for (const time of [0, 800, 1800, 3800]) {
      for (const animation of animations) animation.currentTime = time;
      await page.screenshot({ path: `__screenshots__/workspace-${theme}-composition-${time}.png` });
    }
    for (const animation of animations) animation.play();
  }
  if (started && width < 720) {
    expect(background.dataset.active).toBe('false');
    await page.getByRole('tab', { name: locale === 'zh-CN' ? '预览' : 'Preview', exact: true }).click();
    await expect.poll(() => host.querySelector<HTMLElement>('.plugin-creation-empty-preview .plugin-creation-atmosphere')!.dataset.active).toBe('true');
    const canvas = host.querySelector<HTMLElement>('.plugin-creation-empty-preview')!;
    const composition = host.querySelector<HTMLElement>('.plugin-creation-placeholder')!.getBoundingClientRect();
    const bounds = canvas.getBoundingClientRect();
    expect(canvas.scrollWidth).toBeLessThanOrEqual(canvas.clientWidth);
    expect(composition.top).toBeGreaterThanOrEqual(bounds.top);
    expect(composition.bottom).toBeLessThanOrEqual(bounds.bottom);
    await page.screenshot({ path: `__screenshots__/workspace-${width}-${theme}-generating-preview.png` });
  }
  document.documentElement.classList.remove(theme);
});

it('acknowledges a warm Studio update only after returning from the mobile preview', async () => {
  await page.viewport(390, 800);
  localStorage.setItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY, 'en-US');
  host = document.createElement('div');
  host.style.cssText = 'height:800px;width:390px';
  document.body.append(host);
  const [id, setID] = createSignal('');
  let begin!: () => void;
  let seed = thread({updated_at_ms: 7, thread_id: 'studio-reading', read_status: {
    is_unread: true, snapshot: {activity_revision: 7}, read_state: {last_seen_activity_revision: 0},
  }});
  const markThreadRead = vi.fn<FlowerSurfaceAdapter['markThreadRead']>(async (_id, snapshot) => ({
    is_unread: false, snapshot, read_state: {last_seen_activity_revision: snapshot.activity_revision},
  }));
  const stream = liveStream(liveBootstrap(seed, 7).current);
  stream.envelope({schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [seed]});
  const launchTurn = vi.fn(canvasFlowerAdapter().launchTurn);
  const runtime = {...canvasFlowerAdapter(), launchTurn, markThreadRead, loadThread: async () => liveBootstrap(seed, seed.updated_at_ms),
    connectLiveStream: stream.connect, listThreads: async () => [seed]};
  dispose = render(() => {
    const coordinator = createFlowerComposerDraftCoordinator();
    onCleanup(() => coordinator.dispose());
    return <FloeConfigProvider><LayoutProvider><I18nProvider><AppCreationWorkspace
      draftCoordinator={coordinator} draftID="new" visible canManage onBack={() => {}} onSaved={() => {}} onInstalled={() => {}}
      renderFlower={options => {
        begin = () => options.embeddedConversation.onSubmit?.();
        const embedded = Object.create(options.embeddedConversation, { threadID: {get: id}, onDraftPresence: {value: undefined} });
        return <div class="ai-readiness-boundary h-full min-h-0" data-embedded="true"><div class="h-full min-h-0" data-ai-readiness-content>
          <FlowerSurface adapter={runtime} draftCoordinator={coordinator} embeddedConversation={embedded}
            engaged transcriptVisible={options.transcriptVisible} notify={() => {}} />
        </div></div>;
      }} /></I18nProvider></LayoutProvider></FloeConfigProvider>;
  }, host);
  const revisions = () => markThreadRead.mock.calls.map(([, snapshot]) => snapshot.activity_revision);
  await expect.element(page.getByRole('textbox')).toBeVisible();
  begin();
  setID(seed.thread_id);
  await expect.poll(revisions).toEqual([7]);
  await page.getByRole('tab', {name: 'Preview', exact: true}).click();
  const transcript = host.querySelector<HTMLElement>('.flower-chat-transcript')!;
  await expect.poll(() => transcript.checkVisibility()).toBe(false);
  seed = thread({...seed, updated_at_ms: 8, read_status: {
    is_unread: true, snapshot: {activity_revision: 8}, read_state: {last_seen_activity_revision: 7},
  }, messages: [...seed.messages, {role: 'assistant', id: 'answer-8', turn_id: 'turn-1', content: 'Arrived during preview', status: 'complete', created_at_ms: 8}]});
  stream.envelope({schema_version: 3, kind: 'summary.batch', summaries: [seed]});
  await expect.poll(() => transcript.textContent).toContain('Arrived during preview');
  expect(host.querySelector('[data-flower-transcript-visible]')?.getAttribute('data-flower-transcript-visible')).toBe('false');
  expect(revisions()).toEqual([7]);
  await page.getByRole('tab', {name: 'Conversation', exact: true}).click();
  await expect.poll(revisions).toEqual([7, 8]);
  await userEvent.click(host.querySelector<HTMLElement>('.plugin-creation-toolbar [data-flower-actions-trigger]')!);
  await page.getByRole('menuitem', {name: 'Open subagents', exact: true}).click();
  await expect.element(page.getByRole('dialog', {name: 'Subagents', exact: true})).toBeVisible();
  await userEvent.keyboard('{Escape}');
  expect(transcript.checkVisibility()).toBe(true);
  await page.getByRole('textbox').fill('Add a timer to the preview');
  await userEvent.keyboard('{Enter}');
  const bubble = transcript.querySelector('[data-flower-message-arrival] .flower-message-bubble-user')!;
  expect(bubble.textContent).toContain('Add a timer to the preview');
  expect(getComputedStyle(bubble).animationName).toBe('flower-message-arrival');
  expect(getComputedStyle(bubble).transform).toBe('none');
  await expect.poll(() => launchTurn.mock.calls.length).toBe(1);
  expect(launchTurn.mock.calls[0][0].thread_id).toBe(seed.thread_id);
  expect(transcript.scrollWidth).toBeLessThanOrEqual(transcript.clientWidth);
});

it('floats one retry above the mobile Studio transcript without resizing its composer or replaying successful reads', async () => {
  await page.viewport(390, 800);
  localStorage.setItem(REDEVEN_LANGUAGE_PREFERENCE_STORAGE_KEY, 'en-US');
  host = document.createElement('div');
  host.style.cssText = 'height:800px;width:390px';
  document.body.append(host);
  const [id, setID] = createSignal('');
  let begin!: () => void;
  const seed = thread({ thread_id: 'studio-body', messages: [] });
  const text = 'A complete answer.';
  const items = ['second', 'last'].map((key, index) => publishedItem({ id: key, kind: 'assistant', ordinal: index + 1,
    canonical_ordinal: index + 1, turn_id: 'turn-' + key, run_id: 'run-' + key,
    body: { field: 'content', source_id: key, bytes: text.length, preview_bytes: 0 } }, true));
  const history = publishedTranscript(seed, items, 0);
  const stream = liveStream(liveBootstrap(seed, 1).current);
  stream.envelope({schema_version: 3, kind: 'ready', baseline_complete: true, summaries: [seed]});
  const gate = deferred<void>();
  const attempts: string[] = [];
  let released = false;
  const runtime: FlowerSurfaceAdapter = { ...canvasFlowerAdapter(), ...history, listThreads: async () => [seed], connectLiveStream: stream.connect,
    loadHistoryBody: async (id, input) => {
      attempts.push(input.item_id);
      if (input.item_id !== 'last' && !released) { await gate.promise; throw new Error('Rejected body'); }
      return fixtureChunk(id, input, text);
    } };
  dispose = render(() => {
    const coordinator = createFlowerComposerDraftCoordinator();
    onCleanup(() => coordinator.dispose());
    return <FloeConfigProvider><LayoutProvider><I18nProvider><AppCreationWorkspace
      draftCoordinator={coordinator} draftID="new" visible canManage onBack={() => {}} onSaved={() => {}} onInstalled={() => {}}
      renderFlower={options => {
        begin = () => options.embeddedConversation.onSubmit?.();
        const embedded = Object.create(options.embeddedConversation, { threadID: {get: id}, onDraftPresence: {value: undefined} });
        return <div class="ai-readiness-boundary h-full min-h-0" data-embedded="true"><div class="h-full min-h-0" data-ai-readiness-content>
          <FlowerSurface adapter={runtime} draftCoordinator={coordinator} embeddedConversation={embedded}
            engaged transcriptVisible={options.transcriptVisible} notify={() => {}} />
        </div></div>;
      }} /></I18nProvider></LayoutProvider></FloeConfigProvider>;
  }, host);
  await expect.element(page.getByRole('textbox')).toBeVisible();
  begin(); setID(seed.thread_id);
  await expect.poll(() => attempts.length).toBe(2);
  const viewport = host.querySelector<HTMLElement>('.flower-chat-transcript')!;
  const editor = host.querySelector<HTMLTextAreaElement>('textarea')!;
  const geometry = () => [editor.getBoundingClientRect().top, viewport.clientHeight, viewport.scrollTop, viewport.scrollHeight];
  const before = geometry();
  released = true; gate.resolve();
  const retry = () => host.querySelector<HTMLButtonElement>('.flower-chat-notices .flower-history-navigation[role=alert] button');
  await expect.poll(() => retry()?.checkVisibility()).toBe(true);
  expect(host.querySelectorAll('.flower-history-navigation')).toHaveLength(1);
  expect(viewport.querySelector('[role=alert], [data-flower-prose-boundary] button')).toBeNull();
  expect(geometry()).toEqual(before);
  await userEvent.click(retry()!);
  await expect.poll(() => viewport.querySelectorAll('[data-flower-reading-item] p').length).toBe(2);
  expect(attempts.sort()).toEqual(['last', 'second', 'second']);
  expect(retry()).toBeNull();
  expect(host.scrollWidth).toBeLessThanOrEqual(390);
});

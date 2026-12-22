import '../index.css';
import { createSignal } from 'solid-js';
import './flower-feature.css';
import { createTerminalReferenceSource } from './widgets/terminalReferenceSource';
import { terminalReferenceText } from './i18n/locales/terminalReferences';
import './widgets/terminal-redi.css';

import { expect, it, onTestFinished, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../flower_ui/src/copy';
import { FlowerConversationLayout } from '../../../../flower_ui/src/FlowerConversationLayout';
import {
  adapter,
  renderSurfaceWithAdapterProps,
  settingsSnapshot,
  waitFor,
} from './FlowerSurface.navigation.testHarness';

const companionCopy = {
  label: 'Switch Redi conversation', searchPlaceholder: 'Search conversations...',
  newConversation: 'New conversation', empty: 'No matching conversations', queued: 'Queued',
  threadList: DEFAULT_FLOWER_SURFACE_COPY.threadList,
};
const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

it('keeps terminal Redi actions aligned as the split narrows and expands', async () => {
  await page.viewport(1280, 900);
  const runtime = renderSurfaceWithAdapterProps(adapter(true), {
    presentation: 'full', engaged: true, transcriptVisible: true,
    embeddedConversation: {
      scope: 'ordinary:terminal:["local","term"]', ordinaryDraft: true, controlledThread: true, locateTerminal: vi.fn(),
      render: parts => <div class="tr-chat" data-floe-dialog-surface-host="true" data-floe-surface-portal-layer="true">
        <div class="flower-surface flower-surface-companion relative flex h-full min-h-0 flex-col">
          <FlowerConversationLayout parts={parts} transcriptClass="tr-transcript" composerClass="tr-composer" />
          {parts.actionOverlays}
        </div>
      </div>,
    },
  });
  runtime.className = 'terminal-work-area';
  Object.assign(runtime.style, { width: '720px', height: '480px' });
  const inlineModel = () => runtime.querySelector('[data-flower-composer-inline-item="model_reasoning"]');
  await waitFor(() => Boolean(inlineModel()));
  await document.fonts.ready;
  const editor = runtime.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  await userEvent.fill(editor, 'Keep this draft');
  const footer = runtime.querySelector<HTMLElement>('.flower-composer-footer')!;
  const bounds = (selector: string) => footer.querySelector(selector)!.getBoundingClientRect();
  const centerY = (rect: DOMRect) => rect.top + rect.height / 2;
  for (const width of [400, 399, 320, 284, 160, 140, 120, 240, 720]) {
    runtime.style.width = width + 'px';
    await frame(); await frame(); await frame();
    const row = footer.getBoundingClientRect();
    const attach = bounds('.flower-composer-attachment-button');
    const send = bounds('[data-flower-primary-action="send"]');
    expect(footer.scrollWidth, 'no clipped actions at ' + width).toBeLessThanOrEqual(footer.clientWidth + 1);
    expect(attach.left).toBeCloseTo(row.left, 0);
    expect(send.right, 'send position at ' + width).toBeCloseTo(row.right, 0);
    if (width >= 140) expect(centerY(attach), 'action alignment at ' + width).toBeCloseTo(centerY(send), 0);
    expect(editor.value).toBe('Keep this draft');
    expect(document.activeElement).toBe(editor);
    if (width > 240) continue;
    const more = footer.querySelector<HTMLButtonElement>('.flower-composer-more-button')!;
    const rect = more.getBoundingClientRect();
    expect(rect.left >= attach.right || rect.top >= attach.bottom, 'no overlap at ' + width).toBe(true);
    expect(rect.right).toBeLessThanOrEqual(send.left);
    expect(centerY(rect)).toBeCloseTo(centerY(send), 0);
    if (width === 160) {
      // Escape during the opening frame must still dismiss the menu.
      more.focus();
      more.click();
      expect(more.getAttribute('aria-expanded')).toBe('true');
      more.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      expect(more.getAttribute('aria-expanded')).toBe('false');
      await userEvent.click(editor);
    }
    if (width === 140 || width === 240) {
      await userEvent.click(more);
      await waitFor(() => Boolean(runtime.querySelector('[data-flower-composer-more-panel][data-floating-presence="open"]')));
      const panel = runtime.querySelector<HTMLElement>('[data-flower-composer-more-panel]')!;
      const model = panel.querySelector<HTMLElement>('.flower-model-reasoning-model-label')!;
      expect(model.clientWidth).toBeGreaterThan(28);
      expect(panel.scrollWidth).toBeLessThanOrEqual(panel.clientWidth + 1);
      for (const control of panel.querySelectorAll('button')) {
        expect(control.getBoundingClientRect().right).toBeLessThanOrEqual(panel.getBoundingClientRect().right + 1);
      }
      await userEvent.keyboard('{Escape}');
      await expect.poll(() => more.getAttribute('aria-expanded')).toBe('false');
      await expect.element(page.elementLocator(more)).toHaveFocus();
      await userEvent.click(editor);
    }
  }
  expect(inlineModel()).not.toBeNull();
});

it.each([['light', 544], ['dark', 544], ['dark', 360]] as const)('keeps the companion footer empty and stable during Desktop model failure in %s at %ipx', async (theme, width) => {
  await page.viewport(1280, 900);
  const previousClass = document.documentElement.className;
  document.documentElement.classList.toggle('dark', theme === 'dark');
  onTestFinished(() => { document.documentElement.className = previousClass; });
  const source = adapter(false);
  const snapshot = { ...settingsSnapshot(false), model_profile: { schema_version: 1 as const, current_model_id: '', providers: [] },
    model_source: { kind: 'desktop_model_source' as const, state: 'error' as const, label: 'Desktop' as const } };
  const runtime = renderSurfaceWithAdapterProps({ ...source, loadSettings: vi.fn(async () => snapshot),
    modelSourceRecovery: { ...source.modelSourceRecovery!, describe: () => 'Desktop 模型桥接绑定失败，请检查连接。' },
  }, { presentation: 'companion', companionOpen: true, engaged: true, transcriptVisible: true, companionCopy,
    copy: { ...DEFAULT_FLOWER_SURFACE_COPY, chat: { ...DEFAULT_FLOWER_SURFACE_COPY.chat,
      configureProviderBeforeChat: '先设置模型提供商，就可以开始对话。' } },
  });
  runtime.className = 'flower-activity-companion floe-bottom-bar-companion';
  runtime.dataset.companionPhase = 'expanded';
  Object.assign(runtime.style, { position: 'relative', width: `${width}px`, height: '620px' });
  await waitFor(() => Boolean(runtime.querySelector('.flower-model-source-status-footer')));
  await document.fonts.ready;
  const states = new Set<string>();
  for (let index = 0; index < 90; index += 1) {
    await frame();
    if (index < 18) continue;
    const composer = runtime.querySelector<HTMLElement>('.flower-composer')!;
    states.add(JSON.stringify({ width: composer.clientWidth, height: composer.clientHeight,
      inline: [...runtime.querySelectorAll('[data-flower-composer-inline-item]')].map(node => node.getAttribute('data-flower-composer-inline-item')),
      more: Boolean(runtime.querySelector('.flower-composer-more-button')) }));
  }
  expect.soft([...states], 'the footer must settle instead of cycling between layouts').toHaveLength(1);
  const footer = runtime.querySelector<HTMLElement>('.flower-composer-footer')!;
  expect.soft(footer.querySelectorAll('[data-flower-composer-inline-item]')).toHaveLength(0);
  expect.soft(footer.innerText.trim()).toBe('');
  expect.soft(runtime.querySelector('.flower-chat-header .flower-working-directory-browse')).toBeNull();
  expect.soft(runtime.querySelector('.flower-new-working-directory')).toBeNull();
  expect.soft(runtime.querySelector('.flower-model-source-status-footer')?.closest('.flower-composer')).toBeNull();
  await page.screenshot({ element: runtime, path: `__screenshots__/companion-composer-${theme}-${width}.png` });
  const more = runtime.querySelector<HTMLButtonElement>('.flower-composer-more-button')!;
  expect(more).not.toBeNull();
  await userEvent.click(more);
  await waitFor(() => Boolean(document.querySelector('[data-flower-composer-more-panel]')));
  expect(document.querySelector('[data-flower-composer-more-item="permission"]')).not.toBeNull();
  expect(document.querySelector('[data-flower-composer-more-item="model_reasoning"]')).not.toBeNull();
});

it.each([undefined, '/chosen-project'])('sends the retained draft after changing permission through More with directory preference %j', async rememberedDirectory => {
  await page.viewport(1280, 900);
  const source = {
    ...adapter(true),
    loadSettings: async () => ({
      ...settingsSnapshot(true),
      conversation_preferences: rememberedDirectory === undefined ? undefined : {
        revision: 1, working_dir: rememberedDirectory, reasoning_by_model: {},
      },
    }),
    getWorkingDirectoryPathContext: vi.fn(async () => ({ agentHomePathAbs: '/workspace', homePathAbs: '/workspace', defaultRootId: 'workspace',
      roots: [{ id: 'workspace', label: 'Workspace', pathAbs: '/workspace', kind: 'home', permissions: { read: true, write: true } }] })),
    listWorkingDirectoryEntries: vi.fn(async () => []),
  };
  const runtime = renderSurfaceWithAdapterProps(source, {
    presentation: 'companion', companionOpen: true, engaged: true, transcriptVisible: true, companionCopy,
  });
  Object.assign(runtime.style, { width: '544px', height: '620px' });
  await waitFor(() => Boolean(runtime.querySelector('.flower-composer-more-button')));
  const editor = runtime.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  const draft = 'Retained draft 中文';
  await userEvent.fill(editor, draft);
  expect(runtime.querySelectorAll('[data-flower-composer-inline-item]')).toHaveLength(0);
  expect(runtime.querySelector('.flower-working-directory-control')).toBeNull();
  await userEvent.click(runtime.querySelector<HTMLButtonElement>('.flower-composer-more-button')!);
  await waitFor(() => Boolean(document.querySelector('[data-flower-composer-more-item="permission"] .flower-permission-trigger')));
  await userEvent.click(document.querySelector<HTMLButtonElement>('[data-flower-composer-more-item="permission"] .flower-permission-trigger')!);
  await waitFor(() => Boolean(document.querySelector('.flower-permission-menu-item[data-permission-type="full_access"]')));
  await userEvent.click(document.querySelector<HTMLButtonElement>('.flower-permission-menu-item[data-permission-type="full_access"]')!);
  await waitFor(() => document.querySelector('[data-flower-composer-more-item="permission"] .flower-permission-selector')?.getAttribute('data-permission-type') === 'full_access');
  expect(runtime.querySelector('.flower-composer textarea')).toBe(editor);
  expect(editor.value).toBe(draft);
  expect(runtime.querySelectorAll('[data-flower-composer-inline-item]')).toHaveLength(0);
  await userEvent.keyboard('{Escape}');
  await waitFor(() => !document.querySelector('[data-flower-composer-more-panel]'));
  await userEvent.click(editor);
  await userEvent.keyboard('{Enter}');
  await vi.waitFor(() => expect(source.launchTurn).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    prompt: draft, working_dir: rememberedDirectory ?? '', permission_type: 'full_access',
  })));
});

it('treats a measured zero-width control viewport as no space rather than restoring every control', async () => {
  await page.viewport(1280, 900);
  const runtime = renderSurfaceWithAdapterProps(adapter(true), {});
  Object.assign(runtime.style, { width: '800px', height: '620px' });
  await waitFor(() => Boolean(runtime.querySelector('[data-flower-composer-inline-item]')));
  const controls = runtime.querySelector<HTMLElement>('.flower-composer-controls-viewport')!;
  controls.style.flex = '0 0 0px';
  controls.style.width = '0px';
  await waitFor(() => controls.getBoundingClientRect().width === 0);
  await frame(); await frame(); await frame();
  expect(runtime.querySelectorAll('[data-flower-composer-inline-item]')).toHaveLength(0);
  expect(runtime.querySelector('.flower-composer-more-button')).not.toBeNull();
});

it('offers a live terminal reference without a file root and freezes only on selection', async () => {
  const read = vi.fn(() => ({ chipLabel: 'Example', label: 'Screen · Example', text: 'pnpm test\n  failure 🪷', truncated: false }));
  const runtime = renderSurfaceWithAdapterProps({ ...adapter(true), listWorkingDirectoryEntries: undefined }, {
    presentation: 'full', engaged: true, transcriptVisible: true,
    embeddedConversation: {
      scope: 'ordinary:terminal:example', ordinaryDraft: true, controlledThread: true, locateTerminal: vi.fn(),
      terminal: { sourceID: 'example', attached: false, capture: () => undefined, render: () => null,
        references: { key: 'example', title: 'Example', kinds: () => ['screen'], read,
          copy: terminalReferenceText['en-US'] } },
      render: parts => <div class="tr-chat"><div class="flower-surface flower-surface-companion relative flex h-full min-h-0 flex-col">
        <FlowerConversationLayout parts={parts} transcriptClass="tr-transcript" composerClass="tr-composer" />{parts.actionOverlays}
      </div></div>,
    },
  });
  runtime.className = 'terminal-work-area';
  Object.assign(runtime.style, { width: '720px', height: '480px' });
  const editor = () => runtime.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  await waitFor(() => Boolean(editor()));
  await userEvent.click(editor());
  await userEvent.fill(editor(), '请分析@terminal');
  const option = page.getByRole('option', { name: /Terminal screen/ });
  await expect.element(option).toBeVisible();
  expect(read).not.toHaveBeenCalled();
  await userEvent.keyboard('{Tab}');
  await expect.poll(() => editor().value).toBe('请分析');
  expect(read).toHaveBeenCalledExactlyOnceWith('screen');
  await expect.element(page.getByText('Example', {exact:true})).toBeVisible();
  await userEvent.keyboard('@{Enter}');
  await expect.poll(() => read.mock.calls.length).toBe(2);
  expect(runtime.querySelectorAll('.flower-composer-reference-chip')).toHaveLength(1);
  expect(document.activeElement).toBe(editor());
});

it('keeps history opt-in, selections and repository mentions independent in a Project composer with sharing off', async () => {
  await page.viewport(1280, 900);
  let selected = '';
  const [live, updateScreen] = createSignal('live screen');
  let visible = '  frozen history 🪷';
  const references = createTerminalReferenceSource({
    viewport: () => ({ referenceView: () => ({ history: true, screen: live }),
      getVisibleScreenText: () => visible, hasSelection: () => !!selected, getSelectionText: () => selected }),
    title: () => 'Build', locale: () => 'en-US', copy: () => terminalReferenceText['en-US'], mode: () => 'automatic',
  });
  references.setRequest(references.prepare());
  const source = adapter(true);
  const runtime = renderSurfaceWithAdapterProps(source, {
    presentation: 'full', engaged: true, transcriptVisible: true,
    embeddedConversation: {
      scope: 'project:demo:role', controlledThread: true, repositories: [{ name: 'Atlas', path: '/workspace/atlas' }],
      terminal: { sourceID: 'a', attached: false, capture: () => undefined, render: () => null, references: references.source },
      render: parts => <div class="flower-surface flower-surface-companion relative flex h-full min-h-0 flex-col">
        <FlowerConversationLayout parts={parts} transcriptClass="tr-transcript" composerClass="tr-composer" />{parts.actionOverlays}
      </div>,
    },
  });
  Object.assign(runtime.style, { width: '610px', height: '670px' });
  const chips = () => runtime.querySelectorAll('.flower-composer-reference-chip');
  await expect.poll(() => chips().length).toBe(1);
  expect(chips()[0].querySelector('.flower-composer-reference-chip-label')?.textContent).toBe('Build');
  expect(runtime.querySelector('[data-terminal-offer]')).toBeNull();
  const field = runtime.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  await userEvent.fill(field, 'Inspect @history');
  await page.getByRole('option', { name: /Visible history/ }).click();
  visible = 'scrolled again';
  selected = '  selection';
  await userEvent.fill(field, 'Inspect @selection');
  await page.getByRole('option', { name: /Selected Text/ }).click();
  await expect.poll(() => chips().length).toBe(3);
  selected = '';
  references.setRequest(references.prepare('  selection'));
  await userEvent.fill(field, 'Inspect @');
  await expect.element(page.getByRole('option', { name: /Atlas/ })).toBeVisible();
  await page.getByRole('option', { name: /Terminal screen/ }).click();
  await expect.poll(() => chips().length).toBe(3);
  updateScreen('changed before send');
  await userEvent.keyboard('{Enter}');
  await vi.waitFor(() => expect(source.launchTurn).toHaveBeenCalledOnce());
  const input = vi.mocked(source.launchTurn).mock.calls[0][0];
  expect(input.terminal_share).toBeUndefined();
  expect(input.prompt).toBe('Inspect');
  expect(input.context_action).toMatchObject({ context: ['live screen', '  frozen history 🪷', '  selection'].map(text => ({
    kind: 'reference_snapshot', reference_snapshot: { kind: 'terminal', text },
  })) });
});

function terminalDraft(mode: 'automatic' | 'selected', explicit = false) {
  const [selected, select] = createSignal(mode === 'selected' ? '' : 'first selection');
  const [screen, output] = createSignal('original output');
  const references = createTerminalReferenceSource({
    viewport: () => ({ referenceView: () => ({ history: false, screen }),
      getVisibleScreenText: () => '', hasSelection: () => !!selected(), getSelectionText: selected }),
    title: () => 'Build', locale: () => 'en-US', copy: () => terminalReferenceText['en-US'], mode: () => mode,
  });
  references.setRequest(references.prepare(explicit ? selected() : undefined));
  const capture = vi.fn(() => ({ terminal_ref: 'a', input: true }));
  const source = adapter(true);
  const runtime = renderSurfaceWithAdapterProps(source, {
    presentation: 'full', engaged: true, transcriptVisible: true,
    embeddedConversation: {
      scope: 'ordinary:terminal:repeat', ordinaryDraft: true, controlledThread: true,
      prepareTurn: async input => {
        output('output after send');
        select('selection after send');
        return input;
      },
      terminal: { sourceID: 'a', attached: true, capture, render: () => null, references: references.source },
      render: parts => <div class="flower-surface flower-surface-companion relative flex h-full min-h-0 flex-col">
        <FlowerConversationLayout parts={parts} transcriptClass="tr-transcript" composerClass="tr-composer" />{parts.actionOverlays}
      </div>,
    },
  });
  Object.assign(runtime.style, { width: '580px', height: '540px' });
  const labels = () => Array.from(runtime.querySelectorAll('.flower-composer-reference-chip-label'), node => node.textContent);
  const remove = (index: number) => userEvent.click(runtime.querySelectorAll<HTMLButtonElement>('.flower-composer-reference-chip-remove')[index]);
  return { runtime, source, selected, select, output, references, capture, labels, remove };
}

it('starts without a selection in selection-only mode and follows only the selected passage', async () => {
  const { runtime, source, select, output, labels, references } = terminalDraft('selected');
  await expect.poll(() => references.source.request).toBeUndefined();
  expect(labels()).toEqual([]);
  const field = runtime.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  await userEvent.fill(field, 'Inspect');
  select('excerpt');
  output('excluded screen');
  await expect.poll(labels).toEqual(['Selected Text']);
  expect(document.activeElement).toBe(field);
  await userEvent.keyboard('{Enter}');
  await vi.waitFor(() => expect(source.launchTurn).toHaveBeenCalledOnce());
  expect(vi.mocked(source.launchTurn).mock.calls[0][0].context_action).toMatchObject({
    context: [{ reference_snapshot: { text: 'excerpt' } }],
  });
  expect(labels()).toEqual([]);
});

it('tracks the unsent screen and selection, then freezes both before preparing the turn', async () => {
  const { runtime, source, selected, select, output, labels, references } = terminalDraft('automatic', true);
  await expect.poll(labels).toEqual(['Build', 'Selected Text']);
  const field = runtime.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  await userEvent.fill(field, 'Explain');
  select('');
  await expect.poll(labels).toEqual(['Build']);
  select('intermediate');
  await expect.poll(labels).toEqual(['Build', 'Selected Text']);
  select('second selection');
  references.setRequest(references.prepare(selected()));
  output('later output');
  await frame();
  expect(labels()).toEqual(['Build', 'Selected Text']);
  expect(field.value).toBe('Explain');
  await userEvent.click(field);
  await userEvent.keyboard('{Enter}');
  await vi.waitFor(() => expect(source.launchTurn).toHaveBeenCalledOnce());
  const input = vi.mocked(source.launchTurn).mock.calls[0][0];
  expect(selected()).toBe('selection after send');
  expect(input.prompt).toBe('Explain');
  expect(input.terminal_share).toEqual({ terminal_ref: 'a', input: true });
  expect(input.context_action).toMatchObject({ context: ['later output', 'second selection'].map(text => ({
    kind: 'reference_snapshot', reference_snapshot: { kind: 'terminal', text },
  })) });
});

it('respects draft removals through output, selection changes and repeated Ask', async () => {
  const { runtime, source, selected, select, output, labels, references, remove, capture } = terminalDraft('automatic');
  await expect.poll(labels).toEqual(['Build', 'Selected Text']);
  expect(runtime.querySelector('[data-terminal-offer]')).toBeNull();
  await remove(1);
  output('changed');
  select('unwanted');
  expect(labels()).toEqual(['Build']);
  await remove(0);
  output('new frame');
  references.setRequest(references.prepare());
  await expect.poll(() => references.source.request).toBeUndefined();
  expect(labels()).toEqual([]);
  select('explicit selection');
  references.setRequest(references.prepare(selected()));
  await expect.poll(labels).toEqual(['Selected Text']);
  const field = runtime.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  await userEvent.fill(field, 'Only this excerpt');
  await userEvent.keyboard('{Enter}');
  await vi.waitFor(() => expect(source.launchTurn).toHaveBeenCalledOnce());
  const input = vi.mocked(source.launchTurn).mock.calls[0][0];
  expect(input.terminal_share).toBeUndefined();
  expect(capture).not.toHaveBeenCalled();
  expect(input.context_action).toMatchObject({ context: [{ reference_snapshot: { text: 'explicit selection' } }] });
});

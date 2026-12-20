import '../index.css';
import './flower-feature.css';

import { createSignal } from 'solid-js';
import { commands, page } from 'vitest/browser';
import { expect, it, onTestFinished, vi } from 'vitest';
import { adapter, renderSurface, renderSurfaceWithAdapterProps, waitFor } from './FlowerSurface.navigation.testHarness';

it('keeps terminal context in the floating status sheet through draft admission and dismisses it across panes', async () => {
  await page.viewport(1280, 900);
  const [id, bind] = createSignal('');
  const surface = renderSurfaceWithAdapterProps(adapter(true), {
    engaged: true, transcriptVisible: true,
    embeddedConversation: {
      scope: 'terminal-status', controlledThread: true, ordinaryDraft: true,
      get threadID() { return id(); },
      locateTerminal: vi.fn(),
      terminal: {
        sourceID: 'shell', attached: true, capture: () => undefined,
        render: () => <button data-test-context>Shell</button>,
      },
      render: parts => <><header>{parts.statusToggle?.()}</header>{parts.conversation}{parts.composer}{parts.actionOverlays}</>,
    },
  });
  await waitFor(() => Boolean(surface.querySelector('.flower-composer textarea:not(:disabled)')));
  const toggle = () => surface.querySelector<HTMLButtonElement>('header .flower-thread-status-toggle')!;
  expect(surface.querySelector('.flower-composer-anchor [data-test-context]')).toBeNull();
  toggle().click();
  const context = () => surface.querySelector<HTMLButtonElement>('.flower-status-panel:not([inert]) [data-test-context]')!;
  await waitFor(() => Boolean(context()));
  context().dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}));
  expect(document.activeElement).toBe(toggle());
  bind('thread-1');
  await waitFor(() => Boolean(toggle() && toggle().getAttribute('aria-expanded') === 'false'));
  toggle().click();
  await waitFor(() => Boolean(context()));
  document.body.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true}));
  expect(toggle().getAttribute('aria-expanded')).toBe('false');
});

it('binds a late embedded thread without transferring the keyboard from another pane', async () => {
  await page.viewport(1280, 900);
  const [id, bind] = createSignal('');
  const source = adapter(true);
  const surface = renderSurfaceWithAdapterProps(source, {
    engaged: true,
    transcriptVisible: true,
    embeddedConversation: {
      scope: 'split-pane', controlledThread: true, ordinaryDraft: true,
      get threadID() { return id(); },
      focusEnabled: false,
      render: parts => <>{parts.conversation}{parts.composer}</>,
    },
  });
  await waitFor(() => Boolean(surface.querySelector('.flower-composer textarea:not(:disabled)')));
  const terminal = document.body.appendChild(document.createElement('textarea'));
  onTestFinished(() => terminal.remove());
  terminal.focus();
  const blur = vi.fn();
  terminal.addEventListener('blur', blur);
  bind('thread-1');
  await vi.waitFor(() => expect(source.loadThread).toHaveBeenCalled());
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(blur).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(terminal);
});

it.each([
  ['light', 'page'], ['dark', 'page'],
  ['light', 'companion'], ['dark', 'companion'],
] as const)('keeps the border and material unchanged on the %s %s composer', async (theme, presentation) => {
  await page.viewport(1280, 900);
  const previousClass = document.documentElement.className;
  document.documentElement.classList.toggle('dark', theme === 'dark');
  document.documentElement.classList.toggle('light', theme === 'light');
  onTestFinished(() => { document.documentElement.className = previousClass; });
  const runtime = renderSurfaceWithAdapterProps(adapter(true), presentation === 'companion'
    ? { presentation: 'companion', companionOpen: true } : {});
  Object.assign(runtime.style, { width: '900px', height: '700px' });
  await waitFor(() => Boolean(runtime.querySelector('.flower-composer textarea:not(:disabled)')));
  const composer = runtime.querySelector<HTMLElement>('.flower-composer')!;
  const editor = composer.querySelector('textarea')!;
  editor.value = 'Retained draft';
  editor.dispatchEvent(new Event('input', { bubbles: true }));
  editor.blur();
  await document.fonts.ready;
  // The initial transcript layout publishes the scrollbar width on its own
  // frame. Compare focus states only after this one-time alignment.
  const viewport = runtime.querySelector<HTMLElement>('.flower-chat-transcript')!;
  const surface = runtime.querySelector<HTMLElement>('#redeven-flower-surface')!;
  await waitFor(() => surface.style.getPropertyValue('--flower-transcript-gutter')
    === (viewport.offsetWidth - viewport.clientWidth) + 'px');
  await new Promise(resolve => setTimeout(resolve, 180));
  const appearance = () => {
    const style = getComputedStyle(composer);
    const bounds = composer.getBoundingClientRect();
    return {
      borders: ['top', 'right', 'bottom', 'left'].map(side => ({
        color: style.getPropertyValue(`border-${side}-color`),
        width: style.getPropertyValue(`border-${side}-width`),
      })),
      background: style.backgroundColor,
      shadow: style.boxShadow,
      outline: style.outline,
      width: bounds.width, height: bounds.height,
    };
  };
  const unfocused = appearance();
  for (let cycle = 0; cycle < 2; cycle += 1) {
    editor.focus();
    editor.setSelectionRange(2, 7);
    expect(document.activeElement).toBe(editor);
    await new Promise(resolve => requestAnimationFrame(resolve));
    const during = appearance();
    expect({ ...during, borders: during.borders.map(({ width }) => width) })
      .toEqual({ ...unfocused, borders: unfocused.borders.map(({ width }) => width) });
    await new Promise(resolve => setTimeout(resolve, 180));
    expect(appearance()).toEqual(unfocused);
    editor.blur();
    await new Promise(resolve => setTimeout(resolve, 180));
    expect(appearance()).toEqual(unfocused);
  }
  expect(editor.value).toBe('Retained draft');
  expect([editor.selectionStart, editor.selectionEnd]).toEqual([2, 7]);
});

it('keeps a stable composer boundary in forced colors', async () => {
  const media = commands as unknown as { emulateMediaPreferences: (preferences: { forcedColors: 'active' | 'none' }) => Promise<void> };
  await media.emulateMediaPreferences({ forcedColors: 'active' });
  onTestFinished(() => media.emulateMediaPreferences({ forcedColors: 'none' }));
  const runtime = renderSurface();
  await waitFor(() => Boolean(runtime.querySelector('.flower-composer textarea:not(:disabled)')));
  const composer = runtime.querySelector<HTMLElement>('.flower-composer')!;
  const editor = composer.querySelector('textarea')!;
  editor.blur();
  const border = getComputedStyle(composer).borderColor;
  editor.focus();
  expect(getComputedStyle(composer).borderColor).toBe(border);
});

it('focuses composer padding only after a completed tap and preserves an existing selection', async () => {
  await page.viewport(393, 852);
  const runtime = renderSurface();
  await waitFor(() => Boolean(runtime.querySelector('.flower-composer textarea')));
  const composer = runtime.querySelector<HTMLDivElement>('.flower-composer')!;
  const editor = composer.querySelector('textarea')!;
  editor.value = 'Retained draft';
  editor.dispatchEvent(new Event('input', { bubbles: true }));
  editor.blur();
  const focus = vi.spyOn(editor, 'focus');
  try {
    // Real iPhone: focusing on pointerdown opens the keyboard before Safari's
    // delayed compatibility click, which can then hit outside the moved editor.
    composer.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true, cancelable: true, button: 0, pointerType: 'touch',
    }));
    expect(document.activeElement).not.toBe(editor);
    expect(focus).not.toHaveBeenCalled();
    composer.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true, pointerType: 'touch' }));
    expect(focus).not.toHaveBeenCalled();

    composer.click();
    expect(document.activeElement).toBe(editor);
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
    expect(editor.selectionStart).toBe(editor.value.length);
    editor.setSelectionRange(2, 7);
    composer.click();
    expect([editor.selectionStart, editor.selectionEnd]).toEqual([2, 7]);
    expect(editor.value).toBe('Retained draft');
    expect(runtime.querySelector('.flower-composer textarea')).toBe(editor);
    focus.mockClear();
    editor.click();
    expect(focus).not.toHaveBeenCalled();
  } finally {
    focus.mockRestore();
  }
});

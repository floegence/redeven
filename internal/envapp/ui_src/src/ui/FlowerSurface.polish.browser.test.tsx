import '../index.css';
import './flower-feature.css';
import { afterEach, expect, it } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { builtInShellThemePresets } from '@floegence/floe-webapp-core/themes';
import { expectStableComposerFocus } from '../styles/inputFocus.test-support';
import { selectionColors } from '../styles/selectionContrast.test-support';
import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../flower_ui/src/copy';
import { adapter, composerModelTrigger, liveBootstrap, renderSurfaceWithAdapterProps, settingsSnapshot, thread, waitFor } from './FlowerSurface.navigation.testHarness';

const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
const media = commands as unknown as { emulateMediaPreferences: (value: { reducedMotion?: 'reduce' | 'no-preference'; forcedColors?: 'active' | 'none'; contrast?: 'more' | 'no-preference' }) => Promise<void> };
afterEach(async () => {
  document.documentElement.removeAttribute('data-floe-surface-style');
  document.documentElement.removeAttribute('data-floe-shell-theme');
  document.documentElement.removeAttribute('data-floe-theme-features');
  document.documentElement.removeAttribute('style');
  document.documentElement.classList.remove('dark', 'light');
  await media.emulateMediaPreferences({ reducedMotion: 'no-preference', forcedColors: 'none', contrast: 'no-preference' });
});

async function mount(width = 1200, surfaceAdapter = adapter()) {
  await page.viewport(width, 850);
  document.documentElement.dataset.floeSurfaceStyle = 'soft-neumorphic';
  const host = renderSurfaceWithAdapterProps(surfaceAdapter, { layout: true });
  host.style.cssText = 'height:800px;width:100%';
  await waitFor(() => Boolean(host.querySelector('.flower-composer textarea')));
  await frame(); await frame(); await frame();
  return host;
}

it('retains horizontal composer geometry while a cached Flower page is hidden and restored', async () => {
  const host = await mount();
  const surface = host.querySelector<HTMLElement>('.flower-surface')!;
  const transcript = host.querySelector<HTMLElement>('.flower-chat-transcript')!;
  const composer = host.querySelector<HTMLElement>('.flower-composer')!;
  transcript.style.overflowY = 'scroll';
  await frame(); await frame(); await frame();
  const gutter = transcript.offsetWidth - transcript.clientWidth;
  expect(gutter).toBeGreaterThan(0);
  const before = composer.getBoundingClientRect();
  const inlineControls = () => [...host.querySelectorAll('[data-flower-composer-inline-item]')].map(node => node.getAttribute('data-flower-composer-inline-item'));
  const beforeControls = inlineControls();
  expect(beforeControls.length).toBeGreaterThan(0);
  for (let cycle = 0; cycle < 3; cycle++) {
    host.style.display = 'none';
    await frame(); await frame(); await frame();
    expect(surface.style.getPropertyValue('--flower-transcript-gutter')).toBe(`${gutter}px`);
    expect(inlineControls()).toEqual(beforeControls);
    host.style.display = '';
    for (let sample = 0; sample < 8; sample++) {
      const rect = composer.getBoundingClientRect();
      expect(rect.x).toBeCloseTo(before.x, 1);
      expect(rect.width).toBeCloseTo(before.width, 1);
      await frame();
    }
  }
});

it('uses the published floating material and retains a noninteractive model menu during exit', async () => {
  const host = await mount();
  const trigger = host.querySelector<HTMLButtonElement>('.flower-model-reasoning-model-trigger')!;
  await userEvent.click(trigger);
  await waitFor(() => Boolean(document.querySelector('.flower-model-menu')));
  const menu = document.querySelector<HTMLElement>('.flower-model-menu')!;
  expect(menu.dataset.floeSurface).toBe('floating');
  await waitFor(() => menu.dataset.floatingPresence === 'open');
  await Promise.all(menu.getAnimations().map(animation => animation.finished));
  menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(menu.isConnected).toBe(true);
  expect(menu.inert).toBe(true);
  expect(menu.getAttribute('aria-hidden')).toBe('true');
  await waitFor(() => !menu.isConnected);
  // Focus restoration intentionally follows unmount on the next animation frame.
  await waitFor(() => document.activeElement === trigger);
});


it.each(['paper', 'porcelain-dark'])('keeps the composer quiet, stable and readable in %s', async theme => {
  const preset = builtInShellThemePresets.find(value => value.name === theme)!;
  const root = document.documentElement;
  root.classList.add(preset.mode === 'dark' ? 'dark' : 'light');
  root.dataset.floeShellTheme = theme;
  for (const [name, value] of Object.entries(preset.semanticTokens ?? {})) if (value) root.style.setProperty(name, value);
  const host = await mount();
  const composer = host.querySelector<HTMLElement>('.flower-composer')!;
  const editor = composer.querySelector<HTMLTextAreaElement>('textarea')!;
  const before = composer.getBoundingClientRect();
  expectStableComposerFocus(editor);
  await userEvent.fill(editor, 'Design a focused workspace. 保留输入与选择。');
  expect(composer.getBoundingClientRect().x).toBe(before.x);
  expect(composer.getBoundingClientRect().width).toBe(before.width);
  expect(Number.parseFloat(getComputedStyle(composer).borderRadius)).toBeGreaterThanOrEqual(16);
  expect(['none', 'rgba(0, 0, 0, 0) 0px 0px 0px 0px']).toContain(getComputedStyle(composer).boxShadow);
  await page.screenshot({ element: composer, path: '__screenshots__/flower-composer-polish-' + theme + '.png' });
  await page.viewport(390, 850);
  await frame(); await frame(); await frame();
  expect(host.querySelector('.flower-composer textarea')).toBe(editor);
  expect(editor.value).toContain('保留输入与选择');
  expect(composer.getBoundingClientRect().right).toBeLessThanOrEqual(390);
  await page.screenshot({ element: composer, path: '__screenshots__/flower-composer-polish-' + theme + '-390.png' });
  await media.emulateMediaPreferences({ forcedColors: 'active' });
  expectStableComposerFocus(editor);
});

it('distinguishes the editable writing surface on a running thread across all theme palettes and materials', async () => {
  const running = thread({ status: 'running' });
  const surfaceAdapter = { ...adapter(), listThreads: async () => [running], loadThread: async () => liveBootstrap(running) };
  const host = await mount(1200, surfaceAdapter);
  await waitFor(() => Boolean(host.querySelector(`[data-thread-id="${running.thread_id}"] button`)));
  await userEvent.click(host.querySelector<HTMLButtonElement>(`[data-thread-id="${running.thread_id}"] button`)!);
  await waitFor(() => Boolean(host.querySelector('[data-flower-primary-action="stop"]')));
  const composer = host.querySelector<HTMLElement>('.flower-composer')!;
  const editor = composer.querySelector('textarea')!;
  expect(editor.matches(':read-write')).toBe(true);
  expect(editor.matches(':placeholder-shown')).toBe(true);
  const draftStyle = getComputedStyle(editor);
  const hintStyle = getComputedStyle(editor, '::placeholder');
  const paint = () => [composer, editor].map(element => {
    const style = getComputedStyle(element);
    return [style.backgroundColor, style.borderColor, style.boxShadow, style.outline, style.color];
  }).concat([[hintStyle.color, hintStyle.opacity, hintStyle.fontSize]]);
  expect(parseFloat(hintStyle.fontSize), 'shortcut hint is smaller than the draft').toBeLessThan(parseFloat(draftStyle.fontSize));
  const header = host.querySelector<HTMLElement>('.flower-chat-header')!;
  const root = document.documentElement;
  await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
  const { background, contrast, luminance, rgba, mix } = selectionColors();
  for (const material of ['standard', 'soft-neumorphic']) {
    root.dataset.floeSurfaceStyle = material;
    for (const preset of builtInShellThemePresets) {
      root.dataset.floeShellTheme = preset.name;
      root.dataset.floeThemeFeatures = (preset.features ?? []).join(' ');
      root.classList.toggle('dark', preset.mode === 'dark');
      root.classList.toggle('light', preset.mode === 'light');
      const label = `${preset.name}/${material}`;
      await userEvent.hover(header);
      editor.blur();
      const style = getComputedStyle(composer);
      const outside = background(composer.parentElement);
      const face = background(editor);
      const restingPaint = paint();
      const restingEdge = mix(rgba(style.borderTopColor), face);
      const highContrast = preset.features?.includes('high-contrast');
      if (preset.name === 'porcelain-light' && material === 'soft-neumorphic') {
        await page.screenshot({ element: host.querySelector<HTMLElement>('.flower-chat-bottom-dock')!, path: '__screenshots__/flower-writing-light.png' });
      }
      if (highContrast) expect.soft(contrast(restingEdge, outside), `${label}: accessible edge`).toBeGreaterThanOrEqual(3);
      else if (preset.mode === 'light') {
        expect.soft(luminance(face), `${label}: writable face is not recessed`).toBeGreaterThanOrEqual(luminance(outside));
        expect.soft(contrast(restingEdge, face), `${label}: distinguishable edge`).toBeGreaterThanOrEqual(1.12);
        expect.soft(contrast(restingEdge, face), `${label}: quiet edge`).toBeLessThan(1.6);
      } else {
        expect(style.borderTopColor, `${label}: no resting outline`).toBe('rgba(0, 0, 0, 0)');
        expect.soft(contrast(face, outside), `${label}: distinct writing surface`).toBeGreaterThanOrEqual(1.15);
      }
      const inkContrast = (ink: CSSStyleDeclaration) => {
        const color = rgba(ink.color);
        color[3] *= Number(ink.opacity);
        return contrast(mix(color, face), face);
      };
      const hintContrast = inkContrast(hintStyle);
      expect.soft(hintContrast, `${label}: legible hint`).toBeGreaterThanOrEqual(4.5);
      expect.soft(inkContrast(draftStyle), `${label}: draft has stronger ink than the hint`).toBeGreaterThan(hintContrast);
      await userEvent.hover(editor);
      expect(paint(), `${label}: hover`).toEqual(restingPaint);
      await userEvent.click(editor);
      expect(paint(), `${label}: pointer focus`).toEqual(restingPaint);
      await userEvent.keyboard('{Tab}');
      expect(composer.contains(document.activeElement)).toBe(true);
      expect(paint(), `${label}: toolbar focus`).toEqual(restingPaint);
      await userEvent.keyboard('{Shift>}{Tab}{/Shift}');
      expect(document.activeElement === editor, `${label}: Tab returns to the editor`).toBe(true);
      expect(paint(), `${label}: keyboard focus`).toEqual(restingPaint);
      editor.blur();
      expect(paint(), `${label}: blur`).toEqual(restingPaint);
    }
  }
  await userEvent.fill(editor, 'Keep this draft');
  editor.setSelectionRange(5, 9);
  await media.emulateMediaPreferences({ contrast: 'more' });
  const face = background(editor);
  expect(contrast(mix(rgba(getComputedStyle(composer).borderTopColor), face), face)).toBeGreaterThanOrEqual(3);
  expect(document.activeElement === editor).toBe(true);
  expect([editor.value, editor.selectionStart, editor.selectionEnd]).toEqual(['Keep this draft', 5, 9]);
}, 30_000);

it('keeps model name descenders inside the single-line label inline and in More', async () => {
  const modelName = 'mag/gq-6.2-professional-long-context-reasoning-preview';
  const settings = settingsSnapshot();
  const profile = settings.model_profile!;
  const provider = { ...profile.providers[0], id: 'magpie', name: 'magpie', models: [{ model_name: modelName }] };
  const host = await mount(1200, { ...adapter(), loadSettings: async () => ({ ...settings,
    model_profile: { ...profile, current_model_id: `magpie/${modelName}`, providers: [provider] },
    provider_secrets: [{ ...settings.provider_secrets[0], provider_id: 'magpie' }],
  }) });
  for (const width of [1200, 320]) {
    await page.viewport(width, 850);
    await frame(); await frame(); await frame();
    const trigger = await composerModelTrigger(host);
    const label = trigger.querySelector<HTMLElement>('.flower-model-reasoning-model-label')!;
    expect(trigger.closest('.flower-composer-more-panel') !== null).toBe(width === 320);
    expect(label.textContent).toContain(modelName);
    expect(trigger.getAttribute('aria-label')).toContain(modelName);
    const style = getComputedStyle(label);
    expect(style.textOverflow).toBe('ellipsis');
    expect(label.scrollWidth).toBeGreaterThan(label.clientWidth);
    const baseline = document.createElement('span');
    baseline.style.display = 'inline-block';
    label.prepend(baseline);
    const context = document.createElement('canvas').getContext('2d')!;
    context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const ink = context.measureText('magpie / mag/gq');
    const bounds = label.getBoundingClientRect();
    const baselineY = baseline.getBoundingClientRect().bottom;
    baseline.remove();
    await page.screenshot({ element: trigger, path: `__screenshots__/flower-model-descenders-${width}.png` });
    expect.soft(baselineY - ink.actualBoundingBoxAscent - bounds.top, `${width}: space above ink`).toBeGreaterThanOrEqual(1);
    expect.soft(bounds.bottom - baselineY - ink.actualBoundingBoxDescent, `${width}: space below descenders`).toBeGreaterThanOrEqual(1);
  }
});

it('reverses a closing menu without remounting or losing its search', async () => {
  const host = await mount();
  const trigger = host.querySelector<HTMLButtonElement>('.flower-model-reasoning-model-trigger')!;
  await userEvent.click(trigger);
  await waitFor(() => document.querySelector<HTMLElement>('.flower-model-menu')?.dataset.floatingPresence === 'open');
  const menu = document.querySelector<HTMLElement>('.flower-model-menu')!;
  await Promise.all(menu.getAnimations().map(animation => animation.finished));
  const search = menu.querySelector<HTMLInputElement>('input')!;
  await userEvent.fill(search, 'GPT');
  menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(menu.inert).toBe(true);
  trigger.click();
  expect(document.querySelector('.flower-model-menu')).toBe(menu);
  expect(menu.inert).toBe(false);
  await waitFor(() => document.activeElement === search);
  expect(menu.dataset.floatingPresence).toBe('open');
  expect(search.value).toBe('GPT');
  await Promise.all(menu.getAnimations().map(animation => animation.finished));
  expect(getComputedStyle(menu).opacity).toBe('1');
});

it('keeps nested permission focus and exits immediate with reduced motion', async () => {
  await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
  const host = await mount(390);
  const more = host.querySelector<HTMLButtonElement>('.flower-composer-more-button')!;
  await userEvent.click(more);
  await waitFor(() => Boolean(document.querySelector('.flower-composer-more-panel:not([inert])')));
  const trigger = document.querySelector<HTMLButtonElement>('.flower-composer-more-panel .flower-permission-trigger')!;
  await userEvent.click(trigger);
  await waitFor(() => document.querySelector<HTMLElement>('.flower-permission-menu')?.contains(document.activeElement) === true);
  const menu = document.querySelector<HTMLElement>('.flower-permission-menu')!;
  expect(menu.closest<HTMLElement>('.flower-composer-more-panel')?.dataset.floeSurface).toBe('floating');
  expect(new DOMMatrixReadOnly(getComputedStyle(menu).transform).isIdentity).toBe(true);
  expect(menu.getAnimations()).toHaveLength(0);
  const bounds = menu.getBoundingClientRect();
  expect(bounds.left).toBeGreaterThanOrEqual(0);
  expect(bounds.right).toBeLessThanOrEqual(390);
  await userEvent.keyboard('{Escape}');
  await waitFor(() => !menu.isConnected);
  expect(document.activeElement).toBe(trigger);
  expect(document.querySelector('.flower-composer-more-panel:not([inert])')).not.toBeNull();
  await userEvent.keyboard('{Escape}');
  await waitFor(() => !document.querySelector('.flower-composer-more-panel'));
  await waitFor(() => document.activeElement === more);
});

it('gives the companion thread switcher the shared material and retained exit', async () => {
  await page.viewport(1280, 850);
  document.documentElement.dataset.floeSurfaceStyle = 'soft-neumorphic';
  const host = renderSurfaceWithAdapterProps(adapter(), { presentation: 'companion', companionOpen: true, engaged: true,
    companionCopy: { label: 'Switch conversation', searchPlaceholder: 'Search conversations', newConversation: 'New conversation',
      empty: 'No conversations', queued: 'Queued', threadList: DEFAULT_FLOWER_SURFACE_COPY.threadList } });
  host.style.cssText = 'width:544px;height:700px';
  await waitFor(() => Boolean(host.querySelector('.flower-companion-thread-trigger')));
  const trigger = host.querySelector<HTMLButtonElement>('.flower-companion-thread-trigger')!;
  await userEvent.click(trigger);
  await waitFor(() => Boolean(host.querySelector('[data-flower-thread-switcher]')));
  const menu = host.querySelector<HTMLElement>('[data-flower-thread-switcher]')!;
  const panel = menu.parentElement!;
  expect(menu.dataset.floeSurface).toBe('floating');
  await waitFor(() => menu.contains(document.activeElement));
  await Promise.all(panel.getAnimations().map(animation => animation.finished));
  menu.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape',bubbles:true}));
  expect(panel.inert).toBe(true);
  await waitFor(() => !panel.isConnected);
  expect(document.activeElement).toBe(trigger);
});


it('retains an open model search when controls move between inline and More', async () => {
  const host = await mount();
  await userEvent.click(host.querySelector<HTMLButtonElement>('.flower-model-reasoning-model-trigger')!);
  await waitFor(() => Boolean(document.querySelector('.flower-model-menu input')));
  const menu = document.querySelector<HTMLElement>('.flower-model-menu')!;
  const search = menu.querySelector<HTMLInputElement>('input')!;
  await userEvent.fill(search, 'GPT');
  for (const width of [320, 1200, 390]) {
    await page.viewport(width, 850);
    await frame(); await frame(); await frame();
    await waitFor(() => menu.contains(document.activeElement));
    expect(document.querySelector('.flower-model-menu')).toBe(menu);
    expect(search.value).toBe('GPT');
    await Promise.all(menu.getAnimations().map(animation => animation.finished));
    const bounds = menu.getBoundingClientRect();
    expect(bounds.left).toBeGreaterThanOrEqual(0);
    expect(bounds.right).toBeLessThanOrEqual(width);
  }
});

import '../index.css';
import './flower-feature.css';
import { afterEach, expect, it, vi } from 'vitest';
import { commands, page, userEvent } from 'vitest/browser';
import { builtInShellThemePresets } from '@floegence/floe-webapp-core/themes';
import { createLocalizedFlowerSurfaceCopy } from '../../../../flower_ui/src/i18n/createLocalizedFlowerSurfaceCopy';
import type { EnvAppTranslationKey } from './i18n/locales';
import { createTestI18nHelpers } from './i18n/locales/testDictionaries';
import { adapter, renderSurfaceWithAdapterProps, settingsSnapshot, thread, liveBootstrap, waitFor } from './FlowerSurface.navigation.testHarness';

const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
afterEach(() => {
  const root = document.documentElement;
  root.removeAttribute('data-floe-surface-style'); root.removeAttribute('data-floe-shell-theme');
  root.removeAttribute('style'); root.classList.remove('dark', 'light');
});
function applyTheme(theme: string) {
  const preset = builtInShellThemePresets.find(value => value.name === theme)!;
  const root = document.documentElement;
  root.classList.add(preset.mode === 'dark' ? 'dark' : 'light');
  root.dataset.floeShellTheme = theme;
  for (const [name, value] of Object.entries(preset.semanticTokens ?? {})) if (value) root.style.setProperty(name, value);
}

async function mount(width = 1280, copy?: ReturnType<typeof createLocalizedFlowerSurfaceCopy>, height = 850) {
  await page.viewport(width, height);
  document.documentElement.dataset.floeSurfaceStyle = 'soft-neumorphic';
  const threads = new Map(['thread-1', 'thread-2'].map((id, index) => [id, thread({
    thread_id: id, title: index ? 'Review branch' : 'Deploy plan', updated_at_ms: index + 2,
    permission_type: 'full_access', messages: Array.from({ length: 30 }, (_, i) => ({
      id: `message-${i}`, turn_id: `turn-${i}`, role: i % 2 ? 'assistant' : 'user',
      content: `Message ${i}: stable conversation content.\n\nRead and retain this conversation.`, status: 'complete', created_at_ms: i + 1,
    })),
  })]));
  let revision = 1;
  const client: ReturnType<typeof adapter> = {
    ...adapter(),
    workspaceAccess: async () => ({ directory: '/project', scratch: '/scratch', backend: 'Seatbelt', available: true, grants: [] }),
    loadSettings: vi.fn(async () => ({ ...settingsSnapshot(), defaults: { permission_type: 'full_access' as const } })),
    loadAttachmentCapability: async () => ({ model_id: 'openai/gpt-5.2', revision: 'toolbar-test', enabled: true, supports_long_text: true,
      max_attachments: 10, max_file_size_bytes: 1_000_000, max_total_size_bytes: 2_000_000,
      routes: { 'image/png': 'attachment_manifest' as const, 'text/plain': 'attachment_manifest' as const },
    }),
    uploadAttachment: async input => ({ attachment_id: 'toolbar-upload', name: input.file.name, mime_type: input.file.type,
      size_bytes: input.file.size, digest_sha256: 'a'.repeat(64), locator: 'attachment://v1/toolbar-upload/' + input.file.name,
      source: input.source, capability_revision: input.capability_revision,
    }),
    loadThread: vi.fn(async threadID => liveBootstrap(threads.get(threadID)!, revision)),
    setThreadPermissionType: vi.fn(async (threadID, permissionType) => {
      const current = threads.get(threadID)!;
      const next = { ...current, permission_type: permissionType, settings_revision: current.settings_revision! + 1 };
      threads.set(threadID, next);
      return liveBootstrap(next, ++revision);
    }),
  };
  const host = renderSurfaceWithAdapterProps(client, { copy, layout: true, focusThreadRequest: { request_id: 'permission-stability', thread_id: 'thread-1' } });
  host.style.cssText = `width:100%;height:${height - 50}px`;
  await waitFor(() => host.textContent?.includes('Message 29') === true);
  await document.fonts.ready;
  for (let i = 0; i < 5; i++) await frame();
  return host;
}
function appearance(element: HTMLElement) {
  const css = getComputedStyle(element), rect = element.getBoundingClientRect();
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, opacity: css.opacity,
    visibility: css.visibility, transform: css.transform, background: css.backgroundColor, border: css.borderColor, shadow: css.boxShadow };
}
it('keeps the composer border unchanged through focus transfers', async () => {
  const host = await mount();
  const composer = host.querySelector<HTMLElement>('.flower-composer')!;
  const editor = composer.querySelector('textarea')!;
  editor.blur();
  await new Promise(resolve => setTimeout(resolve, 160));
  const before = appearance(composer);
  editor.focus();
  for (let i = 0; i < 12; i++) { await frame(); expect(appearance(composer)).toEqual(before); }
});
it.each([1280, 390])('keeps controls close to the composer bottom at %ipx', async width => {
  const host = await mount(width);
  const composer = host.querySelector<HTMLElement>('.flower-composer')!;
  const footer = composer.querySelector<HTMLElement>('.flower-composer-footer')!;
  const gap = composer.getBoundingClientRect().bottom - footer.getBoundingClientRect().bottom;
  expect(gap).toBeGreaterThanOrEqual(7);
  expect(gap).toBeLessThanOrEqual(10);
});
it.each([1280, 820, 390])('places upload first and keeps the send circle aligned with the composer at %ipx', async width => {
  const host = await mount(width);
  const composer = host.querySelector<HTMLElement>('.flower-composer')!;
  const outer = composer.getBoundingClientRect();
  const radius = Number.parseFloat(getComputedStyle(composer).borderBottomRightRadius);
  const send = composer.querySelector<HTMLElement>('.flower-composer-submit')!;
  const sendBounds = send.getBoundingClientRect();
  expect(Math.abs(outer.right - radius - (sendBounds.left + sendBounds.width / 2))).toBeLessThan(1);
  expect(Math.abs(outer.bottom - radius - (sendBounds.top + sendBounds.height / 2))).toBeLessThan(1);
  expect(Math.abs((outer.right - sendBounds.right) - (outer.bottom - sendBounds.bottom))).toBeLessThan(1);
  const upload = composer.querySelector<HTMLButtonElement>('.flower-composer-attachment-button')!;
  const uploadBounds = upload.getBoundingClientRect();
  expect(composer.querySelector('.flower-composer-footer button')).toBe(upload);
  expect(upload.closest('.flower-composer-actions')).toBeNull();
  expect(Math.abs(uploadBounds.left - outer.left - (outer.bottom - uploadBounds.bottom))).toBeLessThan(1);
  expect(uploadBounds.height).toBe(sendBounds.height);
  const permission = composer.querySelector<HTMLElement>('.flower-composer-controls-inline .flower-permission-trigger');
  if (width >= 820) {
    expect(permission).not.toBeNull();
    const bounds = permission!.getBoundingClientRect();
    expect(bounds.left).toBeGreaterThanOrEqual(uploadBounds.right);
    expect(bounds.height).toBe(24);
    const expectTextControl = () => {
      const css = getComputedStyle(permission!);
      expect(css.backgroundColor).toBe('rgba(0, 0, 0, 0)');
      expect(css.borderWidth).toBe('0px');
      expect(css.boxShadow).toBe('none');
    };
    expectTextControl();
    await userEvent.hover(permission!);
    expectTextControl();
    await userEvent.click(permission!);
    expect(permission!.getBoundingClientRect().toJSON()).toEqual(bounds.toJSON());
    expectTextControl();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => document.activeElement === permission);
    expectTextControl();
    expect(getComputedStyle(permission!.querySelector('.flower-permission-label')!).textDecorationLine).toBe('underline');
  }
});
it('keeps the page stationary through repeated permission opens and gives each mode a distinct icon', async () => {
  const host = await mount();
  const composer = host.querySelector<HTMLElement>('.flower-composer')!;
  const editor = composer.querySelector('textarea')!;
  const trigger = host.querySelector<HTMLButtonElement>('.flower-permission-trigger')!;
  await userEvent.fill(editor, 'Retain this draft while choosing permissions.');
  const transcript = host.querySelector<HTMLElement>('.flower-chat-transcript')!;
  transcript.scrollTop = Math.floor(transcript.scrollHeight / 2);
  transcript.dispatchEvent(new Event('scroll'));
  for (let i = 0; i < 8; i++) await frame();
  const tracked = [...host.querySelectorAll<HTMLElement>('.flower-surface,.flower-chat-transcript,.flower-chat-bottom-dock-track,.flower-composer')];
  const before = tracked.map(appearance);
  const scrollers = [document.documentElement, document.body, ...host.querySelectorAll<HTMLElement>('*')].filter(node => node.scrollHeight > node.clientHeight);
  const scroll = () => [window.scrollX, window.scrollY, ...scrollers.map(node => node.scrollTop)];
  const beforeScroll = scroll();
  for (let cycle = 0; cycle < 3; cycle++) {
    const positions: { x: number; y: number; height: number }[] = [];
    const motion: number[] = [];
    trigger.click();
    for (let i = 0; i < 16; i++) {
      await frame();
      const panel = document.querySelector<HTMLElement>('.flower-permission-menu-layer');
      const popup = panel?.querySelector<HTMLElement>('.flower-permission-menu');
      if (panel && popup && getComputedStyle(panel).visibility === 'visible' && Number(getComputedStyle(popup).opacity) > 0) {
        positions.push({ x: panel.offsetLeft, y: panel.offsetTop, height: panel.offsetHeight });
        expect(panel.dataset.placement).toBe('above');
        motion.push(new DOMMatrixReadOnly(getComputedStyle(popup).transform).m42);
      }
      expect(tracked.map(appearance), `opening frame ${i}`).toEqual(before);
      expect(scroll(), `scroll frame ${i}`).toEqual(beforeScroll);
      expect(host.querySelector('.flower-composer textarea')).toBe(editor);
    }
    expect(positions.length).toBeGreaterThan(1);
    expect(motion.some(y => y > 0.1), 'popup rises from the composer').toBe(true);
    expect(motion.every(y => y >= -0.01), 'no downward opening frame').toBe(true);
    for (const position of positions) expect(position, 'first painted popup position is already settled').toEqual(positions.at(-1));
    const menu = document.querySelector<HTMLElement>('.flower-permission-menu')!;
    expect(menu.contains(document.activeElement)).toBe(true);
    const icons = [...menu.querySelectorAll('.flower-permission-menu-icon')].map(icon => icon.innerHTML);
    expect(new Set(icons).size).toBe(5);
    await userEvent.keyboard('{Escape}');
    await waitFor(() => !menu.isConnected);
  }
  expect(editor.value).toBe('Retain this draft while choosing permissions.');
});

it('removes popup travel when reduced motion is requested', async () => {
  const media = commands as unknown as { emulateMediaPreferences: (preferences: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void> };
  await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
  try {
    const host = await mount();
    host.querySelector<HTMLButtonElement>('.flower-permission-trigger')!.click();
    for (let i = 0; i < 12; i++) {
      await frame();
      const popup = document.querySelector<HTMLElement>('.flower-permission-menu');
      if (!popup) continue;
      const transform = new DOMMatrixReadOnly(getComputedStyle(popup).transform);
      expect(transform.m41).toBe(0);
      expect(transform.m42).toBe(0);
      expect(transform.m11).toBe(1);
    }
    await userEvent.keyboard('{Escape}');
    await waitFor(() => !document.querySelector('.flower-permission-menu'));
  } finally {
    await media.emulateMediaPreferences({ reducedMotion: 'no-preference' });
  }
});

it.each(['paper', 'porcelain-dark'])('keeps surrounding pixels stable while the permission popup opens in %s', async theme => {
  applyTheme(theme);
  // Match the Chromium runner so Vitest does not resample header icons and
  // hairlines through a fractional iframe transform during layer changes.
  const host = await mount(1280, undefined, 720);
  const editor = host.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  await userEvent.fill(editor, 'Preserve the writing surface. 保留草稿与选择。');
  await userEvent.hover(host.querySelector('.flower-permission-trigger')!);
  for (let i = 0; i < 10; i++) await frame();
  const capture = commands as unknown as { capturePermissionOpening: () => Promise<{ frames: { maxChannelDelta: number; changedPixelRatio: number }[] }> };
  const evidence = await capture.capturePermissionOpening();
  expect(evidence.frames.length).toBeGreaterThan(1);
  for (const [index, sample] of evidence.frames.entries()) {
    // Bound Chromium's text-edge rasterization to two of 255 levels in fewer
    // than 1% of pixels. Page-wide color changes and visible movement still fail.
    expect(sample.maxChannelDelta, `opening frame ${index}`).toBeLessThanOrEqual(2);
    expect(sample.changedPixelRatio, `opening frame ${index}`).toBeLessThan(0.01);
  }
  await page.screenshot({ path: `__screenshots__/flower-permission-stable-${theme}.png` });
  await userEvent.keyboard('{Escape}');
  await waitFor(() => !document.querySelector('.flower-permission-menu'));
  await page.screenshot({ element: host.querySelector<HTMLElement>('.flower-composer')!, path: `__screenshots__/flower-composer-aligned-${theme}.png` });
  await page.viewport(390, 850);
  for (let i = 0; i < 5; i++) await frame();
  await page.screenshot({ element: host.querySelector<HTMLElement>('.flower-composer')!, path: `__screenshots__/flower-composer-compact-${theme}.png` });
});

it('keeps the composer border stable across thread focus handoffs and restores each draft', async () => {
  const host = await mount();
  const editor = host.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  await userEvent.fill(editor, 'Thread one draft 中文');
  const border = () => getComputedStyle(host.querySelector<HTMLElement>('.flower-composer')!).borderColor;
  const before = border();
  for (const id of ['thread-2', 'thread-1']) {
    host.querySelector<HTMLButtonElement>(`[data-thread-id="${id}"] button`)!.click();
    for (let i = 0; i < 16; i++) { await frame(); expect(border()).toBe(before); }
  }
  expect(host.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!.value).toBe('Thread one draft 中文');
});

it.each([400, 600])('does not pan the page when the last permission receives focus in a %ipx viewport', async height => {
  const host = await mount();
  await page.viewport(1280, height);
  host.style.height = `${height}px`;
  for (let i = 0; i < 8; i++) await frame();
  const trigger = host.querySelector<HTMLButtonElement>('button.flower-permission-trigger')!;
  const before = [window.scrollX, window.scrollY, document.documentElement.scrollTop, document.body.scrollTop];
  trigger.click();
  for (let i = 0; i < 20; i++) {
    await frame();
    expect([window.scrollX, window.scrollY, document.documentElement.scrollTop, document.body.scrollTop]).toEqual(before);
  }
  expect((document.activeElement as HTMLElement)?.dataset.permissionType).toBe('full_access');
});

it.each([1280, 390])('keeps mode icons synchronized through keyboard selection at %ipx', async width => {
  const host = await mount(width);
  const editor = host.querySelector<HTMLTextAreaElement>('.flower-composer textarea')!;
  await userEvent.fill(editor, 'Retain draft and permission context 中文');
  const more = host.querySelector<HTMLButtonElement>('.flower-composer-more-button');
  if (width < 768) await userEvent.click(more!);
  const trigger = () => document.querySelector<HTMLButtonElement>('button.flower-permission-trigger')!;
  for (const [key, mode] of [['Home', 'readonly'], ['ArrowDown', 'approval_required'], ['ArrowDown', 'workspace'], ['ArrowDown', 'auto_approval'], ['End', 'full_access']] as const) {
    await userEvent.click(trigger());
    await waitFor(() => document.querySelector('.flower-permission-menu')?.contains(document.activeElement) === true);
    expect(Boolean(document.querySelector('.flower-permission-menu .flower-workspace-settings'))).toBe(['workspace', 'auto_approval'].includes(trigger().dataset.permissionType!));
    await userEvent.keyboard(`{${key}}`);
    await waitFor(() => (document.activeElement as HTMLElement)?.dataset.permissionType === mode);
    const icon = document.activeElement!.querySelector('.flower-permission-menu-icon')!.innerHTML;
    await userEvent.keyboard('{Enter}');
    await waitFor(() => !document.querySelector('.flower-permission-menu'));
    if (mode === 'auto_approval') {
      const confirm = () => Array.from(document.querySelectorAll('button')).find(button => button.textContent?.trim() === 'Switch to auto approval');
      await waitFor(() => Boolean(confirm()) || trigger().dataset.permissionType === mode);
      if (confirm()) {
        expect(trigger().dataset.permissionType).toBe('workspace');
        await userEvent.click(confirm()!);
      }
    }
    await waitFor(() => trigger().dataset.permissionType === mode);
    expect(trigger().querySelector('.flower-permission-icon')!.innerHTML).toBe(icon);
    expect(host.querySelector('.flower-composer textarea')).toBe(editor);
    expect(editor.value).toBe('Retain draft and permission context 中文');
  }
});

it.each([320, 390])('previews permissions on long press and switches only on a new tap at %ipx', async width => {
  const touch = commands as unknown as {
    emulateTouchInput: (enabled: boolean) => Promise<void>;
    clickVisibleControl: (selector: string, input: 'touch' | 'long-press') => Promise<void>;
  };
  await touch.emulateTouchInput(true);
  try {
    applyTheme(width === 320 ? 'paper' : 'porcelain-dark');
    const locale = 'zh-CN';
    const i18n = createTestI18nHelpers(locale);
    const copy = createLocalizedFlowerSurfaceCopy({
      locale,
      t: (key, params) => i18n.t(key as EnvAppTranslationKey, params),
      tn: (key, count, params) => i18n.tn(key as EnvAppTranslationKey, count, params),
    });
    await mount(width, copy);
    await touch.clickVisibleControl('.flower-composer-more-button', 'touch');
    const trigger = '.flower-composer-more-panel .flower-permission-trigger';
    await waitFor(() => Boolean(document.querySelector(trigger)));
    const panel = document.querySelector<HTMLElement>('.flower-composer-more-panel')!;
    await waitFor(() => panel.dataset.floatingPresence === 'open');
    await Promise.all(panel.getAnimations().map(animation => animation.finished));
    const panelBottom = panel.getBoundingClientRect().bottom;
    const panelSettled = () => Math.abs(panel.getBoundingClientRect().bottom - panelBottom) < 1;
    const rowLabel = '[data-flower-composer-more-item=permission] .flower-composer-more-label';
    await touch.clickVisibleControl(rowLabel, 'touch');
    const menu = document.querySelector<HTMLElement>('.flower-permission-menu')!;
    expect(panel.contains(menu)).toBe(true);
    expect(document.querySelector('.flower-permission-menu-layer')).toBeNull();
    expect(panel.querySelector<HTMLElement>('.flower-composer-more-row')!.checkVisibility()).toBe(false);
    await waitFor(() => menu.contains(document.activeElement) && panelSettled());
    await page.screenshot({ path: `__screenshots__/permission-mobile-${width}.png` });
    const selector = '.flower-permission-menu [data-permission-type=workspace]';
    const workspace = menu.querySelector<HTMLButtonElement>(selector)!;
    expect(workspace.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    const rowTop = workspace.getBoundingClientRect().top;
    await touch.clickVisibleControl(selector, 'long-press');
    await frame();
    expect(menu.querySelector('[aria-selected=true]')?.getAttribute('data-permission-type')).toBe('full_access');
    expect(menu.inert).toBe(false);
    expect(document.querySelector('.flower-permission-tooltip')).toBeNull();
    const hint = menu.querySelector<HTMLElement>('.flower-permission-description')!;
    // A stationary mouse can receive a new pointerenter as the touch preview expands.
    const selected = menu.querySelector('[aria-selected=true]')!;
    selected.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }));
    expect(menu.querySelector('.flower-permission-description')?.textContent).toBe(copy.settings.permissionTypes.workspace.description);
    expect(hint.getBoundingClientRect().top).toBeGreaterThanOrEqual(panel.getBoundingClientRect().top);
    expect(workspace.getBoundingClientRect().top).toBeCloseTo(rowTop, 0);
    await page.screenshot({ path: `__screenshots__/permission-long-press-${width}.png` });
    await touch.clickVisibleControl(selector, 'touch');
    await waitFor(() => !menu.isConnected);
    expect(document.querySelector(trigger)?.getAttribute('data-permission-type')).toBe('workspace');
    expect(hint.isConnected).toBe(false);
    await waitFor(panelSettled);
    await touch.clickVisibleControl(trigger, 'touch');
    await waitFor(() => Boolean(panel.querySelector('.flower-permission-back')) && panelSettled());
    await touch.clickVisibleControl('.flower-permission-back', 'touch');
    expect(document.querySelector('.flower-permission-menu')).toBeNull();
    expect(panel.querySelector(trigger)?.getAttribute('data-permission-type')).toBe('workspace');
  } finally {
    await touch.emulateTouchInput(false);
  }
});

async function openWorkspaceSettings(keyboard = false) {
  const trigger = () => document.querySelector<HTMLButtonElement>('button.flower-permission-trigger[data-permission-type="workspace"]:enabled');
  const more = () => document.querySelector<HTMLButtonElement>('.flower-composer-more-button');
  await waitFor(() => Boolean(trigger() || more()));
  const overflow = !trigger();
  if (overflow) await userEvent.click(more()!);
  await waitFor(() => Boolean(trigger()));
  const permission = trigger()!;
  expect(document.querySelector('.flower-workspace-settings')).toBeNull();
  await userEvent.click(permission);
  await waitFor(() => document.activeElement?.matches('.flower-permission-menu-item[aria-selected="true"]') === true);
  const menu = document.querySelector<HTMLElement>('.flower-permission-menu')!;
  const settings = menu.querySelector<HTMLButtonElement>('.flower-workspace-settings')!;
  expect(settings.getAttribute('aria-label')).toBe('Manage sandbox access');
  expect(settings.closest('[role="listbox"]')).toBeNull();
  const row = menu.querySelector('[aria-selected=true]')!.getBoundingClientRect();
  const gear = settings.getBoundingClientRect();
  expect(gear.left).toBeGreaterThanOrEqual(row.right);
  expect(gear.top).toBeCloseTo(row.top, 0);
  expect(gear.bottom).toBeCloseTo(row.bottom, 0);
  expect(menu.scrollWidth).toBeLessThanOrEqual(menu.clientWidth + 1);
  if (keyboard) {
    await userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(settings);
    await userEvent.keyboard('{Enter}');
  } else {
    await userEvent.click(settings);
  }
  await waitFor(() => !menu.isConnected && !document.querySelector('.flower-composer-more-panel'));
  return overflow ? more()! : permission;
}

it.each([320, 390, 1280])('manages scoped workspace access without changing threads at %ipx', async width => {
  await page.viewport(width, 850);
  const current = thread({ permission_type: 'workspace', messages: [] });
  const directory = '/projects/demo';
  const library = '/projects/library';
  let grants: Array<{ kind: 'read' | 'write' | 'connect'; value: string }> = [];
  const client: ReturnType<typeof adapter> = {
    ...adapter(true), listThreads: async () => [current], loadThread: async () => liveBootstrap(current),
    setThreadPermissionType: vi.fn(async () => liveBootstrap(current)),
    getWorkingDirectoryPathContext: async () => ({ agentHomePathAbs: library, homePathAbs: library, defaultRootId: 'home',
      roots: [{ id: 'home', label: 'Home', pathAbs: library, kind: 'home', permissions: { read: true, write: true } }] }),
    listWorkingDirectoryEntries: async () => [],
    workspaceAccess: async (id, change) => {
      expect(id).toBe(current.thread_id);
      if (change?.action === 'add') {
        if (change.grant.value === 'invalid') throw new Error('Invalid target');
        grants = [...grants, change.grant];
      } else if (change?.action === 'remove') grants = grants.filter(grant => grant.value !== change.grant.value);
      else if (change?.action === 'clear') grants = [];
      return { directory, scratch: '/private/scratch', backend: 'Seatbelt', available: true, grants };
    },
  };
  renderSurfaceWithAdapterProps(client, { focusThreadRequest: { request_id: 'access', thread_id: current.thread_id } });
  const opener = await openWorkspaceSettings(width === 1280);
  await waitFor(() => Boolean(document.querySelector('.flower-workspace-field input')));
  const body = document.querySelector<HTMLElement>('.flower-workspace-body')!;
  const field = body.querySelector<HTMLInputElement>('.flower-workspace-field input')!;
  const submit = body.querySelector<HTMLButtonElement>('button[type=submit]')!;
  expect(body.textContent).toContain(directory);
  expect(body.textContent).toContain('Offline');
  const hint = body.querySelector<HTMLButtonElement>('.flower-access-hint')!;
  const lifetime = document.getElementById(hint.getAttribute('aria-describedby')!)!;
  expect(lifetime.getBoundingClientRect().width).toBeLessThanOrEqual(1);
  await userEvent.hover(hint);
  await expect.poll(() => document.querySelector('.flower-access-tooltip')?.textContent).toBe(lifetime.textContent);
  await userEvent.keyboard('{Escape}');
  expect(document.querySelector('.flower-access-tooltip')).toBeNull();
  expect(body.isConnected).toBe(true);
  expect(submit.disabled).toBe(true);
  await userEvent.click(body.querySelector('.flower-workspace-field button')!);
  await waitFor(() => Boolean(document.querySelector('[data-filesystem-picker]')));
  const confirm = () => Array.from(document.querySelectorAll('button')).find(button => button.textContent?.trim() === 'Select');
  await waitFor(() => confirm()?.disabled === false);
  await userEvent.click(confirm()!);
  await expect.poll(() => field.value).toBe(library);
  expect(grants).toHaveLength(0);
  await userEvent.click(submit);
  await expect.poll(() => body.querySelector('.flower-workspace-grant')?.textContent).toContain(library);
  expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth + 1);
  await userEvent.click(body.querySelector('input[value="write"]')!.parentElement!);
  await userEvent.fill(field, '/projects/reports');
  await userEvent.click(body.querySelector('input[value="read"]')!.parentElement!);
  expect(field.value).toBe('/projects/reports');
  await userEvent.click(body.querySelector('input[value="connect"]')!.parentElement!);
  expect(field.value).toBe('');
  expect(body.querySelector('.flower-workspace-field button')).toBeNull();
  await userEvent.fill(field, 'invalid');
  await userEvent.click(submit);
  await expect.poll(() => body.querySelector('[role="alert"]')).not.toBeNull();
  expect(field.value).toBe('invalid');
  await userEvent.fill(field, 'registry.npmjs.org:443');
  await userEvent.click(submit);
  await expect.poll(() => body.querySelector('.flower-workspace-status')?.textContent).toContain('Allowed hosts only');
  expect(body.querySelector('[role="alert"]')).toBeNull();
  expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth + 1);
  await userEvent.click(body.querySelector('.flower-workspace-grant[data-kind="connect"] button')!);
  await expect.poll(() => body.querySelector('.flower-workspace-status')?.textContent).toContain('Offline');
  await userEvent.click(body.querySelector('input[value="write"]')!.parentElement!);
  await userEvent.fill(field, '/projects/' + 'a'.repeat(140));
  await userEvent.click(submit);
  await expect.poll(() => grants[1]?.kind).toBe('write');
  expect(body.scrollWidth).toBeLessThanOrEqual(body.clientWidth + 1);
  await userEvent.click(body.querySelector('.flower-workspace-extra-heading > button')!);
  await expect.poll(() => body.querySelector('.flower-workspace-grant')).toBeNull();
  await userEvent.keyboard('{Escape}');
  await waitFor(() => !document.querySelector('.flower-workspace-body'));
  await expect.poll(() => document.activeElement).toBe(opener);
  expect(client.setThreadPermissionType).not.toHaveBeenCalled();
});

it('refreshes failed workspace reads without repeating a change or offering access while isolation is unavailable', async () => {
  await page.viewport(1280, 800);
  const current = thread({ permission_type: 'workspace', messages: [] });
  const response = { directory: '/scratch', scratch: '/scratch', backend: 'Seatbelt', available: false,
    grants: [{ kind: 'read' as const, value: '/projects/library' }] };
  const workspaceAccess = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(response)
    .mockRejectedValueOnce(new Error('connection lost')).mockResolvedValueOnce({ ...response, available: true, grants: [] });
  renderSurfaceWithAdapterProps({ ...adapter(true), workspaceAccess, listThreads: async () => [current],
    loadThread: async () => liveBootstrap(current), setThreadPermissionType: async () => liveBootstrap(current) },
  { focusThreadRequest: { request_id: 'access-error', thread_id: current.thread_id } });
  await openWorkspaceSettings();
  const refresh = () => document.querySelector<HTMLButtonElement>('.flower-workspace-reload');
  await waitFor(() => Boolean(refresh()));
  await userEvent.click(refresh()!);
  await waitFor(() => Boolean(document.querySelector('.flower-workspace-grant')));
  expect(document.querySelector('.flower-workspace-field')).toBeNull();
  expect(document.querySelectorAll('.flower-workspace-roots code')).toHaveLength(1);
  await userEvent.click(document.querySelector('.flower-workspace-grant button')!);
  await expect.poll(() => document.querySelector('.flower-workspace-body')?.textContent).toContain('Could not confirm the change');
  await userEvent.click(refresh()!);
  await waitFor(() => Boolean(document.querySelector('.flower-workspace-field')));
  expect(document.querySelector('.flower-workspace-grant')).toBeNull();
  expect(workspaceAccess.mock.calls.map(call => call[1]?.action)).toEqual([undefined, undefined, 'remove', undefined]);
});

it('keeps the confirmed mode until the user stops incompatible processes and the server accepts the switch', async () => {
  await page.viewport(1280, 850);
  const current = thread({ permission_type: 'full_access', messages: [] });
  const switchMode = vi.fn(async (id: string, mode: NonNullable<typeof current.permission_type>, stop?: boolean) => {
    if (!stop) throw new Error('workspace_processes_running');
    return liveBootstrap({ ...current, thread_id: id, permission_type: mode, settings_revision: current.settings_revision! + 1 }, 2);
  });
  renderSurfaceWithAdapterProps({ ...adapter(true), listThreads: async () => [current],
    loadThread: async () => liveBootstrap(current), setThreadPermissionType: switchMode,
    workspaceAccess: async () => ({ directory: '/project', scratch: '/scratch', backend: 'Seatbelt', available: true, grants: [] }) },
    { layout: true, focusThreadRequest: { request_id: 'stop-and-switch', thread_id: current.thread_id } });
  const trigger = () => document.querySelector<HTMLButtonElement>('button.flower-permission-trigger:enabled');
  await waitFor(() => Boolean(trigger()));
  await userEvent.click(trigger()!);
  await userEvent.click(document.querySelector('[role=option][data-permission-type=workspace]')!);
  const confirm = page.getByRole('button', { name: 'Stop and apply' });
  await expect.element(confirm).toBeVisible();
  expect(trigger()?.dataset.permissionType).toBe('full_access');
  expect(switchMode).toHaveBeenCalledExactlyOnceWith(current.thread_id, 'workspace');
  await confirm.click();
  await expect.poll(() => trigger()?.dataset.permissionType).toBe('workspace');
  expect(switchMode).toHaveBeenLastCalledWith(current.thread_id, 'workspace', true);
});

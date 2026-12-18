import '../index.css';
import './flower-feature.css';

import { commands, page, userEvent } from 'vitest/browser';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { adapter, renderSurfaceWithAdapterProps, settingsSnapshot, thread, waitFor } from './FlowerSurface.navigation.testHarness';
import { REDEVEN_BROWSER_MOBILE_QUERY } from './mobileViewportPolicy';

// Unicode paths are intentional: truncation must preserve the exact dispatch target.
const directory = '/Volumes/projects/客户项目/redeven-enterprise-customer-experience-platform';
const pathContext = { agentHomePathAbs: '/home/test', homePathAbs: '/home/test', defaultRootId: 'project', roots: [
  { id: 'project', label: 'Project', pathAbs: directory, kind: 'custom', permissions: { read: true, write: true } },
] };

afterEach(() => document.documentElement.classList.remove('dark'));

async function fixture(width: number, dark = false, projected = false, presentation: 'full' | 'companion' = 'full') {
  await page.viewport(width, 900);
  document.documentElement.classList.toggle('dark', dark);
  const openFiles = vi.fn(async () => undefined);
  const surface = renderSurfaceWithAdapterProps({
    ...adapter(), getWorkingDirectoryPathContext: async () => pathContext,
    loadSettings: async () => ({ ...settingsSnapshot(), conversation_preferences: { revision: 1, working_dir: directory, reasoning_by_model: {} } }),
    listThreads: async () => [thread({ working_dir: directory, project_dir: directory })],
    listWorkingDirectoryEntries: vi.fn(async () => []), openWorkingDirectoryInFileBrowser: openFiles,
  }, { layout: true, mobileQuery: REDEVEN_BROWSER_MOBILE_QUERY, presentation, companionOpen: true });
  surface.style.cssText = `width:${width}px;height:850px;position:relative;`;
  if (projected) {
    surface.setAttribute('data-floe-dialog-surface-host', 'true');
    surface.style.transform = 'translate(30px, 12px) scale(0.8)';
    surface.style.transformOrigin = 'top left';
  }
  await waitFor(() => presentation === 'companion'
    ? Boolean(surface.querySelector('.flower-chat-header'))
    : surface.querySelector<HTMLButtonElement>('.flower-working-directory-select')?.title.includes(directory) === true);
  await waitFor(() => !surface.querySelector('.flower-settings-read-status'));
  if (presentation === 'full') await waitFor(() => surface.querySelector<HTMLButtonElement>('.flower-working-directory-select')?.disabled === false);
  expect(surface.querySelector('[data-flower-interaction-mode]')?.getAttribute('data-flower-interaction-mode')).toBe('desktop');
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  return { surface, openFiles };
}

describe('Redi working directory presentation', () => {
  it('keeps the directory picker visible when mobile hides the welcome content', async () => {
    const touch = commands as unknown as { emulateTouchInput: (enabled: boolean) => Promise<void> };
    const { surface } = await fixture(390);
    await touch.emulateTouchInput(true);
    try {
      await waitFor(() => Boolean(surface.querySelector('[data-flower-interaction-mode="mobile"]')));
      for (const selector of ['.flower-empty-hero-badge', '.redi-introduction', '.flower-empty-hint']) {
        expect(getComputedStyle(surface.querySelector(selector)!).display).toBe('none');
      }
      const picker = surface.querySelector<HTMLButtonElement>('.flower-working-directory-select')!;
      expect(picker.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
      expect(picker.disabled).toBe(false);
    } finally {
      await touch.emulateTouchInput(false);
    }
  });

  it('peeks once on return, listens without replaying on typing and honors reduced motion', async () => {
    const media = commands as unknown as { emulateMediaPreferences: (input: { reducedMotion: 'reduce' | 'no-preference' }) => Promise<void> };
    await media.emulateMediaPreferences({ reducedMotion: 'no-preference' });
    try {
      const { surface } = await fixture(720);
      const icon = surface.querySelector<SVGElement>('.flower-empty-hero-badge svg')!;
      await waitFor(() => Boolean(icon.querySelector('[data-part="head"]')));
      const head = icon.querySelector('[data-part="head"]')!;
      expect(icon.dataset.rediScene).toBe('peek');
      const animation = head.getAnimations()[0];
      expect((animation as CSSAnimation).animationName).toBe('redi-peek-head');
      animation.pause();
      const timing = animation.effect!.getTiming();
      expect(timing.iterations).toBe(1);
      expect(timing.duration).toBe(720);
      animation.currentTime = Number(timing.duration) * .61;
      expect(new DOMMatrix(getComputedStyle(head).transform).f).toBeCloseTo(-15, 1);
      animation.currentTime = Number(timing.duration);
      expect(new DOMMatrix(getComputedStyle(head).transform).isIdentity).toBe(true);
      const input = surface.querySelector<HTMLTextAreaElement>('textarea')!;
      await userEvent.fill(input, 'Hello');
      await waitFor(() => icon.dataset.rediScene === 'listen');
      const listening = icon.querySelector('[data-part="head"]')!.getAnimations()[0];
      expect((listening as CSSAnimation).animationName).toBe('redi-listen-head');
      await userEvent.fill(input, 'Hello Redi');
      expect(surface.querySelector('.flower-empty-hero-badge svg')).toBe(icon);
      expect(icon.querySelector('[data-part="head"]')!.getAnimations()[0]).toBe(listening);
      await media.emulateMediaPreferences({ reducedMotion: 'reduce' });
      expect(icon.getAnimations({ subtree: true })).toHaveLength(0);
      expect(getComputedStyle(icon).animationName).toBe('none');
      expect(getComputedStyle(icon).transform).toBe('none');
    } finally {
      await media.emulateMediaPreferences({ reducedMotion: 'no-preference' });
    }
  });

  it.each([
    [320, 'full'], [720, 'full'], [1280, 'full'],
  ] as const)('keeps long directory controls within the real Redi layout at %s px in %s', async (width, presentation) => {
    const { surface, openFiles } = await fixture(width, false, false, presentation);
    const header = surface.querySelector<HTMLElement>('.flower-chat-header')!.getBoundingClientRect();
    const browse = surface.querySelector<HTMLButtonElement>('.flower-working-directory-browse')!;
    const select = surface.querySelector<HTMLButtonElement>('.flower-working-directory-select')!;
    const row = surface.querySelector<HTMLElement>('.flower-new-working-directory')!;
    const hero = surface.querySelector<HTMLElement>('.flower-empty-hero')!.getBoundingClientRect();
    expect(browse.getBoundingClientRect().right).toBeLessThanOrEqual(header.right);
    expect(browse.getBoundingClientRect().left).toBeGreaterThanOrEqual(header.left);
    expect(browse.scrollWidth).toBeLessThanOrEqual(browse.clientWidth + 1);
    expect(select.scrollWidth).toBeLessThanOrEqual(select.clientWidth + 1);
    expect(row.getBoundingClientRect().right).toBeLessThanOrEqual(hero.right + 1);
    expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth + 1);
    expect(getComputedStyle(surface.querySelector('.flower-new-working-directory-label')!).whiteSpace).toBe('nowrap');
    expect(select.getBoundingClientRect().width).toBeGreaterThan(70);
    expect(select.getAttribute('aria-label')).toContain(directory);
    expect(browse.title).toContain(directory);
    expect(select.querySelector('.flower-working-directory-name-end')?.textContent).toBe('platform');
    expect(getComputedStyle(select.querySelector('.flower-working-directory-name-start')!).textOverflow).toBe('ellipsis');
    expect(surface.querySelector('[data-flower-composer-control="working_dir"]')).toBeNull();
    await userEvent.click(browse);
    expect(openFiles).toHaveBeenCalledExactlyOnceWith({ path: directory });
  });

  it.each([320, 720])('keeps the companion header compact without duplicate directory controls at %s px', async width => {
    const { surface } = await fixture(width, false, false, 'companion');
    const header = surface.querySelector<HTMLElement>('.flower-chat-header')!;
    expect(surface.querySelector('.flower-new-working-directory')).toBeNull();
    expect(surface.querySelector('.flower-working-directory-select')).toBeNull();
    expect(surface.querySelector('.flower-working-directory-browse')).toBeNull();
    expect(header.scrollWidth).toBeLessThanOrEqual(header.clientWidth + 1);
    expect(surface.querySelector('textarea')).not.toBeNull();
    expect(header.querySelector('button[aria-label="Redi settings"]')).not.toBeNull();
  });

  it.each([false, true])('centers the welcome and keeps the directory label inside its themed picker in dark=%s', async (dark) => {
    const { surface } = await fixture(720, dark);
    const hero = surface.querySelector<HTMLElement>('.flower-empty-hero-badge')!;
    await waitFor(() => Boolean(hero.querySelector('[data-part="head"]')));
    await Promise.all(hero.getAnimations({ subtree: true }).map(animation => animation.finished));
    await page.screenshot({ element: surface });
    const select = surface.querySelector<HTMLButtonElement>('.flower-working-directory-select')!;
    const label = surface.querySelector('.flower-new-working-directory-label')!;
    expect(select.contains(label)).toBe(true);
    const transcript = surface.querySelector('.flower-chat-transcript')!.getBoundingClientRect();
    const hint = surface.querySelector('.flower-empty-hint')!.getBoundingClientRect();
    const topGap = hero.getBoundingClientRect().top - transcript.top;
    expect(topGap).toBeGreaterThan(0);
    expect(Math.abs(topGap - (transcript.bottom - hint.bottom))).toBeLessThan(16);
    expect(getComputedStyle(select).color).not.toBe(getComputedStyle(label).color);
    expect(getComputedStyle(select).cursor).toBe('pointer');
    expect(getComputedStyle(select).backgroundColor).toBe('rgba(0, 0, 0, 0)');
    for (const icon of select.querySelectorAll('.flower-working-directory-icon, .flower-working-directory-chevron')) {
      expect(getComputedStyle(icon).color).toBe(getComputedStyle(select).color);
    }
  });

  it('opens the published picker in a projected surface and restores the editable entry on cancellation', async () => {
    const { surface } = await fixture(900, false, true);
    const select = surface.querySelector<HTMLButtonElement>('.flower-working-directory-select')!;
    select.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => !!document.querySelector('[data-picker-suggested-path]'));
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(surface.contains(dialog)).toBe(true);
    expect(dialog.closest('[data-floe-local-interaction-surface="true"]')).not.toBeNull();
    expect(dialog.style.position).not.toBe('fixed');
    const tabs = Array.from(dialog.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs.map(tab => tab.textContent)).toEqual(['Recently used', 'Project']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    tabs[0].focus();
    await userEvent.keyboard('{ArrowRight}{Enter}');
    await waitFor(() => !!dialog.querySelector('input[aria-label="Directory path"]'));
    expect(tabs[1].getAttribute('aria-selected')).toBe('true');
    expect(dialog.querySelector('[data-picker-suggestions]')).toBeNull();
    await userEvent.click(tabs[0]);
    const recent = dialog.querySelector<HTMLButtonElement>('[data-picker-suggested-path]')!;
    expect(recent.title).toBe(directory);
    recent.focus();
    await userEvent.keyboard('{Enter}');
    await waitFor(() => !Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent === 'Select')!.disabled);
    expect(document.activeElement).toBe(document.querySelector('input[aria-label="Directory path"]'));
    const cancel = Array.from(dialog.querySelectorAll<HTMLButtonElement>('button')).find(button => button.textContent?.trim() === 'Cancel')!;
    await userEvent.click(cancel);
    await expect.poll(() => document.querySelector('input[aria-label="Directory path"]')).toBeNull();
    expect(surface.querySelector('.flower-working-directory-select')?.getAttribute('aria-label')).toContain(directory);
    expect(document.activeElement).toBe(select);
  });

  it('keeps recent names and paths within a narrow directory picker', async () => {
    const { surface } = await fixture(320, true);
    await userEvent.click(surface.querySelector<HTMLButtonElement>('.flower-working-directory-select')!);
    await waitFor(() => !!document.querySelector('[data-picker-suggested-path]'));
    const recent = document.querySelector<HTMLButtonElement>('[data-picker-suggested-path]')!;
    expect(recent.getAttribute('aria-label')).toBe(directory);
    expect(recent.scrollWidth).toBeLessThanOrEqual(recent.clientWidth + 1);
    expect(getComputedStyle(recent).cursor).toBe('pointer');
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(recent.getBoundingClientRect().right).toBeLessThanOrEqual(dialog.getBoundingClientRect().right);
    expect(recent.getBoundingClientRect().left).toBeGreaterThanOrEqual(dialog.getBoundingClientRect().left);
  });
});

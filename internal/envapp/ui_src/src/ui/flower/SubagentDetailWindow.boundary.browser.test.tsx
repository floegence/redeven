import '../../index.css';
import '../flower-feature.css';

import { LayoutProvider } from '@floegence/floe-webapp-core';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { page } from 'vitest/browser';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_FLOWER_SURFACE_COPY } from '../../../../../flower_ui/src/copy';
import { FlowerComposerContextIndicator } from '../../../../../flower_ui/src/chat/FlowerComposerContextIndicator';
import { SubagentDetailWindow, type SubagentDetailWindowProps } from '../../../../../flower_ui/src/SubagentDetailWindow';

type Theme = 'light' | 'dark';

type RGBColor = Readonly<{
  red: number;
  green: number;
  blue: number;
  alpha: number;
}>;

const disposers: Array<() => void> = [];

afterEach(() => {
  while (disposers.length > 0) disposers.pop()?.();
  document.documentElement.classList.remove('light', 'dark');
  document.documentElement.removeAttribute('data-floe-surface-style');
  document.body.innerHTML = '';
});

function parseRGBColor(value: string): RGBColor {
  const srgb = /^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)$/u.exec(value.trim());
  if (srgb) {
    return {
      red: Number(srgb[1]) * 255,
      green: Number(srgb[2]) * 255,
      blue: Number(srgb[3]) * 255,
      alpha: srgb[4] === undefined ? 1 : Number(srgb[4]),
    };
  }
  const channels = value.match(/[\d.]+/g)?.map(Number) ?? [];
  if (channels.length < 3) throw new Error(`Unsupported color: ${value}`);
  return {
    red: channels[0]!,
    green: channels[1]!,
    blue: channels[2]!,
    alpha: channels[3] ?? 1,
  };
}

function relativeLuminance(color: RGBColor): number {
  const linear = [color.red, color.green, color.blue].map((channel) => {
    const normalized = channel / 255;
    return normalized <= 0.04045
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!;
}

function contrastRatio(first: RGBColor, second: RGBColor): number {
  const firstLuminance = relativeLuminance(first);
  const secondLuminance = relativeLuminance(second);
  return (Math.max(firstLuminance, secondLuminance) + 0.05)
    / (Math.min(firstLuminance, secondLuminance) + 0.05);
}

function windowProps(open: boolean, onOpenChange: (open: boolean) => void): SubagentDetailWindowProps {
  return {
    open,
    onOpenChange,
    threadID: 'thread-child-boundary',
    title: 'Inspect source evidence',
    status: 'running',
    statusLabel: 'Running',
    statusIndicator: <span aria-hidden="true" />,
    elapsedLabel: '12s',
    description: 'Inspect the latest source evidence and operation progress.',
    loading: false,
    error: '',
    detailAvailable: true,
    hasTimeline: false,
    renderTimeline: () => null,
    bindScroll: () => undefined,
    onScroll: () => undefined,
    onWheel: () => undefined,
    onPointerDown: () => undefined,
    onTouchMove: () => undefined,
    showScrollToLatest: false,
    onScrollToLatest: () => undefined,
    onRetryLoad: () => undefined,
    viewportLeftInset: 12,
    zIndex: 160,
    threadLoadingLabel: 'Loading subagent detail',
    loadFailureLabel: DEFAULT_FLOWER_SURFACE_COPY.chat.threadLoadErrorTitle, detailsLabel: DEFAULT_FLOWER_SURFACE_COPY.chat.runErrorDetails,
    scrollToLatestLabel: 'Scroll to latest',
    copy: DEFAULT_FLOWER_SURFACE_COPY.subagents!,
  };
}

async function nextFrame(count = 2): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
}

async function mountWindow(theme: Theme, withContext = false) {
  document.documentElement.classList.remove('light', 'dark');
  document.documentElement.classList.add(theme);
  document.documentElement.dataset.floeSurfaceStyle = 'soft-neumorphic';

  const fixture = document.createElement('div');
  fixture.dataset.subagentBoundaryFixture = theme;
  Object.assign(fixture.style, {
    position: 'fixed',
    inset: '0',
    background: 'var(--redeven-surface-main, var(--background))',
  });
  document.body.append(fixture);

  const [open, setOpen] = createSignal(true);
  disposers.push(render(
    () => (
      <LayoutProvider>
        <SubagentDetailWindow {...windowProps(open(), setOpen)} contextIndicator={withContext ? <FlowerComposerContextIndicator
          placement="below-start" copy={DEFAULT_FLOWER_SURFACE_COPY} usage={{
            confirmed: { available: true, measured: true, characters_available: true, input_tokens: 30, phase: 'provider_usage', pressure_status: 'stable', updated_at_ms: 1,
              characters: { source: 'prepared_characters_v1', unit: 'unicode_code_points', total_characters: (30), categories: [{ category: 'tool_definition', characters: 30, details: [{ source: 'builtin', key: 'terminal_exec', characters: 30 }] }] } },
          }} modelContext={{
            snapshot: { sections: [{ key: 'skills', title: 'Available skills', text: 'Complete current catalog' }] },
            entry_id: 'context-entry', path_depth: 1, turn_id: 'turn-child', run_id: 'run-child',
            updated_at: '2026-10-15T12:00:00Z', changed_keys: ['skills'], removed_keys: [],
          }} /> : undefined} />
      </LayoutProvider>
    ),
    fixture,
  ));
  await nextFrame(3);

  const geometry = document.querySelector<HTMLElement>("[data-floe-geometry-surface='floating-window']");
  const surface = document.querySelector<HTMLElement>('.flower-subagent-detail-window');
  if (!geometry || !surface) throw new Error('Subagent detail floating window did not mount.');
  return { fixture, geometry, surface, open };
}

function assertQuietBorder(surface: HTMLElement, adjacentBackground: string): void {
  const style = getComputedStyle(surface);
  const adjacent = parseRGBColor(adjacentBackground);
  const colors = [style.borderTopColor, style.borderRightColor, style.borderBottomColor, style.borderLeftColor];
  expect([style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth])
    .toEqual(['1px', '1px', '1px', '1px']);
  expect(new Set(colors).size).toBe(1);
  for (const color of colors) {
    const parsed = parseRGBColor(color);
    expect(parsed.alpha).toBe(1);
    // Keep the edge visibly distinct without turning it into a heavy outline.
    expect(contrastRatio(parsed, adjacent)).toBeLessThan(3);
  }
}

describe('Subagent detail window boundary', () => {
  it('keeps current facts accessible without transcript entries and dismisses the detail window with Escape', async () => {
    await page.viewport(900, 720);
    const { surface, open } = await mountWindow('dark', true);
    const trigger = surface.querySelector<HTMLElement>('.flower-composer-context-progress')!;
    const panel = surface.querySelector<HTMLElement>('.flower-composer-context-tooltip')!;
    trigger.focus(); trigger.click();
    await nextFrame(12);
    const bounds = panel.getBoundingClientRect();
    const windowBounds = surface.getBoundingClientRect();
    expect(bounds.top).toBeGreaterThan(trigger.getBoundingClientRect().bottom);
    expect(bounds.left).toBeGreaterThanOrEqual(windowBounds.left);
    expect(bounds.right).toBeLessThanOrEqual(windowBounds.right);
    expect(bounds.bottom).toBeLessThanOrEqual(windowBounds.bottom);
    const target = document.elementFromPoint(bounds.left + 20, bounds.top + 20);
    expect(target !== null && panel.contains(target), target?.outerHTML).toBe(true);
    expect(panel.querySelectorAll('.flower-context-composition-row')).toHaveLength(1);
    expect(panel.querySelector('pre')).toBeNull();
    panel.querySelector<HTMLElement>('summary')!.click();
    await expect.poll(() => panel.textContent).toContain('terminal_exec');
    expect(panel.textContent).not.toContain('Complete current catalog');
    panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await nextFrame();
    expect(panel.getAttribute('data-open')).toBeNull();
    expect(open()).toBe(true);
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await nextFrame();
    expect(open()).toBe(false);
  });

  it('keeps an opaque, elevated boundary in light and dark themes', async () => {
    await page.viewport(1440, 900);

    for (const theme of ['light', 'dark'] as const) {
      const { fixture, geometry, surface } = await mountWindow(theme);
      const fixtureStyle = getComputedStyle(fixture);
      const geometryStyle = getComputedStyle(geometry);
      const surfaceStyle = getComputedStyle(surface);

      expect(surfaceStyle.backgroundColor).not.toBe(fixtureStyle.backgroundColor);
      expect(parseRGBColor(surfaceStyle.backgroundColor).alpha).toBe(1);
      // The published Floe floating token owns the window radius.
      const radiusReference = document.createElement('div');
      radiusReference.style.borderRadius = 'var(--floe-radius-floating)';
      surface.append(radiusReference);
      const floatingRadius = getComputedStyle(radiusReference).borderRadius;
      radiusReference.remove();
      expect(parseFloat(floatingRadius)).toBeGreaterThan(0);
      expect(surfaceStyle.borderRadius).toBe(floatingRadius);
      expect(geometryStyle.boxShadow).toBe('none');
      expect(geometryStyle.contain).not.toContain('paint');
      expect(surface.dataset.floeSurface).toBe('floating');
      expect(surfaceStyle.backdropFilter).toBe('none');
      // Floe's lightweight window material uses a static contact/cast shadow;
      // the boundary contract does not require an inset component.
      expect(surfaceStyle.boxShadow).not.toBe('none');
      assertQuietBorder(surface, fixtureStyle.backgroundColor);

      const titlebar = surface.querySelector<HTMLElement>("[data-floe-floating-window-titlebar='true']");
      const overview = surface.querySelector<HTMLElement>('.flower-subagent-detail-overview');
      expect(titlebar).not.toBeNull();
      expect(overview).not.toBeNull();
      expect(surface.querySelector('[data-flower-subagent-dock]')).toBeNull();
      expect(getComputedStyle(titlebar!).backgroundImage).toBe('none');
      expect(getComputedStyle(titlebar!).backgroundColor).not.toBe(surfaceStyle.backgroundColor);
      expect(getComputedStyle(overview!).backgroundColor).not.toBe(surfaceStyle.backgroundColor);
      expect((await page.screenshot({ save: false })).length).toBeGreaterThan(1000);

      fixture.dispatchEvent(new PointerEvent('pointerdown', {
        bubbles: true,
        pointerId: 31,
        pointerType: 'mouse',
        button: 0,
      }));
      await nextFrame();
      expect(surface.dataset.floeFloatingWindowState).toBe('inactive');
      assertQuietBorder(surface, fixtureStyle.backgroundColor);

      disposers.pop()?.();
      fixture.remove();
      await nextFrame();
    }
  });

  it('preserves drag, resize, narrow viewport clamping, and Escape close', async () => {
    await page.viewport(1440, 900);
    const { geometry, surface, open } = await mountWindow('dark');
    const titlebar = surface.querySelector<HTMLElement>("[data-floe-floating-window-titlebar='true']")!;
    const resizeHandle = geometry.querySelector<HTMLElement>("[data-floe-floating-window-resize-handle='se']")!;
    expect(resizeHandle).not.toBeNull();
    expect(surface.contains(resizeHandle)).toBe(false);
    const start = geometry.getBoundingClientRect();
    geometry.setPointerCapture = () => undefined;
    geometry.releasePointerCapture = () => undefined;

    titlebar.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true,
      pointerId: 41,
      pointerType: 'mouse',
      button: 0,
      clientX: start.left + 120,
      clientY: start.top + 20,
    }));
    geometry.dispatchEvent(new PointerEvent('pointermove', {
      bubbles: true,
      pointerId: 41,
      pointerType: 'mouse',
      clientX: start.left + 160,
      clientY: start.top + 44,
    }));
    geometry.dispatchEvent(new PointerEvent('pointerup', {
      bubbles: true,
      pointerId: 41,
      pointerType: 'mouse',
      button: 0,
      clientX: start.left + 160,
      clientY: start.top + 44,
    }));
    await nextFrame();
    const dragged = geometry.getBoundingClientRect();
    expect(dragged.left).toBeGreaterThan(start.left + 30);
    expect(dragged.top).toBeGreaterThan(start.top + 14);

    resizeHandle.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true,
      pointerId: 42,
      pointerType: 'mouse',
      button: 0,
      clientX: dragged.right,
      clientY: dragged.bottom,
    }));
    geometry.dispatchEvent(new PointerEvent('pointermove', {
      bubbles: true,
      pointerId: 42,
      pointerType: 'mouse',
      clientX: dragged.right + 40,
      clientY: dragged.bottom + 30,
    }));
    geometry.dispatchEvent(new PointerEvent('pointerup', {
      bubbles: true,
      pointerId: 42,
      pointerType: 'mouse',
      button: 0,
      clientX: dragged.right + 40,
      clientY: dragged.bottom + 30,
    }));
    await nextFrame();
    const resized = geometry.getBoundingClientRect();
    expect(resized.width).toBeGreaterThan(dragged.width + 30);
    expect(resized.height).toBeGreaterThan(dragged.height + 20);

    await page.viewport(640, 800);
    await nextFrame(3);
    const narrow = geometry.getBoundingClientRect();
    expect(narrow.left).toBeGreaterThanOrEqual(12);
    expect(narrow.top).toBeGreaterThanOrEqual(56);
    expect(narrow.right).toBeLessThanOrEqual(window.innerWidth - 12 + 1);
    expect(narrow.bottom).toBeLessThanOrEqual(window.innerHeight - 12 + 1);
    expect(surface.scrollWidth).toBeLessThanOrEqual(surface.clientWidth + 1);
    expect((await page.screenshot({ save: false })).length).toBeGreaterThan(1000);

    geometry.focus();
    geometry.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(open()).toBe(false);
    await vi.waitFor(() => {
      expect(document.querySelector('.flower-subagent-detail-window')).toBeNull();
    }, { timeout: 1_000 });
  });
});

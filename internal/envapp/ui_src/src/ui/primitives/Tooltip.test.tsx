// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSignal } from 'solid-js';
import { render } from 'solid-js/web';
import { Tooltip } from './Tooltip';

function makeRect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    toJSON: () => ({}),
  } as DOMRect;
}

async function flushPositioning() {
  await Promise.resolve();
  vi.runAllTimers();
  await Promise.resolve();
}

describe('Tooltip', () => {
  let anchorRect = makeRect(240, 48, 80, 32);
  let tooltipRect = makeRect(0, 0, 120, 40);

  beforeEach(() => {
    document.body.innerHTML = '';
    vi.useFakeTimers();
    anchorRect = makeRect(240, 48, 80, 32);
    tooltipRect = makeRect(0, 0, 120, 40);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function mockRect(this: Element) {
      const element = this as HTMLElement;
      if (element.hasAttribute('data-redeven-tooltip-anchor')) return anchorRect;
      if (element.getAttribute('role') === 'tooltip') return tooltipRect;
      return makeRect(0, 0, 0, 0);
    });
    vi.stubGlobal('requestAnimationFrame', (((callback: FrameRequestCallback) => window.setTimeout(() => callback(16), 0)) as unknown as typeof requestAnimationFrame));
    vi.stubGlobal('cancelAnimationFrame', (((handle: number) => window.clearTimeout(handle)) as unknown as typeof cancelAnimationFrame));
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      unobserve() {}
      disconnect() {}
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('renders through the surface-aware floating layer outside the trigger subtree', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <Tooltip content="Delete blocked" delay={0}>
        <button type="button">Delete</button>
      </Tooltip>
    ), host);

    try {
      const anchor = host.querySelector('[data-redeven-tooltip-anchor]') as HTMLElement | null;
      expect(anchor).toBeTruthy();

      anchor!.dispatchEvent(new MouseEvent('mouseenter'));
      await flushPositioning();

      const tooltip = document.body.querySelector('[role="tooltip"]') as HTMLElement | null;
      expect(tooltip).toBeTruthy();
      expect(tooltip?.textContent).toContain('Delete blocked');
      expect(host.querySelector('[role="tooltip"]')).toBeNull();
      expect(tooltip?.style.visibility).toBe('visible');
      expect(tooltip?.className).toContain('text-popover-foreground');
      expect(tooltip?.className).toContain('redeven-surface-overlay');
      expect(tooltip?.getAttribute('data-floe-surface-floating-layer')).toBe('true');
    } finally {
      dispose();
    }
  });

  it('positions against offset visible bounds without adding Safari offsets twice', async () => {
    anchorRect = makeRect(240, 300, 80, 32);
    const viewport = Object.assign(new EventTarget(), { width: 390, height: 200, offsetLeft: 20, offsetTop: 180, scale: 1 });
    vi.stubGlobal('visualViewport', viewport);
    const host = document.createElement('div'); document.body.append(host);
    const dispose = render(() => <Tooltip content="Open unavailable" delay={0}><button>Open</button></Tooltip>, host);
    try {
      host.querySelector('[data-redeven-tooltip-anchor]')!.dispatchEvent(new MouseEvent('mouseenter'));
      await flushPositioning();
      const tooltip = document.querySelector<HTMLElement>('[role=tooltip]')!;
      expect(Number.parseFloat(tooltip.style.top)).toBe(252);
      expect(Number.parseFloat(tooltip.style.left)).toBe(220);
      viewport.offsetTop = 220; viewport.dispatchEvent(new Event('scroll'));
      await flushPositioning();
      expect(Number.parseFloat(tooltip.style.top)).toBeGreaterThanOrEqual(228);
      expect(Number.parseFloat(tooltip.style.top) + 40).toBeLessThanOrEqual(412);
    } finally { dispose(); }
  });

  it('flips to the opposite side when the preferred placement does not fit', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    anchorRect = makeRect(240, 4, 80, 32);

    const dispose = render(() => (
      <Tooltip content="Blocked" placement="top" delay={0}>
        <button type="button">Delete</button>
      </Tooltip>
    ), host);

    try {
      const anchor = host.querySelector('[data-redeven-tooltip-anchor]') as HTMLElement | null;
      expect(anchor).toBeTruthy();

      anchor!.dispatchEvent(new MouseEvent('mouseenter'));
      await flushPositioning();

      const tooltip = document.body.querySelector('[role="tooltip"]') as HTMLElement | null;
      expect(tooltip?.getAttribute('data-placement')).toBe('bottom');
    } finally {
      dispose();
    }
  });

  it('keeps the tooltip mounted in an exiting state before unmounting', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <Tooltip content="Copy path" delay={0}>
        <button type="button">Copy</button>
      </Tooltip>
    ), host);

    try {
      const anchor = host.querySelector('[data-redeven-tooltip-anchor]') as HTMLElement | null;
      expect(anchor).toBeTruthy();

      anchor!.dispatchEvent(new MouseEvent('mouseenter'));
      await flushPositioning();

      const tooltip = document.body.querySelector('[role="tooltip"]') as HTMLElement | null;
      expect(tooltip).toBeTruthy();
      expect(tooltip?.style.visibility).toBe('visible');

      anchor!.dispatchEvent(new MouseEvent('mouseleave'));
      await Promise.resolve();

      const exitingTooltip = document.body.querySelector('[role="tooltip"]') as HTMLElement | null;
      expect(exitingTooltip).toBe(tooltip);
      expect(exitingTooltip?.getAttribute('data-floating-presence')).toBe('exiting');
      expect(exitingTooltip?.getAttribute('aria-hidden')).toBe('true');
      expect(exitingTooltip?.style.visibility).toBe('visible');

      vi.advanceTimersByTime(79);
      await Promise.resolve();
      expect(document.body.querySelector('[role="tooltip"]')).toBeTruthy();

      vi.advanceTimersByTime(1);
      await Promise.resolve();
      expect(document.body.querySelector('[role="tooltip"]')).toBe(tooltip);

      vi.advanceTimersByTime(16);
      await Promise.resolve();
      expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
    } finally {
      dispose();
    }
  });

  it('dismisses a hover or focus tooltip when its trigger is activated', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);

    const dispose = render(() => (
      <Tooltip content="Remote session identity" delay={0}>
        <button type="button">Select session</button>
      </Tooltip>
    ), host);

    try {
      const anchor = host.querySelector('[data-redeven-tooltip-anchor]') as HTMLElement;
      const trigger = host.querySelector('button') as HTMLButtonElement;

      anchor.dispatchEvent(new MouseEvent('mouseenter'));
      trigger.focus();
      await flushPositioning();
      expect(document.body.querySelector('[role="tooltip"]')).toBeTruthy();

      trigger.click();
      await Promise.resolve();
      expect(document.body.querySelector('[role="tooltip"]')).toBeNull();

      trigger.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      await flushPositioning();
      expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
    } finally {
      dispose();
    }
  });

  it('unmounts and suppresses tooltip content while disabled', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const [disabled, setDisabled] = createSignal(false);
    const dispose = render(() => (
      <Tooltip content="Session details" placement="right" delay={0} disabled={disabled()}>
        <button type="button">Session</button>
      </Tooltip>
    ), host);

    try {
      const anchor = host.querySelector('[data-redeven-tooltip-anchor]') as HTMLElement;
      anchor.dispatchEvent(new MouseEvent('mouseenter'));
      await flushPositioning();
      expect(document.body.querySelector('[role="tooltip"]')).toBeTruthy();

      setDisabled(true);
      await Promise.resolve();
      expect(anchor.getAttribute('data-redeven-tooltip-disabled')).toBe('true');
      expect(document.body.querySelector('[role="tooltip"]')).toBeNull();

      anchor.dispatchEvent(new MouseEvent('mouseenter'));
      await flushPositioning();
      expect(document.body.querySelector('[role="tooltip"]')).toBeNull();

      setDisabled(false);
      await flushPositioning();
      expect(document.body.querySelector('[role="tooltip"]')).toBeNull();
      host.querySelector('button')!.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
      await flushPositioning();
      expect(document.body.querySelector('[role="tooltip"]')?.textContent).toContain('Session details');
    } finally {
      dispose();
    }
  });

  it('reports its actual open state, ignores trigger clicks, and applies a left safe margin', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    anchorRect = makeRect(8, 220, 232, 24);
    tooltipRect = makeRect(0, 0, 180, 44);
    const onOpenChange = vi.fn();

    const dispose = render(() => (
      <Tooltip
        content="Environment details"
        placement="top"
        delay={0}
        dismissOnTriggerClick={false}
        viewportMargin={{ left: 56 }}
        onOpenChange={onOpenChange}
      >
        <button type="button">Environment</button>
      </Tooltip>
    ), host);

    try {
      const anchor = host.querySelector('[data-redeven-tooltip-anchor]') as HTMLElement;
      const trigger = host.querySelector('button') as HTMLButtonElement;
      anchor.dispatchEvent(new MouseEvent('mouseenter'));
      await flushPositioning();

      const tooltip = document.body.querySelector('[role="tooltip"]') as HTMLElement | null;
      expect(tooltip).toBeTruthy();
      expect(tooltip?.style.left).toBe('56px');
      expect(onOpenChange).toHaveBeenLastCalledWith(true);

      trigger.click();
      await Promise.resolve();
      expect(document.body.querySelector('[role="tooltip"]')).toBe(tooltip);

      anchor.dispatchEvent(new MouseEvent('mouseleave'));
      await Promise.resolve();
      expect(onOpenChange).toHaveBeenLastCalledWith(false);
    } finally {
      dispose();
    }
  });

});

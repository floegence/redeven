// @vitest-environment jsdom

import { createRoot, createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createFlowerActivityDisclosureController,
  createFlowerActivityDisclosureMotion,
  flowerVisibleDisclosureCloseDuration,
  FLOWER_ACTIVITY_CLOSE_DURATION_MS,
  FLOWER_ACTIVITY_OPEN_DURATION_MS,
  type FlowerActivityDisclosureAnimation,
  type FlowerActivityDisclosureController,
  type FlowerActivityDisclosureMotion,
  type FlowerActivityDisclosureMotionPlatform,
  type FlowerActivityDisclosureMotionOptions,
  type FlowerActivityDisclosurePresentation,
} from '../../../../../flower_ui/src/activityDisclosure';

type ControllerHarness = Readonly<{
  control: FlowerActivityDisclosureController;
  dispose: () => void;
  setManualOpen: (open: boolean | undefined) => void;
}>;

function createControllerHarness(): ControllerHarness {
  const [manualOpen, setManualOpen] = createSignal<boolean | undefined>(undefined);
  let dispose: () => void = () => undefined;
  let control!: FlowerActivityDisclosureController;
  createRoot((rootDispose) => {
    dispose = rootDispose;
    control = createFlowerActivityDisclosureController({
      manualOpen,
      onManualOpenChange: setManualOpen,
    });
  });
  return { control, dispose, setManualOpen };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('createFlowerActivityDisclosureController', () => {
  it('opens a completed screenshot when its image arrives and retains a manual collapse', () => {
    createRoot(dispose => {
      const [available, setAvailable] = createSignal(false);
      const [manualOpen, setManualOpen] = createSignal<boolean>();
      const control = createFlowerActivityDisclosureController({ manualOpen, defaultOpen: available, onManualOpenChange: setManualOpen });
      expect(control.open()).toBe(false);
      setAvailable(true);
      expect(control.open()).toBe(true);
      control.toggle();
      setAvailable(false); setAvailable(true);
      expect(control.open()).toBe(false);
      setManualOpen(undefined);
      expect(control.open()).toBe(true);
      dispose();
    });
  });
  it('keeps details closed until the user opens them', () => {
    const harness = createControllerHarness();
    expect(harness.control.open()).toBe(false);
    harness.control.toggle();
    expect(harness.control.open()).toBe(true);
    harness.control.toggle();
    expect(harness.control.open()).toBe(false);
    harness.dispose();
  });

  it('uses the externally persisted manual choice as its only state', () => {
    const harness = createControllerHarness();
    harness.control.toggle();
    expect(harness.control.open()).toBe(true);
    harness.setManualOpen(false);
    expect(harness.control.open()).toBe(false);
    harness.dispose();
  });

  it('returns to the closed default when no manual choice is retained', () => {
    const harness = createControllerHarness();
    harness.control.toggle();
    expect(harness.control.open()).toBe(true);
    harness.setManualOpen(undefined);
    expect(harness.control.open()).toBe(false);
    harness.dispose();
  });

  it('does not schedule background timers for a closed activity row', () => {
    vi.useFakeTimers();
    const harness = createControllerHarness();
    expect(vi.getTimerCount()).toBe(0);
    harness.dispose();
  });
});

class ControlledDisclosureAnimation implements FlowerActivityDisclosureAnimation {
  private resolveFinished!: () => void;
  private rejectFinished!: () => void;
  private state: AnimationPlayState = 'running';
  readonly finished = new Promise<void>((resolve, reject) => {
    this.resolveFinished = resolve;
    this.rejectFinished = reject;
  });

  constructor(
    readonly keyframes: Keyframe[],
    readonly options: KeyframeAnimationOptions,
    private readonly onFinish: (keyframe: Keyframe) => void,
  ) {}

  get playState(): AnimationPlayState {
    return this.state;
  }

  finish(): void {
    if (this.state !== 'running') return;
    this.state = 'finished';
    this.onFinish(this.keyframes[this.keyframes.length - 1] ?? {});
    this.resolveFinished();
  }

  cancel(): void {
    if (this.state !== 'running') return;
    this.state = 'idle';
    this.rejectFinished();
  }
}

function createMotionPlatformHarness() {
  const frames = new Map<number, FrameRequestCallback>();
  const resizeCallbacks = new Map<Element, () => void>();
  const animations: ControlledDisclosureAnimation[] = [];
  let nextFrame = 1;
  let timestamp = 16;
  let presentation: FlowerActivityDisclosurePresentation = {
    height: 0,
    opacity: 0,
    transform: 'translateY(-2px)',
  };

  const platform: FlowerActivityDisclosureMotionPlatform = {
    now: () => timestamp,
    contentHeight: node => node.getBoundingClientRect().height,
    requestAnimationFrame(callback) {
      const handle = nextFrame;
      nextFrame += 1;
      frames.set(handle, callback);
      return handle;
    },
    cancelAnimationFrame(handle) {
      frames.delete(handle);
    },
    observeResize(node, callback) {
      resizeCallbacks.set(node, callback);
      return () => resizeCallbacks.delete(node);
    },
    readPresentation() {
      return presentation;
    },
    animate(_node, keyframes, animationOptions) {
      const animation = new ControlledDisclosureAnimation(keyframes, animationOptions, (keyframe) => {
        presentation = {
          height: Number.parseFloat(String(keyframe.height ?? 0)) || 0,
          opacity: Number.parseFloat(String(keyframe.opacity ?? 0)) || 0,
          transform: String(keyframe.transform ?? 'translateY(0px)'),
        };
      });
      animations.push(animation);
      return animation;
    },
  };

  return {
    platform,
    animations,
    flushFrame() {
      const entry = frames.entries().next().value as [number, FrameRequestCallback] | undefined;
      if (!entry) return;
      frames.delete(entry[0]);
      entry[1](timestamp);
      timestamp += 16;
    },
    triggerResize(node: Element) {
      const callback = resizeCallbacks.get(node);
      if (!callback) throw new Error('ResizeObserver target not found');
      callback();
    },
    setPresentation(next: FlowerActivityDisclosurePresentation) {
      presentation = next;
    },
    flushUntilAnimationCount(count: number) {
      let remaining = 20;
      while (animations.length < count && frames.size > 0 && remaining > 0) {
        this.flushFrame();
        remaining -= 1;
      }
      if (animations.length < count) throw new Error(`Expected ${count} animations, received ${animations.length}`);
    },
    pendingFrames: () => frames.size,
    observedElements: () => resizeCallbacks.size,
  };
}

type MotionHarness = Readonly<{
  motion: FlowerActivityDisclosureMotion;
  viewport: HTMLDivElement;
  content: HTMLDivElement;
  dispose: () => void;
  setOpen: (open: boolean) => void;
  setReducedMotion: (reduced: boolean) => void;
  setContentHeight: (height: number) => void;
  platform: ReturnType<typeof createMotionPlatformHarness>;
}>;

function createMotionHarness(initialOpen = false, initialReducedMotion = false, options: FlowerActivityDisclosureMotionOptions = {}, platform = createMotionPlatformHarness()): MotionHarness {
  const [open, setOpen] = createSignal(initialOpen);
  const [reducedMotion, setReducedMotion] = createSignal(initialReducedMotion);
  const viewport = document.createElement('div');
  const content = document.createElement('div');
  viewport.appendChild(content);
  document.body.appendChild(viewport);
  let contentHeight = 120;
  let dispose: () => void = () => undefined;
  let motion!: FlowerActivityDisclosureMotion;

  content.getBoundingClientRect = () => ({
    width: 320,
    height: contentHeight,
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 320,
    bottom: contentHeight,
    toJSON: () => ({}),
  });
  createRoot((rootDispose) => {
    dispose = rootDispose;
    motion = createFlowerActivityDisclosureMotion(open, {
      ...options,
      reducedMotion,
      platform: platform.platform,
    });
    motion.bindViewport(viewport);
    motion.bindContent(content);
  });

  return {
    motion,
    viewport,
    content,
    dispose,
    setOpen,
    setReducedMotion,
    setContentHeight: (height) => {
      contentHeight = height;
    },
    platform,
  };
}

describe('createFlowerActivityDisclosureMotion', () => {
  it('bounds close duration by visible content and viewport height', () => {
    expect(flowerVisibleDisclosureCloseDuration(120, 800)).toBe(260);
    expect(flowerVisibleDisclosureCloseDuration(500, 800)).toBe(400);
    expect(flowerVisibleDisclosureCloseDuration(1600, 800)).toBe(640);
    expect(flowerVisibleDisclosureCloseDuration(1600, 2000)).toBe(900);
  });

  it('measures all opening rows before writing any heights in the same frame', () => {
    const platform = createMotionPlatformHarness();
    const rows = Array.from({ length: 24 }, () => createMotionHarness(false, false, {}, platform));
    const writesBeforeMeasurement: number[] = [];
    try {
      for (const row of rows) {
        const measure = row.content.getBoundingClientRect;
        row.content.getBoundingClientRect = () => {
          writesBeforeMeasurement.push(platform.animations.length);
          return measure();
        };
        row.setOpen(true);
      }
      rows[0].dispose();
      while (platform.pendingFrames()) platform.flushFrame();
      expect(writesBeforeMeasurement).toEqual(Array(rows.length - 1).fill(0));
      expect(platform.animations).toHaveLength(rows.length - 1);
    } finally { for (const row of rows.slice(1)) row.dispose(); }
  });

  it('uses the calm motion timing contract', () => {
    expect(FLOWER_ACTIVITY_OPEN_DURATION_MS).toBe(180);
    expect(FLOWER_ACTIVITY_CLOSE_DURATION_MS).toBe(140);
  });

  it('retargets opening without extending its deadline and uses natural height afterward', async () => {
    const harness = createMotionHarness();
    harness.setOpen(true);
    expect(harness.motion.mounted()).toBe(true);
    harness.platform.flushFrame();
    expect(harness.motion.height()).toBe('120px');
    const firstDuration = Number(harness.platform.animations[0]?.options.duration);
    expect(firstDuration).toBeLessThanOrEqual(180);
    harness.setContentHeight(210);
    for (let index = 0; index < 300; index += 1) harness.platform.triggerResize(harness.content);
    expect(harness.platform.pendingFrames()).toBe(1);
    harness.platform.flushFrame();
    expect(harness.platform.animations).toHaveLength(2);
    expect(Number(harness.platform.animations[1]?.options.duration)).toBeLessThan(firstDuration);
    harness.platform.animations[1]?.finish();
    await Promise.resolve();
    expect(harness.motion.state()).toBe('open');
    expect(harness.motion.height()).toBe('auto');
    expect(harness.platform.observedElements()).toBe(0);
    expect(harness.platform.pendingFrames()).toBe(0);
    for (let index = 0; index < 300; index += 1) harness.setContentHeight(210 + index);
    expect(harness.platform.animations).toHaveLength(2);
    harness.dispose();
  });

  it('keeps closing content mounted, supports reopening, and unmounts after animation completion', async () => {
    const harness = createMotionHarness(true);
    harness.platform.flushFrame();
    harness.platform.animations[0]?.finish();
    await Promise.resolve();

    harness.setOpen(false);
    expect(harness.motion.state()).toBe('closing');
    expect(harness.motion.mounted()).toBe(true);
    expect(harness.motion.height()).toBe('0px');

    harness.platform.setPresentation({ height: 72, opacity: 0.6, transform: 'translateY(-1px)' });
    harness.setOpen(true);
    expect(harness.motion.state()).toBe('opening');
    expect(harness.motion.mounted()).toBe(true);
    expect(harness.platform.animations[1]?.playState).toBe('idle');
    harness.platform.flushFrame();
    expect(harness.platform.animations[2]?.keyframes[0]?.height).toBe('72px');
    harness.platform.animations[2]?.finish();
    await Promise.resolve();
    expect(harness.motion.state()).toBe('open');

    harness.setOpen(false);
    expect(harness.platform.animations[3]?.options.duration).toBe(FLOWER_ACTIVITY_CLOSE_DURATION_MS);
    harness.platform.animations[3]?.finish();
    await Promise.resolve();
    expect(harness.motion.state()).toBe('closed');
    expect(harness.motion.mounted()).toBe(false);
    harness.dispose();
  });

  it('measures a shared collapsed row once and reverses from its actual presentation', async () => {
    const collapsedHeight = vi.fn(() => 32);
    const harness = createMotionHarness(true, false, { collapsedHeight, closeDurationMs: 260, closeEasing: 'linear' });
    harness.platform.flushFrame();
    harness.platform.animations[0].finish();
    await Promise.resolve();
    harness.setOpen(false);
    expect(collapsedHeight).toHaveBeenCalledTimes(1);
    expect(harness.platform.animations[1].keyframes.at(-1)?.height).toBe('32px');
    expect(harness.platform.animations[1].options).toMatchObject({ duration: 260, easing: 'linear' });
    harness.platform.setPresentation({ height: 64, opacity: 0.5, transform: 'translateY(-1px)' });
    harness.setOpen(true);
    harness.platform.flushFrame();
    expect(harness.platform.animations[2].keyframes[0].height).toBe('64px');
    expect(collapsedHeight).toHaveBeenCalledTimes(1);
    harness.setReducedMotion(true);
    harness.setOpen(false);
    expect(harness.motion.state()).toBe('closed');
    expect(harness.platform.pendingFrames()).toBe(0);
    harness.dispose();
  });

  it('uses natural height without animation for reduced motion', () => {
    const reduced = createMotionHarness(false, true);
    reduced.setOpen(true);
    expect(reduced.motion.state()).toBe('open');
    expect(reduced.motion.height()).toBe('auto');
    expect(reduced.platform.animations).toHaveLength(0);
    reduced.setOpen(false);
    expect(reduced.motion.state()).toBe('closed');
    expect(reduced.motion.mounted()).toBe(false);
    reduced.dispose();
  });

  it.each(['reduced', 'disabled', 'zero-duration'] as const)('closes without reading animation geometry when motion is %s', mode => {
    const collapsedHeight = vi.fn(() => 32);
    const closePresentation = vi.fn(value => value);
    const beforeClose = vi.fn();
    const harness = createMotionHarness(false, mode === 'reduced', {
      collapsedHeight, closePresentation, onBeforeClose: beforeClose,
      ...(mode === 'disabled' ? { animateClose: () => false } : {}),
      ...(mode === 'zero-duration' ? { closeDurationMs: 0 } : {}),
    });
    try {
      harness.setOpen(true);
      const measure = vi.spyOn(harness.platform.platform, 'readPresentation');
      harness.setOpen(false);
      expect(beforeClose).toHaveBeenCalledOnce();
      expect(measure).not.toHaveBeenCalled();
      expect(collapsedHeight).not.toHaveBeenCalled();
      expect(closePresentation).not.toHaveBeenCalled();
      expect(harness.motion.state()).toBe('closed');
      expect(harness.motion.height()).toBe('0px');
      expect(harness.platform.pendingFrames()).toBe(0);
    } finally { harness.dispose(); }
  });

  it('cleans observers, animations, and animation frames on disposal', () => {
    const harness = createMotionHarness();

    harness.setOpen(true);
    harness.platform.flushFrame();
    harness.platform.triggerResize(harness.content);
    expect(harness.platform.pendingFrames()).toBe(1);
    expect(harness.platform.animations[0]?.playState).toBe('running');
    harness.dispose();

    expect(harness.platform.pendingFrames()).toBe(0);
    expect(harness.platform.animations[0]?.playState).toBe('idle');
    expect(harness.platform.observedElements()).toBe(0);
  });
});

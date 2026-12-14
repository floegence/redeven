import { createEffect, createMemo, createSignal, on, onCleanup, type Accessor } from 'solid-js';

export const FLOWER_ACTIVITY_OPEN_DURATION_MS = 180;
export const FLOWER_ACTIVITY_CLOSE_DURATION_MS = 140;

export type FlowerActivityDisclosureController = Readonly<{
  open: Accessor<boolean>;
  toggle: () => void;
}>;

export type FlowerActivityDisclosureControllerOptions = Readonly<{
  manualOpen: Accessor<boolean | null | undefined>;
  defaultOpen?: Accessor<boolean>;
  onManualOpenChange: (open: boolean) => void;
}>;

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function createFlowerActivityDisclosureController(
  options: FlowerActivityDisclosureControllerOptions,
): FlowerActivityDisclosureController {
  const open = createMemo(() => options.manualOpen() ?? options.defaultOpen?.() ?? false);

  return {
    open,
    toggle: () => options.onManualOpenChange(!open()),
  };
}

export type FlowerActivityDisclosureState = 'closed' | 'opening' | 'open' | 'closing';

export type FlowerActivityDisclosureAnimation = Readonly<{
  finished: Promise<unknown>;
  playState: AnimationPlayState;
  cancel: () => void;
}>;

export type FlowerActivityDisclosurePresentation = Readonly<{
  height: number;
  opacity: number;
  transform: string;
}>;

export type FlowerActivityDisclosureMotionPlatform = Readonly<{
  now: () => number;
  requestAnimationFrame: (callback: FrameRequestCallback) => number;
  cancelAnimationFrame: (handle: number) => void;
  observeResize: (node: Element, callback: () => void) => () => void;
  readPresentation: (node: HTMLElement) => FlowerActivityDisclosurePresentation;
  animate: (
    node: HTMLElement,
    keyframes: Keyframe[],
    options: KeyframeAnimationOptions,
    maxFrameMs?: number,
  ) => FlowerActivityDisclosureAnimation;
}>;

export type FlowerActivityDisclosureMotion = Readonly<{
  mounted: Accessor<boolean>;
  state: Accessor<FlowerActivityDisclosureState>;
  height: Accessor<string>;
  bindViewport: (node: HTMLDivElement) => void;
  bindContent: (node: HTMLDivElement) => void;
}>;

export type FlowerActivityDisclosureMotionOptions = Readonly<{
  reducedMotion?: Accessor<boolean>;
  animateClose?: Accessor<boolean>;
  initialOpen?: boolean;
  openDurationMs?: number;
  closeDurationMs?: number | ((height: number) => number);
  closeEasing?: string;
  closeFadeOffset?: number;
  closeMaxFrameMs?: number;
  collapsedHeight?: Accessor<number>;
  closePresentation?: (current: FlowerActivityDisclosurePresentation) => FlowerActivityDisclosurePresentation;
  onBeforeClose?: () => void;
  onLayoutFrame?: () => void;
  onMotionEnd?: () => void;
  platform?: FlowerActivityDisclosureMotionPlatform;
}>;

export function flowerVisibleDisclosureCloseDuration(height: number, viewportHeight: number) {
  return Math.max(260, Math.min(900, Math.min(height, viewportHeight) * 0.8));
}

const OPEN_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';
const CLOSE_EASING = 'ease-in-out';
const CLOSED_TRANSFORM = 'translateY(0px)';
const OPEN_TRANSFORM = 'translateY(0px)';

function browserMotionPlatform(): FlowerActivityDisclosureMotionPlatform {
  return {
    now: () => performance.now(),
    requestAnimationFrame: (callback) => window.requestAnimationFrame(callback),
    cancelAnimationFrame: (handle) => window.cancelAnimationFrame(handle),
    observeResize: (node, callback) => {
      const observer = new ResizeObserver(callback);
      observer.observe(node);
      return () => observer.disconnect();
    },
    readPresentation: (node) => {
      const style = window.getComputedStyle(node);
      return {
        height: Math.max(0, node.getBoundingClientRect().height),
        opacity: Number.parseFloat(style.opacity) || 0,
        transform: style.transform === 'none' ? OPEN_TRANSFORM : style.transform,
      };
    },
    animate: (node, keyframes, animationOptions, maxFrameMs) => {
      const animation = node.animate(keyframes, animationOptions);
      if (maxFrameMs && maxFrameMs > 0) {
        let previous = 0;
        const pace = () => {
          const current = animation.currentTime;
          if (document.hidden || animation.playState !== 'running' || typeof current !== 'number') return;
          previous = Math.min(current, previous + maxFrameMs);
          if (current > previous) animation.currentTime = previous;
          frame = requestAnimationFrame(pace);
        };
        let frame = requestAnimationFrame(pace);
        const stop = () => cancelAnimationFrame(frame);
        void animation.finished.then(stop, stop);
      }
      return animation;
    },
  };
}

const browserPlatform = browserMotionPlatform();
type OpeningMeasure = () => (() => void) | undefined;
const openingFrames = new WeakMap<FlowerActivityDisclosureMotionPlatform, { handle: number; reads: Set<OpeningMeasure> }>();

function scheduleOpeningRead(platform: FlowerActivityDisclosureMotionPlatform, read: OpeningMeasure) {
  let frame = openingFrames.get(platform);
  if (!frame) {
    const reads = new Set<OpeningMeasure>();
    const handle = platform.requestAnimationFrame(() => {
      openingFrames.delete(platform);
      const writes = Array.from(reads, measure => measure());
      for (const write of writes) write?.();
    });
    frame = { handle, reads };
    openingFrames.set(platform, frame);
  }
  frame.reads.add(read);
  return () => {
    frame.reads.delete(read);
    if (!frame.reads.size && openingFrames.get(platform) === frame) {
      platform.cancelAnimationFrame(frame.handle);
      openingFrames.delete(platform);
    }
  };
}

export function createFlowerActivityDisclosureMotion(
  open: Accessor<boolean>,
  options: FlowerActivityDisclosureMotionOptions = {},
): FlowerActivityDisclosureMotion {
  const reducedMotion = options.reducedMotion ?? prefersReducedMotion;
  const openDurationMs = Math.max(0, options.openDurationMs ?? FLOWER_ACTIVITY_OPEN_DURATION_MS);
  const closeDurationMs = (height: number) => Math.max(0, typeof options.closeDurationMs === 'function'
    ? options.closeDurationMs(height) : options.closeDurationMs ?? FLOWER_ACTIVITY_CLOSE_DURATION_MS);
  const platform = options.platform ?? browserPlatform;
  const [mounted, setMounted] = createSignal(options.initialOpen ?? false);
  const [state, setState] = createSignal<FlowerActivityDisclosureState>(options.initialOpen ? 'open' : 'closed');
  const [height, setHeight] = createSignal(options.initialOpen ? 'auto' : '0px');
  let viewport: HTMLDivElement | undefined;
  let content: HTMLDivElement | undefined;
  let disconnectResize: (() => void) | undefined;
  let cancelMeasure: (() => void) | undefined;
  let animation: FlowerActivityDisclosureAnimation | undefined;
  let openingDeadline = 0;
  let openingStart: FlowerActivityDisclosurePresentation | undefined;

  const stopMeasuring = () => {
    cancelMeasure?.();
    cancelMeasure = undefined;
    disconnectResize?.();
    disconnectResize = undefined;
  };
  const cancelAnimation = () => { animation?.cancel(); animation = undefined; };
  const presentation = () => viewport ? platform.readPresentation(viewport)
    : { height: 0, opacity: 0, transform: CLOSED_TRANSFORM };
  const finishOpen = () => {
    if (!open()) return;
    stopMeasuring();
    setHeight('auto');
    setState('open');
    options.onLayoutFrame?.();
    options.onMotionEnd?.();
  };
  const finishClose = () => {
    if (open()) return;
    setMounted(false);
    setState('closed');
    setHeight('0px');
    options.onLayoutFrame?.();
    options.onMotionEnd?.();
  };
  const animate = (start: FlowerActivityDisclosurePresentation, target: number, duration: number, closing: boolean) => {
    cancelAnimation();
    if (reducedMotion() || duration <= 0 || !viewport) {
      if (closing) finishClose(); else finishOpen();
      return;
    }
    const fadeOffset = closing && options.closeFadeOffset;
    const owner = platform.animate(viewport, [
      { height: `${start.height}px`, opacity: String(start.opacity), transform: start.transform },
      ...(fadeOffset ? [{ offset: fadeOffset, opacity: '0' }] : []),
      { height: `${target}px`, opacity: closing ? '0' : '1', transform: closing ? CLOSED_TRANSFORM : OPEN_TRANSFORM },
    ], { duration, easing: closing ? options.closeEasing ?? CLOSE_EASING : OPEN_EASING }, closing ? options.closeMaxFrameMs : undefined);
    animation = owner;
    setHeight(`${target}px`);
    options.onLayoutFrame?.();
    void owner.finished.then(() => {
      if (animation !== owner) return;
      animation = undefined;
      if (closing) finishClose(); else finishOpen();
    }, () => undefined);
  };
  const scheduleOpeningMeasure = () => {
    if (cancelMeasure || state() !== 'opening') return;
    const cancel = scheduleOpeningRead(platform, () => {
      if (!open() || !content || state() !== 'opening') { cancelMeasure = undefined; return; }
      const nextHeight = Math.max(0, content.getBoundingClientRect().height);
      if (animation && Math.abs(nextHeight - Number.parseFloat(height())) <= 0.5) { cancelMeasure = undefined; return; }
      const start = openingStart ?? presentation();
      openingStart = undefined;
      // Retargeting consumes the remaining time of this interaction. Streaming
      // content cannot extend the deadline or animate a settled open panel.
      return () => {
        if (cancelMeasure !== cancel) return;
        cancelMeasure = undefined;
        animate(start, nextHeight, Math.max(0, openingDeadline - platform.now()), false);
      };
    });
    cancelMeasure = cancel;
  };
  const observeOpening = () => {
    disconnectResize?.();
    disconnectResize = content && state() === 'opening'
      ? platform.observeResize(content, scheduleOpeningMeasure) : undefined;
  };
  createEffect(on([open, reducedMotion], ([shouldOpen, reduced]) => {
    if (shouldOpen) {
      if (mounted() && state() === 'open') return;
      if (reduced) {
        cancelAnimation();
        setMounted(true);
        finishOpen();
        return;
      }
      openingStart = mounted() ? presentation() : { height: 0, opacity: 0, transform: CLOSED_TRANSFORM };
      cancelAnimation();
      stopMeasuring();
      openingDeadline = platform.now() + openDurationMs;
      setHeight(`${openingStart.height}px`);
      setMounted(true);
      setState('opening');
      observeOpening();
      scheduleOpeningMeasure();
    } else if (mounted()) {
      options.onBeforeClose?.();
      stopMeasuring();
      // Immediate closure has no interpolated start or target. Measuring them
      // would force style/layout during every semantic arrival in a drag.
      if (reduced || options.animateClose?.() === false || typeof options.closeDurationMs === 'number' && options.closeDurationMs <= 0) {
        cancelAnimation();
        finishClose();
        return;
      }
      const current = presentation();
      const duration = closeDurationMs(current.height);
      if (duration <= 0) {
        cancelAnimation();
        finishClose();
        return;
      }
      const start = options.closePresentation?.(current) ?? current;
      setState('closing');
      animate(start, Math.max(0, options.collapsedHeight?.() ?? 0), duration, true);
    }
  }));
  onCleanup(() => { stopMeasuring(); cancelAnimation(); });
  return {
    mounted, state, height,
    bindViewport: (node) => { viewport = node; },
    bindContent: (node) => {
      content = node;
      observeOpening();
      scheduleOpeningMeasure();
    },
  };
}

import { describe, expect, it, vi } from 'vitest';

import { createFlowerScrollTailController } from './flowerScrollTail';

type RafCallback = (timestamp: number) => void;

function createRafHarness() {
  const queue = new Map<number, RafCallback>();
  let nextID = 1;
  let timestamp = 0;
  return {
    requestAnimationFrame(callback: RafCallback): number {
      const id = nextID++;
      queue.set(id, callback);
      return id;
    },
    cancelAnimationFrame(id: number): void {
      queue.delete(id);
    },
    pending: () => queue.size,
    flushFrame(milliseconds = 16): void {
      const callbacks = [...queue.values()];
      queue.clear();
      timestamp += milliseconds;
      callbacks.forEach(callback => callback(timestamp));
    },
    flushAll(): void {
      while (queue.size > 0) {
        const [id, callback] = queue.entries().next().value as [number, RafCallback];
        queue.delete(id);
        timestamp += 16;
        callback(timestamp);
      }
    },
  };
}

function createViewport(initialScrollHeight = 500) {
  let contentHeight = initialScrollHeight;
  let tailSpace = 0;
  let startSpace = 0;
  let viewportWidth = 500;
  let scrollTop = Math.max(0, initialScrollHeight - 100);
  const style = {
    setProperty: (name: string, value: string) => {
      if (name === '--flower-reading-tail-space') tailSpace = Number.parseFloat(value) || 0;
      if (name === '--flower-follow-start-space') startSpace = Number.parseFloat(value) || 0;
    },
    removeProperty: (name: string) => {
      if (name === '--flower-reading-tail-space') tailSpace = 0;
      if (name === '--flower-follow-start-space') startSpace = 0;
    },
  };
  const viewport = {
    getBoundingClientRect: () => ({ top: 0, bottom: 100, left: 0, width: 500, height: 100 }),
    get clientHeight() {
      return 100;
    },
    get clientWidth() {
      return viewportWidth;
    },
    get scrollHeight() {
      return contentHeight + tailSpace + startSpace;
    },
    style,
    get scrollTop() {
      return scrollTop;
    },
    set scrollTop(value: number) {
      scrollTop = Number(value);
    },
  } as unknown as HTMLDivElement;
  return {
    viewport,
    scrollTop: () => scrollTop,
    setScrollHeight: (value: number) => {
      contentHeight = value;
    },
    setScrollTop: (value: number) => {
      scrollTop = value;
    },
    setViewportWidth: (value: number) => {
      viewportWidth = value;
    },
    tailSpace: () => tailSpace,
    startSpace: () => startSpace,
  };
}

function createController() {
  const raf = createRafHarness();
  const controller = createFlowerScrollTailController({
    reducedMotionPreferred: () => true,
    requestAnimationFrame: raf.requestAnimationFrame,
    cancelAnimationFrame: raf.cancelAnimationFrame,
  });
  return { controller, raf };
}

describe('Redi scroll tail controller', () => {
  it.each([false, true])('keeps a paused disclosure inside the shrinking content range (reduced motion: %s)', reduced => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ ...raf, reducedMotionPreferred: () => reduced });
    const metrics = createViewport(500);
    metrics.setScrollTop(300);
    const title = {
      isConnected: true, getAttribute: () => 'true',
      getBoundingClientRect: () => ({ top: 320 - metrics.scrollTop(), height: 24 }),
    } as unknown as HTMLElement;
    Object.assign(metrics.viewport, { contains: (element: unknown) => element === title });
    controller.bind(metrics.viewport);
    controller.stopFollowing();
    controller.activateDisclosure(title);
    for (const height of reduced ? [350] : [460, 400, 380, 350]) {
      metrics.setScrollHeight(height);
      const top = Math.min(300, height - metrics.viewport.clientHeight);
      metrics.setScrollTop(top);
      controller.flushLayout(false);
      expect(metrics.scrollTop()).toBe(top);
      expect(metrics.tailSpace()).toBe(0);
    }
    controller.finishDisclosure(title);
    raf.flushAll();
    metrics.setScrollHeight(600);
    controller.flushLayout();
    expect(metrics.scrollTop()).toBe(250);
    expect(controller.followingLatest()).toBe(false);
    controller.dispose();
  });

  it('releases folded controls without measuring ancestors after navigation clears the anchor', () => {
    const { controller } = createController();
    const style = vi.fn(() => ({ overflowY: 'auto' }));
    const viewport = { contains: () => true };
    const parent = { parentElement: viewport, clientHeight: 100, scrollHeight: 200 };
    vi.stubGlobal('window', { getComputedStyle: style });
    try {
      controller.bind(viewport as unknown as HTMLDivElement);
      controller.startFollowing();
      for (let index = 0; index < 250; index++) controller.releaseDisclosure({ parentElement: parent } as unknown as HTMLElement);
      expect(style).not.toHaveBeenCalled();
    } finally { controller.dispose(); vi.unstubAllGlobals(); }
  });

  it('does not force layout while binding a newly mounted viewport', () => {
    const { controller, raf } = createController();
    const metrics = createViewport();
    let reads = 0;
    Object.defineProperties(metrics.viewport, {
      scrollTop: { get: () => { reads++; return metrics.scrollTop(); }, set: metrics.setScrollTop },
      scrollHeight: { get: () => { reads++; return 500; } },
      clientHeight: { get: () => { reads++; return 100; } },
    });
    controller.bind(metrics.viewport);
    expect(reads).toBe(0);
    controller.scheduleTailScroll({ force: true });
    expect(reads).toBe(0);
    raf.flushAll();
    expect(metrics.scrollTop()).toBe(400);
    expect(controller.nearBottom()).toBe(true);
    controller.dispose();
  });

  it('keeps the settled tail pinned when historical prose acquires its final height', () => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ smoothContentGrowth: true, liveContentGrowing: () => false,
      reducedMotionPreferred: () => false, requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
    const metrics = createViewport();
    controller.bind(metrics.viewport); controller.flushLayout();
    metrics.setScrollHeight(765);
    controller.flushLayout();
    expect(metrics.scrollTop()).toBe(665);
    controller.dispose();
  });

  it('carries live motion through the final batch before returning to historical positioning', () => {
    const raf = createRafHarness();
    let active = true;
    const controller = createFlowerScrollTailController({ smoothContentGrowth: true, liveContentGrowing: () => active,
      reducedMotionPreferred: () => false, requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
    const metrics = createViewport();
    controller.bind(metrics.viewport); controller.flushLayout();
    active = false;
    metrics.setScrollHeight(760); controller.measureAfterLayout(); raf.flushFrame(); raf.flushFrame();
    expect(metrics.scrollTop()).toBeGreaterThan(400);
    expect(metrics.scrollTop()).toBeLessThan(416);
    controller.flushLayout(false); raf.flushAll();
    expect(metrics.scrollTop()).toBe(660);
    metrics.setScrollHeight(820); controller.flushLayout(false);
    expect(metrics.scrollTop()).toBe(720);
    controller.dispose();
  });

  it.each([0, 4, -4])('paces a new paragraph while the viewport changes by %i pixels', resize => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ ...raf, smoothContentGrowth: true, reducedMotionPreferred: () => false });
    const metrics = createViewport();
    controller.bind(metrics.viewport);
    controller.flushLayout();
    const line = 36;
    Object.defineProperty(metrics.viewport, 'clientHeight', { value: 100 + resize });
    metrics.setScrollHeight(500 + line);
    controller.measureAfterLayout();
    const steps = [];
    for (let index = 0; index < 20; index++) {
      const before = metrics.scrollTop();
      raf.flushFrame();
      steps.push(metrics.scrollTop() - before);
    }
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...steps)).toBeLessThanOrEqual((line - resize) * 0.14);
    expect(metrics.scrollTop()).toBe(400 + line - resize);
    expect(raf.pending()).toBe(0);
    controller.dispose();
  });

  it('follows a new text line over several frames without repeating layout work', () => {
    const raf = createRafHarness();
    let notifications = 0;
    const controller = createFlowerScrollTailController({ smoothContentGrowth: true, reducedMotionPreferred: () => false,
      onLayout: () => { notifications++; }, requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
    const metrics = createViewport();
    controller.bind(metrics.viewport); controller.flushLayout();
    let reads = 0; let writes = 0;
    Object.defineProperty(metrics.viewport, 'scrollHeight', { get: () => { reads++; return 525; } });
    Object.defineProperty(metrics.viewport, 'scrollTop', { get: metrics.scrollTop, set: (value: number) => { writes++; metrics.setScrollTop(value); } });
    notifications = 0;
    for (let i = 0; i < 300; i++) controller.measureAfterLayout();
    expect(raf.pending()).toBe(1);
    raf.flushFrame();
    expect(metrics.scrollTop()).toBeLessThan(425);
    let previous = metrics.scrollTop();
    for (let i = 0; i < 16; i++) {
      const before = writes; raf.flushFrame();
      expect(writes - before).toBeLessThanOrEqual(1);
      expect(metrics.scrollTop() - previous).toBeGreaterThanOrEqual(0);
      expect(metrics.scrollTop() - previous).toBeLessThanOrEqual(4);
      previous = metrics.scrollTop();
    }
    expect(metrics.scrollTop()).toBe(425);
    expect(reads).toBe(1);
    expect(notifications).toBe(1);
    expect(raf.pending()).toBe(0);
    controller.dispose();
  });

  it.each([false, true])('paces a multiline burst even when a title arrives mid-scroll (title=%s)', title => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ smoothContentGrowth: true, reducedMotionPreferred: () => false,
      requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
    const metrics = createViewport();
    controller.bind(metrics.viewport); controller.flushLayout();
    metrics.setScrollHeight(560); controller.measureAfterLayout(); raf.flushFrame(); raf.flushFrame();
    let previous = metrics.scrollTop();
    metrics.setScrollHeight(760);
    if (title) controller.prepareArrival();
    controller.measureAfterLayout();
    for (let frame = 0; frame < 45; frame++) {
      raf.flushFrame();
      const step = metrics.scrollTop() - previous;
      expect(step).toBeGreaterThanOrEqual(0);
      expect(step).toBeLessThanOrEqual(16);
      previous = metrics.scrollTop();
    }
    expect(metrics.scrollTop()).toBe(660);
    expect(raf.pending()).toBe(0);
    controller.dispose();
  });

  it.each([8, 16, 32])('settles a multi-viewport burst within one second without a final jump at %s ms cadence', interval => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ smoothContentGrowth: true, reducedMotionPreferred: () => false,
      requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
    const metrics = createViewport();
    controller.bind(metrics.viewport); controller.flushLayout();
    const burst = 2000;
    metrics.setScrollHeight(500 + burst); controller.measureAfterLayout();
    const travel: number[] = [];
    for (let time = interval; time <= 1000; time += interval) {
      const previous = metrics.scrollTop();
      raf.flushFrame(interval);
      travel.push(metrics.scrollTop() - previous);
    }
    expect(Math.min(...travel)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...travel)).toBeLessThanOrEqual(burst * interval / 650 + 1);
    expect(metrics.scrollTop()).toBe(400 + burst);
    expect(raf.pending()).toBe(0);
    controller.dispose();
  });

  it.each([8, 16, 32])('paces the net send distance after a multiline composer shrinks at %s ms cadence', interval => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ ...raf, reducedMotionPreferred: () => false });
    const metrics = createViewport();
    controller.bind(metrics.viewport);
    raf.flushAll();
    controller.scrollToBottom({ send: true });
    metrics.setScrollHeight(680);
    Object.defineProperty(metrics.viewport, 'clientHeight', { value: 190 });
    let previous = metrics.scrollTop();
    for (let elapsed = 0; elapsed < 280; elapsed += interval) {
      raf.flushFrame(interval);
      const delta = metrics.scrollTop() - previous;
      expect(delta).toBeGreaterThanOrEqual(0);
      expect(delta).toBeLessThanOrEqual(interval);
      previous = metrics.scrollTop();
    }
    expect(previous).toBe(490);
    expect(raf.pending()).toBe(0);
    controller.dispose();
  });

  it.each(['finish', 'next question', 'interrupt', 'reduce motion'])('handles an expanding answer viewport through %s', action => {
    const raf = createRafHarness();
    const metrics = createViewport(760);
    let height = 360;
    const controller = createFlowerScrollTailController({ ...raf, paceViewportContraction: () => true,
      reducedMotionPreferred: () => action === 'reduce motion' });
    const element = { getBoundingClientRect: () => ({ bottom: 848 - metrics.scrollTop() }) } as HTMLElement;
    Object.assign(metrics.viewport, { contains: (candidate: unknown) => candidate === element, clientTop: 0,
      firstElementChild: { getBoundingClientRect: () => ({ bottom: 880 - metrics.scrollTop() }) },
      getBoundingClientRect: () => ({ top: 0, bottom: height }) });
    Object.defineProperty(metrics.viewport, 'clientHeight', { get: () => height });
    vi.stubGlobal('getComputedStyle', () => ({ paddingBottom: '0px' }));
    try {
      controller.bind(metrics.viewport);
      raf.flushAll();
      const from = metrics.scrollTop();
      height = 540;
      metrics.setScrollHeight(880);
      metrics.setScrollTop(340);
      controller.scrollToBottom({ send: true, reveal: { from, element } });
      controller.scrollToBottom({ send: true });
      if (action === 'reduce motion') {
        expect(metrics.scrollTop()).toBe(340);
      } else {
        expect(metrics.scrollTop()).toBe(from);
        expect(element.getBoundingClientRect().bottom).toBeLessThan(height);
        for (let frame = 0; frame < 4; frame++) raf.flushFrame();
        const during = metrics.scrollTop();
        expect(during).toBeGreaterThan(340);
        expect(during).toBeLessThan(from);
        if (action === 'interrupt') {
          controller.onWheel({ target: metrics.viewport, deltaY: -100 } as unknown as WheelEvent);
          metrics.setScrollTop(during - 100);
          controller.onScroll();
          raf.flushAll();
          expect(metrics.scrollTop()).toBe(during - 100);
          expect(controller.followingLatest()).toBe(false);
        } else if (action === 'next question') {
          height = 360;
          controller.measureAfterLayout();
          raf.flushFrame();
          expect(Math.abs(metrics.scrollTop() - during)).toBeLessThanOrEqual(16);
          raf.flushAll();
          expect(metrics.scrollTop()).toBe(520);
        } else {
          raf.flushAll();
          expect(metrics.scrollTop()).toBe(340);
        }
      }
      expect(metrics.tailSpace()).toBe(0);
    } finally { controller.dispose(); vi.unstubAllGlobals(); }
  });

  it('corrects native clamping before painting a settled reply during a send', () => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ ...raf, reducedMotionPreferred: () => false });
    const metrics = createViewport();
    controller.bind(metrics.viewport);
    raf.flushAll();
    controller.scrollToBottom({ send: true });
    metrics.setScrollHeight(590);
    while (metrics.scrollTop() < 480 && raf.pending()) raf.flushFrame();
    const position = metrics.scrollTop();
    expect(position).toBeLessThan(490);
    controller.preserveReplyPosition();
    metrics.setScrollHeight(578);
    metrics.setScrollTop(478);
    controller.flushLayout();
    expect(metrics.scrollTop()).toBe(position);
    controller.onWheel({ target: metrics.viewport, deltaY: -80 } as unknown as WheelEvent);
    metrics.setScrollTop(metrics.scrollTop() - 80);
    controller.onScroll();
    const interrupted = metrics.scrollTop();
    raf.flushAll();
    expect(metrics.scrollTop()).toBe(interrupted);
    expect(controller.followingLatest()).toBe(false);
    controller.dispose();
  });

  it.each([8, 16])('does not catch up a missed growth frame in a single jump at %s ms cadence', interval => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ smoothContentGrowth: true, reducedMotionPreferred: () => false,
      requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
    const metrics = createViewport();
    controller.bind(metrics.viewport); controller.flushLayout();
    metrics.setScrollHeight(830); controller.measureAfterLayout();
    raf.flushFrame(interval); raf.flushFrame(interval); raf.flushFrame(interval);
    for (const elapsed of [96, interval, interval]) {
      const previous = metrics.scrollTop();
      raf.flushFrame(elapsed);
      expect(metrics.scrollTop()).toBeGreaterThan(previous);
      expect(metrics.scrollTop() - previous).toBeLessThanOrEqual(interval);
    }
    raf.flushAll();
    expect(metrics.scrollTop()).toBe(730);
    controller.dispose();
  });

  it.each([8, 16, 32])('retargets continuous growth without restarting at %s ms frames', milliseconds => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ smoothContentGrowth: true, reducedMotionPreferred: () => false,
      requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
    const metrics = createViewport();
    controller.bind(metrics.viewport); controller.flushLayout();
    let previous = metrics.scrollTop(); let height = 500;
    for (let time = 0; time < 400; time += milliseconds) {
      height = 525 + time; metrics.setScrollHeight(height);
      controller.measureAfterLayout(); raf.flushFrame(milliseconds);
      expect(metrics.scrollTop()).toBeGreaterThanOrEqual(previous);
      expect(raf.pending()).toBe(1);
      previous = metrics.scrollTop();
    }
    expect(metrics.scrollTop()).toBeGreaterThan(650);
    for (let time = 0; time < 240; time += milliseconds) raf.flushFrame(milliseconds);
    expect(metrics.scrollTop()).toBe(height - 100);
    expect(raf.pending()).toBe(0);
    controller.dispose();
  });

  it.each([0, 55])('paces a return from a shortened transcript with %i px of independent overflow', overflow => {
    const raf = createRafHarness();
    const metrics = createViewport();
    const controller = createFlowerScrollTailController({ ...raf, reducedMotionPreferred: () => false });
    const title = { getBoundingClientRect: () => ({ top: 440 - metrics.scrollTop(), height: 20 }), isConnected: true } as HTMLElement;
    Object.assign(metrics.viewport, { contains: (candidate: unknown) => candidate === title, clientTop: 0,
      firstElementChild: { getBoundingClientRect: () => ({ bottom: 300 - metrics.scrollTop() }) } });
    vi.stubGlobal('getComputedStyle', () => ({ paddingBottom: '0px' }));
    try {
      controller.bind(metrics.viewport);
      raf.flushAll();
      controller.stopFollowing();
      // An expanded descendant can outlive the height of the flow box. Its
      // scroll extent overlaps the retained space rather than summing with it.
      Object.defineProperty(metrics.viewport, 'scrollHeight', {
        get: () => 300 + Math.max(overflow, metrics.tailSpace()),
      });
      metrics.setScrollTop(200 + overflow);
      controller.restoreReadingAnchor(title, 40);
      controller.scrollToBottom({ smooth: true });
      raf.flushFrame(); raf.flushFrame();
      const before = metrics.scrollTop();
      raf.flushFrame(250);
      expect(before - metrics.scrollTop()).toBeGreaterThan(0);
      expect(before - metrics.scrollTop()).toBeLessThan(40);
      expect(metrics.tailSpace()).toBeGreaterThan(0);
      for (let frame = 0; frame < 20 && raf.pending(); frame++) {
        const previous = metrics.scrollTop();
        raf.flushFrame();
        expect(metrics.scrollTop()).toBeLessThanOrEqual(previous);
        expect(metrics.scrollTop()).toBeGreaterThanOrEqual(200 + overflow);
      }
      expect(raf.pending()).toBe(0);
      expect(metrics.scrollTop()).toBe(200 + overflow);
      expect(metrics.tailSpace()).toBe(0);
    } finally { controller.dispose(); vi.unstubAllGlobals(); }
  });

  it.each(['growth', 'return'])('continues %s from a faster downward wheel without reversing', mode => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ ...raf, smoothContentGrowth: true, reducedMotionPreferred: () => false });
    const metrics = createViewport();
    controller.bind(metrics.viewport);
    controller.flushLayout();
    metrics.setScrollHeight(900);
    if (mode === 'return') controller.scrollToBottom({ smooth: true });
    else controller.measureAfterLayout();
    raf.flushFrame();
    controller.onWheel({ target: metrics.viewport, deltaY: 140 } as unknown as WheelEvent);
    metrics.setScrollTop(540);
    controller.onScroll();
    raf.flushFrame();
    expect(metrics.scrollTop()).toBeGreaterThanOrEqual(540);
    expect(controller.followingLatest()).toBe(true);
    metrics.setScrollHeight(960);
    controller.measureAfterLayout();
    raf.flushAll();
    expect(metrics.scrollTop()).toBe(860);
    controller.dispose();
  });

  it('skips intermediate scroll-event geometry but publishes the settled viewport', () => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ smoothContentGrowth: true, reducedMotionPreferred: () => false,
      requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
    const metrics = createViewport(); controller.bind(metrics.viewport); controller.flushLayout();
    let reads = 0;
    Object.defineProperty(metrics.viewport, 'scrollHeight', { get: () => { reads++; return 525; } });
    controller.measureAfterLayout(); raf.flushFrame(); raf.flushFrame(); reads = 0;
    expect(controller.onScroll()).toBe('following');
    expect(reads).toBe(0);
    raf.flushAll();
    expect(controller.onScroll()).toBeUndefined();
    expect(reads).toBeGreaterThan(0);
    expect(metrics.scrollTop()).toBe(425);
    controller.dispose();
  });

  it('corrects a shrinking range immediately and cancels the old destination', () => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ smoothContentGrowth: true, reducedMotionPreferred: () => false,
      requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
    const metrics = createViewport(); controller.bind(metrics.viewport); controller.flushLayout();
    metrics.setScrollHeight(600); controller.measureAfterLayout(); raf.flushFrame(); raf.flushFrame();
    metrics.setScrollHeight(450); controller.measureAfterLayout(); raf.flushFrame();
    expect(metrics.scrollTop()).toBe(350);
    expect(raf.pending()).toBe(0);
    controller.dispose();
  });

  it('holds the live tail through short contractions and spends the retained space as text grows', () => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ smoothContentGrowth: true, liveContentGrowing: () => true,
      reducedMotionPreferred: () => false, requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
    const metrics = createViewport();
    controller.bind(metrics.viewport); controller.flushLayout();

    metrics.setScrollHeight(480); controller.measureAfterLayout(); raf.flushFrame();
    expect(metrics.scrollTop()).toBe(400);
    expect(metrics.tailSpace()).toBe(20);

    metrics.setScrollHeight(490); controller.measureAfterLayout(); raf.flushFrame();
    expect(metrics.scrollTop()).toBe(400);
    expect(metrics.tailSpace()).toBe(10);

    metrics.setScrollHeight(500); controller.measureAfterLayout(); raf.flushFrame();
    expect(metrics.scrollTop()).toBe(400);
    expect(metrics.tailSpace()).toBe(0);
    controller.dispose();
  });

  it('does not retain large contractions and releases small ones to reading or a new width', () => {
    const raf = createRafHarness(); let reduced = false;
    const controller = createFlowerScrollTailController({ smoothContentGrowth: true, liveContentGrowing: () => true,
      reducedMotionPreferred: () => reduced, requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
    const metrics = createViewport();
    controller.bind(metrics.viewport); controller.flushLayout();

    metrics.setScrollHeight(380); controller.measureAfterLayout(); raf.flushFrame();
    expect(metrics.tailSpace()).toBe(0);
    expect(metrics.scrollTop()).toBe(280);

    metrics.setScrollHeight(360); controller.measureAfterLayout(); raf.flushFrame();
    expect(metrics.tailSpace()).toBe(20);
    controller.stopFollowing();
    expect(metrics.tailSpace()).toBe(0);
    controller.startFollowing(); controller.flushLayout();

    metrics.setViewportWidth(480); metrics.setScrollHeight(340); controller.measureAfterLayout(); raf.flushFrame();
    expect(metrics.tailSpace()).toBe(0);
    expect(metrics.scrollTop()).toBe(240);

    metrics.setScrollHeight(320); controller.measureAfterLayout(); raf.flushFrame();
    expect(metrics.tailSpace()).toBe(20);
    reduced = true; metrics.setScrollHeight(300); controller.measureAfterLayout(); raf.flushFrame();
    expect(metrics.tailSpace()).toBe(0);
    controller.dispose();
  });

  it.each([[false, 20], [true, 20], [true, 44], [true, 64]] as const)('does not count a native clamp as travel (scroll first: %s, growth: %i)', (scrollFirst, growth) => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ ...raf, smoothContentGrowth: true, reducedMotionPreferred: () => false });
    const metrics = createViewport();
    let offset = 420;
    const answer = { getBoundingClientRect: () => ({ top: offset - metrics.scrollTop(), height: offset === 420 ? 60 : 60 + growth }) } as HTMLElement;
    Object.assign(metrics.viewport, { contains: (element: HTMLElement) => element === answer });
    controller.bind(metrics.viewport);
    controller.followAnswer(answer);
    controller.flushLayout();
    controller.beginAutomaticFold();
    offset -= 44;
    metrics.setScrollHeight(456 + growth);
    metrics.setScrollTop(scrollFirst ? 356 : 356 + growth);
    if (scrollFirst) controller.onScroll();
    controller.flushLayout();
    expect(answer.getBoundingClientRect().top).toBeLessThanOrEqual(20);
    raf.flushAll();
    expect(metrics.scrollTop()).toBe(356 + growth);
    controller.dispose();
  });

  it.each([false, true])('retains only lost trailing range through a fold and spends it on new text (reduced: %s)', reduced => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ ...raf, smoothContentGrowth: true, reducedMotionPreferred: () => reduced });
    const metrics = createViewport();
    let offset = 420;
    const answer = { getBoundingClientRect: () => ({ top: offset - metrics.scrollTop(), height: 60 }) } as HTMLElement;
    Object.assign(metrics.viewport, { contains: (element: HTMLElement) => element === answer });
    controller.bind(metrics.viewport);
    controller.followAnswer(answer);
    controller.flushLayout();
    controller.beginAutomaticFold(() => true);
    for (let loss = 1; loss <= 12; loss++) {
      offset -= 2;
      metrics.setScrollHeight(500 - loss * 3);
      metrics.setScrollTop(400 - loss * 3);
      controller.flushLayout();
      expect(answer.getBoundingClientRect().top).toBe(20);
      expect(metrics.tailSpace()).toBe(loss);
    }
    controller.beginAutomaticFold();
    offset -= 20;
    metrics.setScrollHeight(444);
    metrics.setScrollTop(344);
    controller.flushLayout();
    raf.flushAll();
    expect(answer.getBoundingClientRect().top).toBe(20);
    expect(metrics.tailSpace()).toBe(12);
    metrics.setScrollHeight(450);
    controller.flushLayout();
    expect(metrics.tailSpace()).toBe(6);
    metrics.setScrollHeight(480);
    controller.flushLayout();
    raf.flushAll();
    expect(metrics.tailSpace()).toBe(0);
    expect(metrics.scrollTop()).toBe(380);
    controller.dispose();
  });

  it.each([false, true])('does not consume the same start space twice after a short answer overflows (reduced: %s)', reduced => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ ...raf, smoothContentGrowth: true, reducedMotionPreferred: () => reduced });
    const metrics = createViewport(90);
    let offset = 60;
    const answer = { getBoundingClientRect: () => ({ top: offset + metrics.startSpace() - metrics.scrollTop(), height: 20 }) } as HTMLElement;
    Object.assign(metrics.viewport, { contains: (element: HTMLElement) => element === answer });
    controller.bind(metrics.viewport);
    controller.followAnswer(answer);
    controller.flushLayout();
    controller.beginAutomaticFold();
    offset -= 44;
    metrics.setScrollHeight(76);
    controller.flushLayout();
    raf.flushAll();
    for (let pass = 0; pass < 3; pass++) {
      expect(answer.getBoundingClientRect().top).toBe(40);
      controller.flushLayout();
    }
    expect(metrics.startSpace()).toBe(24);
    controller.dispose();
  });

  it('keeps the real trailing extent when a fold crosses below one screen', () => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ ...raf, smoothContentGrowth: true, reducedMotionPreferred: () => false });
    const metrics = createViewport(118);
    let offset = 64, extent = 118;
    const answer = { getBoundingClientRect: () => ({ top: offset - metrics.scrollTop(), height: 20 }) } as HTMLElement;
    Object.assign(metrics.viewport, { contains: (element: HTMLElement) => element === answer, clientTop: 0,
      firstElementChild: { getBoundingClientRect: () => ({ bottom: extent - metrics.scrollTop() }) } });
    Object.defineProperty(metrics.viewport, 'scrollHeight', { get: () => Math.max(100, extent + metrics.tailSpace()) });
    vi.stubGlobal('getComputedStyle', () => ({ paddingBottom: '0px' }));
    try {
      controller.bind(metrics.viewport);
      controller.followAnswer(answer);
      controller.flushLayout();
      controller.beginAutomaticFold();
      offset -= 6;
      extent -= 34;
      metrics.setScrollTop(0);
      controller.flushLayout();
      raf.flushAll();
      expect(metrics.tailSpace()).toBe(28);
      expect(answer.getBoundingClientRect().top).toBe(46);
    } finally {
      controller.dispose();
      vi.unstubAllGlobals();
    }
  });

  it('keeps only the missing fold range above the answer and consumes it on fresh overflow', () => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ ...raf, smoothContentGrowth: true, reducedMotionPreferred: () => true });
    const metrics = createViewport(118);
    let offset = 80;
    const answer = { getBoundingClientRect: () => ({ top: offset + metrics.startSpace() - metrics.scrollTop(), height: 20 }) } as HTMLElement;
    Object.assign(metrics.viewport, { contains: (element: HTMLElement) => element === answer });
    controller.bind(metrics.viewport);
    controller.followAnswer(answer);
    controller.flushLayout();
    controller.beginAutomaticFold(() => true);
    for (const shift of [10, 18, 22, 44]) {
      offset = 80 - shift;
      metrics.setScrollHeight(118 - shift);
      metrics.setScrollTop(Math.max(0, 18 - shift));
      controller.flushLayout();
      expect(answer.getBoundingClientRect().top).toBe(62);
      expect(metrics.startSpace()).toBe(Math.max(0, shift - 18));
      expect(metrics.tailSpace()).toBe(0);
    }
    controller.beginAutomaticFold(); controller.flushLayout();
    metrics.setScrollHeight(90); controller.flushLayout();
    expect(metrics.startSpace()).toBe(10);
    metrics.setScrollHeight(130); controller.flushLayout();
    expect(metrics.startSpace()).toBe(0);
    expect(metrics.scrollTop()).toBe(30);
    controller.dispose();
  });

  it('drops the old lead when a warm selection reuses the viewport before the next layout', () => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ ...raf, smoothContentGrowth: true, reducedMotionPreferred: () => false });
    const metrics = createViewport(90);
    let offset = 52;
    const answer = () => ({ getBoundingClientRect: () => ({ top: offset + metrics.startSpace(), height: 12 }) }) as HTMLElement;
    Object.assign(metrics.viewport, { contains: () => true });
    controller.bind(metrics.viewport);
    controller.followAnswer(answer());
    controller.flushLayout();
    offset = 8;
    controller.beginAutomaticFold();
    controller.flushLayout();
    expect(metrics.startSpace()).toBe(44);
    controller.startFollowing();
    controller.followAnswer(answer());
    controller.flushLayout();
    expect(metrics.startSpace()).toBe(0);
    controller.dispose();
  });

  it('discards an unscrollable intermediate publication height and releases the lead on navigation', () => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ ...raf, smoothContentGrowth: true, reducedMotionPreferred: () => false });
    const metrics = createViewport(90);
    let offset = 52;
    const answer = { getBoundingClientRect: () => ({ top: offset + metrics.startSpace(), height: 12 }) } as HTMLElement;
    Object.assign(metrics.viewport, { contains: (element: HTMLElement) => element === answer });
    controller.bind(metrics.viewport);
    controller.followAnswer(answer);
    controller.flushLayout();
    offset += 73; controller.flushLayout();
    controller.beginAutomaticFold();
    offset = 8; controller.flushLayout();
    expect(metrics.startSpace()).toBe(44);
    controller.bind(createViewport().viewport);
    expect(metrics.startSpace()).toBe(0);
    controller.dispose();
  });

  it('cancels growth motion for reading, navigation, reduced motion, and unanchored folding', () => {
    const raf = createRafHarness(); let reduced = false;
    const controller = createFlowerScrollTailController({ smoothContentGrowth: true, reducedMotionPreferred: () => reduced,
      requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
    const metrics = createViewport(); controller.bind(metrics.viewport); controller.flushLayout();
    metrics.setScrollHeight(550); controller.measureAfterLayout(); raf.flushFrame(); raf.flushFrame();
    controller.stopFollowing(); const top = metrics.scrollTop(); raf.flushAll();
    expect(metrics.scrollTop()).toBe(top);
    controller.startFollowing(); controller.flushLayout(); expect(metrics.scrollTop()).toBe(450);
    metrics.setScrollHeight(575); controller.measureAfterLayout(); raf.flushFrame(); raf.flushFrame();
    reduced = true; raf.flushFrame(); expect(metrics.scrollTop()).toBe(475); expect(raf.pending()).toBe(0);
    reduced = false; metrics.setScrollHeight(600); controller.measureAfterLayout(); raf.flushFrame(); raf.flushFrame();
    controller.beginAutomaticFold(() => true);
    raf.flushAll(); expect(metrics.scrollTop()).toBe(500);
    controller.scrollToBottom(); expect(metrics.scrollTop()).toBe(500);
    metrics.setScrollHeight(650); controller.measureAfterLayout(); raf.flushFrame();
    const replacement = createViewport(900); replacement.setScrollTop(0); controller.bind(replacement.viewport);
    controller.startFollowing(); controller.flushLayout(); expect(replacement.scrollTop()).toBe(800);
    expect(raf.pending()).toBe(0); controller.dispose();
  });

  it('follows fold geometry without lag and resumes bounded growth after settlement', () => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ smoothContentGrowth: true, reducedMotionPreferred: () => false,
      requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
    const metrics = createViewport();
    let moving = true;
    controller.bind(metrics.viewport); controller.flushLayout();
    controller.beginAutomaticFold(() => moving);
    for (const height of [700, 600, 450, 300, 100]) {
      metrics.setScrollHeight(height); controller.measureAfterLayout(); raf.flushAll();
      expect(metrics.scrollTop()).toBe(height - 100);
      expect(raf.pending()).toBe(0);
    }
    moving = false; controller.flushLayout(false);
    metrics.setScrollHeight(125); controller.measureAfterLayout(); raf.flushFrame(); raf.flushFrame();
    expect(metrics.scrollTop()).toBeGreaterThan(0);
    expect(metrics.scrollTop()).toBeLessThan(25);
    raf.flushAll(); expect(metrics.scrollTop()).toBe(25);
    controller.dispose();
  });

  it('does not reclaim user reading when an automatic fold settles', () => {
    const { controller, raf } = createController();
    const metrics = createViewport(900);
    let moving = true;
    controller.bind(metrics.viewport); controller.beginAutomaticFold(() => moving);
    controller.stopFollowing(); metrics.setScrollTop(300);
    metrics.setScrollHeight(700); controller.measureAfterLayout(); raf.flushAll();
    moving = false; controller.flushLayout(false);
    expect(metrics.scrollTop()).toBe(300); expect(controller.followingLatest()).toBe(false);
    expect(controller.showLatest()).toBe(true);
    controller.dispose();
  });
  it('suppresses late arrival animations until the destination is ready', () => {
    const raf = createRafHarness();
    let preparing = false;
    const controller = createFlowerScrollTailController({ preparing: () => preparing, reducedMotionPreferred: () => false,
      requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
    const metrics = createViewport();
    controller.bind(metrics.viewport);
    controller.prepareArrival();
    preparing = true;
    metrics.setScrollHeight(1000);
    expect(controller.prepareArrival()).toBe(0);
    controller.scheduleTailScroll({ smooth: true });
    raf.flushFrame();
    expect(metrics.scrollTop()).toBe(900);
    preparing = false;
    metrics.setScrollHeight(1200);
    expect(controller.prepareArrival()).toBe(220);
    raf.flushFrame(); raf.flushFrame();
    expect(metrics.scrollTop()).toBeGreaterThanOrEqual(900);
    expect(metrics.scrollTop()).toBeLessThan(1100);
    raf.flushAll();
    expect(metrics.scrollTop()).toBe(1100);
    controller.dispose();
  });
  it('preserves native wheel movement before its scroll event while correcting late content growth', () => {
    const { controller, raf } = createController();
    const metrics = createViewport(2000);
    let documentTop = 1920;
    const title = { isConnected: true, closest: () => null, getBoundingClientRect: () => ({ top: documentTop - metrics.scrollTop(), height: 20 }) } as unknown as HTMLElement;
    Object.assign(metrics.viewport, { contains: (value: unknown) => value === title });
    controller.bind(metrics.viewport);
    controller.onWheel({ target: metrics.viewport, deltaY: -900 } as unknown as WheelEvent);
    controller.preserveLayoutAnchor(title);
    metrics.setScrollTop(1000);
    documentTop += 120;
    metrics.setScrollHeight(2120);
    controller.flushLayout(false);
    expect(metrics.scrollTop()).toBe(1120);
    controller.onScroll();
    raf.flushAll();
    expect(metrics.scrollTop()).toBe(1120);
    controller.dispose();
  });
  it('spends only the clipped portion of a wheel when history grows at a partially scrollable edge', () => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ reducedMotionPreferred: () => true, canReadBefore: () => true,
      requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
    const metrics = createViewport(120);
    let documentTop = 20;
    const title = { isConnected: true, closest: () => null, getBoundingClientRect: () => ({ top: documentTop - metrics.scrollTop(), height: 24 }) } as unknown as HTMLElement;
    Object.assign(metrics.viewport, { contains: (value: unknown) => value === title });
    controller.bind(metrics.viewport);
    const preventDefault = vi.fn();
    controller.onWheel({ target: metrics.viewport, deltaY: -80, cancelable: true, preventDefault } as unknown as WheelEvent);
    expect(preventDefault).not.toHaveBeenCalled();
    controller.preserveLayoutAnchor(title);
    metrics.setScrollTop(0);
    controller.onScroll();
    documentTop += 120;
    metrics.setScrollHeight(240);
    controller.flushLayout(false);
    raf.flushAll();
    expect(metrics.scrollTop()).toBe(60);
    controller.dispose();
  });

  it('keeps native input when reserved space has no new reading target', () => {
    const { controller, raf } = createController();
    const metrics = createViewport(2000);
    const title = { isConnected: true, closest: () => null, getBoundingClientRect: () => ({ top: 1920 - metrics.scrollTop(), height: 20 }) } as unknown as HTMLElement;
    Object.assign(metrics.viewport, { contains: (value: unknown) => value === title });
    controller.bind(metrics.viewport);
    controller.onWheel({ target: metrics.viewport, deltaY: -200 } as unknown as WheelEvent);
    controller.preserveLayoutAnchor(title);
    metrics.setScrollTop(1700);
    controller.onScroll();
    raf.flushAll();
    expect(metrics.scrollTop()).toBe(1700);
    expect(controller.followingLatest()).toBe(false);
    controller.dispose();
  });

  it('preserves scheduled readiness notifications during before-paint anchor correction', () => {
    const raf = createRafHarness();
    let notifications = 0;
    const controller = createFlowerScrollTailController({ reducedMotionPreferred: () => true,
      onLayout: () => { notifications++; }, requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
    controller.bind(createViewport().viewport);
    controller.measureAfterLayout();
    controller.flushLayout(false);
    expect(notifications).toBe(0);
    expect(raf.pending()).toBe(1);
    raf.flushAll();
    expect(notifications).toBe(1);
    controller.dispose();
  });
  it('reports directional input at an immovable edge without treating layout as input', () => {
    const raf = createRafHarness();
    const intents: string[] = [];
    const controller = createFlowerScrollTailController({ reducedMotionPreferred: () => true,
      onScrollIntent: direction => intents.push(direction),
      requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
    const metrics = createViewport(80);
    controller.bind(metrics.viewport);
    controller.onWheel({ target: metrics.viewport, deltaY: -100 } as unknown as WheelEvent);
    expect(intents).toEqual(['before']);
    metrics.setScrollHeight(700);
    controller.measureAfterLayout();
    raf.flushAll();
    controller.onScroll();
    expect(intents).toEqual(['before']);
    controller.onWheel({ target: metrics.viewport, deltaY: 100 } as unknown as WheelEvent);
    expect(intents).toEqual(['before', 'after']);
    controller.dispose();
  });
  it('does not follow the end of a history window that has later content', () => {
    const raf = createRafHarness();
    let hasAfter = true;
    const controller = createFlowerScrollTailController({ reducedMotionPreferred: () => true,
      canFollowLatest: () => !hasAfter, requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
    const metrics = createViewport();
    controller.bind(metrics.viewport);
    controller.stopFollowing();
    const wheel = { target: metrics.viewport, deltaY: 100, defaultPrevented: false, ctrlKey: false } as unknown as WheelEvent;
    controller.onWheel(wheel);
    controller.onScroll();
    expect(controller.followingLatest()).toBe(false);
    expect(controller.nearBottom()).toBe(true);
    expect(controller.showLatest()).toBe(true);
    metrics.setScrollHeight(800);
    controller.measureAfterLayout();
    raf.flushAll();
    expect(metrics.scrollTop()).toBe(400);
    hasAfter = false;
    metrics.setScrollTop(700);
    controller.onWheel(wheel);
    expect(controller.followingLatest()).toBe(true);
    controller.dispose();
  });

  it.each([false, true])('clears prior arrival motion before starting a new destination: started=%s', (started) => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ reducedMotionPreferred: () => false,
      requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
    const metrics = createViewport();
    controller.bind(metrics.viewport);
    metrics.setScrollHeight(700);
    controller.prepareArrival();
    if (started) raf.flushFrame();
    metrics.setScrollHeight(1200);
    metrics.setScrollTop(0);
    controller.startFollowing();
    controller.flushLayout();
    expect(metrics.scrollTop()).toBe(1100);
    expect(raf.pending()).toBe(0);
    controller.dispose();
  });

  it('keeps arrival motion through layout notifications and retargets a burst without restarting', () => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ reducedMotionPreferred: () => false,
      requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
    const metrics = createViewport();
    controller.bind(metrics.viewport); controller.flushLayout();
    metrics.setScrollHeight(600);
    expect(controller.prepareArrival()).toBe(220);
    controller.scheduleTailScroll({ smooth: false });
    raf.flushFrame();
    raf.flushFrame();
    expect(metrics.scrollTop()).toBeGreaterThan(400);
    expect(metrics.scrollTop()).toBeLessThan(500);
    metrics.setScrollHeight(700);
    controller.prepareArrival();
    let previous = metrics.scrollTop();
    for (let index = 0; index < 32; index++) {
      controller.scheduleTailScroll({ smooth: false });
      controller.measureAfterLayout();
      raf.flushFrame();
      expect(metrics.scrollTop() - previous).toBeLessThanOrEqual(16);
      previous = metrics.scrollTop();
    }
    expect(metrics.scrollTop()).toBe(600);
    expect(raf.pending()).toBe(0);
    controller.dispose();
  });

  it('interrupts arrival scrolling on user input and reduced motion changes', () => {
    const raf = createRafHarness();
    let reduced = false;
    const controller = createFlowerScrollTailController({ reducedMotionPreferred: () => reduced,
      requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
    const metrics = createViewport();
    controller.bind(metrics.viewport); controller.flushLayout();
    metrics.setScrollHeight(600);
    controller.prepareArrival();
    raf.flushFrame();
    raf.flushFrame();
    controller.onWheel({ deltaY: -1, target: metrics.viewport } as unknown as WheelEvent);
    metrics.setScrollTop(metrics.scrollTop() - 1);
    controller.onScroll();
    const reading = metrics.scrollTop();
    expect(controller.prepareArrival()).toBe(0);
    raf.flushAll();
    expect(metrics.scrollTop()).toBe(reading);
    controller.startFollowing();
    controller.prepareArrival();
    raf.flushFrame();
    reduced = true;
    raf.flushFrame();
    expect(metrics.scrollTop()).toBe(500);
    expect(raf.pending()).toBe(0);
    controller.dispose();
  });

  it('flushes a cached destination before reveal and cancels its redundant scheduled pass', () => {
    const raf = createRafHarness();
    const metrics = createViewport(900);
    metrics.setScrollTop(0);
    const positions: number[] = [];
    const controller = createFlowerScrollTailController({
      reducedMotionPreferred: () => true,
      requestAnimationFrame: raf.requestAnimationFrame,
      cancelAnimationFrame: raf.cancelAnimationFrame,
      onLayout: () => positions.push(metrics.scrollTop()),
    });
    controller.bind(metrics.viewport);
    controller.measureAfterLayout();
    controller.flushLayout();
    expect(positions).toEqual([800]);
    expect(raf.pending()).toBe(0);
    raf.flushAll();
    expect(positions).toEqual([800]);
    controller.dispose();
  });

  it('keeps empty presentation at its reading position and follows actual content', () => {
    const raf = createRafHarness();
    let hasContent = false;
    const controller = createFlowerScrollTailController({
      canFollowLatest: () => hasContent,
      reducedMotionPreferred: () => true,
      requestAnimationFrame: raf.requestAnimationFrame,
      cancelAnimationFrame: raf.cancelAnimationFrame,
    });
    const metrics = createViewport(900);
    metrics.setScrollTop(0);
    controller.bind(metrics.viewport);
    controller.measureAfterLayout();
    controller.scheduleTailScroll({ force: true });
    raf.flushAll();
    expect(metrics.scrollTop()).toBe(0);
    metrics.setScrollTop(120);
    controller.scrollToBottom();
    expect(metrics.scrollTop()).toBe(120);
    hasContent = true;
    controller.scheduleTailScroll();
    raf.flushAll();
    expect(metrics.scrollTop()).toBe(800);
    controller.dispose();
  });

  it('shares one geometry pass across 300 layout and tail notifications and stops when idle', () => {
    const { controller, raf } = createController();
    const metrics = createViewport();
    controller.bind(metrics.viewport);
    raf.flushAll();
    let reads = 0;
    let writes = 0;
    Object.defineProperty(metrics.viewport, 'scrollHeight', { get: () => { reads += 1; return 900; } });
    Object.defineProperty(metrics.viewport, 'scrollTop', {
      get: metrics.scrollTop,
      set: (value: number) => { writes += 1; metrics.setScrollTop(value); },
    });
    for (let index = 0; index < 300; index += 1) {
      controller.measureAfterLayout();
      controller.scheduleTailScroll();
    }
    expect(raf.pending()).toBe(1);
    expect(reads).toBe(0);
    expect(writes).toBe(0);
    raf.flushAll();
    expect(reads).toBe(1);
    expect(writes).toBe(1);
    expect(metrics.scrollTop()).toBe(800);
    expect(raf.pending()).toBe(0);
    controller.dispose();
  });

  it('follows assistant and tool content growth while following latest', () => {
    const { controller, raf } = createController();
    const metrics = createViewport();
    controller.bind(metrics.viewport);

    metrics.setScrollHeight(620);
    controller.measureAfterLayout();
    raf.flushAll();

    expect(metrics.scrollTop()).toBe(520);
    controller.dispose();
  });

  it.each([1, 8, 24])('ignores a clipped upward wheel on first overflow of %i px without history', overflow => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ ...raf, smoothContentGrowth: true, reducedMotionPreferred: () => false });
    const metrics = createViewport(100);
    controller.bind(metrics.viewport); controller.flushLayout();
    metrics.setScrollHeight(100 + overflow); controller.flushLayout();
    expect(metrics.scrollTop()).toBe(0);
    controller.onWheel({ target: metrics.viewport, deltaY: -1 } as unknown as WheelEvent);
    expect(controller.userInterruptionRevision()).toBe(0);
    metrics.setScrollHeight(555); controller.measureAfterLayout(); raf.flushAll();
    expect(metrics.scrollTop()).toBe(455);
    expect(controller.followingLatest()).toBe(true);
    controller.dispose();
  });

  it.each([100, 124])('keeps an upward gesture for unloaded history at the top at height %i', height => {
    const raf = createRafHarness();
    const onScrollIntent = vi.fn();
    const controller = createFlowerScrollTailController({ ...raf, smoothContentGrowth: true, canReadBefore: () => true,
      onScrollIntent, reducedMotionPreferred: () => false });
    const metrics = createViewport(100);
    controller.bind(metrics.viewport); controller.flushLayout();
    metrics.setScrollHeight(height); controller.flushLayout();
    controller.onWheel({ target: metrics.viewport, deltaY: -10 } as unknown as WheelEvent);
    expect(onScrollIntent).toHaveBeenCalledWith('before');
    expect(controller.followingLatest()).toBe(false);
    controller.dispose();
  });

  it.each([8, 16, 32])('bounds live lag and yields to a reader during sustained output at %i ms', interval => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ ...raf, smoothContentGrowth: true, reducedMotionPreferred: () => false });
    const metrics = createViewport(100);
    controller.bind(metrics.viewport); controller.flushLayout();
    let previous = 0;
    for (let frame = 1; frame <= 120; frame++) {
      const bottom = frame * 24;
      metrics.setScrollHeight(100 + bottom); controller.measureAfterLayout(); raf.flushFrame(interval);
      expect(metrics.scrollTop()).toBeGreaterThanOrEqual(previous);
      expect(metrics.scrollTop() - previous).toBeLessThanOrEqual(32);
      expect(bottom - metrics.scrollTop()).toBeLessThanOrEqual(48);
      previous = metrics.scrollTop();
    }
    controller.onWheel({ target: metrics.viewport, deltaY: -12 } as unknown as WheelEvent);
    metrics.setScrollTop(previous - 12); controller.onScroll();
    expect(controller.showLatest()).toBe(true);
    metrics.setScrollHeight(4000); controller.measureAfterLayout(); raf.flushAll();
    expect(metrics.scrollTop()).toBe(previous - 12);
    expect(controller.followingLatest()).toBe(false);
    controller.dispose();
  });

  it('tracks alternating single and multiline updates without accumulating lag', () => {
    const raf = createRafHarness();
    const controller = createFlowerScrollTailController({ ...raf, smoothContentGrowth: true, reducedMotionPreferred: () => false });
    const metrics = createViewport(100);
    controller.bind(metrics.viewport); controller.flushLayout();
    let bottom = 0;
    for (let frame = 0; frame < 120; frame++) {
      bottom += frame % 2 === 0 ? 72 : 24;
      metrics.setScrollHeight(100 + bottom);
      controller.measureAfterLayout(); raf.flushFrame(16);
      expect(bottom - metrics.scrollTop()).toBeLessThanOrEqual(120);
    }
    raf.flushAll();
    expect(metrics.scrollTop()).toBe(bottom);
    controller.dispose();
  });

  it('keeps following as short content grows into an overflowing transcript', () => {
    const { controller, raf } = createController();
    const metrics = createViewport(100);
    controller.bind(metrics.viewport);

    for (const height of [100, 100, 340, 620]) {
      metrics.setScrollHeight(height);
      controller.measureAfterLayout();
      raf.flushAll();
      expect(controller.followingLatest()).toBe(true);
      expect(metrics.scrollTop()).toBe(Math.max(0, height - 100));
      expect(controller.showLatest()).toBe(false);
    }
    controller.dispose();
  });

  it('keeps following even when one update exceeds the near-bottom threshold', () => {
    const { controller, raf } = createController();
    const metrics = createViewport();
    controller.bind(metrics.viewport);

    metrics.setScrollHeight(900);
    controller.measureAfterLayout();
    raf.flushAll();

    expect(metrics.scrollTop()).toBe(800);
    expect(controller.nearBottom()).toBe(true);
    controller.dispose();
  });

  it('does not move a paused viewport when new content arrives', () => {
    const { controller, raf } = createController();
    const metrics = createViewport();
    controller.bind(metrics.viewport);
    metrics.setScrollTop(220);
    controller.onWheel({ deltaY: -1, target: metrics.viewport } as unknown as WheelEvent);

    metrics.setScrollHeight(900);
    controller.measureAfterLayout();
    raf.flushAll();

    expect(metrics.scrollTop()).toBe(220);
    expect(controller.nearBottom()).toBe(false);
    controller.dispose();
  });

  it('resumes following after the user returns to the bottom', () => {
    const { controller, raf } = createController();
    const metrics = createViewport();
    controller.bind(metrics.viewport);
    metrics.setScrollTop(220);
    controller.onWheel({ deltaY: -1, target: metrics.viewport } as unknown as WheelEvent);

    metrics.setScrollHeight(900);
    controller.onWheel({ deltaY: 580, target: metrics.viewport } as unknown as WheelEvent);
    metrics.setScrollTop(800);
    controller.onScroll();
    metrics.setScrollHeight(980);
    controller.measureAfterLayout();
    raf.flushAll();

    expect(metrics.scrollTop()).toBe(880);
    controller.dispose();
  });

  it('keeps a user pause across layout-generated scroll events near the bottom', () => {
    const { controller, raf } = createController();
    const metrics = createViewport();
    controller.bind(metrics.viewport);
    controller.stopFollowing();
    metrics.setScrollTop(399);
    controller.onScroll();
    metrics.setScrollHeight(620);
    controller.measureAfterLayout();
    raf.flushAll();
    expect(metrics.scrollTop()).toBe(399);
    controller.dispose();
  });

  it('coalesces rapid layout notifications and lands on the newest bottom', () => {
    const { controller, raf } = createController();
    const metrics = createViewport();
    controller.bind(metrics.viewport);

    metrics.setScrollHeight(620);
    controller.measureAfterLayout();
    metrics.setScrollHeight(760);
    controller.measureAfterLayout();
    metrics.setScrollHeight(840);
    raf.flushAll();

    expect(metrics.scrollTop()).toBe(740);
    controller.dispose();
  });
});


it('preserves a reader through late layout after the initiating mutation finishes', () => {
  const { controller, raf } = createController();
  const metrics = createViewport(2000);
  metrics.setScrollTop(400);
  let documentTop = 420;
  const title = { isConnected: true, closest: () => null, getBoundingClientRect: () => ({ top: documentTop - metrics.scrollTop() }) } as unknown as HTMLElement;
  Object.assign(metrics.viewport, { contains: (candidate: unknown) => candidate === title });
  controller.bind(metrics.viewport); controller.stopFollowing();
  controller.preserveLayoutAnchor(title);
  documentTop += 120;
  controller.finishDisclosure(title);
  raf.flushAll();
  expect(title.getBoundingClientRect().top).toBe(20);
  documentTop += 700;
  controller.measureAfterLayout(); raf.flushAll();
  expect(title.getBoundingClientRect().top).toBe(20);
  expect(raf.pending()).toBe(0);
  controller.dispose();
});

it('keeps the original anchor when another completion arrives before its offscreen position is corrected', () => {
  const { controller, raf } = createController();
  const metrics = createViewport(2000); metrics.setScrollTop(400);
  let documentTop = 420;
  const title = { isConnected: true, closest: () => null, getBoundingClientRect: () => ({ top: documentTop - metrics.scrollTop(), height: 20 }) } as unknown as HTMLElement;
  const inserted = { isConnected: true, closest: () => null, getBoundingClientRect: () => ({ top: 25, height: 20 }) } as unknown as HTMLElement;
  Object.assign(metrics.viewport, { contains: () => true });
  controller.bind(metrics.viewport); controller.stopFollowing();
  controller.preserveLayoutAnchor(title);
  documentTop += 900;
  controller.preserveLayoutAnchor(inserted);
  documentTop += 180;
  controller.flushLayout();
  expect(title.getBoundingClientRect().top).toBe(20);
  raf.flushAll(); expect(raf.pending()).toBe(0); controller.dispose();
});

it('advances retained wheel distance only once per animation frame', () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(10000);
  const raf = createRafHarness();
  const controller = createFlowerScrollTailController({ reducedMotionPreferred: () => false, canReadBefore: () => true,
    requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
  const metrics = createViewport(100);
  let documentTop = 20;
  const title = { isConnected: true, closest: () => null, getBoundingClientRect: () => ({ top: documentTop - metrics.scrollTop(), height: 20 }) } as unknown as HTMLElement;
  Object.assign(metrics.viewport, { contains: () => true });
  try {
    controller.bind(metrics.viewport); controller.stopFollowing(); controller.preserveLayoutAnchor(title);
    const preventDefault = vi.fn();
    controller.onWheel({ target: metrics.viewport, deltaY: -120, cancelable: true, preventDefault } as unknown as WheelEvent);
    expect(preventDefault).toHaveBeenCalledOnce();
    documentTop += 1000; metrics.setScrollHeight(1100);
    controller.flushLayout(false); raf.flushFrame();
    const first = title.getBoundingClientRect().top;
    // Body completion and ResizeObserver may flush with performance.now()
    // after rAF supplied an older timestamp in the same displayed frame.
    controller.flushLayout(false); controller.flushLayout(false); controller.flushLayout();
    expect(title.getBoundingClientRect().top).toBe(first);
    raf.flushFrame();
    expect(title.getBoundingClientRect().top).toBeGreaterThan(first);
    expect(title.getBoundingClientRect().top - first).toBeLessThan(40);
    raf.flushAll();
    expect(title.getBoundingClientRect().top).toBeCloseTo(140, 0);
  } finally { controller.dispose(); clock.mockRestore(); }
});

it('does not carry a stationary edge wheel into a new upward gesture', () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
  const raf = createRafHarness();
  const controller = createFlowerScrollTailController({ reducedMotionPreferred: () => true, canReadBefore: () => true,
    requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
  const metrics = createViewport(100);
  let documentTop = 20;
  const title = { isConnected: true, closest: () => null, getBoundingClientRect: () => ({ top: documentTop - metrics.scrollTop(), height: 20 }) } as unknown as HTMLElement;
  Object.assign(metrics.viewport, { contains: () => true });
  try {
    controller.bind(metrics.viewport); controller.stopFollowing(); controller.preserveLayoutAnchor(title);
    controller.onWheel({ target: metrics.viewport, deltaY: -120 } as unknown as WheelEvent);
    clock.mockReturnValue(1000);
    controller.onWheel({ target: metrics.viewport, deltaY: -30 } as unknown as WheelEvent);
    documentTop += 1000; metrics.setScrollHeight(1100);
    controller.flushLayout(false); raf.flushAll();
    expect(title.getBoundingClientRect().top).toBe(50);
  } finally { controller.dispose(); clock.mockRestore(); }
});

it('does not replay a backlog of wheel input when a slow history page appears', () => {
  const raf = createRafHarness();
  const controller = createFlowerScrollTailController({ reducedMotionPreferred: () => true, canReadBefore: () => true,
    requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
  const metrics = createViewport(100);
  let documentTop = 20;
  const title = { isConnected: true, closest: () => null, getBoundingClientRect: () => ({ top: documentTop - metrics.scrollTop(), height: 20 }) } as unknown as HTMLElement;
  Object.assign(metrics.viewport, { contains: () => true });
  try {
    controller.bind(metrics.viewport); controller.stopFollowing(); controller.preserveLayoutAnchor(title);
    for (const distance of [300, 300, 120]) controller.onWheel({ target: metrics.viewport, deltaY: -distance } as unknown as WheelEvent);
    documentTop += 1200; metrics.setScrollHeight(1300);
    controller.flushLayout(false); raf.flushAll();
    expect(title.getBoundingClientRect().top).toBe(140);
  } finally { controller.dispose(); }
});

it('does not add a bottom snap to a native downward wheel near the tail', () => {
  const { controller, raf } = createController();
  const metrics = createViewport(1000);
  controller.bind(metrics.viewport); controller.stopFollowing();
  metrics.setScrollTop(779); controller.onScroll();
  controller.onWheel({ target: metrics.viewport, deltaY: 80 } as unknown as WheelEvent);
  metrics.setScrollTop(859); controller.onScroll(); raf.flushAll();
  expect(controller.followingLatest()).toBe(false);
  expect(metrics.scrollTop()).toBe(859);
  controller.onWheel({ target: metrics.viewport, deltaY: 41 } as unknown as WheelEvent);
  metrics.setScrollTop(900); controller.onScroll(); raf.flushAll();
  expect(controller.followingLatest()).toBe(true);
  controller.dispose();
});

it('reacquires the same table row after Markdown completion replaces its DOM', () => {
  const { controller, raf } = createController();
  const metrics = createViewport(2000); metrics.setScrollTop(400);
  let documentTop = 420;
  let connected = true;
  let rows: HTMLElement[] = [];
  const message = { dataset: { flowerMessageId: 'table-message' }, querySelectorAll: () => rows } as unknown as HTMLElement;
  const createRow = () => ({ tagName: 'TR', dataset: {}, get isConnected() { return connected; },
    closest: (selector: string) => selector === '[data-flower-message-id]' ? message : null,
    getBoundingClientRect: () => ({ top: documentTop - metrics.scrollTop(), height: 30 }) }) as unknown as HTMLElement;
  const original = createRow(); rows = [original];
  Object.assign(metrics.viewport, { contains: () => true, querySelectorAll: () => [message] });
  controller.bind(metrics.viewport); controller.stopFollowing(); controller.preserveLayoutAnchor(original);
  connected = false; rows = [createRow()]; documentTop += 75;
  controller.flushLayout();
  expect(metrics.scrollTop()).toBe(475);
  expect(rows[0].getBoundingClientRect().top).toBe(20);
  raf.flushAll(); controller.dispose();
});

it.each(['scroll-first', 'layout-first'])('consumes native reading movement once through range contraction (%s)', order => {
  const { controller, raf } = createController();
  const metrics = createViewport(2000); metrics.setScrollTop(400);
  let documentTop = 420;
  const title = { isConnected: true, closest: () => null,
    getBoundingClientRect: () => ({ top: documentTop - metrics.scrollTop(), height: 20 }) } as unknown as HTMLElement;
  Object.assign(metrics.viewport, { contains: () => true });
  try {
    controller.bind(metrics.viewport); controller.stopFollowing(); controller.flushLayout();
    controller.onWheel({ target: metrics.viewport, deltaY: 80 } as unknown as WheelEvent);
    controller.preserveLayoutAnchor(title);
    metrics.setScrollTop(480); metrics.setScrollHeight(1960);
    if (order === 'scroll-first') controller.onScroll();
    controller.flushLayout(false);
    expect(metrics.scrollTop()).toBe(480);
    if (order === 'layout-first') controller.onScroll();
    raf.flushFrame(); raf.flushFrame();
    // Momentum remains native input even after the no-movement expiry.
    metrics.setScrollTop(540); metrics.setScrollHeight(1920);
    controller.onScroll(); controller.flushLayout();
    expect(metrics.scrollTop()).toBe(540);
    expect(controller.followingLatest()).toBe(false);
    // A later layout correction must neither lose nor reapply that input.
    documentTop += 120; metrics.setScrollHeight(2040);
    controller.measureAfterLayout(); raf.flushAll();
    expect(metrics.scrollTop()).toBe(660);
    expect(title.getBoundingClientRect().top).toBe(-120);
    expect(raf.pending()).toBe(0);
  } finally { controller.dispose(); }
});


it.each(['scroll-first', 'layout-first', 'growth-first'])('keeps a native jump to the start when a reader selects text (%s)', order => {
  const { controller, raf } = createController();
  const metrics = createViewport(2000);
  metrics.setScrollTop(23);
  let contentTop = 23;
  const title = { isConnected: true, closest: () => null,
    getBoundingClientRect: () => ({ top: contentTop - metrics.scrollTop(), height: 20 }) } as unknown as HTMLElement;
  const selected = { isCollapsed: false, rangeCount: 1, anchorNode: title, focusNode: title };
  Object.assign(metrics.viewport, { contains: () => true });
  try {
    controller.bind(metrics.viewport); controller.stopFollowing(); controller.flushLayout();
    controller.preserveLayoutAnchor(title);
    // Native jumps and selection autoscroll need no wheel or keydown.
    metrics.setScrollTop(0);
    Object.assign(metrics.viewport, { querySelectorAll: () => [], ownerDocument: { getSelection: () => selected, elementFromPoint: () => null } });
    if (order === 'growth-first') metrics.setScrollHeight(2075);
    if (order === 'scroll-first') controller.onScroll();
    controller.flushLayout(false);
    expect(metrics.scrollTop()).toBe(0);
    if (order !== 'scroll-first') controller.onScroll();
    contentTop += 30; metrics.setScrollHeight(2105); controller.measureAfterLayout(); raf.flushAll();
    expect(metrics.scrollTop()).toBe(30);
    expect(title.getBoundingClientRect().top).toBe(23);
    expect(controller.followingLatest()).toBe(false);
  } finally { controller.dispose(); }
});

it('accepts a return before a contracting row above can reapply the reading anchor', () => {
  const { controller, raf } = createController();
  const metrics = createViewport(2000);
  metrics.setScrollTop(1700);
  let documentTop = 1720;
  const title = { isConnected: true, closest: () => null,
    getBoundingClientRect: () => ({ top: documentTop - metrics.scrollTop(), height: 20 }) } as unknown as HTMLElement;
  Object.assign(metrics.viewport, { contains: () => true });
  controller.bind(metrics.viewport); controller.stopFollowing(); controller.flushLayout();
  controller.onWheel({ target: metrics.viewport, deltaY: 240 } as unknown as WheelEvent);
  controller.preserveLayoutAnchor(title);
  documentTop -= 50;
  metrics.setScrollHeight(1950); metrics.setScrollTop(1850);
  controller.flushLayout(false);
  controller.onScroll();
  metrics.setScrollHeight(2190); controller.measureAfterLayout(); raf.flushAll();
  expect(metrics.scrollTop()).toBe(2090);
  expect(controller.followingLatest()).toBe(true);
  controller.dispose();
});

it('samples the native offset once before an unchanged tail layout', () => {
  const { controller } = createController();
  const metrics = createViewport();
  controller.bind(metrics.viewport);
  controller.flushLayout();
  let reads = 0;
  Object.defineProperty(metrics.viewport, 'scrollTop', { get: () => { reads++; return metrics.scrollTop(); }, set: metrics.setScrollTop });
  controller.flushLayout();
  expect(reads).toBe(1);
  controller.dispose();
});

it.each([-180, 180])('does not reapply %i pixels already visible when the wheel handler takes its anchor', delta => {
  const { controller, raf } = createController();
  const metrics = createViewport(2000);
  metrics.setScrollTop(600);
  let documentTop = 650;
  const title = { isConnected: true, closest: () => null,
    getBoundingClientRect: () => ({ top: documentTop - metrics.scrollTop(), height: 20 }) } as unknown as HTMLElement;
  Object.assign(metrics.viewport, { contains: () => true });
  try {
    controller.bind(metrics.viewport); controller.stopFollowing(); controller.flushLayout();
    metrics.setScrollTop(600 + delta);
    controller.onWheel({ target: metrics.viewport, deltaY: delta } as unknown as WheelEvent);
    controller.preserveLayoutAnchor(title);
    documentTop += 240; metrics.setScrollHeight(2240);
    controller.flushLayout(false); controller.onScroll(); raf.flushAll();
    expect(title.getBoundingClientRect().top).toBe(50 - delta);
    expect(metrics.scrollTop()).toBe(840 + delta);
  } finally { controller.dispose(); }
});

it('uses a single native offset sample when first laying out a viewport', () => {
  const { controller } = createController();
  const metrics = createViewport();
  const offset = vi.fn(metrics.scrollTop);
  Object.defineProperty(metrics.viewport, 'scrollTop', { get: offset, set: metrics.setScrollTop });
  controller.bind(metrics.viewport);
  controller.flushLayout();
  expect(offset).toHaveBeenCalledTimes(1);
  controller.dispose();
});

it('shares the native reading sample and the clamped anchor write receipt', () => {
  const { controller } = createController();
  const metrics = createViewport(1000);
  const offset = vi.fn(metrics.scrollTop);
  let contentTop = 412;
  const title = { isConnected: true, closest: () => null,
    getBoundingClientRect: () => ({ top: contentTop - metrics.scrollTop(), height: 20 }) } as unknown as HTMLElement;
  Object.assign(metrics.viewport, { contains: () => true });
  Object.defineProperty(metrics.viewport, 'scrollTop', { get: offset, set: (value: number) => { metrics.setScrollTop(Math.round(value)); } });
  controller.bind(metrics.viewport); controller.flushLayout();
  metrics.setScrollTop(400);
  controller.onWheel({ target: metrics.viewport, deltaY: -80 } as unknown as WheelEvent);
  controller.onScroll(); controller.preserveLayoutAnchor(title);
  metrics.setScrollTop(390); contentTop += 12.75;
  offset.mockClear();
  controller.flushLayout(false);
  expect(metrics.scrollTop()).toBe(403);
  expect(offset).toHaveBeenCalledTimes(2);
  expect(controller.onScroll()).toBeUndefined();
  expect(controller.followingLatest()).toBe(false);
  controller.dispose();
});

it('reads each viewport metric once on a settled scroll event', () => {
  const { controller } = createController();
  const metrics = createViewport();
  controller.bind(metrics.viewport);
  controller.flushLayout();
  const offset = vi.fn(metrics.scrollTop);
  const extent = vi.fn(() => 500);
  const height = vi.fn(() => 100);
  Object.defineProperties(metrics.viewport, {
    scrollTop: { get: offset, set: metrics.setScrollTop },
    scrollHeight: { get: extent },
    clientHeight: { get: height },
  });
  controller.onScroll();
  for (const read of [offset, extent, height]) expect(read).toHaveBeenCalledTimes(1);
  controller.dispose();
});

it.each([
  ['unmeasured growth', true], ['measured growth', true], ['native before wheel', true], ['partially clipped', true],
  ['expired geometry', false], ['stopped stream', false], ['short wheel', false], ['missed edge', false], ['resize', false],
] as const)('checks clipped downward movement at a streaming edge: %s', (race, resumes) => {
  const raf = createRafHarness();
  const controller = createFlowerScrollTailController({ smoothContentGrowth: true, liveContentGrowing: () => race !== 'stopped stream',
    reducedMotionPreferred: () => false, requestAnimationFrame: raf.requestAnimationFrame, cancelAnimationFrame: raf.cancelAnimationFrame });
  const metrics = createViewport(1000);
  controller.bind(metrics.viewport); controller.flushLayout(); controller.stopFollowing();
  metrics.setScrollTop(253); controller.onScroll(); raf.flushAll();
  metrics.setScrollHeight(1035);
  if (race === 'resize') metrics.setViewportWidth(420);
  if (race === 'measured growth' || race === 'expired geometry') controller.flushLayout();
  if (race === 'expired geometry') raf.flushAll();
  const top = race === 'missed edge' ? 892 : 899.5;
  if (race === 'native before wheel') metrics.setScrollTop(top);
  controller.onWheel({ target: metrics.viewport, deltaY: race === 'short wheel' ? 646.5 : race === 'partially clipped' ? 660 : 1350 } as unknown as WheelEvent);
  metrics.setScrollTop(top); controller.onScroll(); raf.flushAll();
  metrics.setScrollHeight(1100); controller.measureAfterLayout(); raf.flushAll();
  expect(controller.followingLatest()).toBe(resumes);
  expect(metrics.scrollTop()).toBe(resumes ? 1000 : top);
  controller.dispose();
});

it('keeps an ordinary short reply steady when no streaming spacer was present', () => {
  const raf = createRafHarness();
  let running = true;
  const controller = createFlowerScrollTailController({ ...raf, smoothContentGrowth: true, liveContentGrowing: () => running, reducedMotionPreferred: () => false });
  const metrics = createViewport(1000);
  controller.bind(metrics.viewport); controller.flushLayout();
  controller.preserveReplyPosition();
  running = false;
  metrics.setScrollHeight(964); controller.flushLayout();
  raf.flushAll();
  expect(metrics.scrollTop()).toBe(900);
  expect(metrics.tailSpace()).toBe(36);
  metrics.setScrollHeight(1050); controller.measureAfterLayout(); raf.flushAll();
  expect(metrics.tailSpace()).toBe(0);
  expect(metrics.scrollTop()).toBe(950);
  controller.dispose();
});

it.each([0, 20, 44])('compensates only the part of a settled reply removed below the visible paragraph (%i px above)', above => {
  const raf = createRafHarness();
  let running = true;
  const c = createFlowerScrollTailController({ ...raf, smoothContentGrowth: true, liveContentGrowing: () => running, reducedMotionPreferred: () => false });
  const metrics = createViewport(1000);
  let y = 950;
  const paragraph = {
    matches: () => false, closest: () => paragraph, querySelector: () => null,
    getBoundingClientRect: () => ({ top: y - metrics.scrollTop(), bottom: y + 20 - metrics.scrollTop(), height: 20 }),
  };
  c.bind(metrics.viewport); c.flushLayout();
  Object.assign(metrics.viewport, { contains: (element: unknown) => element === paragraph,
    ownerDocument: { elementFromPoint: () => paragraph, getSelection: () => null } });
  c.preserveReplyPosition();
  running = false;
  c.flushLayout(); raf.flushAll();
  // The canonical page replaces the mixed process after the run is already idle.
  y -= above;
  metrics.setScrollHeight(956); metrics.setScrollTop(856);
  c.measureAfterLayout(); raf.flushAll();
  expect(metrics.tailSpace()).toBe(44 - above);
  expect(paragraph.getBoundingClientRect().top).toBe(50);
  expect(c.followingLatest()).toBe(true);
  metrics.setScrollHeight(1090); c.measureAfterLayout(); raf.flushAll();
  expect(metrics.tailSpace()).toBe(0);
  expect(metrics.scrollTop()).toBe(990);
  c.dispose();
});

it('releases the final retained gap without another resize or user input', () => {
  const raf = createRafHarness();
  let running = true;
  const controller = createFlowerScrollTailController({ ...raf, smoothContentGrowth: true, liveContentGrowing: () => running, reducedMotionPreferred: () => false });
  const metrics = createViewport(1000);
  controller.bind(metrics.viewport); controller.flushLayout();
  metrics.setScrollHeight(964); controller.flushLayout();
  expect(metrics.tailSpace()).toBe(36);
  controller.preserveReplyPosition();
  running = false;
  metrics.setScrollHeight(956); controller.flushLayout();
  raf.flushAll();
  expect(metrics.tailSpace()).toBe(0);
  expect(metrics.scrollTop()).toBe(856);
  expect(controller.followingLatest()).toBe(true);
  controller.dispose();
});

describe('wheel input during live replacement', () => {
  it('keeps a pending edit return across repeated wheel noise after a measured clamp', () => {
    const { controller, raf } = createController();
    const m = createViewport(1000);
    controller.bind(m.viewport); raf.flushAll();
    const ticket = controller.deferReturn();
    const wheel = () => controller.onWheel({ target: m.viewport, deltaY: -0.05 } as unknown as WheelEvent);
    wheel(); controller.preserveLayoutAnchor();
    m.setScrollHeight(900); m.setScrollTop(800); m.setScrollHeight(1000);
    controller.flushLayout(false); wheel(); raf.flushAll();
    expect(ticket.current()).toBe(true);
    controller.scrollToBottom({}, ticket.current);
    expect(m.scrollTop()).toBe(900);
    expect(controller.userInterruptionRevision()).toBe(0);
    controller.dispose();
  });

  it.each([false, true])('does not pause on a downward wheel during an append (live: %s)', live => {
    const raf = createRafHarness();
    const c = createFlowerScrollTailController({ ...raf, liveContentGrowing: () => live, reducedMotionPreferred: () => true });
    const m = createViewport(1000);
    c.bind(m.viewport); raf.flushAll();
    c.preserveLayoutAnchor(); m.setScrollHeight(1100);
    c.onWheel({ target: m.viewport, deltaY: 0.05 } as unknown as WheelEvent);
    c.flushLayout(false); raf.flushAll();
    expect(c.userInterruptionRevision()).toBe(0);
    expect(m.scrollTop()).toBe(1000);
    c.dispose();
  });

  it('settles an equal-size replacement without a resize or input and then accepts native momentum', () => {
    const { controller, raf } = createController();
    const m = createViewport(1000);
    controller.bind(m.viewport); raf.flushAll();
    controller.preserveLayoutAnchor();
    m.setScrollHeight(900); m.setScrollTop(800); m.setScrollHeight(1000);
    controller.onScroll(); raf.flushAll();
    expect(m.scrollTop()).toBe(900);
    expect(controller.userInterruptionRevision()).toBe(0);
    m.setScrollTop(870);
    controller.onWheel({ target: m.viewport, deltaY: -10 } as unknown as WheelEvent);
    controller.onScroll(); raf.flushAll();
    expect(controller.followingLatest()).toBe(false);
    expect(m.scrollTop()).toBe(870);
    controller.dispose();
  });

  it.each(['scroll', 'layout', 'layout and refill', 'single sample'])('moves a pre-replacement anchor by the actual wheel step after a clamp (%s)', order => {
    const { controller, raf } = createController();
    const m = createViewport(1000);
    let documentTop = 920;
    const row = { isConnected: true, closest: () => null,
      getBoundingClientRect: () => ({ top: documentTop - m.scrollTop(), height: 20 }) } as unknown as HTMLElement;
    Object.assign(m.viewport, { contains: () => true });
    controller.bind(m.viewport); raf.flushAll();
    controller.onWheel({ target: m.viewport, deltaY: -1 } as unknown as WheelEvent);
    controller.preserveLayoutAnchor(row);
    documentTop -= 100;
    m.setScrollHeight(900); m.setScrollTop(800);
    if (order === 'scroll') controller.onScroll();
    if (order.startsWith('layout')) controller.flushLayout(false);
    if (order === 'layout and refill') m.setScrollHeight(1000);
    m.setScrollTop(799); controller.onScroll(); controller.flushLayout(false); raf.flushAll();
    expect(controller.followingLatest()).toBe(false);
    expect(row.getBoundingClientRect().top).toBe(21);
    expect(m.scrollTop()).toBe(799);
    controller.dispose();
  });

  it('does not turn a downward return into upward reading before scrollend', () => {
    const raf = createRafHarness();
    const c = createFlowerScrollTailController({ ...raf, smoothContentGrowth: true, reducedMotionPreferred: () => false });
    const m = createViewport(1000);
    c.bind(m.viewport); raf.flushAll();
    c.stopFollowing(); m.setScrollTop(650); c.onScroll();
    c.onWheel({ target: m.viewport, deltaY: 300 } as unknown as WheelEvent);
    m.setScrollTop(900); c.onScroll(); raf.flushAll();
    expect(c.followingLatest()).toBe(true);
    c.preserveLayoutAnchor();
    m.setScrollHeight(930); m.setScrollTop(830); m.setScrollHeight(1000);
    expect(c.onScroll()).toBeUndefined();
    m.setScrollHeight(1500); c.measureAfterLayout(); raf.flushAll();
    expect(c.followingLatest()).toBe(true);
    expect(m.scrollTop()).toBe(1400);
    c.dispose();
  });

  for (const order of ['wheel first', 'clamp first'] as const) {
    it.each([0, 40, 100, 160])('keeps following through a clamp and %i px of regrowth (' + order + ')', growth => {
      const raf = createRafHarness();
      const interrupted = vi.fn();
      const c = createFlowerScrollTailController({ ...raf, smoothContentGrowth: true, reducedMotionPreferred: () => false, onUserInteraction: interrupted });
      const m = createViewport(1000);
      const wheel = () => c.onWheel({ target: m.viewport, deltaY: -0.05 } as unknown as WheelEvent);
      c.bind(m.viewport); raf.flushAll();
      if (order === 'wheel first') wheel();
      c.preserveLayoutAnchor();
      m.setScrollHeight(900); m.setScrollTop(800); m.setScrollHeight(900 + growth);
      if (order === 'clamp first') wheel();
      c.flushLayout(false); c.onScroll(); raf.flushAll();
      m.setScrollHeight(1500); c.measureAfterLayout(); raf.flushAll();
      expect(interrupted).not.toHaveBeenCalled();
      expect(c.userInterruptionRevision()).toBe(0);
      expect(c.followingLatest()).toBe(true);
      expect(c.showLatest()).toBe(false);
      expect(m.scrollTop()).toBe(1400);
      c.dispose();
    });
    it('honors one pixel of real upward travel (' + order + ')', () => {
      const raf = createRafHarness();
      const c = createFlowerScrollTailController({ ...raf, smoothContentGrowth: true, reducedMotionPreferred: () => false });
      const m = createViewport(1000);
      c.bind(m.viewport); raf.flushAll();
      const wheel = () => c.onWheel({ target: m.viewport, deltaY: -0.5 } as unknown as WheelEvent);
      if (order === 'wheel first') wheel();
      c.preserveLayoutAnchor();
      m.setScrollHeight(900); m.setScrollTop(799);
      if (order === 'clamp first') wheel();
      c.onScroll(); raf.flushAll();
      m.setScrollHeight(1500); c.measureAfterLayout(); raf.flushAll();
      expect(c.followingLatest()).toBe(false);
      expect(c.showLatest()).toBe(true);
      expect(m.scrollTop()).toBe(799);
      c.dispose();
    });
  }
});

it.each(['scroll', 'layout'])('keeps an edit return across a clamp followed by a first tool (%s first)', async first => {
  const raf = createRafHarness();
  const c = createFlowerScrollTailController({ ...raf, reducedMotionPreferred: () => false });
  const metrics = createViewport(1500);
  c.bind(metrics.viewport); raf.flushAll();
  c.stopFollowing(); metrics.setScrollTop(910); c.onScroll();
  const ticket = c.deferReturn();
  c.onWheel({ target: metrics.viewport, deltaY: -0.05 } as unknown as WheelEvent);
  c.scrollToBottom({ smooth: true }, ticket.current);
  // Removing the old reply clamps the viewport. The first tool then adds
  // 44px before the browser delivers either scroll or resize.
  metrics.setScrollHeight(756); metrics.setScrollTop(656); metrics.setScrollHeight(800);
  if (first === 'layout') c.flushLayout();
  c.onScroll();
  expect(ticket.current()).toBe(true);
  raf.flushAll(); await Promise.resolve(); raf.flushAll();
  expect(c.followingLatest()).toBe(true);
  expect(metrics.scrollTop()).toBe(700);
  c.dispose();
});

it.each(['one wheel', 'coalesced wheels', 'after clamp'])('honors actual upward travel while replacing an edit (%s)', mode => {
  const raf = createRafHarness();
  const c = createFlowerScrollTailController({ ...raf, reducedMotionPreferred: () => false });
  const metrics = createViewport(1500);
  c.bind(metrics.viewport); raf.flushAll();
  c.stopFollowing(); metrics.setScrollTop(910); c.onScroll();
  const ticket = c.deferReturn();
  const wheel = (deltaY: number) => c.onWheel({ target: metrics.viewport, deltaY } as unknown as WheelEvent);
  wheel(mode === 'one wheel' ? -44 : -22);
  if (mode === 'coalesced wheels') wheel(-22);
  metrics.setScrollHeight(800);
  if (mode === 'after clamp') { metrics.setScrollTop(700); c.onScroll(); }
  metrics.setScrollTop(mode === 'after clamp' ? 678 : 656);
  c.flushLayout(); c.onScroll();
  c.scrollToBottom({ smooth: true }, ticket.current); raf.flushAll();
  expect(ticket.current()).toBe(false);
  expect(c.followingLatest()).toBe(false);
  expect(metrics.scrollTop()).toBe(mode === 'after clamp' ? 678 : 656);
  c.dispose();
});

it('separates nested and retired controls from the reader and a pending edit', () => {
  const raf = createRafHarness();
  const c = createFlowerScrollTailController({ ...raf, reducedMotionPreferred: () => false, liveContentGrowing: () => true });
  const metrics = createViewport(650);
  const button = () => ({ isConnected: true, getAttribute: () => 'false',
    getBoundingClientRect: () => ({ top: 580 - metrics.scrollTop(), height: 24 }) }) as unknown as HTMLElement;
  const outer = button(), inner = button();
  Object.assign(metrics.viewport, { contains: (n: HTMLElement) => n.isConnected });
  c.bind(metrics.viewport); raf.flushAll();
  c.activateDisclosure(outer);
  c.activateDisclosure(inner);
  c.releaseDisclosure(outer);
  expect(c.followingLatest()).toBe(true);
  expect(c.userInterruptionRevision()).toBe(0);
  c.contentPublished();
  metrics.setScrollHeight(900);
  raf.flushAll();
  expect(metrics.scrollTop()).toBe(800);
  c.stopFollowing();
  const ticket = c.deferReturn();
  c.activateDisclosure(outer); c.finishDisclosure(outer);
  c.contentPublished(); raf.flushAll();
  expect(ticket.current()).toBe(true);
  expect(c.userInterruptionRevision()).toBe(1);
  c.stopFollowing();
  c.releaseDisclosure(outer);
  c.contentPublished(); metrics.setScrollHeight(1100); c.flushLayout(); raf.flushAll();
  expect(ticket.current()).toBe(false);
  expect(c.followingLatest()).toBe(false);
  expect(metrics.scrollTop()).toBe(800);
  c.dispose();
});

it('paces a screen of new tool titles without restarting on subsequent arrivals', () => {
  const raf = createRafHarness();
  const c = createFlowerScrollTailController({ ...raf, smoothContentGrowth: true, reducedMotionPreferred: () => false });
  const metrics = createViewport(500);
  c.bind(metrics.viewport); raf.flushAll();
  metrics.setScrollHeight(650);
  expect(c.prepareArrival()).toBe(220);
  raf.flushFrame(); raf.flushFrame();
  expect(metrics.scrollTop()).toBeGreaterThan(400);
  expect(metrics.scrollTop()).toBeLessThan(550);
  for (let frame = 0; frame < 14; frame++) { c.prepareArrival(); raf.flushFrame(); }
  expect(metrics.scrollTop()).toBe(550);
  expect(c.userInterruptionRevision()).toBe(0);
  c.dispose();
});

it.each(['preview', 'animated', 'reading'])('reveals a short disclosure at the live edge without waiting for another receipt (%s)', mode => {
  const reading = mode === 'reading';
  const raf = createRafHarness();
  const c = createFlowerScrollTailController({ ...raf, reducedMotionPreferred: () => false, liveContentGrowing: () => true });
  const metrics = createViewport(650);
  const title = { isConnected: true, getAttribute: () => 'false', getBoundingClientRect: () => ({ top: 626 - metrics.scrollTop(), height: 24 }) } as unknown as HTMLElement;
  Object.assign(metrics.viewport, { contains: (n: HTMLElement) => n.isConnected });
  c.bind(metrics.viewport); raf.flushAll();
  if (reading) c.stopFollowing();
  c.activateDisclosure(title);
  metrics.setScrollHeight(692);
  if (mode !== 'preview') c.finishDisclosure(title);
  raf.flushFrame();
  expect(metrics.scrollTop()).toBe(550);
  raf.flushAll();
  expect(metrics.scrollTop()).toBe(reading ? 550 : 592);
  expect(c.showLatest()).toBe(reading);
  expect(c.followingLatest()).toBe(!reading);
  c.dispose();
});

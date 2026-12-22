// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFlowerScrollTailController } from '../../../../../flower_ui/src/flowerScrollTail';

const cleanups: (() => void)[] = [];
afterEach(() => { cleanups.splice(0).forEach((cleanup) => cleanup()); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function harness(options: { onLayout?: () => void; onUserInteraction?: () => void; smoothContentGrowth?: boolean } = {}) {
  const frames = new Map<number, FrameRequestCallback>();
  let nextID = 0;
  const viewport = document.createElement('div');
  const title = document.createElement('button');
  title.setAttribute('data-flower-disclosure-trigger', '');
  viewport.append(title);
  document.body.append(viewport);
  Object.defineProperties(viewport, {
    clientHeight: { configurable: true, value: 100 },
    scrollHeight: { configurable: true, writable: true, value: 500 },
  });
  viewport.scrollTop = 300;
  const controller = createFlowerScrollTailController({
    onLayout: options.onLayout,
    onUserInteraction: options.onUserInteraction,
    liveContentGrowing: () => Boolean(options.smoothContentGrowth),
    smoothContentGrowth: options.smoothContentGrowth,
    reducedMotionPreferred: () => !options.smoothContentGrowth,
    requestAnimationFrame: (callback) => { frames.set(++nextID, callback); return nextID; },
    cancelAnimationFrame: (id) => { frames.delete(id); },
  });
  controller.bind(viewport);
  controller.stopFollowing();
  viewport.addEventListener('wheel', controller.onWheel);
  viewport.addEventListener('scroll', controller.onScroll);
  viewport.addEventListener('pointerdown', controller.onPointerDown);
  viewport.addEventListener('touchmove', controller.onTouchMove);
  viewport.addEventListener('keydown', controller.onKeyDown);
  title.addEventListener('click', () => controller.activateDisclosure(title));
  const frame = () => {
    const batch = [...frames.entries()];
    for (const [id, callback] of batch) {
      if (!frames.delete(id)) continue;
      callback(id * 16);
    }
  };
  const grow = () => {
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 620 });
    controller.measureAfterLayout();
    frame(); frame();
  };
  cleanups.push(() => { controller.dispose(); viewport.remove(); expect(frames.size).toBe(0); });
  return { controller, viewport, title, frame, grow, pending: () => frames.size };
}

function pointer(target: Element, type: string, pointerType = 'mouse') {
  const event = new MouseEvent(type, { bubbles: true, button: 0, clientY: 200 });
  Object.defineProperties(event, { pointerId: { value: 1 }, isPrimary: { value: true }, pointerType: { value: pointerType } });
  target.dispatchEvent(event);
}
function touchMove(target: Element, clientY: number) {
  const event = new Event('touchmove', { bubbles: true });
  Object.defineProperty(event, 'touches', { value: [{ clientY }] });
  target.dispatchEvent(event);
}

describe('Redi viewport input ownership', () => {
  it('keeps a reading anchor local to a moving viewport while correcting content shifts', () => {
    const { controller, viewport, title } = harness();
    let origin = 44, content = 330;
    vi.spyOn(viewport, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, origin, 500, 100));
    vi.spyOn(title, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, origin + content - viewport.scrollTop, 200, 20));
    controller.restoreReadingAnchor(title, origin + 30);
    origin += 132;
    controller.flushLayout();
    expect(viewport.scrollTop).toBe(300);
    origin -= 3;
    content += 12;
    controller.flushLayout();
    expect(viewport.scrollTop).toBe(312);
  });

  it.each([-1, 0, 1])('settles an edit return after native wheel travel of %i px', async movement => {
    const { controller, viewport, frame } = harness({ smoothContentGrowth: true });
    const request = controller.deferReturn();
    viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: movement || -0.05 }));
    controller.scrollToBottom({ smooth: true }, request.current);
    // The destination is latest, but movement still owns the right to cancel it.
    expect(request.current()).toBe(true);
    expect(viewport.scrollTop).toBe(300);
    viewport.scrollTop += movement;
    if (movement) viewport.dispatchEvent(new Event('scroll'));
    frame(); frame();
    await Promise.resolve();
    for (let i = 0; i < 36; i++) frame();
    expect(controller.followingLatest()).toBe(!movement);
    expect(viewport.scrollTop).toBe(movement ? 300 + movement : 400);
  });

  it.each(['scroll first', 'layout first', 'then a real scroll'])('settles a pending edit wheel when a shorter reply clamps the viewport (%s)', async order => {
    const { controller, viewport, title, frame, pending } = harness({ smoothContentGrowth: true });
    let height = 500;
    const space = () => parseFloat(viewport.style.getPropertyValue('--flower-reading-tail-space')) || 0;
    Object.defineProperty(viewport, 'scrollHeight', { get: () => height + space() });
    vi.spyOn(title, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 320 - viewport.scrollTop, 200, height - 320));
    controller.restoreReadingAnchor(title, 20);
    const request = controller.deferReturn();
    viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -0.05 }));
    // The long answer disappears before the wheel default action. The browser
    // clamps to the new limit, without any travel into earlier content.
    height = 350;
    viewport.scrollTop = 250;
    if (order === 'scroll first') viewport.dispatchEvent(new Event('scroll'));
    controller.flushLayout();
    controller.restoreReadingAnchor(title, 20);
    if (order !== 'scroll first') viewport.dispatchEvent(new Event('scroll'));
    controller.scrollToBottom({ smooth: true }, request.current);
    expect(request.current()).toBe(true);
    expect(viewport.scrollTop).toBe(300);
    expect(space()).toBe(50);
    const reading = order === 'then a real scroll';
    if (reading) {
      viewport.scrollTop -= 1;
      viewport.dispatchEvent(new Event('scroll'));
    }
    frame(); frame();
    await Promise.resolve();
    for (let i = 0; i < 36; i++) frame();
    expect(controller.followingLatest()).toBe(!reading);
    expect(viewport.scrollTop).toBe(reading ? 299 : 250);
    expect(space()).toBe(reading ? 49 : 0);
    expect(pending()).toBe(0);
  });

  it('invalidates an edit return on selection, supersession, rebind or disposal', () => {
    const { controller, viewport, title } = harness({ smoothContentGrowth: true });
    const first = controller.deferReturn();
    const second = controller.deferReturn();
    first.cancel();
    expect(first.current()).toBe(false);
    expect(second.current()).toBe(true);
    title.textContent = 'Previous answer';
    const selection = document.getSelection()!;
    selection.selectAllChildren(title);
    document.dispatchEvent(new Event('selectionchange'));
    selection.removeAllRanges();
    expect(second.current()).toBe(false);
    const third = controller.deferReturn();
    controller.bind(viewport);
    expect(third.current()).toBe(false);
    const fourth = controller.deferReturn();
    controller.dispose();
    expect(fourth.current()).toBe(false);
  });

  it.each([{ deltaY: -0.05 }, { deltaX: 41, deltaY: -0.0625 }, { deltaY: -1 }])(
    'keeps live follow and pending navigation after a wheel without movement %o', init => {
      const onUserInteraction = vi.fn();
      const { controller, viewport, frame, grow, pending } = harness({ smoothContentGrowth: true, onUserInteraction });
      controller.scrollToBottom();
      const revision = controller.userInterruptionRevision();
      viewport.dispatchEvent(new WheelEvent('wheel', init));
      frame(); frame();
      expect(viewport.scrollTop).toBe(400);
      grow();
      for (let i = 0; i < 48; i++) frame();
      expect(viewport.scrollTop).toBe(520);
      expect(controller.followingLatest()).toBe(true);
      expect(controller.userInterruptionRevision()).toBe(revision);
      expect(onUserInteraction).not.toHaveBeenCalled();
      expect(pending()).toBe(0);
    },
  );

  it.each(['scroll first', 'layout first'])('resumes at the contracted tail after real downward travel (%s)', order => {
    const { controller, viewport, grow } = harness();
    controller.flushLayout();
    viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: 200 }));
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 450 });
    viewport.scrollTop = 350;
    if (order === 'layout first') controller.flushLayout(false);
    viewport.dispatchEvent(new Event('scroll'));
    grow();
    expect(viewport.scrollTop).toBe(520);
    expect(controller.followingLatest()).toBe(true);
  });

  it('keeps up during repeated horizontal noise and yields to a single pixel of real movement', () => {
    const { controller, viewport, frame, grow } = harness({ smoothContentGrowth: true });
    controller.scrollToBottom();
    for (let i = 1; i <= 24; i++) {
      viewport.dispatchEvent(new WheelEvent('wheel', { deltaX: 50, deltaY: -0.05 }));
      Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 500 + i * 3 });
      controller.measureAfterLayout(); frame();
    }
    expect(viewport.scrollTop).toBeGreaterThan(420);
    viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -0.5 }));
    const reading = viewport.scrollTop - 1;
    viewport.scrollTop = reading;
    controller.flushLayout(false);
    viewport.dispatchEvent(new Event('scroll'));
    grow();
    expect(viewport.scrollTop).toBe(reading);
    expect(controller.followingLatest()).toBe(false);
  });

  it.each(['blur', 'click', 'wheel without movement'])('recovers after temporary inspection and %s', action => {
    const { controller, viewport, title, frame, grow } = harness({ smoothContentGrowth: true });
    const paragraph = document.createElement('p');
    viewport.append(paragraph);
    vi.spyOn(title, 'getBoundingClientRect').mockReturnValue({ top: 10, height: 20 } as DOMRect);
    controller.scrollToBottom();
    title.click(); title.setAttribute('aria-expanded', 'true'); controller.finishDisclosure(title); frame();
    // Inspecting a control holds the viewport without changing the destination.
    grow();
    expect(viewport.scrollTop).toBe(400);
    expect(controller.followingLatest()).toBe(true);
    if (action === 'blur') window.dispatchEvent(new Event('blur'));
    if (action === 'click') { pointer(paragraph, 'pointerdown'); pointer(paragraph, 'pointerup'); }
    if (action === 'wheel without movement') viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -0.05 }));
    frame(); frame();
    title.click(); title.setAttribute('aria-expanded', 'false'); controller.finishDisclosure(title); frame();
    grow();
    for (let i = 0; i < 48; i++) frame();
    expect(viewport.scrollTop).toBe(520);
    expect(controller.followingLatest()).toBe(true);
  });

  it.each(['mouse', 'touch'])('retains an activated reading position after a %s control replaces itself', async input => {
    const { controller, viewport, title, frame, grow } = harness();
    title.removeAttribute('data-flower-disclosure-trigger');
    const paragraph = document.createElement('p');
    viewport.append(paragraph);
    let contentTop = 420;
    vi.spyOn(paragraph, 'getBoundingClientRect').mockImplementation(() => ({ top: contentTop - viewport.scrollTop, height: 20 } as DOMRect));
    controller.scrollToBottom();
    pointer(title, 'pointerdown', input);
    pointer(title, 'pointerup', input);
    controller.activateReading(paragraph);
    title.remove();
    contentTop += 30;
    await Promise.resolve();
    expect(paragraph.getBoundingClientRect().top).toBe(20);
    frame(); frame(); grow();
    expect(controller.followingLatest()).toBe(false);
    expect(controller.latestPointerBlocked()).toBe(false);
    expect(paragraph.getBoundingClientRect().top).toBe(20);
    // The retained anchor continues to absorb asynchronous content changes.
    contentTop += 50; controller.flushLayout();
    expect(paragraph.getBoundingClientRect().top).toBe(20);
    controller.scrollToBottom();
    expect(controller.followingLatest()).toBe(true);
    expect(viewport.scrollTop).toBe(520);
  });

  it.each(['before-layout', 'after-layout'])('retains downward input and momentum during an offscreen range contraction (%s)', order => {
    const { controller, viewport, frame } = harness();
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 2000 });
    viewport.scrollTop = 400;
    controller.flushLayout();
    const message = document.createElement('div');
    message.dataset.flowerMessageId = 'reading-message';
    const paragraph = document.createElement('p');
    paragraph.textContent = 'Keep reading through offscreen layout changes.';
    message.append(paragraph); viewport.append(message);
    vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue({ top: 0, bottom: 100, left: 0, width: 500, height: 100 } as DOMRect);
    vi.spyOn(paragraph, 'getBoundingClientRect').mockImplementation(() => ({ top: 420 - viewport.scrollTop, bottom: 440 - viewport.scrollTop, height: 20 } as DOMRect));
    vi.spyOn(document, 'elementFromPoint').mockReturnValue(paragraph);
    viewport.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 80 }));
    // Native scrolling and offscreen intrinsic-size correction share a frame.
    // The new bottom is still far below this reading position: no clamping.
    viewport.scrollTop = 480;
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 1960 });
    if (order === 'before-layout') viewport.dispatchEvent(new Event('scroll'));
    controller.flushLayout(false);
    expect(viewport.scrollTop).toBe(480);
    if (order === 'after-layout') viewport.dispatchEvent(new Event('scroll'));
    controller.measureAfterLayout(); frame(); frame();
    expect(viewport.scrollTop).toBe(480);
    expect(controller.followingLatest()).toBe(false);
    // Trackpad momentum can continue without another wheel callback. An
    // observed movement must keep its gesture alive until native scrollend.
    viewport.scrollTop = 540;
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 1920 });
    viewport.dispatchEvent(new Event('scroll'));
    controller.flushLayout(false);
    expect(viewport.scrollTop).toBe(540);
  });

  it('retargets resize growth without measuring or notifying on animation-only frames', () => {
    let resize!: () => void;
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { resize = callback; }
      observe() {}
      disconnect() {}
    });
    const onLayout = vi.fn();
    const { controller, viewport, frame, pending } = harness({ onLayout, smoothContentGrowth: true });
    controller.startFollowing(); controller.flushLayout(); onLayout.mockClear();
    let reads = 0;
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, get: () => { reads++; return 525; } });
    controller.measureAfterLayout(); resize();
    expect(viewport.scrollTop).toBe(400);
    expect(pending()).toBe(1);
    for (let i = 0; i < 16; i++) frame();
    expect(viewport.scrollTop).toBe(425);
    expect(reads).toBe(1);
    expect(onLayout).toHaveBeenCalledTimes(1);
    expect(pending()).toBe(0);
  });

  it('hands scrolling to text selection and never resumes on pointer release or selection clearing', () => {
    const { controller, viewport, title, frame, pending } = harness({ smoothContentGrowth: true });
    controller.startFollowing(); controller.flushLayout();
    title.removeAttribute('data-flower-disclosure-trigger');
    title.textContent = 'Select this answer';
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 550 });
    controller.measureAfterLayout(); frame(); frame();
    pointer(title, 'pointerdown');
    const selection = document.getSelection()!;
    selection.selectAllChildren(title);
    document.dispatchEvent(new Event('selectionchange'));
    const top = viewport.scrollTop;
    pointer(title, 'pointerup');
    selection.removeAllRanges();
    document.dispatchEvent(new Event('selectionchange'));
    for (let i = 0; i < 16; i++) frame();
    expect(controller.followingLatest()).toBe(false);
    expect(viewport.scrollTop).toBe(top);
    expect(pending()).toBe(0);
  });

  it('suspends growth work while hidden and positions the current destination on return', () => {
    const { controller, viewport, frame, pending } = harness({ smoothContentGrowth: true });
    controller.startFollowing(); controller.flushLayout();
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 550 });
    controller.measureAfterLayout(); frame(); frame();
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(pending()).toBe(0);
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 800 });
    controller.measureAfterLayout(); expect(pending()).toBe(0);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange')); frame();
    expect(viewport.scrollTop).toBe(700);
    expect(pending()).toBe(0);
    hidden.mockRestore();
  });

  it('positions resize geometry before paint while deferring presentation mutations and keeping reading ownership', async () => {
    let resize!: () => void;
    const observe = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { resize = callback; }
      observe = observe;
      disconnect = disconnect;
    });
    const onLayout = vi.fn();
    const { controller, viewport, frame, pending } = harness({ onLayout });
    controller.startFollowing();
    let reads = 0;
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, get: () => { reads++; return 900; } });
    for (let index = 0; index < 300; index++) controller.measureAfterLayout();
    expect(pending()).toBe(1);
    resize();
    expect(viewport.scrollTop).toBe(800);
    expect(reads).toBe(1);
    expect(onLayout).not.toHaveBeenCalled();
    expect(pending()).toBe(1);
    frame();
    expect(onLayout).toHaveBeenCalledTimes(1);
    expect(pending()).toBe(0);
    controller.stopFollowing();
    viewport.scrollTop = 200;
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 1200 });
    resize();
    frame();
    expect(viewport.scrollTop).toBe(200);
    await Promise.resolve(); // The child observer attaches after Solid adopts the transcript.
    expect(observe).toHaveBeenCalledTimes(2);
    controller.dispose();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it('coalesces historical layout notifications and releases the capture listener on disposal', () => {
    const { controller, viewport, title, frame } = harness();
    controller.startFollowing();
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 800 });
    title.dispatchEvent(new Event('contentvisibilityautostatechange'));
    title.dispatchEvent(new Event('contentvisibilityautostatechange'));
    expect(viewport.scrollTop).toBe(300);
    frame();
    expect(viewport.scrollTop).toBe(700);
    controller.stopFollowing();
    viewport.scrollTop = 200;
    title.dispatchEvent(new Event('contentvisibilityautostatechange'));
    frame();
    expect(viewport.scrollTop).toBe(200);
    controller.dispose();
    controller.startFollowing();
    title.dispatchEvent(new Event('contentvisibilityautostatechange'));
    frame();
    expect(viewport.scrollTop).toBe(200);
  });

  it.each(['wheel', 'touch', 'keyboard'])('keeps following short content after a %s input that cannot scroll', (source) => {
    const { controller, viewport, frame, grow } = harness();
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 100 });
    viewport.scrollTop = 0;
    controller.startFollowing();
    if (source === 'wheel') viewport.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -100 }));
    if (source === 'touch') { pointer(viewport, 'pointerdown', 'touch'); touchMove(viewport, 300); }
    if (source === 'keyboard') viewport.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowUp' }));
    pointer(viewport, 'pointerup');
    frame(); frame(); frame();
    expect(controller.followingLatest()).toBe(true);
    grow();
    expect(viewport.scrollTop).toBe(520);
    expect(controller.showLatest()).toBe(false);
  });

  it.each(['wheel', 'touch', 'End'])('accepts a downward %s at a non-scrollable latest page after resize', source => {
    const { controller, viewport, frame, grow } = harness();
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 100 });
    viewport.scrollTop = 0;
    controller.flushLayout();
    expect(controller.followingLatest()).toBe(false);
    if (source === 'wheel') viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: 100 }));
    else if (source === 'touch') { pointer(viewport, 'pointerdown', 'touch'); touchMove(viewport, 100); pointer(viewport, 'pointerup'); }
    else viewport.dispatchEvent(new KeyboardEvent('keydown', { key: 'End' }));
    frame(); frame(); grow();
    expect(controller.followingLatest()).toBe(true);
    expect(viewport.scrollTop).toBe(520);
  });

  it('protects a short selection and disclosure from a downward wheel', () => {
    const { controller, viewport, title } = harness({ smoothContentGrowth: true });
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 100 });
    viewport.scrollTop = 0;
    title.textContent = 'Keep reading';
    vi.spyOn(title, 'getBoundingClientRect').mockReturnValue({ top: 0, height: 20 } as DOMRect);
    const selection = document.getSelection()!;
    selection.selectAllChildren(title);
    viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: 40 }));
    expect(controller.followingLatest()).toBe(false);
    selection.removeAllRanges();
    controller.startFollowing();
    controller.activateDisclosure(title); controller.finishDisclosure(title); controller.flushLayout();
    viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: 40 }));
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 300 });
    controller.flushLayout();
    expect(viewport.scrollTop).toBe(0);
    expect(controller.showLatest()).toBe(true);
    expect(controller.followingLatest()).toBe(true);
  });

  it('preserves an explicit reading pause when short content receives upward input', () => {
    const { controller, viewport, frame, grow } = harness();
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 100 });
    viewport.scrollTop = 0;
    viewport.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -100 }));
    frame(); frame();
    grow();
    expect(controller.followingLatest()).toBe(false);
    expect(viewport.scrollTop).toBe(0);
  });

  it.each(['wheel', 'touch', 'scrollbar', 'keyboard'])('resumes when a %s scroll reaches the bottom during streamed growth', (source) => {
    const { controller, viewport, grow } = harness();
    if (source === 'wheel') viewport.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 220 }));
    if (source === 'touch') { pointer(viewport, 'pointerdown', 'touch'); touchMove(viewport, 100); }
    if (source === 'scrollbar') pointer(viewport, 'pointerdown');
    if (source === 'keyboard') viewport.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'End' }));
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 580 });
    viewport.scrollTop = 480;
    viewport.dispatchEvent(new Event('scroll'));
    expect(controller.followingLatest()).toBe(true);
    pointer(viewport, 'pointerup');
    grow();
    expect(viewport.scrollTop).toBe(520);
    expect(controller.showLatest()).toBe(false);
  });

  it('schedules the final catch-up when content grows again before a return-to-bottom scroll event', () => {
    const { controller, viewport, frame } = harness();
    viewport.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 220 }));
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 580 });
    viewport.scrollTop = 480;
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 780 });
    viewport.dispatchEvent(new Event('scroll'));
    expect(controller.followingLatest()).toBe(true);
    frame();
    expect(viewport.scrollTop).toBe(680);
  });

  it('does not resume an upward gesture when content growth and browser positioning move it forward', () => {
    const { controller, viewport, grow } = harness();
    viewport.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -20 }));
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 580 });
    viewport.scrollTop = 480;
    viewport.dispatchEvent(new Event('scroll'));
    grow();
    expect(controller.followingLatest()).toBe(false);
    expect(viewport.scrollTop).toBe(480);
  });

  it('does not resume a partial downward scroll while content grows', () => {
    const { controller, viewport, grow } = harness();
    viewport.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 40 }));
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 580 });
    viewport.scrollTop = 340;
    viewport.dispatchEvent(new Event('scroll'));
    grow();
    expect(controller.followingLatest()).toBe(false);
    expect(viewport.scrollTop).toBe(340);
  });

  it('keeps following after clicking transcript whitespace without scrolling', () => {
    const { controller, viewport, frame, grow } = harness();
    controller.scrollToBottom();
    pointer(viewport, 'pointerdown');
    pointer(viewport, 'pointerup');
    frame(); frame(); frame();
    expect(controller.followingLatest()).toBe(true);
    grow();
    expect(viewport.scrollTop).toBe(520);
  });

  it.each(['wheel', 'touch', 'scrollbar', 'keyboard'])('resumes only after a %s gesture actually returns to the bottom', (source) => {
    const { viewport, title, controller, frame, grow } = harness();
    if (source === 'wheel') viewport.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 100 }));
    if (source === 'touch') { pointer(viewport, 'pointerdown', 'touch'); touchMove(viewport, 100); }
    if (source === 'scrollbar') { pointer(viewport, 'pointerdown'); frame(); frame(); frame(); }
    if (source === 'keyboard') title.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'End' }));
    viewport.scrollTop = 400;
    viewport.dispatchEvent(new Event('scroll'));
    pointer(viewport, 'pointerup');
    grow();
    expect(viewport.scrollTop).toBe(520);
    expect(controller.showLatest()).toBe(false);
  });

  it('does not treat layout clamping during a user gesture as scrolling to latest', () => {
    const { viewport, grow } = harness();
    viewport.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 20 }));
    Object.defineProperty(viewport, 'scrollHeight', { configurable: true, value: 450 });
    viewport.scrollTop = 350;
    viewport.dispatchEvent(new Event('scroll'));
    grow();
    expect(viewport.scrollTop).toBe(350);
  });

  it('expires a wheel input that did not scroll before later layout events', () => {
    const { viewport, frame, grow } = harness();
    viewport.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 20 }));
    frame(); frame();
    viewport.scrollTop = 400;
    viewport.dispatchEvent(new Event('scroll'));
    grow();
    expect(viewport.scrollTop).toBe(400);
  });

  it('leaves wheel and keyboard input in an explicitly contained viewport', () => {
    const { viewport, grow } = harness();
    const terminal = document.createElement('div');
    terminal.style.overflowY = 'auto';
    terminal.style.overscrollBehaviorY = 'contain';
    Object.defineProperties(terminal, { scrollHeight: { value: 500 }, clientHeight: { value: 100 } });
    viewport.append(terminal);
    terminal.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 100 }));
    terminal.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'End' }));
    viewport.scrollTop = 400;
    viewport.dispatchEvent(new Event('scroll'));
    grow();
    expect(viewport.scrollTop).toBe(400);
  });

  it.each(['wheel', 'touch', 'keyboard'])('hands nested reading edges to the transcript for %s input', source => {
    const { controller, viewport, grow } = harness();
    const sequence = document.createElement('div');
    sequence.style.overflowY = 'auto';
    Object.defineProperties(sequence, { scrollHeight: { value: 500 }, clientHeight: { value: 100 } });
    const row = document.createElement('button');
    sequence.append(row);
    viewport.append(sequence);
    controller.startFollowing();
    if (source === 'wheel') row.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -100 }));
    if (source === 'touch') { pointer(row, 'pointerdown', 'touch'); touchMove(row, 300); }
    if (source === 'keyboard') row.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowUp' }));
    expect(controller.followingLatest()).toBe(false);
    viewport.scrollTop = 200;
    viewport.dispatchEvent(new Event('scroll'));
    pointer(row, 'pointerup');
    grow();
    expect(viewport.scrollTop).toBe(200);
  });

  it('resumes transcript following when scrolling past nested content reaches the conversation tail', () => {
    const { controller, viewport, grow } = harness();
    const sequence = document.createElement('div');
    sequence.className = 'flower-tool-sequence-scroll';
    sequence.style.overflowY = 'auto';
    Object.defineProperties(sequence, { scrollHeight: { value: 500 }, clientHeight: { value: 100 } });
    sequence.scrollTop = 400;
    viewport.append(sequence);
    sequence.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 100 }));
    viewport.scrollTop = 400;
    viewport.dispatchEvent(new Event('scroll'));
    expect(controller.followingLatest()).toBe(true);
    grow();
    expect(viewport.scrollTop).toBe(520);
  });

  it('keeps interior scrolling and explicit containment out of transcript following', () => {
    const { controller, viewport } = harness();
    const sequence = document.createElement('div');
    sequence.className = 'flower-tool-sequence-scroll';
    sequence.style.overflowY = 'auto';
    Object.defineProperties(sequence, { scrollHeight: { value: 500 }, clientHeight: { value: 100 } });
    sequence.scrollTop = 200;
    viewport.append(sequence);
    controller.startFollowing();
    sequence.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -100 }));
    expect(controller.followingLatest()).toBe(true);
    const terminal = document.createElement('div');
    terminal.style.overflowY = 'auto';
    terminal.style.overscrollBehaviorY = 'contain';
    Object.defineProperties(terminal, { scrollHeight: { value: 300 }, clientHeight: { value: 100 } });
    sequence.append(terminal);
    sequence.scrollTop = 0;
    terminal.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -100 }));
    expect(controller.followingLatest()).toBe(true);
  });

  it.each(['auto', 'contain', 'none'])('respects %s chaining across thinking, a sequence and the transcript', overscroll => {
    const { controller, viewport } = harness();
    const sequence = document.createElement('div');
    const thinking = document.createElement('div');
    for (const region of [sequence, thinking]) {
      region.style.overflowY = 'auto';
      Object.defineProperties(region, { scrollHeight: { value: 500 }, clientHeight: { value: 100 } });
    }
    thinking.style.overscrollBehaviorY = overscroll;
    sequence.append(thinking); viewport.append(sequence);
    controller.startFollowing();
    thinking.scrollTop = 200;
    thinking.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -100 }));
    expect(controller.followingLatest()).toBe(true);
    thinking.scrollTop = 0; sequence.scrollTop = 200;
    thinking.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -100 }));
    expect(controller.followingLatest()).toBe(true);
    sequence.scrollTop = 0;
    thinking.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -100 }));
    expect(controller.followingLatest()).toBe(overscroll !== 'auto');
  });

  it.each(['contain', 'none'])('does not claim input through a short %s region', overscroll => {
    const { controller, viewport } = harness();
    const region = document.createElement('div');
    region.style.overflowY = 'auto'; region.style.overscrollBehaviorY = overscroll;
    Object.defineProperties(region, { scrollHeight: { value: 100 }, clientHeight: { value: 100 } });
    viewport.append(region); controller.startFollowing();
    region.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: -100 }));
    expect(controller.followingLatest()).toBe(true);
  });

  it('holds hidden float visibility through pointerup until native activation finishes', () => {
    const { controller, viewport, title, frame, grow } = harness();
    controller.scrollToBottom();
    pointer(title, 'pointerdown');
    grow();
    expect(viewport.scrollTop).toBe(400);
    expect(controller.showLatest()).toBe(false);
    expect(controller.latestPointerBlocked()).toBe(true);
    pointer(title, 'pointerup');
    expect(controller.showLatest()).toBe(false);
    title.click();
    frame();
    expect(controller.showLatest()).toBe(true);
    expect(controller.latestPointerBlocked()).toBe(false);
    controller.finishDisclosure(title);
  });

  it('keeps a visible float available when it is the original pointer target', () => {
    const { controller, viewport, frame } = harness();
    const latest = document.createElement('button');
    latest.setAttribute('data-flower-scroll-to-latest', '');
    latest.addEventListener('click', () => controller.scrollToBottom());
    viewport.append(latest);
    pointer(latest, 'pointerdown');
    viewport.scrollTop = 400;
    controller.onScroll();
    expect(controller.showLatest()).toBe(true);
    expect(controller.latestPointerBlocked()).toBe(false);
    pointer(latest, 'pointerup');
    latest.click();
    expect(controller.showLatest()).toBe(true);
    frame();
    expect(controller.showLatest()).toBe(false);
  });

  it.each(['pointercancel', 'blur', 'removed'])('restores prior following after an unactivated %s gesture', (reason) => {
    const { controller, viewport, title, frame, grow } = harness();
    controller.scrollToBottom();
    pointer(title, 'pointerdown');
    grow();
    if (reason === 'pointercancel') pointer(title, reason);
    if (reason === 'blur') window.dispatchEvent(new Event('blur'));
    if (reason === 'removed') title.remove();
    frame(); frame(); frame();
    expect(viewport.scrollTop).toBe(520);
    expect(controller.latestPointerBlocked()).toBe(false);
  });

  it('keeps reading after a touch pan cancels disclosure activation', () => {
    const { controller, viewport, title, frame, grow } = harness();
    controller.scrollToBottom();
    pointer(title, 'pointerdown', 'touch');
    touchMove(title, 300);
    viewport.scrollTop = 200;
    controller.onScroll();
    pointer(title, 'pointercancel', 'touch');
    frame();
    grow();
    expect(viewport.scrollTop).toBe(200);
  });

  it('protects a Space press until keyboard activation and releases on keyup', () => {
    const { controller, viewport, title, frame, grow } = harness();
    controller.scrollToBottom();
    title.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: ' ' }));
    grow();
    expect(viewport.scrollTop).toBe(400);
    title.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true, key: ' ' }));
    title.click();
    frame();
    expect(controller.latestPointerBlocked()).toBe(false);
    expect(controller.showLatest()).toBe(true);
    controller.finishDisclosure(title);
  });
});

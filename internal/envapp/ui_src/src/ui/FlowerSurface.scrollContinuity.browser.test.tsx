import '../index.css';
import './flower-feature.css';
import { commands, page } from 'vitest/browser';
import { createRoot } from 'solid-js';
import { expect, it } from 'vitest';
import { createFlowerTranscriptScroll } from '../../../../flower_ui/src/flowerTranscriptViewport';

const transcripts = ['flower-chat-transcript', 'flower-subagent-detail-transcript', 'flower-side-transcript'];

it.each(['composer', 'fold', 'wheel', 'read'] as const)('distinguishes a fractional native limit from reading during %s', async mode => {
  const viewport = document.createElement('div');
  viewport.className = 'flower-chat-transcript';
  viewport.dataset.fractionalTail = '';
  viewport.style.cssText = 'position:fixed;left:0;top:0;width:500px;height:340px;display:block;padding:0;zoom:1.25';
  const content = document.createElement('div');
  content.style.cssText = 'height:1000px;width:100px';
  viewport.append(content); document.body.append(viewport);
  const { dispose, scroll } = createRoot(dispose => ({ dispose, scroll: createFlowerTranscriptScroll({
    document: () => undefined, liveContentGrowing: () => true, reducedMotionPreferred: () => true,
  }) }));
  const native = commands as unknown as {
    clickVisibleControl: (selector: string, input: 'mouse') => Promise<void>;
    wheelScrollRegion: (input: { regionSelector: string; deltaY: number; preserveScroll: boolean }) => Promise<unknown>;
  };
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  try {
    viewport.addEventListener('pointerdown', scroll.onPointerDown);
    viewport.addEventListener('wheel', scroll.onWheel);
    viewport.addEventListener('scroll', scroll.onScroll);
    scroll.bind(viewport); scroll.flushLayout(); await frame(); await frame();
    const wheel = mode === 'wheel' || mode === 'read';
    let limit: number | undefined;
    viewport.addEventListener(wheel ? 'wheel' : 'pointerdown', event => {
      if (!event.isTrusted || event.target !== viewport) return;
      if (mode === 'composer') viewport.style.height = '390px';
      else { scroll.beginAutomaticFold(); content.style.height = '950.5px'; }
      limit = viewport.scrollTop;
    }, { once: true });
    const regionSelector = '[data-fractional-tail]';
    if (wheel) await native.wheelScrollRegion({ regionSelector, deltaY: mode === 'read' ? -3 : -0.05, preserveScroll: true });
    else await native.clickVisibleControl(regionSelector, 'mouse');
    await frame(); await frame(); await frame();
    expect(limit).toBeDefined();
    const before = viewport.scrollTop;
    content.style.height = '1400px'; scroll.flushLayout(); await frame();
    expect(scroll.userInterruptionRevision()).toBe(mode === 'read' ? 1 : 0);
    expect(scroll.showLatest()).toBe(mode === 'read');
    if (mode === 'read') {
      expect(before).toBeLessThan(limit! - 1);
      expect(viewport.scrollTop).toBe(before);
    } else expect(Math.abs(viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop)).toBeLessThanOrEqual(1);
  } finally { scroll.dispose(); dispose(); viewport.remove(); }
});

it.each(transcripts)(
  'keeps native downward scrolling continuous across offscreen contraction in %s', async className => {
    await page.viewport(1280, 900);
    const viewport = document.createElement('div');
    viewport.className = className;
    viewport.dataset.scrollContinuityTest = '';
    viewport.style.cssText = 'position:fixed;inset:0 auto auto 0;width:600px;height:500px;display:block;padding:0;';
    const stack = document.createElement('div');
    const preceding = document.createElement('div');
    preceding.style.height = '600px';
    const message = document.createElement('div');
    message.dataset.flowerMessageId = 'continuity-answer';
    const paragraph = document.createElement('p');
    paragraph.textContent = 'Reading must advance with every downward wheel gesture.';
    paragraph.style.cssText = 'height:1000px;margin:0;';
    const following = document.createElement('div');
    following.style.height = '2400px';
    message.append(paragraph); stack.append(preceding, message, following);
    viewport.append(stack); document.body.append(viewport);
    const root = createRoot(dispose => ({ dispose, scroll: createFlowerTranscriptScroll({
      document: () => undefined, reducedMotionPreferred: () => false,
    }) }));
    const frames: { top: number; paragraphTop: number }[] = [];
    let sampling = false;
    let contractionPending = false;
    let contractions = 0;
    let frameID = 0;
    let nativeTop = 0;
    const sample = () => {
      if (!sampling) return;
      frames.push({ top: viewport.scrollTop, paragraphTop: paragraph.getBoundingClientRect().top });
      frameID = requestAnimationFrame(sample);
    };
    const onScroll = () => {
      if (contractionPending && viewport.scrollTop > nativeTop) {
        contractionPending = false;
        contractions++;
        // A section leaving the measured region can change total extent
        // before the scroll owner receives the same native scroll event.
        following.style.height = 2400 - contractions * 40 + 'px';
      }
      nativeTop = viewport.scrollTop;
      root.scroll.onScroll();
      root.scroll.flushLayout(false);
    };
    const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
    try {
      root.scroll.bind(viewport); root.scroll.stopFollowing();
      viewport.scrollTop = 580; root.scroll.onScroll(); root.scroll.flushLayout();
      viewport.addEventListener('wheel', root.scroll.onWheel);
      viewport.addEventListener('scroll', onScroll);
      await frame(); await frame();
      nativeTop = viewport.scrollTop;
      const initial = nativeTop;
      sampling = true; sample();
      const wheel = commands as unknown as { wheelScrollRegion: (input: { regionSelector: string; deltaY: number; preserveScroll: boolean }) => Promise<unknown> };
      for (let gesture = 0; gesture < 4; gesture++) {
        const before = viewport.scrollTop;
        contractionPending = true;
        await wheel.wheelScrollRegion({ regionSelector: '[data-scroll-continuity-test]', deltaY: 80, preserveScroll: true });
        await frame();
        expect(viewport.scrollTop - before).toBeCloseTo(80, 0);
      }
      await frame();
      expect(contractions).toBe(4);
      expect(frames.length).toBeGreaterThan(5);
      expect(viewport.scrollTop - initial).toBeCloseTo(320, 0);
      for (let index = 1; index < frames.length; index++) {
        expect(frames[index].top - frames[index - 1].top).toBeGreaterThanOrEqual(-1);
        expect(frames[index].paragraphTop - frames[index - 1].paragraphTop).toBeLessThanOrEqual(1);
      }
      expect(root.scroll.followingLatest()).toBe(false);
      expect(viewport.style.getPropertyValue('--flower-reading-tail-space')).toBe('');
      // Once the gesture ends, asynchronous content above still preserves
      // the reader. Native movement must be consumed exactly once.
      viewport.dispatchEvent(new Event('scrollend'));
      const top = paragraph.getBoundingClientRect().top;
      preceding.style.height = '720px';
      await frame(); await frame();
      expect(Math.abs(paragraph.getBoundingClientRect().top - top)).toBeLessThanOrEqual(1);
    } finally {
      sampling = false; cancelAnimationFrame(frameID);
      viewport.removeEventListener('wheel', root.scroll.onWheel);
      viewport.removeEventListener('scroll', onScroll);
      root.scroll.dispose(); root.dispose(); viewport.remove();
    }
  },
);

it.each(transcripts)('follows the first overflow and releases live output to a reader in %s', async className => {
  const viewport = document.createElement('div');
  viewport.className = className;
  viewport.dataset.streamContinuityTest = '';
  viewport.style.cssText = 'position:fixed;left:0;top:0;width:500px;height:340px;display:block;padding:0';
  const content = document.createElement('div');
  content.style.cssText = 'line-height:24px;white-space:pre-line';
  content.textContent = 'Short reply';
  viewport.append(content);
  document.body.append(viewport);
  const { dispose, scroll } = createRoot(dispose => ({ dispose, scroll: createFlowerTranscriptScroll({
    document: () => undefined, liveContentGrowing: () => true, reducedMotionPreferred: () => false,
  }) }));
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  const gap = () => viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop;
  try {
    scroll.bind(viewport);
    scroll.flushLayout();
    viewport.addEventListener('wheel', scroll.onWheel);
    viewport.addEventListener('scroll', scroll.onScroll);
    await frame(); await frame();
    expect(gap()).toBe(0);
    content.append('\nGrowing'.repeat(14));
    scroll.flushLayout();
    expect(gap()).toBeGreaterThan(0);
    expect(viewport.scrollTop).toBe(0);
    // Dispatch synchronously to hit the exact frame before the first movement.
    viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: -1 }));
    expect(scroll.followingLatest()).toBe(true);
    let previous = 0;
    for (let i = 0; i < 48; i++) {
      content.append('\nStreaming');
      await frame();
      expect(viewport.scrollTop).toBeGreaterThanOrEqual(previous);
      previous = viewport.scrollTop;
    }
    expect(gap()).toBeLessThan(120);
    const wheel = commands as unknown as { wheelScrollRegion: (input: { regionSelector: string; deltaY: number; preserveScroll: boolean }) => Promise<unknown> };
    await wheel.wheelScrollRegion({ regionSelector: '[data-stream-continuity-test]', deltaY: -60, preserveScroll: true });
    const reading = viewport.scrollTop;
    expect(scroll.followingLatest()).toBe(false);
    expect(scroll.showLatest()).toBe(true);
    for (let i = 0; i < 12; i++) {
      content.append('\nMore output');
      await frame();
      expect(viewport.scrollTop).toBe(reading);
    }
    await wheel.wheelScrollRegion({ regionSelector: '[data-stream-continuity-test]', deltaY: 800, preserveScroll: true });
    expect(scroll.followingLatest()).toBe(true);
    content.append('\nLast line');
    await expect.poll(gap).toBe(0);
    expect(scroll.showLatest()).toBe(false);

    const atRest = viewport.scrollTop;
    const revision = scroll.userInterruptionRevision();
    await wheel.wheelScrollRegion({ regionSelector: '[data-stream-continuity-test]', deltaY: -0.05, preserveScroll: true });
    expect(viewport.scrollTop).toBe(atRest);
    content.append('\nAfter a subpixel wheel'.repeat(6));
    await expect.poll(gap).toBe(0);
    expect(scroll.userInterruptionRevision()).toBe(revision);

    // The old scroll range must survive even a forced layout after removal
    // and before the wheel listener sees the replacement.
    const before = viewport.scrollTop;
    let during: number | undefined;
    viewport.addEventListener('wheel', event => {
      if (!event.isTrusted) return;
      scroll.preserveLayoutAnchor();
      const last = content.lastChild!;
      last.remove();
      during = viewport.scrollTop;
      content.append(last);
    }, { capture: true, once: true });
    await wheel.wheelScrollRegion({ regionSelector: '[data-stream-continuity-test]', deltaY: -0.05, preserveScroll: true });
    expect(during).toBe(before);
    content.append('\nResumed output'.repeat(6));
    await expect.poll(gap).toBe(0);
    expect(scroll.userInterruptionRevision()).toBe(revision);
    expect(scroll.showLatest()).toBe(false);

    await wheel.wheelScrollRegion({ regionSelector: '[data-stream-continuity-test]', deltaY: -160, preserveScroll: true });
    expect(scroll.followingLatest()).toBe(false);
    const prior = viewport.scrollTop;
    // Shrink the content before the native return reaches the controller.
    viewport.addEventListener('scroll', () => content.lastChild!.remove(), { capture: true, once: true });
    await wheel.wheelScrollRegion({ regionSelector: '[data-stream-continuity-test]', deltaY: 500, preserveScroll: true });
    expect(viewport.scrollTop).toBeGreaterThan(prior);
    expect(scroll.followingLatest()).toBe(true);
    content.append('\nAfter a concurrent fold'.repeat(8));
    await expect.poll(gap).toBe(0);
    expect(scroll.showLatest()).toBe(false);
  } finally {
    viewport.removeEventListener('wheel', scroll.onWheel);
    viewport.removeEventListener('scroll', scroll.onScroll);
    scroll.dispose(); dispose(); viewport.remove();
  }
});

it.each([
  ['pointer zoomed out', 0, 50], ['pointer', 0, 24], ['wheel first', -0.05, 1], ['replacement first', -0.05, 1],
  ['wheel first', -2, 50], ['replacement first', -2, 50], ['reading', 0, 50],
] as const)('protects the painted range through replacement (%s, delta %d, contraction %d)', async (order, delta, drop) => {
  const viewport = document.createElement('div');
  viewport.className = 'flower-chat-transcript';
  viewport.dataset.inputReplacement = '';
  const pointer = order.startsWith('pointer');
  viewport.style.cssText = 'position:fixed;left:0;top:0;width:500px;height:340px;display:block;padding:0';
  const content = document.createElement('div');
  if (order === 'pointer zoomed out') viewport.style.zoom = '0.8';
  content.style.cssText = 'height:1000px;width:100px;min-block-size:20px';
  const row = document.createElement('p');
  row.style.cssText = 'position:relative;top:660px;margin:0;height:20px';
  content.append(row); viewport.append(content); document.body.append(viewport);
  const { dispose, scroll } = createRoot(dispose => ({ dispose, scroll: createFlowerTranscriptScroll({
    document: () => undefined, liveContentGrowing: () => true, reducedMotionPreferred: () => true,
  }) }));
  const regionSelector = '[data-input-replacement]';
  const native = commands as unknown as {
    clickVisibleControl: (selector: string, input: 'mouse') => Promise<void>;
    wheelScrollRegion: (input: { regionSelector: string; deltaY: number; preserveScroll: boolean }) => Promise<unknown>;
  };
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
  try {
    scroll.bind(viewport); scroll.flushLayout();
    viewport.addEventListener('pointerdown', scroll.onPointerDown);
    viewport.addEventListener('scroll', scroll.onScroll);
    viewport.addEventListener('wheel', scroll.onWheel);
    await frame(); await frame();
    if (order === 'reading') {
      scroll.stopFollowing(); viewport.scrollTop -= 20; scroll.onScroll();
    }
    const top = viewport.scrollTop, revision = scroll.userInterruptionRevision();
    let during: number | undefined;
    const replace = () => {
      if (pointer || order === 'wheel first') {
        // A pre-paint pass while native input is unresolved can fall between
        // publishing the process and publishing its children.
        scroll.preserveLayoutAnchor(row);
        scroll.flushLayout(false);
      }
      scroll.preserveLayoutAnchor(row);
      content.style.height = 1000 - drop + 'px';
      during = viewport.scrollTop;
      content.style.height = '1000px';
    };
    if (order === 'reading') replace();
    else {
      viewport.addEventListener(pointer ? 'pointerdown' : 'wheel', event => {
        if (event.isTrusted && event.target === viewport) replace();
      }, { capture: order === 'replacement first', once: true });
      if (pointer) await native.clickVisibleControl(regionSelector, 'mouse');
      else await native.wheelScrollRegion({ regionSelector, deltaY: delta, preserveScroll: true });
    }
    await frame(); await frame(); await frame();
    expect(during).toBe(top);
    expect(content.style.minBlockSize).toBe('20px');
    const reading = order === 'reading' || delta === -2;
    expect(scroll.followingLatest()).toBe(!reading);
    expect(scroll.userInterruptionRevision()).toBe(revision + (delta === -2 ? 1 : 0));
    content.style.height = '1200px'; scroll.flushLayout(); await frame();
    expect(viewport.scrollTop).toBe(reading ? top + delta : 860);
    expect(scroll.showLatest()).toBe(reading);
  } finally { scroll.dispose(); dispose(); viewport.remove(); }
});

it.each([
  ['scroll first', 0], ['layout first', 0], ['before scroll', 0], ['before scrollend', 80],
  ['scroll first', 10], ['layout first', 10], ['before scroll', 10], ['before scrollend', 10],
] as const)('counts travel once when publication ends shorter (%s, %d px removed above)', (order, above) => {
  const viewport = document.createElement('div');
  viewport.className = 'flower-chat-transcript';
  viewport.style.cssText = 'position:fixed;inset:0 auto auto 0;width:500px;height:340px;display:block;padding:0';
  const content = document.createElement('div');
  content.style.height = '1000px';
  const row = document.createElement('p');
  row.dataset.flowerMessageId = 'reading';
  row.style.cssText = 'position:relative;top:660px;margin:0;height:40px';
  row.dataset.flowerReadingNode = '';
  row.textContent = 'This paragraph must move down by exactly the distance read.';
  content.append(row); viewport.append(content); document.body.append(viewport);
  const { dispose, scroll } = createRoot(dispose => ({ dispose, scroll: createFlowerTranscriptScroll({
    document: () => undefined, reducedMotionPreferred: () => true,
  }) }));
  const offset = () => row.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
  try {
    scroll.bind(viewport); scroll.flushLayout();
    expect(offset()).toBe(0);
    scroll.onWheel({ target: viewport, deltaY: -20 } as unknown as WheelEvent);
    const alreadyMoved = order === 'before scrollend';
    if (alreadyMoved || order === 'before scroll') viewport.scrollTop = 640;
    if (alreadyMoved) scroll.onScroll();
    scroll.preserveLayoutAnchor(row);
    content.style.height = '900px';
    row.style.top = 660 - above + 'px';
    if (!alreadyMoved && order !== 'before scroll') viewport.scrollTop = 640;
    if (order === 'scroll first') scroll.onScroll();
    scroll.flushLayout(false);
    scroll.onScroll(); scroll.flushLayout(false);
    expect(scroll.followingLatest()).toBe(false);
    expect(offset()).toBe(20);
    content.style.height = '1200px'; scroll.flushLayout();
    expect(offset()).toBe(20);
    expect(scroll.showLatest()).toBe(true);
  } finally { scroll.dispose(); dispose(); viewport.remove(); }
});

it.each(['release', 'growth', 'rebind', 'dispose', 'overlap'])('retains the retry range across publications until %s', action => {
  const viewport = document.createElement('div');
  viewport.className = 'flower-chat-transcript';
  viewport.style.cssText = 'position:fixed;inset:0 auto auto 0;width:500px;height:340px;display:block;padding:0';
  const content = document.createElement('div');
  content.style.cssText = 'height:1000px;min-block-size:20px';
  viewport.append(content); document.body.append(viewport);
  const { dispose, scroll } = createRoot(dispose => ({ dispose, scroll: createFlowerTranscriptScroll({
    document: () => undefined, reducedMotionPreferred: () => true,
  }) }));
  try {
    scroll.bind(viewport); scroll.flushLayout();
    expect(viewport.scrollTop).toBe(660);
    if (action === 'overlap') {
      scroll.preserveLayoutAnchor();
      content.style.height = '820px';
    }
    const release = scroll.retainTailExtent()!;
    scroll.preserveLayoutAnchor();
    content.style.height = '820px'; scroll.flushLayout();
    expect(viewport.scrollTop).toBe(660);
    if (action === 'release' || action === 'overlap') release();
    if (action === 'growth') { content.style.height = '1050px'; scroll.flushLayout(); }
    if (action === 'rebind') scroll.bind(undefined);
    if (action === 'dispose') scroll.dispose();
    expect(content.style.minBlockSize).toBe('20px');
    release();
  } finally { scroll.dispose(); dispose(); viewport.remove(); }
});

it.each(transcripts)('holds the streaming tail through a 20px contraction in %s', async className => {
  const viewport = document.createElement('div');
  viewport.className = className;
  viewport.style.cssText = 'position:fixed;left:0;top:0;width:500px;height:340px;display:block;padding:0';
  const content = document.createElement('div');
  content.style.height = '1200px';
  viewport.append(content);
  document.body.append(viewport);
  const { dispose, scroll } = createRoot(dispose => ({ dispose, scroll: createFlowerTranscriptScroll({
    document: () => undefined, liveContentGrowing: () => true, reducedMotionPreferred: () => false,
  }) }));
  const paint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  try {
    scroll.bind(viewport);
    scroll.startFollowing();
    scroll.flushLayout();
    await paint();
    expect(viewport.scrollTop).toBe(860);
    content.style.height = '1180px';
    scroll.flushLayout();
    await paint();
    expect(viewport.scrollTop).toBe(860);
    expect(getComputedStyle(viewport, '::after').height).toBe('20px');
    expect(getComputedStyle(viewport).overflowAnchor).toBe('none');
    expect(getComputedStyle(viewport).overscrollBehaviorY).toBe('none');
  } finally {
    scroll.dispose(); dispose(); viewport.remove();
  }
});

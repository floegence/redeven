import { createSignal, untrack, type Accessor } from 'solid-js';
import { createFlowerReadingIntent, type PendingReturn } from './flowerReadingIntent';
import { hasSelectedRange } from './flowerSelection';
import { createFlowerLayoutMotion } from './flowerLayoutMotion';

export const FLOWER_TRANSCRIPT_NEAR_BOTTOM_THRESHOLD_PX = 96;
export const FLOWER_TRANSCRIPT_SCROLL_TO_LATEST_MS = 220;
const HISTORY_WHEEL_CONTINUITY_MS = 160;
const LINE_RESPONSE_MS = 46;
const GROWTH_RESPONSE_MS = 38;
const SEND_RESPONSE_MS = 26;
const GROWTH_SPEED_PX_PER_MS = 0.96;
const GROWTH_BACKLOG_MS = 650;

export type FlowerTailScrollOptions = Readonly<{ smooth?: boolean; send?: boolean; reveal?: { element: HTMLElement; from: number } }>;


export type FlowerScrollTailController = Readonly<{
  reducedMotionPreferred: Accessor<boolean>;
  isPreparing: () => boolean;
  registerDestination: (prepare: () => boolean) => () => void;
  prepareDestination: () => boolean;
  bind: (node: HTMLDivElement | undefined) => void;
  nearBottom: Accessor<boolean>;
  followingLatest: Accessor<boolean>;
  contentPublished: () => void;
  viewport: () => HTMLDivElement | undefined;
  preserveLayoutAnchor: (title?: HTMLElement) => void;
  retainTailExtent: () => (() => void) | undefined;
  preserveReplyPosition: () => void;
  followAnswer: (element: HTMLElement, current?: () => boolean) => void;
  activateReading: (title: HTMLElement) => void;
  beginAutomaticFold: (moving?: () => boolean, preview?: HTMLElement) => void;
  restoreReadingAnchor: (title: HTMLElement, screenTop: number, range?: 'content') => void;
  transferReadingAnchor: (previous: HTMLElement, next: HTMLElement, screenTop: number) => void;
  showLatest: Accessor<boolean>;
  latestPointerBlocked: Accessor<boolean>;
  onPointerDown: (event: PointerEvent) => void;
  onTouchMove: (event: TouchEvent) => void;
  onKeyDown: (event: KeyboardEvent) => void;
  activateDisclosure: (title: HTMLElement) => void;
  finishDisclosure: (title: HTMLElement) => void;
  releaseDisclosure: (title: HTMLElement) => void;
  userInterruptionRevision: () => number;
  deferReturn: (options?: FlowerTailScrollOptions) => PendingReturn;
  startFollowing: () => void;
  stopFollowing: () => void;
  onScroll: () => 'before' | 'after' | 'following' | undefined;
  onWheel: (event: WheelEvent) => void;
  measureAfterLayout: () => void;
  flushLayout: (notify?: boolean) => void;
  prepareArrival: () => number;
  scheduleTailScroll: (options?: Readonly<{ smooth?: boolean; force?: boolean }>) => void;
  scrollToBottom: (options?: FlowerTailScrollOptions, requested?: () => boolean) => void;
  dispose: () => void;
}>;

export type FlowerScrollTailControllerOptions = Readonly<{
  nearBottomThreshold?: number;
  observeChildren?: boolean;
  smoothContentGrowth?: boolean;
  liveContentGrowing?: () => boolean;
  paceViewportContraction?: () => boolean;
  canFollowLatest?: () => boolean;
  canReadBefore?: () => boolean;
  preparing?: () => boolean;
  reducedMotionPreferred: () => boolean;
  requestAnimationFrame: (callback: FrameRequestCallback) => number;
  cancelAnimationFrame: (handle: number) => void;
  onUserInteraction?: () => void;
  onScrollIntent?: (direction: 'before' | 'after', pixels?: number) => void;
  onLayout?: () => void;
  onViewportResize?: (viewport: HTMLDivElement) => void;
}>;

type DisclosureOwner = Pick<FlowerScrollTailController, 'activateDisclosure' | 'finishDisclosure' | 'releaseDisclosure'>;
const disclosureViewports = new WeakMap<HTMLElement, DisclosureOwner>();

export function createFlowerScrollTailController(
  options: FlowerScrollTailControllerOptions,
): FlowerScrollTailController {
  const destinations = new Set<() => boolean>();
  const nearBottomThreshold = options.nearBottomThreshold ?? FLOWER_TRANSCRIPT_NEAR_BOTTOM_THRESHOLD_PX;
  const [nearBottom, setNearBottom] = createSignal(true);
  const [awayFromTail, setAwayFromTail] = createSignal(false);
  const updateTailDistance = (distance: number) => {
    setNearBottom(Math.abs(distance) <= nearBottomThreshold);
    // Return as soon as content leaves view. Preserve the existing return
    // action when a reading anchor holds the viewport past the real tail.
    setAwayFromTail(distance > 1 || distance < -(readingTailSpace > 0 ? 1 : nearBottomThreshold));
  };
  let node: HTMLDivElement | undefined;
  let knownScrollTop = 0;
  let measuredViewport = false;
  let knownScrollHeight = 0;
  let knownNaturalScrollHeight = 0;
  let knownViewportHeight = 0;
  let knownViewportWidth = 0;
  // A page replacement may shrink and refill the range between measurements.
  let publicationPending = false;
  let readingTailSpace = 0;
  let streamingTailSpace = 0;
  let followedAnswer: { element: HTMLElement; current?: () => boolean; top?: number; segment?: Element; inset?: number; fraction?: number } | undefined;
  let startSpace = 0;
  const setStartSpace = (height: number) => {
    if (startSpace === height) return;
    startSpace = height;
    if (height) node?.style.setProperty('--flower-follow-start-space', height + 'px');
    else node?.style.removeProperty('--flower-follow-start-space');
  };
  let settle: { extent: number; progress: ReturnType<typeof createFlowerLayoutMotion> } | undefined;
  let replyPosition: {
    top: number; width: number; originalBottom: number;
    visible?: { element: HTMLElement; offset: number };
  } | undefined;
  let retainedTail: { content: HTMLElement; minimum: string; retry?: { viewportWidth: number; scrollHeight: number } } | undefined;
  const releaseTailExtent = () => {
    if (retainedTail) retainedTail.content.style.minBlockSize = retainedTail.minimum;
    retainedTail = undefined;
  };
  const retainExtent = (content: HTMLElement, retry?: { viewportWidth: number; scrollHeight: number }) => {
    // A retry can take over during a publication. Measure the protected
    // range without first letting the browser clamp to a partial result.
    if (retainedTail && retainedTail.content !== content) releaseTailExtent();
    const minimum = retainedTail?.minimum ?? content.style.minBlockSize;
    const height = content.getBoundingClientRect().height / (content.currentCSSZoom || 1);
    if (!height) return;
    content.style.minBlockSize = height + 'px';
    retainedTail = { content, minimum, retry };
    return retainedTail;
  };
  // Only the part of an upward wheel clamped by the loaded history edge.
  // Prepending restores the anchor first, then spends this input distance.
  let pendingHistoryWheel = 0;
  let historyWheelStepLimit = 0;
  let nativeHistoryWheel = 0;
  let partialHistoryWheel = false;
  let historyWheelTimestamp: number | undefined;
  let historyWheelDeadline = 0;
  const clearHistoryWheel = () => { pendingHistoryWheel = nativeHistoryWheel = 0; partialHistoryWheel = false; historyWheelTimestamp = undefined; historyWheelDeadline = 0; };
  const expireWaitingWheel = () => {
    if (pendingHistoryWheel && historyWheelTimestamp === undefined && performance.now() >= historyWheelDeadline) clearHistoryWheel();
  };
  // Fold geometry already animates. Follow its real content edge before paint,
  // without a second scroll animation or synthetic space below the answer.
  let automaticFold: (() => boolean) | undefined;
  const clearAutomaticFold = () => { automaticFold = undefined; };
  let foldFlushQueued = false;
  let layoutFrame = 0;
  let layoutDirty = false;
  let layoutNotificationPending = false;
  let presentationHidden = false;
  let immediateTail = true;
  let growthScroll: {
    bottom: number; position: number; velocity: number; response: number; send?: boolean;
    timestamp?: number; frameInterval?: number;
    sample?: { bottom: number; time: number; distance: number; duration: number; speed: number };
  } | undefined;
  let growthScrollEvent = false;
  let pendingScroll: Readonly<{ smooth?: boolean; force?: boolean; arrival?: boolean; send?: boolean }> | undefined;
  let lastLayoutLive = false;
  let smoothScroll: { progress: ReturnType<typeof createFlowerLayoutMotion>; startTop: number; send?: boolean; overlap?: number } | undefined;
  const intent = createFlowerReadingIntent(() => Boolean(hasTranscriptSelection()));
  const { waiting: awaitingReturn, wantsLatest: followingLatest } = intent;
  // Only the current press needs a geometry anchor. It cannot own or restore
  // intent. New output releases it, including when the button was replaced.
  const [hold, setHold] = createSignal<{ title: HTMLElement; closing: boolean; published: boolean; release?: ReturnType<typeof createFlowerLayoutMotion> }>();
  const disclosureHold = () => untrack(hold);
  // A user moving down inside newly revealed content may reach the natural
  // edge by closing it. Only confirmed downward travel grants this choice.
  let downwardInspection: HTMLElement | undefined;
  const canTrackTail = () => followingLatest() && !awaitingReturn() && !disclosureHold();
  let anchor: {
    title: HTMLElement; top: number; activated: boolean;
    finished?: boolean; reading?: boolean; range?: 'content';
    fallbacks?: { title: HTMLElement; top: number }[]; turnHeaderID?: string;
    bodyTarget?: { messageID: string; part?: { tag: string; index: number } };
    textOffset?: { messageID: string; offset: string };
  } | undefined;
  type Gesture = {
    target: Element;
    pointerID?: number;
    mouse?: boolean;
    awaitingDrag?: boolean;
    key?: string;
    latest: boolean;
    activated: boolean;
    scrolled: boolean;
    latestVisible: boolean;
  };
  const [gesture, setGesture] = createSignal<Gesture>();
  let releaseFrame = 0;
  let scrollIntentFrame = 0;
  // Wheel default actions can be clipped by the last painted scroll range
  // even when a streaming append has already changed the DOM geometry.
  let paintedEdge: number | undefined;
  let edgeFrame = 0;
  let disconnect: (() => void) | undefined;
  let touchY: number | undefined;
  type ScrollInput = {
    top: number; height: number; viewportHeight: number; direction: number;
    moved: boolean; pending: boolean; wheelEnd?: number; upwardPixels?: number; clippedEdge?: number; snapshot?: typeof anchor;
    onNoMovement?: () => void;
  };
  let userScroll: ScrollInput | undefined;

  // Opt in on a single viewport in DevTools. Never log nodes or conversation data.
  const trace = (event: string, delta?: number) => {
    if (!node?.hasAttribute?.('data-redi-scroll-debug')) return;
    console.debug('[Redi scroll]', { event, delta, following: followingLatest(), revision: intent.revision(),
      top: node.scrollTop, height: node.scrollHeight, viewport: node.clientHeight, held: Boolean(disclosureHold()),
      knownScrollTop, knownScrollHeight, knownViewportHeight, publicationPending, readingTailSpace, streamingTailSpace });
  };
  const clearFrame = (id: number) => {
    if (id) options.cancelAnimationFrame(id);
    return 0;
  };
  const forgetEdge = () => {
    paintedEdge = undefined;
    edgeFrame = clearFrame(edgeFrame);
  };
  const clearAnchor = () => { anchor = undefined; };
  const endUserScroll = () => {
    if (userScroll?.pending && userScroll.onNoMovement) queueMicrotask(userScroll.onNoMovement);
    userScroll = undefined;
    scrollIntentFrame = clearFrame(scrollIntentFrame);
  };
  const outerReadingTarget = (target: HTMLElement) => {
    let result = target;
    for (let parent = target.parentElement; parent && parent !== node; parent = parent.parentElement) {
      if (/(auto|scroll)/.test(window.getComputedStyle(parent).overflowY) && parent.scrollHeight > parent.clientHeight + 1) result = parent;
    }
    return result;
  };

  const visibleReadingTarget = (band: 'start' | 'center' = 'start') => {
    if (!node?.ownerDocument) return;
    const bounds = node.getBoundingClientRect();
    const nextVisibleMessage = () => [...node!.querySelectorAll<HTMLElement>('[data-flower-message-id], [data-parent-event]')].find(row => {
      const rect = row.getBoundingClientRect();
      return rect.height > 0 && rect.top >= bounds.top && rect.top < bounds.bottom;
    });
    const resolveTarget = (target: HTMLElement) => {
      const message = target.closest<HTMLElement>('[data-flower-message-id]');
      const rect = target.getBoundingClientRect();
      const pending = message?.querySelector('[data-flower-history-body-pending]');
      if (pending && !target.matches('tr')) {
        const footer = pending.querySelector<HTMLElement>('.flower-answer-actions');
        const box = footer?.getBoundingClientRect();
        if (footer && box && box.top <= bounds.top + 40 && box.bottom > bounds.top && message!.getBoundingClientRect().top < bounds.top) return outerReadingTarget(footer);
      }
      if (target === message && pending && anchor?.reading && node!.contains(anchor.title)) {
        const previous = anchor.title.getBoundingClientRect();
        if (previous.height > 0 && previous.bottom > bounds.top && previous.top < bounds.bottom) return anchor.title;
      }
      // A trailing fragment above the reading band belongs to the preceding
      // message. Otherwise keep the paragraph/row the reader is looking at.
      const clippedFragment = !target.matches('tr') && rect.top < bounds.top && rect.bottom < bounds.top + 40;
      if ((!target.matches('p, pre, li, tr') || clippedFragment) && pending && message
        && message.getBoundingClientRect().top < bounds.top) return outerReadingTarget(nextVisibleMessage() ?? target);
      return outerReadingTarget(target);
    };
    const center = bounds.top + bounds.height / 2;
    for (const y of band === 'center' ? [center] : [bounds.top + 12, bounds.top + 40, center]) {
      let shell: HTMLElement | undefined;
      for (const x of [bounds.left + bounds.width / 2, bounds.left + 96, bounds.left + bounds.width / 3]) {
        const hit = node.ownerDocument.elementFromPoint(x, y);
        const target = hit?.closest<HTMLElement>(
          '.flower-activity-inline-button, .flower-tool-sequence-toggle, .flower-turn-summary-button, [data-flower-text-offset], [data-flower-message-id] p, [data-flower-message-id] pre, [data-flower-message-id] li, [data-flower-message-id] tr, [data-parent-event], [data-flower-message-id]');
        if (target && node.contains(target) && target.getBoundingClientRect().height > 0) {
          if (target.matches('[data-flower-message-id]')) { shell ??= target; continue; }
          return resolveTarget(target);
        }
      }
      if (shell) return resolveTarget(shell);
    }
    if (band === 'center') return;
    return [...node.querySelectorAll<HTMLElement>('[data-flower-reading-node]')].find(row => {
      const rect = row.getBoundingClientRect();
      return rect.height > 0 && rect.top >= bounds.top && rect.top < bounds.bottom;
    });
  };
  // Hold positions within the scrollport. A floating window or pane can
  // translate on screen while its contents remain completely still.
  const anchorOffset = (title: HTMLElement) => title.getBoundingClientRect().top - node!.getBoundingClientRect().top;
  const readingAnchor = (title: HTMLElement) => {
    const fallbacks: { title: HTMLElement; top: number }[] = [];
    // A group header can move to its canonical first item when history is
    // completed. Keep independent visible rows as well as ancestor shells.
    const bounds = node!.getBoundingClientRect();
    if (node?.ownerDocument) {
      for (const y of [bounds.top + 40, bounds.top + bounds.height / 2, bounds.bottom - 40]) {
        const hit = node.ownerDocument.elementFromPoint(bounds.left + bounds.width / 2, y);
        const row = hit?.closest<HTMLElement>('[data-flower-row-message-id], [data-parent-event], [data-flower-reading-node]');
        if (row && node.contains(row) && !row.contains(title) && row.getBoundingClientRect().height > 0
          && !fallbacks.some(value => value.title === row)) fallbacks.push({ title: row, top: row.getBoundingClientRect().top - bounds.top });
      }
    }
    for (let parent = title.parentElement; parent && parent !== node; parent = parent.parentElement) {
      if (parent.matches('[data-flower-row-message-id], [data-flower-message-id], [data-parent-event], .flower-history-message, [data-flower-reading-node]')) {
        fallbacks.push({ title: parent, top: parent.getBoundingClientRect().top - bounds.top });
      }
    }
    const turnHeaderID = title.closest<HTMLElement>('[data-flower-turn-header]')?.dataset.flowerTurnHeader;
    const message = title.closest<HTMLElement>('[data-flower-message-id]');
    const tag = title.tagName?.toLowerCase();
    // Markdown completion may replace its DOM while extending the same source
    // prefix. Keep the position of this body element within its message.
    // A hit between paragraphs can land on the message itself. Its shell
    // changes when the answer leaves the process, but its identity does not.
    const part = message && tag && /^(p|pre|li|tr)$/.test(tag)
      ? { tag, index: [...message.querySelectorAll(tag)].indexOf(title) } : undefined;
    const bodyTarget = message?.dataset.flowerMessageId && (message === title || part)
      ? { messageID: message.dataset.flowerMessageId, part } : undefined;
    const textOffset = message?.dataset.flowerMessageId && title.dataset.flowerTextOffset !== undefined
      ? { messageID: message.dataset.flowerMessageId, offset: title.dataset.flowerTextOffset } : undefined;
    return { title, top: title.getBoundingClientRect().top - bounds.top, activated: true, reading: true, fallbacks, turnHeaderID, bodyTarget, textOffset };
  };
  const restoreConnectedAnchor = () => {
    if (!anchor || !node) return false;
    if (anchor.title.isConnected && node.contains(anchor.title) && anchor.title.getBoundingClientRect().height !== 0) return true;
    if (anchor.textOffset) {
      const { messageID, offset } = anchor.textOffset;
      const title = node.querySelector<HTMLElement>(`[data-flower-message-id="${CSS.escape(messageID)}"] [data-flower-text-offset="${CSS.escape(offset)}"]`);
      if (title && title.getBoundingClientRect().height > 0) { anchor.title = title; return true; }
    }
    // A folded summary moves to the canonical first row as pages arrive.
    // Its turn identity, unlike that temporary DOM node, remains stable.
    if (anchor.turnHeaderID) {
      const header = [...node.querySelectorAll<HTMLElement>('[data-flower-turn-header]')]
        .find(element => element.dataset.flowerTurnHeader === anchor!.turnHeaderID);
      const title = header?.querySelector<HTMLElement>('.flower-turn-summary-button') ?? header;
      if (title && title.getBoundingClientRect().height > 0) { anchor.title = title; return true; }
    }
    if (anchor.bodyTarget) {
      const { messageID, part } = anchor.bodyTarget;
      const message = [...node.querySelectorAll<HTMLElement>('[data-flower-message-id]')]
        .find(element => element.dataset.flowerMessageId === messageID);
      const title = part ? message?.querySelectorAll<HTMLElement>(part.tag)[part.index] : message;
      if (title && title.getBoundingClientRect().height > 0) { anchor.title = title; return true; }
    }
    const fallback = anchor.fallbacks?.find(value => value.title.isConnected && node!.contains(value.title) && value.title.getBoundingClientRect().height > 0);
    if (fallback) { anchor = { ...anchor, ...fallback }; return true; }
    clearAnchor();
    return false;
  };
  const captureReadingAnchor = () => {
    if (!node?.ownerDocument || canTrackTail() || anchor && !anchor.reading) return;
    const title = visibleReadingTarget() ?? disclosureHold()?.title;
    if (title) anchor = readingAnchor(title);
  };
  const startFollowing = () => {
    setStartSpace(0);
    if (followedAnswer) followedAnswer.top = undefined;
    setHold(undefined);
    downwardInspection = undefined;
    replyPosition = undefined;
    setStreamingTailSpace(0);
    clearAutomaticFold();
    clearHistoryWheel();
    clearAnchor();
    endUserScroll();
    cancelScheduledScroll();
    cancelSmoothScroll();
    immediateTail = true;
    intent.follow();
    trace('follow');
    // Changing intent does not need synchronous geometry. The scheduled
    // tail/layout pass publishes current extents before the next paint.
    updateTailDistance(Math.max(0, knownScrollHeight - readingTailSpace - knownViewportHeight) - knownScrollTop);
  };
  const distanceToLatest = () => node
    ? Math.max(0, node.scrollHeight - readingTailSpace - node.clientHeight) - node.scrollTop : 0;
  const latestVisible = () => {
    const missingPage = !(options.canFollowLatest?.() ?? true);
    if (!followingLatest() || awaitingReturn()) return awayFromTail() || missingPage;
    return Boolean(hold()) && (!nearBottom() || missingPage);
  };
  const cancelScheduledScroll = () => { pendingScroll = undefined; };
  const cancelSmoothScroll = () => {
    smoothScroll = undefined;
    growthScroll = undefined;
    growthScrollEvent = false;
  };
  const stopFollowing = () => {
    if (followedAnswer) followedAnswer.top = undefined;
    replyPosition = undefined;
    clearAutomaticFold();
    downwardInspection = undefined;
    intent.read();
    setStreamingTailSpace(0);
    if (retainedTail?.retry && node) {
      const top = node.scrollTop;
      captureReadingAnchor();
      releaseTailExtent();
      preserveReadingRange(top);
      if (node.scrollTop !== top) setScrollTop(node, top);
    }
    trace('pause');
    cancelScheduledScroll();
    cancelSmoothScroll();
    updateTailDistance(distanceToLatest());
  };
  const setScrollTop = (target: HTMLDivElement, scrollTop: number) => {
    target.scrollTop = scrollTop;
    knownScrollTop = target.scrollTop;
    measuredViewport = true;
    // Our own position writes cannot count as user scrolling.
    if (userScroll) userScroll.top = knownScrollTop;
  };
  const advanceReadingAnchor = (delta: number) => {
    if (!anchor?.reading || !delta) return;
    if (delta < 0 && pendingHistoryWheel) {
      const native = Math.min(-delta, nativeHistoryWheel);
      nativeHistoryWheel -= native;
      pendingHistoryWheel = Math.max(0, pendingHistoryWheel + delta + native);
    }
    anchor.top -= delta;
    for (const fallback of anchor.fallbacks ?? []) fallback.top -= delta;
  };
  const interruptForReading = () => {
    if (!disclosureHold()?.closing) setHold(undefined);
    clearAnchor();
    stopFollowing();
    options.onUserInteraction?.();
  };
  const reachesContractedTail = (input: ScrollInput, top: number, height: number, viewport: number) =>
    height - viewport < input.height - input.viewportHeight && input.direction >= 0 && top > input.top
    && Math.abs(height - readingTailSpace - viewport - top) <= 1
    && (input.wheelEnd === undefined || top <= input.wheelEnd + 1);
  const canResume = () => !options.preparing?.() && !hasTranscriptSelection() && (options.canFollowLatest?.() ?? true);
  const resumeAtTail = () => {
    if (!canResume()) return;
    downwardInspection = undefined;
    if (readingTailSpace) {
      // The browser can reach its limit beyond the content edge. Reclaim
      // the anchor's space through the same motion as an explicit Latest.
      scrollToBottom({ smooth: true });
      return;
    }
    setHold(undefined);
    clearAnchor();
    clearAutomaticFold();
    intent.follow();
    trace('returned to tail');
    scheduleLayout();
  };
  // The browser may move before wheel dispatch or before the next layout.
  // Replacing rows can clamp the offset and restore the entire scroll range
  // between samples. In either order only attribute the distance an upward
  // wheel can explain, allowing for rounding to a native pixel.
  const nativeTravel = (from: number, previousEdge: number, top: number, edge: number, direction: number, upwardPixels?: number) => {
    if (top > from) return direction >= 0 ? top - from : 0;
    if (direction > 0 || top === from) return 0;
    // scrollHeight and clientHeight round independently. A native limit of
    // 659.5 and a half-pixel move away from 660 can report identical metrics.
    // In that one-pixel band ask the browser if the old offset is reachable.
    // Restore real input synchronously, before any paint or scroll event.
    let reachable = Math.min(from, edge);
    if (node && typeof node.scrollTo === 'function' && Math.abs(edge - top) < 1) {
      node.scrollTo({ top: from, behavior: 'instant' });
      reachable = node.scrollTop;
      if (reachable !== top) node.scrollTo({ top, behavior: 'instant' });
    }
    if (top >= reachable) return 0;
    const delta = top - reachable;
    // A subpixel wheel alone cannot explain a whole range being removed
    // and restored between samples. Preserve momentum on stable content.
    if (upwardPixels !== undefined && (publicationPending || edge < previousEdge || upwardPixels < 1) && -delta > upwardPixels + 1) return 0;
    return delta;
  };
  const acceptNativeReadingScroll = (scrollTop: number) => {
    // Check before layout writes too, since ResizeObserver may beat scroll.
    if (userScroll?.pending && node) {
      const travel = nativeTravel(userScroll.top, userScroll.height - userScroll.viewportHeight, scrollTop,
        node.scrollHeight - node.clientHeight, userScroll.direction, userScroll.upwardPixels);
      if (!travel) {
        // A real wheel step may still follow the native clamp.
        if (scrollTop < userScroll.top && userScroll.direction <= 0) {
          userScroll.top = scrollTop;
          knownScrollTop = scrollTop;
        }
        return;
      }
      userScroll.pending = false;
      userScroll.moved = true;
      // Only the step from the reachable edge belongs to the reader, even
      // if the clamp and the wheel arrived as one native scroll event.
      userScroll.top = scrollTop - travel;
      knownScrollTop = scrollTop;
      const current = gesture();
      if (current) current.scrolled = true;
      const snapshot = userScroll.snapshot;
      const inspectingDown = userScroll.direction > 0 && followingLatest() ? disclosureHold()?.title : undefined;
      interruptForReading();
      downwardInspection = inspectingDown;
      if (snapshot) {
        anchor = snapshot;
        advanceReadingAnchor(travel);
      } else captureReadingAnchor();
      return;
    }
    // Only confirmed travel may advance a reading anchor. A clamp during
    // replacement must leave the wheel eligible for no-movement expiry.
    if (!node || !userScroll || userScroll.pending || !anchor?.reading) return;
    const delta = scrollTop - knownScrollTop;
    // Scroll and before-paint layout may arrive in either order. Consume native
    // movement before either updates the baseline, even when offscreen content
    // changes the scroll range. Tail-follow admission remains a separate check.
    if (delta && (userScroll.direction === 0 || Math.sign(delta) === Math.sign(userScroll.direction))) {
      advanceReadingAnchor(delta);
      knownScrollTop = scrollTop;
      userScroll.moved = true;
    }
  };
  // Scrollbar jumps, focus and selection autoscroll need no preceding input
  // event. A pre-paint layout may see the new offset before scroll does. A
  // non-contracting range rules out clamping, and our writes update the sample.
  const acceptNativeJump = (top: number, height: number, viewport: number) => {
    if (userScroll || !anchor?.reading || top === knownScrollTop
      || height < knownScrollHeight || viewport !== knownViewportHeight) return false;
    advanceReadingAnchor(top - knownScrollTop);
    knownScrollTop = top;
    return true;
  };
  const setReadingTailSpace = (height: number) => {
    if (height === readingTailSpace) return;
    readingTailSpace = height;
    const extent = readingTailSpace + streamingTailSpace;
    if (extent) node?.style.setProperty('--flower-reading-tail-space', `${extent}px`);
    else node?.style.removeProperty('--flower-reading-tail-space');
  };
  const setStreamingTailSpace = (height: number) => {
    if (height === streamingTailSpace) return;
    streamingTailSpace = height;
    const extent = readingTailSpace + streamingTailSpace;
    if (extent) node?.style.setProperty('--flower-reading-tail-space', `${extent}px`);
    else node?.style.removeProperty('--flower-reading-tail-space');
  };
  const measureAnswerShift = (target: HTMLDivElement, tracking: boolean, frame: boolean) => {
    if (!followedAnswer || !tracking) {
      if (followedAnswer) followedAnswer.top = undefined;
      return;
    }
    const bounds = followedAnswer.element.getBoundingClientRect();
    if (!bounds.height) return;
    const top = bounds.top - target.getBoundingClientRect().top + target.scrollTop - startSpace;
    const previous = followedAnswer.top;
    let segment = followedAnswer.element.querySelector?.('.flower-chat-md-content')?.lastElementChild ?? undefined;
    while (segment && !segment.firstElementChild) segment = segment.previousElementSibling ?? undefined;
    const inset = segment ? segment.getBoundingClientRect().top - bounds.top : 0;
    const reflow = segment && segment === followedAnswer.segment ? Math.min(0, inset - (followedAnswer.inset ?? inset)) : 0;
    followedAnswer.segment = segment;
    followedAnswer.inset = inset;
    if (previous === undefined || target.clientWidth !== knownViewportWidth || immediateTail) {
      followedAnswer.fraction = 0;
      followedAnswer.top = top;
      return;
    }
    const offset = growthScroll?.position ?? knownScrollTop;
    const available = startSpace + Math.max(0, target.scrollHeight - target.clientHeight - offset);
    if (top > previous + available && !automaticFold) {
      if (frame) followedAnswer.top = top;
      else scheduleLayout();
      return 0;
    }
    const shift = Math.min(top - previous + reflow, available);
    followedAnswer.top = Math.min(top, previous + available);
    const correction = shift > 0 ? -Math.min(startSpace, shift) : Math.max(0, -shift - offset);
    if (correction) setStartSpace(startSpace + correction);
    return shift + correction;
  };
  const advanceGrowth = (timestamp: number) => {
    if (!growthScroll || !node) return;
    if (userScroll?.pending) {
      acceptNativeReadingScroll(node.scrollTop);
      if (userScroll?.pending) { requestFrame(); return; }
    }
    const motion = growthScroll;
    if (!motion) return;
    if (!canTrackTail() || !(options.canFollowLatest?.() ?? true) || options.preparing?.()) {
      growthScroll = undefined;
      return;
    }
    const interval = Math.max(0, timestamp - (motion.timestamp ?? timestamp));
    const elapsed = Math.min(32, interval, motion.frameInterval ?? 1000 / 60);
    if (interval > 0) motion.frameInterval = interval;
    motion.timestamp = timestamp;
    const remaining = motion.bottom - motion.position;
    // Sample once per frame, regardless of how many resize notifications ran.
    // Two successive advances distinguish a stream from a single large burst.
    const sample = motion.sample;
    if (!sample || motion.bottom < sample.bottom) {
      motion.sample = { bottom: motion.bottom, time: timestamp, distance: 0, duration: 0, speed: 0 };
    } else if (motion.bottom > sample.bottom && timestamp > sample.time) {
      // Average over both intervals so alternating packet sizes do not
      // accumulate lag. Keep an isolated large insertion on the burst curve.
      const distance = Math.min(motion.bottom - sample.bottom, Math.max(96, knownViewportHeight / 4));
      const duration = timestamp - sample.time;
      const speed = sample.duration ? (sample.distance + distance) / (sample.duration + duration) : 0;
      motion.sample = { bottom: motion.bottom, time: timestamp, distance, duration, speed };
    }
    const speedLimit = Math.max(GROWTH_SPEED_PX_PER_MS, remaining / GROWTH_BACKLOG_MS, motion.velocity);
    const response = motion.send ? SEND_RESPONSE_MS : motion.response;
    const decay = Math.exp(-elapsed / response);
    const slope = remaining / response - motion.velocity;
    const step = remaining - (remaining + slope * elapsed) * decay;
    // Match sustained growth with a little headroom to retire the initial lag.
    // Ease out over the last frames even if the stream stops abruptly.
    const tracking = Math.min(remaining / 2, (motion.sample?.speed ?? 0) * elapsed * 1.25);
    motion.position += Math.min(remaining, Math.max(tracking, Math.min(speedLimit * elapsed, step)));
    motion.velocity = Math.min(speedLimit, (motion.velocity + slope * elapsed / response) * decay);
    if (options.reducedMotionPreferred() || motion.bottom - motion.position <= 1) {
      motion.position = motion.bottom;
      growthScroll = undefined;
    }
    if (motion.position !== knownScrollTop) {
      // Deliver the last rounded-pixel event even if the fractional motion
      // settles on a later frame without another native scroll event.
      growthScrollEvent = Boolean(growthScroll && motion.bottom - motion.position > 1);
      setScrollTop(node, motion.position);
    }
    updateTailDistance(motion.bottom - motion.position);
    if (growthScroll) requestFrame();
  };
  const preserveReadingRange = (top: number, extend = Boolean(anchor)) => {
    const content = node?.firstElementChild;
    if (!node || !content) return;
    // scrollHeight includes unused viewport space. Once older rows are
    // prepended, that space disappears and the browser clamps an otherwise
    // correct anchor offset. Keep only the trailing room needed at this
    // reading position; release it when it leaves view or new text fills it.
    const extent = content.getBoundingClientRect().bottom - node.getBoundingClientRect().top
      - node.clientTop + node.scrollTop + (parseFloat(getComputedStyle(node).paddingBottom) || 0);
    const needed = Math.max(0, Math.ceil(top + node.clientHeight - extent));
    setReadingTailSpace(extend ? needed : Math.min(readingTailSpace, needed));
  };
  // Resize, tail-follow, smooth scrolling and disclosure anchoring share one
  // read/write pass. Notifications never cancel and restart the frame deadline.
  const layout = (timestamp: number, notify = true, advanceInput = false) => {
    layoutDirty = false;
    if (notify) layoutNotificationPending = false;
    const target = node;
    if (!target) return;
    if (retainedTail) {
      const { retry } = retainedTail;
      if (retry ? target.clientWidth !== retry.viewportWidth || target.scrollHeight > retry.scrollHeight : !userScroll) {
        releaseTailExtent();
      }
    }
    if (options.preparing?.()) { clearAutomaticFold(); setReadingTailSpace(0); }
    const press = gesture();
    if (press && !press.target.isConnected) finishGesture();
    // A mouse release outside this document may not deliver pointerup or
    // click. The browser still clears :active. Keep the normal click frame,
    // but never wait indefinitely on a possible scrollbar drag.
    else if (press?.mouse && !releaseFrame && !press.target.matches(':active')) scheduleGestureRelease();
    const held = disclosureHold();
    if (held && (!target.contains(held.title) || !held.title.isConnected)) releaseHold();
    else if (held && !gesture() && followingLatest() && !awaitingReturn() && canResume()) {
      // A preview can become a full turn without an animation callback.
      // Use measured geometry so a short expansion cannot hide the new row
      // under the composer. Keep longer details readable until new output.
      const gap = distanceToLatest();
      const fits = !held.closing && gap > 1 && gap <= nearBottomThreshold && gap <= anchorOffset(held.title);
      if (!held.published && !fits) held.release = undefined;
      else {
        // Give the control one motion interval of stable hit testing. More
        // output never restarts the interval or changes the destination.
        held.release ??= createFlowerLayoutMotion(FLOWER_TRANSCRIPT_SCROLL_TO_LATEST_MS);
        if (held.closing || options.reducedMotionPreferred() || held.release(advanceInput ? timestamp : undefined) >= 1) releaseHold();
        else scheduleLayout();
      }
    }
    if (downwardInspection && !target.contains(downwardInspection)) downwardInspection = undefined;
    let scrollTop = target.scrollTop;
    if (!measuredViewport) { knownScrollTop = scrollTop; measuredViewport = true; }
    acceptNativeReadingScroll(scrollTop);
    if (userScroll?.pending && canTrackTail()) {
      // Let the browser perform the wheel default action before writing a
      // new offset. Keep the in-flight animation and its pending destination.
      scheduleLayout();
      return;
    }
    // Sample native travel while the previous range still exists. An early
    // pass waiting for input must leave the range intact for the next pass.
    if (retainedTail && !retainedTail.retry) {
      releaseTailExtent();
      const releasedTop = target.scrollTop;
      if (releasedTop < scrollTop) {
        // This synchronous clamp is layout, even before scrollend. A later
        // scroll event must not move the same paragraph a second time.
        knownScrollTop = releasedTop;
        if (userScroll) userScroll.top = Math.min(userScroll.top, releasedTop);
      }
      scrollTop = releasedTop;
    }
    let scrollHeight = target.scrollHeight;
    const viewportHeight = target.clientHeight;
    const jumped = acceptNativeJump(scrollTop, scrollHeight, viewportHeight);
    // An offscreen fold can move the anchor before the scroll event arrives.
    // Check the native destination before correcting the anchor's position.
    if (anchor && userScroll && reachesContractedTail(userScroll, scrollTop, scrollHeight, viewportHeight)) resumeAtTail();
    restoreConnectedAnchor();
    const viewportWidth = target.clientWidth;
    const anchorDelta = anchor ? anchorOffset(anchor.title) - anchor.top : 0;
    const request = canTrackTail() ? pendingScroll : undefined;
    if (request) pendingScroll = undefined;
    const live = Boolean(options.smoothContentGrowth && (options.liveContentGrowing?.() ?? true));
    // A send can simultaneously add a row and release several composer lines.
    // Use the net distance to the measured bottom, including pre-paint resizes.
    const sending = request?.send || growthScroll?.send || smoothScroll?.send;
    const contracting = viewportHeight < knownViewportHeight && options.paceViewportContraction?.();
    const paceGrowth = sending || live || lastLayoutLive || request?.arrival || growthScroll || contracting;
    const previousNaturalHeight = knownNaturalScrollHeight;
    const tracking = canTrackTail() && (options.canFollowLatest?.() ?? true) && !options.preparing?.() && !presentationHidden;
    const priorStart = startSpace;
    if (followedAnswer && (!target.contains(followedAnswer.element) || followedAnswer.current && !untrack(followedAnswer.current))) followedAnswer = undefined;
    if (startSpace && (options.preparing?.() || viewportWidth !== knownViewportWidth || !followedAnswer)) {
      setStartSpace(0);
      scrollHeight = target.scrollHeight;
    } else if (startSpace && scrollHeight > viewportHeight && !automaticFold && tracking) {
      setStartSpace(Math.max(0, startSpace - Math.max(0, scrollHeight - viewportHeight - readingTailSpace)));
      scrollHeight = target.scrollHeight;
    }
    const beforeSpace = startSpace;
    const answerShift = measureAnswerShift(target, tracking && !sending && !smoothScroll && !request?.smooth
      && (live || lastLayoutLive || Boolean(automaticFold) || readingTailSpace > 0), advanceInput);
    if (startSpace !== beforeSpace) scrollHeight = target.scrollHeight;
    const shift = answerShift === undefined ? 0 : answerShift - Math.min(priorStart - beforeSpace, growthScroll?.position ?? knownScrollTop);
    const unanchoredFold = automaticFold && answerShift === undefined;
    const naturalDelta = scrollHeight - readingTailSpace - streamingTailSpace - previousNaturalHeight - Math.round(shift);
    if (growthScroll && shift) {
      growthScroll.position += shift;
      growthScroll.bottom += shift;
      if (growthScroll.sample) growthScroll.sample.bottom += shift;
    }
    if (answerShift !== undefined) {
      setStreamingTailSpace(0);
      scrollHeight = target.scrollHeight;
    } else if (streamingTailSpace && (options.reducedMotionPreferred() || viewportWidth !== knownViewportWidth || viewportHeight !== knownViewportHeight
      || !tracking || automaticFold)) {
      setStreamingTailSpace(0);
      scrollHeight = target.scrollHeight;
    } else if (streamingTailSpace && naturalDelta > 0) {
      setStreamingTailSpace(Math.max(0, streamingTailSpace - naturalDelta));
      scrollHeight = target.scrollHeight;
    } else if (live && !immediateTail && !request?.smooth && !smoothScroll && tracking && !automaticFold && !options.reducedMotionPreferred()
      && viewportWidth === knownViewportWidth && viewportHeight === knownViewportHeight
      && Math.abs(Math.max(0, previousNaturalHeight - viewportHeight - knownScrollTop)) <= nearBottomThreshold
      && naturalDelta < 0 && streamingTailSpace - naturalDelta <= nearBottomThreshold) {
      setStreamingTailSpace(streamingTailSpace - naturalDelta);
      scrollHeight = target.scrollHeight;
    }
    // A single screen-sized batch of new tool titles can arrive between two
    // paints. Reveal it like a send, without restarting continuous growth.
    const revealBatch = request?.send || request?.arrival && !growthScroll && !smoothScroll;
    if (options.preparing?.() || unanchoredFold || presentationHidden) cancelSmoothScroll();
    else if ((request?.smooth || revealBatch && scrollHeight - viewportHeight - scrollTop > viewportHeight) && !options.reducedMotionPreferred()) {
      growthScroll = undefined;
      smoothScroll = { progress: createFlowerLayoutMotion(FLOWER_TRANSCRIPT_SCROLL_TO_LATEST_MS), startTop: scrollTop, send: request.send };
    }
    let nextTop = scrollTop + anchorDelta;
    if (disclosureHold()?.closing || anchor?.range === 'content') {
      const position = Math.min(Math.max(0, scrollHeight - viewportHeight), Math.max(0, nextTop));
      if (anchor) anchor.top += nextTop - position;
      nextTop = position;
    } else if (answerShift !== undefined && followedAnswer) {
      replyPosition = undefined;
      const position = growthScroll?.position ?? knownScrollTop + shift + (followedAnswer.fraction ?? 0);
      const naturalBottom = scrollHeight - readingTailSpace - viewportHeight;
      const resized = !automaticFold && (live || !lastLayoutLive) && viewportHeight !== knownViewportHeight;
      const needed = resized || position <= 0 ? 0 : Math.max(0, Math.round(position - naturalBottom));
      if (needed && scrollHeight === viewportHeight && target.firstElementChild) preserveReadingRange(position, true);
      else setReadingTailSpace(needed);
      scrollHeight = target.scrollHeight;
      const fraction = position - (scrollHeight - viewportHeight);
      followedAnswer.fraction = Math.abs(fraction) < 1 ? fraction : 0;
    } else if (replyPosition && canTrackTail()) {
      const naturalBottom = scrollHeight - readingTailSpace - viewportHeight;
      // Publishing a mixed turn can remove space above the visible answer.
      // Preserve its screen coordinate, not the pre-publication scrollTop.
      // Native range clamping may have happened before this layout pass.
      const visible = replyPosition.visible;
      if (visible && !target.contains(visible.element)) replyPosition.visible = undefined;
      else if (visible && naturalBottom < replyPosition.top) {
        const top = scrollTop + anchorOffset(visible.element) - visible.offset;
        replyPosition.top = Math.min(replyPosition.top, Math.max(naturalBottom, top));
      }
      const needed = Math.max(0, replyPosition.top - naturalBottom);
      if (target.clientWidth !== replyPosition.width || automaticFold || options.preparing?.() || needed > nearBottomThreshold || naturalBottom > replyPosition.originalBottom) replyPosition = undefined;
      setReadingTailSpace(replyPosition ? needed : 0);
      scrollHeight = target.scrollHeight;
    } else if (!smoothScroll && (readingTailSpace || anchor && nextTop > Math.max(0, scrollHeight - viewportHeight))) {
      if (canTrackTail()) setReadingTailSpace(0);
      else preserveReadingRange(nextTop);
      scrollHeight = target.scrollHeight;
    }
    // A final answer can remove both the process gap and the streaming
    // margin. Retire a streaming spacer on our own frames even without
    // another resize. A reply anchor on its own keeps a short answer and
    // its preceding question stationary until subsequent content grows.
    if (!live && canTrackTail() && !smoothScroll && !gesture() && !options.preparing?.()
      && (options.canFollowLatest?.() ?? true) && streamingTailSpace) {
      const extent = streamingTailSpace + readingTailSpace;
      if (!settle) settle = { extent, progress: createFlowerLayoutMotion(200) };
      const fraction = options.reducedMotionPreferred() || presentationHidden ? 1 : settle.progress(advanceInput ? timestamp : undefined);
      if (fraction > 0) {
        replyPosition = undefined;
        setReadingTailSpace(0);
        setStreamingTailSpace(Math.min(extent, settle.extent * (1 - fraction)));
        scrollHeight = target.scrollHeight;
      }
      if (streamingTailSpace || readingTailSpace) { layoutDirty = true; requestFrame(); }
      else settle = undefined;
    } else settle = undefined;
    if (canTrackTail() && (options.canFollowLatest?.() ?? true)) {
      // The temporary spacer can overlap a descendant's overflow. Measure
      // the unpadded edge once, before choosing a direction, then retain only
      // the room needed to keep the original position through this paint.
      if (smoothScroll && readingTailSpace && request) {
        const extent = readingTailSpace;
        setReadingTailSpace(0);
        scrollHeight = target.scrollHeight;
        if (scrollHeight - viewportHeight < scrollTop) {
          setReadingTailSpace(extent);
          const padded = target.scrollHeight;
          smoothScroll.overlap = Math.max(0, extent - (padded - scrollHeight));
          scrollHeight = padded;
          if (target.scrollTop !== scrollTop) setScrollTop(target, scrollTop);
        } else if (smoothScroll.send) smoothScroll = undefined;
      }
      const returningWithSpace = Boolean(smoothScroll && readingTailSpace);
      const space = returningWithSpace ? Math.max(0, readingTailSpace - (smoothScroll?.overlap ?? 0)) : 0;
      const bottom = Math.max(0, scrollHeight - space - viewportHeight);
      if (returningWithSpace && smoothScroll?.send && bottom >= scrollTop) smoothScroll = undefined;
      if (smoothScroll && !options.reducedMotionPreferred()) {
        const progress = smoothScroll.progress(advanceInput ? timestamp : undefined);
        nextTop = smoothScroll.startTop + (bottom - smoothScroll.startTop) * progress;
        if (bottom >= smoothScroll.startTop) nextTop = Math.max(scrollTop, nextTop);
        if (progress >= 1) smoothScroll = undefined;
      } else {
        smoothScroll = undefined;
        const from = answerShift !== undefined ? (growthScroll?.position ?? knownScrollTop + shift) : scrollTop;
        const growth = scrollHeight - knownScrollHeight - shift;
        const tolerance = shift ? 1 : 0;
        const growing = viewportWidth === knownViewportWidth && (contracting || growth > tolerance || growthScroll && growth >= -tolerance);
        const animateGrowth = paceGrowth && (!settle || replyPosition) && !unanchoredFold && !presentationHidden && !options.preparing?.()
          && !options.reducedMotionPreferred() && bottom > from && (sending || !immediateTail && growing);
        if (animateGrowth) {
          // A shorter published row can clamp native scrollTop before the
          // retained tail is installed. Restore the in-flight position now.
          nextTop = Math.max(from, replyPosition?.top ?? 0);
          if (growthScroll) {
            if (bottom > growthScroll.bottom) growthScroll.response = GROWTH_RESPONSE_MS;
            growthScroll.bottom = bottom;
          } else growthScroll = { bottom, position: nextTop, velocity: 0, response: LINE_RESPONSE_MS, send: sending, timestamp: sending ? timestamp : undefined };
        } else { growthScroll = undefined; nextTop = bottom; }
      }
      // Explicit return may animate through retained reading room. Release it
      // only at the destination, so removing it cannot clamp an animation.
      if (returningWithSpace && !smoothScroll) {
        setReadingTailSpace(0);
        scrollHeight = target.scrollHeight;
        if (growthScroll) growthScroll.bottom = Math.max(0, scrollHeight - viewportHeight);
        else nextTop = Math.max(0, scrollHeight - viewportHeight);
      }
    }
    expireWaitingWheel();
    if (pendingHistoryWheel && anchor?.reading && !canTrackTail() && nextTop > 0) {
      historyWheelTimestamp ??= timestamp;
    } else historyWheelTimestamp = undefined;
    if (advanceInput && historyWheelTimestamp !== undefined && anchor) {
      // Use elapsed time even on a busy frame, but never spend more than half
      // the original wheel distance in one paint while easing is enabled.
      const elapsed = Math.max(0, timestamp - historyWheelTimestamp);
      const amount = options.reducedMotionPreferred() || pendingHistoryWheel <= 1 ? pendingHistoryWheel
        : Math.min(historyWheelStepLimit, pendingHistoryWheel * (1 - Math.exp(-elapsed / 44)));
      const consumed = Math.min(nextTop, amount);
      nextTop -= consumed;
      pendingHistoryWheel -= consumed;
      anchor.top += consumed;
      for (const fallback of anchor.fallbacks ?? []) fallback.top += consumed;
      historyWheelTimestamp = timestamp;
    }
    if (nextTop !== scrollTop) setScrollTop(target, nextTop);
    // Record a native clamp even when the fold already placed us at the
    // compensated offset. The next expansion must not consume it as travel.
    else if (!userScroll) knownScrollTop = scrollTop;
    if (jumped && !pendingHistoryWheel) captureReadingAnchor();
    if (automaticFold && !automaticFold()) clearAutomaticFold();
    if (viewportHeight !== knownViewportHeight || viewportWidth !== knownViewportWidth || scrollHeight < knownScrollHeight
      || !live || canTrackTail() || streamingTailSpace || readingTailSpace) forgetEdge();
    else if (scrollHeight > knownScrollHeight && knownScrollHeight > viewportHeight && paintedEdge === undefined) {
      paintedEdge = knownScrollHeight - viewportHeight;
      edgeFrame = options.requestAnimationFrame(forgetEdge);
    }
    lastLayoutLive = live;
    knownScrollHeight = scrollHeight;
    knownNaturalScrollHeight = scrollHeight - readingTailSpace - streamingTailSpace;
    knownViewportHeight = viewportHeight;
    knownViewportWidth = viewportWidth;
    publicationPending = false;
    immediateTail = presentationHidden;
    updateTailDistance(Math.max(0, scrollHeight - readingTailSpace - viewportHeight) - nextTop);
    if (notify) options.onLayout?.();
    // Reading anchors survive asynchronous Markdown, images and page decoration.
    // Only an active disclosure animation needs frame polling.
    if (anchor?.finished) {
      anchor.finished = false;
      anchor.reading = true;
    }
    if (gesture() || anchor && !anchor.reading || smoothScroll || growthScroll || pendingHistoryWheel && anchor?.reading && nextTop > 0) requestFrame();
  };
  const requestFrame = () => {
    if (!layoutFrame && !presentationHidden) layoutFrame = options.requestAnimationFrame(timestamp => {
      layoutFrame = 0;
      if (layoutDirty || gesture() || anchor && !anchor.reading || smoothScroll || pendingHistoryWheel && anchor?.reading && node && node.scrollTop > 0) layout(timestamp, true, true);
      else if (layoutNotificationPending) {
        layoutNotificationPending = false;
        options.onLayout?.();
      }
      advanceGrowth(timestamp);
    });
  };
  const scheduleLayout = () => {
    layoutDirty = true;
    layoutNotificationPending = true;
    requestFrame();
  };
  const flushLayout = (notify = true) => {
    // Before-paint correction must not cancel the scheduled readiness and
    // history-demand notification owned by the normal layout pass.
    if (notify) layoutFrame = clearFrame(layoutFrame);
    layout(performance.now(), notify);
  };
  const scrollToBottom = (scrollOptions: FlowerTailScrollOptions = {}, requested?: () => boolean) => {
    if (requested && !requested()) return;
    if (!node || !(options.canFollowLatest?.() ?? true)) return;
    // Publication can beat the default wheel action. Recheck ownership after
    // the existing input frame resolves, even with reduced motion enabled.
    if (requested && userScroll?.pending) {
      userScroll.onNoMovement = () => scrollToBottom(scrollOptions, requested);
      return;
    }
    releaseTailExtent();
    if (scrollOptions.send && !scrollOptions.reveal && followingLatest() && (pendingScroll?.send || smoothScroll?.send || growthScroll)) {
      // Steer an in-flight reply without discarding its current velocity.
      if (growthScroll) growthScroll.send = true;
      scheduleLayout();
      return;
    }
    startFollowing();
    if ((scrollOptions.smooth || scrollOptions.send) && !options.reducedMotionPreferred()) {
      const reveal = scrollOptions.reveal;
      if (reveal && node.contains(reveal.element) && !presentationHidden && !options.preparing?.()) {
        const bottom = node.scrollHeight - readingTailSpace - node.clientHeight;
        if (reveal.from > bottom) preserveReadingRange(reveal.from, true);
        const visible = node.scrollTop + reveal.element.getBoundingClientRect().bottom - node.getBoundingClientRect().bottom;
        setScrollTop(node, Math.max(reveal.from, Math.ceil(visible)));
      }
      pendingScroll = { send: scrollOptions.send, smooth: scrollOptions.smooth || Boolean(reveal && readingTailSpace) };
      scheduleLayout();
    } else {
      cancelSmoothScroll();
      pendingScroll = undefined;
      setReadingTailSpace(0);
      setStreamingTailSpace(0);
      knownScrollHeight = node.scrollHeight;
      knownNaturalScrollHeight = knownScrollHeight - readingTailSpace - streamingTailSpace;
      knownViewportHeight = node.clientHeight;
      knownViewportWidth = node.clientWidth;
      publicationPending = false;
      setScrollTop(node, Math.max(0, knownScrollHeight - knownViewportHeight));
      immediateTail = false;
      updateTailDistance(0);
    }
  };
  const scheduleTailScroll = (scrollOptions: Readonly<{ smooth?: boolean; force?: boolean }> = {}) => {
    if (!scrollOptions.force && !followingLatest()) return;
    if (scrollOptions.force) startFollowing();
    pendingScroll = { ...pendingScroll, ...scrollOptions, smooth: scrollOptions.smooth || pendingScroll?.smooth };
    scheduleLayout();
  };
  const measureAfterLayout = scheduleLayout;

  const ownsScrollInput = (target: EventTarget | null, direction: number): boolean => {
    if (!node) return false;
    if (target === node) return true;
    // Match the browser's native scroll chain, including nested reading regions.
    // A region owns input while it can scroll in that direction; explicit CSS
    // containment stops the chain even when its content fits without scrolling.
    let element = target instanceof Element ? target : null;
    while (element && element !== node) {
      const style = window.getComputedStyle(element);
      if (/(auto|scroll)/.test(style.overflowY)) {
        if (style.overscrollBehaviorY === 'contain' || style.overscrollBehaviorY === 'none') return false;
        const remaining = element.scrollHeight - element.clientHeight - element.scrollTop;
        if (element.scrollHeight > element.clientHeight
          && (direction === 0 || direction < 0 && element.scrollTop > 1 || direction > 0 && remaining > 1)) return false;
      }
      element = element.parentElement;
    }
    return element === node;
  };
  const hasTranscriptSelection = () => {
    const selection = node?.ownerDocument?.getSelection() ?? null;
    return hasSelectedRange(selection) && (node?.contains(selection.anchorNode) || node?.contains(selection.focusNode));
  };
  const deferReturn = (motion?: FlowerTailScrollOptions) => {
    // Keyboard activation may leave an earlier selection in the transcript.
    // Explicit Send supersedes that selection. A later selection still owns
    // the normal selectionchange interruption while the tail is loading.
    if (motion?.send && hasTranscriptSelection()) node?.ownerDocument.getSelection()?.removeAllRanges();
    setHold(undefined);
    downwardInspection = undefined;
    cancelScheduledScroll();
    cancelSmoothScroll();
    return intent.defer();
  };
  const startUserScroll = (direction: number, wheelPixels?: number) => {
    if (!node) return;
    const inputTop = node.scrollTop;
    const priorTop = knownScrollTop;
    const lastEdge = paintedEdge ?? knownScrollHeight - knownViewportHeight;
    forgetEdge();
    if (userScroll?.pending) acceptNativeReadingScroll(inputTop);
    trace('input', direction);
    const measured = measuredViewport;
    if (!measuredViewport) { knownScrollTop = inputTop; measuredViewport = true; }
    const notifyIntent = () => { if (direction) options.onScrollIntent?.(direction < 0 ? 'before' : 'after'); };
    // Downward input agrees with the current destination, including when
    // the final publication has already cleared the live status.
    if (direction > 0 && canTrackTail() && (options.canFollowLatest?.() ?? true)) {
      notifyIntent();
      return;
    }
    // The first overflowing frame can still be at zero while easing starts.
    // A clipped upward gesture there has nowhere to go unless history exists.
    if (direction < 0 && canTrackTail() && inputTop <= 0 && knownScrollTop <= 0 && !options.canReadBefore?.()) {
      notifyIntent();
      return;
    }
    const height = node.scrollHeight, viewportHeight = node.clientHeight;
    const physicalGap = height - viewportHeight - inputTop;
    // Require a downward wheel clipped by the last painted range, plus
    // travel to that edge. An append can exceed the unused wheel distance.
    const clippedEdge = direction > 0 && wheelPixels !== undefined && !followingLatest()
      && !readingTailSpace && !streamingTailSpace && options.liveContentGrowing?.() && canResume()
      && viewportHeight === knownViewportHeight && node.clientWidth === knownViewportWidth
      && height >= knownScrollHeight && height - viewportHeight > lastEdge && lastEdge > priorTop
      && priorTop + wheelPixels > lastEdge + 1 ? lastEdge : undefined;
    if (clippedEdge !== undefined && inputTop > priorTop && Math.abs(clippedEdge - inputTop) <= 1) {
      resumeAtTail();
      notifyIntent();
      return;
    }
    // At the padded end a downward gesture has no native scroll event.
    // Only deliberate input may release this space, never a layout clamp.
    if (direction > 0 && !followingLatest() && physicalGap <= 1 && canResume()) {
      scrollToBottom({ smooth: readingTailSpace > 0 });
      notifyIntent();
      return;
    }
    if (height <= viewportHeight) {
      if (direction < 0 && (followingLatest() || awaitingReturn()) && options.canReadBefore?.()) {
        stopFollowing();
        options.onUserInteraction?.();
      }
      notifyIntent();
      // The host may accept an older-history intent even when the loaded
      // tail fits. Protect the visible folded summary before its page arrives.
      captureReadingAnchor();
      return;
    }
    // At an unloaded edge the clipped distance is already a history request.
    // Native input can also have moved the viewport before wheel dispatch.
    // A pointer down on the viewport may be a scrollbar drag or just a
    // click on empty space. Wait for travel before changing the destination.
    // Touch jitter and navigation keys consumed by a containing surface can
    // produce input without moving this viewport. Give their native default
    // action the same chance to prove travel as a wheel event.
    const requestsHistory = direction < 0 && inputTop <= 0 && options.canReadBefore?.();
    const pending = direction === 0 || !requestsHistory && !pendingHistoryWheel && followingLatest()
      && (awaitingReturn() || (direction > 0 ? !!disclosureHold() : measured || distanceToLatest() <= 1))
      && !nativeTravel(knownScrollTop, knownScrollHeight - knownViewportHeight, inputTop, height - viewportHeight, direction, wheelPixels);
    // Repeated non-scrolling deltas must not extend the same pause forever.
    if (pending && userScroll?.pending && Math.sign(userScroll.direction) === Math.sign(direction)) {
      if (userScroll.upwardPixels !== undefined) userScroll.upwardPixels += wheelPixels ?? 0;
      return;
    }
    if (!pending) {
      const inspectingDown = direction > 0
        ? downwardInspection ?? (followingLatest() && inputTop > priorTop ? disclosureHold()?.title : undefined) : undefined;
      interruptForReading();
      downwardInspection = inspectingDown;
      knownScrollTop = inputTop;
      captureReadingAnchor();
    }
    const wheelEnd = direction > 0 && wheelPixels !== undefined
      ? Math.max(inputTop, userScroll?.wheelEnd ?? 0) + wheelPixels : undefined;
    userScroll = { top: inputTop, height, viewportHeight, direction, moved: false, pending, wheelEnd, clippedEdge,
      upwardPixels: direction < 0 ? wheelPixels : undefined,
      onNoMovement: pending ? userScroll?.onNoMovement : undefined };
    scrollIntentFrame = clearFrame(scrollIntentFrame);
    // Native scrolling happens after the input default action. Expire input
    // that did not scroll; an actual scroll keeps ownership until scrollend.
    scrollIntentFrame = options.requestAnimationFrame(() => {
      scrollIntentFrame = options.requestAnimationFrame(timestamp => {
        scrollIntentFrame = 0;
        const draggingScrollbar = userScroll?.direction === 0 && gesture()?.target === node && gesture()?.pointerID !== undefined;
        if (node && userScroll?.pending) acceptNativeReadingScroll(node.scrollTop);
        if (!userScroll?.moved && !draggingScrollbar) {
          const deferred = userScroll?.pending && followingLatest();
          if (userScroll?.pending) trace('no movement');
          endUserScroll();
          if (deferred && layoutDirty) layout(timestamp, true, true);
          if (deferred && growthScroll) advanceGrowth(timestamp);
        }
      });
    });
    if (direction > 0 && !pending && Math.abs(distanceToLatest()) <= 1 && canResume()) startFollowing();
    notifyIntent();
  };
  const stabilizeAnchor = () => {
    if (!anchor || !node) return;
    if (!anchor.title.isConnected || !node.contains(anchor.title)) {
      clearAnchor();
      return;
    }
    const delta = anchorOffset(anchor.title) - anchor.top;
    if (Math.abs(delta) > 0.01) setScrollTop(node, node.scrollTop + delta);
  };
  const finishGesture = () => {
    releaseFrame = clearFrame(releaseFrame);
    const current = gesture();
    if (!current) return;
    stabilizeAnchor();
    if (!current.activated) {
      setHold(undefined);
      clearAnchor();
      if (canTrackTail() && !current.scrolled) {
        // Catch up to output accumulated during a stationary press without
        // resetting an active send or creating a new navigation request.
        if (userScroll?.pending && !growthScroll && !smoothScroll && !pendingScroll && distanceToLatest() > 1) {
          pendingScroll = { smooth: true };
        }
        measureAfterLayout();
      }
    }
    setGesture(undefined);
    if (disclosureHold()) scheduleLayout();
    if (!userScroll?.moved) endUserScroll();
  };
  const scheduleGestureRelease = () => {
    releaseFrame = clearFrame(releaseFrame);
    // Leave hit testing unchanged through pointerup and native click dispatch.
    releaseFrame = options.requestAnimationFrame(finishGesture);
  };
  const trackInteraction = scheduleLayout;
  const beginAnchor = (title: HTMLElement, activated: boolean) => {
    if (!node || !node.contains(title)) return;
    const closing = activated && (title.tagName === 'SUMMARY' ? title.parentElement?.hasAttribute('open') === true : title.getAttribute('aria-expanded') === 'true');
    if (activated) trace(closing ? 'close details' : 'open details');
    title = outerReadingTarget(title);
    const top = activated && anchor?.title === title && !anchor.reading ? anchor.top : anchorOffset(title);
    const published = Boolean(disclosureHold()?.published);
    if (title !== downwardInspection) downwardInspection = undefined;
    setHold({ title, closing, published });
    anchor = { title, top, activated };
    if (!activated && streamingTailSpace) {
      readingTailSpace += streamingTailSpace;
      streamingTailSpace = 0;
    }
    cancelSmoothScroll();
    replyPosition = undefined;
    clearAutomaticFold();
    if (closing) setReadingTailSpace(0);
    trackInteraction();
  };
  const beginGesture = (target: Element, identity: { pointerID?: number; mouse?: boolean; key?: string }) => {
    if (gesture()) finishGesture();
    clearHistoryWheel();
    const latest = Boolean(target.closest('[data-flower-scroll-to-latest]'));
    setGesture({ target, ...identity, latest, activated: false, scrolled: false, latestVisible: latestVisible() });
    const title = target.closest<HTMLElement>('[data-flower-disclosure-trigger]');
    if (title && !latest) beginAnchor(title, false);
    else if (!disclosureHold()) clearAnchor();
    trackInteraction();
  };
  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || !event.isPrimary || !(event.target instanceof Element)) return;
    touchY = event.pointerType === 'touch' ? event.clientY : undefined;
    beginGesture(event.target, { pointerID: event.pointerId, mouse: event.pointerType === 'mouse' });
    if (event.target === node && event.pointerType !== 'touch') {
      // Blank transcript padding is not the scrollbar. A stationary press
      // there cannot explain a temporary clamp during layout measurement.
      const press = gesture()!;
      press.awaitingDrag = event.offsetX >= 0 && event.offsetX < node.clientWidth;
      if (!press.awaitingDrag) startUserScroll(0);
    }
  };
  const onTouchMove = (event: TouchEvent) => {
    clearHistoryWheel();
    const nextY = event.touches[0]?.clientY;
    if (nextY === undefined) return;
    const direction = touchY === undefined ? 0 : touchY - nextY;
    touchY = nextY;
    if (direction && ownsScrollInput(event.target, direction)) startUserScroll(direction);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || !(event.target instanceof Element)) return;
    const control = event.target.closest<HTMLElement>('[data-flower-disclosure-trigger], [data-flower-scroll-to-latest]');
    if (control && (event.key === 'Enter' || event.key === ' ')) {
      if (!event.repeat) beginGesture(control, { key: event.key });
      return;
    }
    if (event.target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')) return;
    if (event.key === ' ' && event.target.closest('button, summary')) return;
    const direction = ['ArrowDown', 'PageDown', 'End', ' '].includes(event.key) ? (event.shiftKey ? -1 : 1)
      : ['ArrowUp', 'PageUp', 'Home'].includes(event.key) ? -1 : 0;
    if (direction && ownsScrollInput(event.target, direction)) { clearHistoryWheel(); startUserScroll(direction); }
  };
  const onScroll = () => {
    if (!node) return;
    const scrollTop = node.scrollTop;
    const externalDelta = scrollTop - knownScrollTop;
    if (growthScroll && externalDelta > 0) growthScroll.position = Math.max(growthScroll.position, scrollTop);
    // Animation writes already know the geometry. Avoid remeasuring and asking
    // the host to scan history on each intermediate frame; the final event
    // still publishes the settled viewport through the normal reading path.
    if (growthScrollEvent && !externalDelta && !userScroll) {
      growthScrollEvent = false;
      return 'following' as const;
    }
    growthScrollEvent = false;
    acceptNativeReadingScroll(scrollTop);
    const height = node.scrollHeight;
    const viewportHeight = node.clientHeight;
    const jumped = acceptNativeJump(scrollTop, height, viewportHeight);
    const clamped = !userScroll && canTrackTail() && followedAnswer?.top !== undefined && scrollTop < knownScrollTop;
    if (!clamped) knownScrollTop = scrollTop;
    measuredViewport = true;
    const remaining = Math.max(0, height - readingTailSpace - viewportHeight) - scrollTop;
    let direction: 'before' | 'after' | undefined;
    const input = userScroll;
    if (input && !input.pending) {
      const delta = scrollTop - input.top;
      const sameLayout = input.height === height && input.viewportHeight === viewportHeight;
      // Growth can race a real downward scroll. A non-contracting scroll range
      // cannot clamp the viewport forward, so it still proves user movement.
      const rangeDidNotShrink = height - viewportHeight >= input.height - input.viewportHeight;
      // A shrinking range can clamp a reader to the tail without input.
      // Require forward travel to the real edge within the downward gesture.
      // An old downward gesture may still be awaiting scrollend after a
      // return. A replacement clamp cannot turn it into an upward gesture.
      const moved = delta !== 0 && !(delta < 0 && input.direction > 0) && (sameLayout || delta > 0 && rangeDidNotShrink
        || reachesContractedTail(input, scrollTop, height, viewportHeight));
      const reachedPreviousBottom = scrollTop >= Math.max(0, input.height - input.viewportHeight) - 1
        || input.clippedEdge !== undefined && rangeDidNotShrink && input.viewportHeight === viewportHeight
          && node.clientWidth === knownViewportWidth && options.liveContentGrowing?.()
          && Math.abs(input.clippedEdge - scrollTop) <= 1;
      input.clippedEdge = undefined;
      input.top = scrollTop;
      input.height = height;
      input.viewportHeight = viewportHeight;
      input.moved ||= moved;
      if (moved) {
        trace('native scroll', delta);
        direction = delta < 0 ? 'before' : 'after';
        options.onScrollIntent?.(direction, delta);
        const current = gesture();
        if (current) current.scrolled = true;
        if (delta < 0 && followingLatest()) stopFollowing();
        const atPaddedEnd = readingTailSpace > 0 && height - viewportHeight - scrollTop <= 1;
        if (delta > 0 && input.direction >= 0 && (atPaddedEnd || Math.abs(remaining) <= 1 || !readingTailSpace && reachedPreviousBottom)) {
          resumeAtTail();
        }
      }
    }
    // A scroll event can see partially replaced rows. Until layout has
    // compensated them, the advanced pre-publication anchor owns the offset.
    if ((jumped || direction && !followingLatest()) && !pendingHistoryWheel && !(publicationPending && anchor?.reading)) {
      captureReadingAnchor();
    }
    if (clamped || readingTailSpace || height !== knownScrollHeight || viewportHeight !== knownViewportHeight) scheduleLayout();
    // Scroll events report geometry; only a verified user scroll may resume.
    updateTailDistance(remaining);
    return direction;
  };
  const onWheel = (event: WheelEvent) => {
    if (event.defaultPrevented || event.ctrlKey || event.deltaY === 0 || !ownsScrollInput(event.target, event.deltaY)) return;
    if (!node) return;
    const pixels = Math.abs(event.deltaY) * (event.deltaMode === 2 ? node.clientHeight
      : event.deltaMode === 1 ? parseFloat(getComputedStyle(node).lineHeight) || 16 : 1);
    if (event.deltaY > 0) { clearHistoryWheel(); }
    // The intent callback may synchronously prepend a ready page and move its anchor.
    if (event.deltaY < 0 && options.canReadBefore?.()) {
      expireWaitingWheel();
      const native = Math.min(pixels, Math.max(0, node.scrollTop - (pendingHistoryWheel ? nativeHistoryWheel : 0)));
      // A fully clipped wheel is replayed by the reading anchor when the page arrives.
      // Chromium can otherwise keep applying its native impulse to the new range.
      if (native === 0 && event.cancelable && !event.deltaX) event.preventDefault();
      partialHistoryWheel = native > 0 && pixels > native;
      nativeHistoryWheel = (pendingHistoryWheel ? nativeHistoryWheel : 0) + native;
      // Preserve a continuous gesture at the unloaded edge, but never queue
      // several screens of motion. A single large input retains its own distance.
      const clipped = pixels - native;
      pendingHistoryWheel = Math.min(pendingHistoryWheel + clipped, Math.max(node.clientHeight, clipped));
      historyWheelStepLimit = Math.max(1, pendingHistoryWheel / 2);
      historyWheelDeadline = performance.now() + HISTORY_WHEEL_CONTINUITY_MS;
    }
    startUserScroll(event.deltaY, pixels);
    if (pendingHistoryWheel && followingLatest()) clearHistoryWheel();
    else if (pendingHistoryWheel) requestFrame();
  };
  const activateDisclosure = (title: HTMLElement) => {
    clearHistoryWheel();
    const current = gesture();
    if (current) current.activated = true;
    beginAnchor(title, true);
  };
  const preserveLayoutAnchor = (title?: HTMLElement) => {
    if (!node || title && !node.contains(title)) return;
    // Native wheel travel may already be visible before scroll dispatch.
    // Consume it before taking a snapshot that includes the same movement.
    if (userScroll?.pending && !userScroll.snapshot) acceptNativeReadingScroll(node.scrollTop);
    if (!publicationPending) {
      // Keep the existing range reachable until the completed batch is
      // measured. A temporary clamp and a scrollbar drag can otherwise
      // produce identical offsets. Never shorten an active retry hold.
      publicationPending = true;
      const content = node.firstElementChild;
      if (!retainedTail && knownScrollTop > 0 && content && content instanceof HTMLElement) retainExtent(content);
      scheduleLayout();
    }
    if (canTrackTail()) {
      // A prepend can start between wheel dispatch and the first offset
      // change. Keep its pre-mutation position only for that pending input.
      if (userScroll?.pending && !userScroll.snapshot) {
        const visible = visibleReadingTarget() ?? title;
        if (visible) userScroll.snapshot = readingAnchor(visible);
      }
      return;
    }
    // Preserve the earliest uncorrected screen position across concurrent
    // body, event and page completions; a later caller must not bless a jump.
    if (restoreConnectedAnchor()) return;
    const visible = visibleReadingTarget() ?? title;
    if (visible) { anchor = readingAnchor(visible); scheduleLayout(); }
  };
  const releaseHold = () => {
    if (!disclosureHold()) return;
    setHold(undefined);
    if (canTrackTail()) {
      clearAnchor();
      // The final few pixels of an explicit collapse are its own animation.
      // Do not turn them into a streaming contraction spacer.
      if (!options.preparing?.()) immediateTail = true;
      if (!options.reducedMotionPreferred() && Math.abs(distanceToLatest()) > 1) pendingScroll = { ...pendingScroll, smooth: true };
    } else if (anchor) anchor.finished = true;
    scheduleLayout();
  };
  const contentPublished = () => {
    downwardInspection = undefined;
    const held = disclosureHold();
    if (!held || !untrack(followingLatest)) return;
    held.published = true;
    scheduleLayout();
  };
  const finishDisclosure = (title: HTMLElement) => {
    const held = disclosureHold();
    if (!held || held.title !== outerReadingTarget(title)) return;
    if (anchor) {
      if (held.closing) anchor.range = 'content';
      anchor.finished = true;
    }
    if (held.closing && downwardInspection === held.title && Math.abs(distanceToLatest()) <= 1 && canResume()) {
      startFollowing();
      scheduleLayout();
    } else if (held.closing || !followingLatest()) releaseHold();
    else scheduleLayout();
  };
  const disclosure: DisclosureOwner = { activateDisclosure, finishDisclosure,
    releaseDisclosure: title => {
      const held = disclosureHold();
      if (held && (held.title === title || held.title === outerReadingTarget(title))) releaseHold();
    } };
  const handleDisclosure = (title: HTMLElement, action: keyof DisclosureOwner) => {
    if (!node?.contains(title)) return;
    // Each nested viewport holds its own row; its parent holds the viewport,
    // including when opening details makes a previously short list overflow.
    for (let parent = title.parentElement; parent && parent !== node; parent = parent.parentElement) {
      const inner = disclosureViewports.get(parent);
      if (inner) { inner[action](title); title = parent; }
    }
    disclosure[action](title);
  };
  const bind = (nextNode: HTMLDivElement | undefined) => {
    intent.detach();
    setStartSpace(0);
    followedAnswer = undefined;
    downwardInspection = undefined;
    replyPosition = undefined;
    releaseTailExtent();
    disconnect?.();
    forgetEdge();
    setHold(undefined);
    clearHistoryWheel();
    finishGesture();
    clearAnchor();
    endUserScroll();
    setReadingTailSpace(0);
    setStreamingTailSpace(0);
    clearAutomaticFold();
    cancelSmoothScroll();
    cancelScheduledScroll();
    layoutFrame = clearFrame(layoutFrame);
    layoutDirty = false;
    layoutNotificationPending = false;
    presentationHidden = false;
    publicationPending = false;
    immediateTail = true;
    lastLayoutLive = false;
    settle = undefined;
    node = nextNode;
    knownScrollTop = 0;
    measuredViewport = false;
    // A ref binds during DOM mutation. Reading extents here forces the whole
    // growing transcript to lay out once for each arriving nested viewport.
    // The normal before-paint pass measures the completed placement instead.
    knownScrollHeight = 0;
    knownNaturalScrollHeight = 0;
    knownViewportHeight = 0;
    knownViewportWidth = 0;
    updateTailDistance(0);
    if (node) scheduleLayout();
    if (!node?.ownerDocument) return;
    // Solid binds cloned template nodes before adoption into the live document.
    const document = globalThis.document;
    const window = document.defaultView!;
    presentationHidden = document.hidden;
    const onDrag = (event: PointerEvent) => {
      const press = gesture();
      if (!press?.awaitingDrag || press.pointerID !== event.pointerId || !(event.buttons & 1)) return;
      press.awaitingDrag = false;
      startUserScroll(0);
    };
    const onRelease = (event: PointerEvent) => {
      if (gesture()?.pointerID === event.pointerId) scheduleGestureRelease();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (gesture()?.key === event.key) scheduleGestureRelease();
    };
    const onClick = (event: MouseEvent) => {
      const current = gesture();
      if (!current) return;
      if (current.latest && event.target instanceof Element && event.target.closest('[data-flower-scroll-to-latest]')) current.activated = true;
      scheduleGestureRelease();
    };
    const onBlur = () => { trace('blur'); finishGesture(); clearHistoryWheel(); clearAnchor(); endUserScroll(); };
    const onSelectionChange = () => {
      if (!options.smoothContentGrowth || !hasTranscriptSelection()) return;
      downwardInspection = undefined;
      if (!followingLatest()) return;
      trace('selection');
      setHold(undefined);
      clearHistoryWheel();
      stopFollowing();
      const current = gesture();
      if (current) current.scrolled = true;
      captureReadingAnchor();
      options.onUserInteraction?.();
    };
    const onVisibilityChange = () => {
      presentationHidden = document.hidden;
      if (document.hidden) {
        clearHistoryWheel();
        setStreamingTailSpace(0);
        cancelSmoothScroll();
        cancelScheduledScroll();
        layoutFrame = clearFrame(layoutFrame);
        immediateTail = true;
      } else scheduleLayout();
    };
    const onScrollEnd = () => {
      if (userScroll?.pending) return;
      const clipped = partialHistoryWheel && pendingHistoryWheel > 0 && performance.now() < historyWheelDeadline;
      if (!clipped && (userScroll?.moved || historyWheelTimestamp === undefined)) clearHistoryWheel();
      endUserScroll();
    };
    node.addEventListener('pointermove', onDrag, true);
    document.addEventListener('pointerup', onRelease, true);
    document.addEventListener('pointercancel', onRelease, true);
    document.addEventListener('keyup', onKeyUp, true);
    document.addEventListener('click', onClick, true);
    window.addEventListener('blur', onBlur);
    document.addEventListener('selectionchange', onSelectionChange);
    document.addEventListener('visibilitychange', onVisibilityChange);
    node.addEventListener('scrollend', onScrollEnd);
    // Historical rows may acquire real layout without a message mutation.
    // Capture their non-bubbling notification and reuse the same layout pass.
    node.addEventListener('contentvisibilityautostatechange', measureAfterLayout, true);
    // ResizeObserver runs after layout and before paint. Deferring this pass
    // to rAF would paint new content geometry with the previous scroll offset,
    // including skipped historical rows that become relevant above the tail.
    // Consume the queued pass without revealing/loading DOM inside this resize
    // delivery. Presentation mutations stay in rAF to avoid observer loops.
    let viewportInlineSize: number | undefined;
    const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(entries => {
      if (options.onViewportResize && node) {
        const entry = entries.find(entry => entry.target === node);
        if (entry && entry.contentRect.width !== viewportInlineSize) {
          viewportInlineSize = entry.contentRect.width;
          options.onViewportResize(node);
        }
      }
      layoutFrame = clearFrame(layoutFrame);
      layout(performance.now(), false);
      if (options.onLayout) layoutNotificationPending = true;
      if (layoutNotificationPending) requestFrame();
    }) : undefined;
    const observeChildren = () => {
      if (!options.observeChildren || !resizeObserver || !node) return;
      resizeObserver.disconnect();
      resizeObserver.observe(node);
      for (const child of node.children) resizeObserver.observe(child);
    };
    const childrenObserver = options.observeChildren && typeof MutationObserver === 'function'
      ? new MutationObserver(() => { observeChildren(); flushLayout(false); scheduleLayout(); }) : undefined;
    childrenObserver?.observe(node, { childList: true });
    resizeObserver?.observe(node);
    const boundNode = node;
    disclosureViewports.set(boundNode, disclosure);
    let disconnected = false;
    // Solid invokes the viewport ref before inserting its transcript child.
    // Observe that child after synchronous mounting, so history publication
    // and hydration are corrected before paint even without viewport resize.
    queueMicrotask(() => {
      if (!disconnected) observeChildren();
      if (!disconnected && boundNode.firstElementChild) resizeObserver?.observe(boundNode.firstElementChild);
    });
    disconnect = () => {
      disclosureViewports.delete(boundNode);
      disconnected = true;
      boundNode.removeEventListener('pointermove', onDrag, true);
      document.removeEventListener('pointerup', onRelease, true);
      document.removeEventListener('pointercancel', onRelease, true);
      document.removeEventListener('keyup', onKeyUp, true);
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('selectionchange', onSelectionChange);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      boundNode.removeEventListener('scrollend', onScrollEnd);
      boundNode.removeEventListener('contentvisibilityautostatechange', measureAfterLayout, true);
      resizeObserver?.disconnect();
      childrenObserver?.disconnect();
      disconnect = undefined;
    };
  };

  return {
    reducedMotionPreferred: options.reducedMotionPreferred,
    isPreparing: () => options.preparing?.() ?? false,
    registerDestination: prepare => {
      destinations.add(prepare);
      return () => { destinations.delete(prepare); };
    },
    prepareDestination: () => {
      let ready = true;
      for (const prepare of destinations) ready = prepare() && ready;
      return ready;
    },
    bind,
    nearBottom,
    followingLatest,
    contentPublished,
    viewport: () => node,
    followAnswer: (element, current) => {
      if (element === followedAnswer?.element) return;
      if (followedAnswer && element.isConnected && node?.contains(followedAnswer.element) && node.contains(element)
        && element.compareDocumentPosition(followedAnswer.element) & Node.DOCUMENT_POSITION_FOLLOWING) return;
      followedAnswer = { element, current };
    },
    beginAutomaticFold: (moving, preview) => {
      if (!node || options.preparing?.()) return;
      if (!canTrackTail()) {
        if (!preview || !node.contains(preview) || gesture() || disclosureHold() || (anchor && !anchor.reading) || hasTranscriptSelection()) return;
        const target = visibleReadingTarget('center');
        if (!target?.closest('.flower-message-row-assistant') || preview.contains(target)
          || !(preview.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING)) return;
        anchor = readingAnchor(target);
        scheduleLayout();
        return;
      }
      automaticFold = moving ?? (() => false);
      // Disclosure effects settle in this checkpoint. Correct the shrunken
      // range before rAF callbacks or the first exposed frame can observe it.
      if (!foldFlushQueued) {
        foldFlushQueued = true;
        queueMicrotask(() => {
          foldFlushQueued = false;
          if (automaticFold) flushLayout(false);
        });
      }
      if (followedAnswer?.top === undefined) cancelSmoothScroll();
      cancelScheduledScroll();
      scheduleLayout();
    },
    preserveLayoutAnchor,
    preserveReplyPosition: () => {
      if (node && canTrackTail() && node.scrollTop > 0) {
        const element = visibleReadingTarget('center');
        const position = {
          top: node.scrollTop, width: node.clientWidth, originalBottom: node.scrollHeight - node.clientHeight,
          visible: element && { element, offset: anchorOffset(element) },
        };
        replyPosition = position;
        // Publishing a settled answer can remove the live row's trailing gap.
        // Correct native range clamping after the batch, before the next rAF.
        queueMicrotask(() => { if (replyPosition === position) flushLayout(false); });
      }
    },
    retainTailExtent: () => {
      const content = node?.firstElementChild;
      if (!node || !canTrackTail() || !(content instanceof HTMLElement) || !node.scrollTop) return;
      const retention = retainExtent(content, { viewportWidth: node.clientWidth, scrollHeight: node.scrollHeight });
      if (!retention) return;
      return () => { if (retainedTail === retention) releaseTailExtent(); };
    },
    activateReading: (title) => {
      if (!node?.contains(title)) return;
      clearHistoryWheel();
      const current = gesture();
      if (current) current.activated = true;
      setHold(undefined);
      stopFollowing();
      endUserScroll();
      preserveLayoutAnchor(title);
      // An activated control may replace itself and resize the viewport.
      // Keep its reading intent through native click release, and correct
      // range clamping after synchronous rendering but before the next frame.
      queueMicrotask(() => { if (anchor) flushLayout(false); });
    },
    restoreReadingAnchor: (title, screenTop, range) => {
      if (!node?.contains(title) || canTrackTail()) return;
      if (range === 'content') setReadingTailSpace(0);
      anchor = { title, top: screenTop - node.getBoundingClientRect().top, activated: true, finished: true, range };
      flushLayout(false);
    },
    transferReadingAnchor: (previous, next, screenTop) => {
      if (!node?.contains(next) || canTrackTail() || !anchor || anchor.title !== previous) return;
      // Prepending can move the shared viewport to an earlier canonical row.
      // The former viewport remains connected, but no longer owns scrolling.
      anchor = { title: next, top: screenTop - node.getBoundingClientRect().top, activated: true, finished: true, reading: true };
      flushLayout(false);
    },
    showLatest: () => gesture()?.latestVisible ?? latestVisible(),
    latestPointerBlocked: () => Boolean(gesture() && !gesture()!.latest),
    onPointerDown,
    onTouchMove,
    onKeyDown,
    activateDisclosure: title => handleDisclosure(title, 'activateDisclosure'),
    finishDisclosure: title => handleDisclosure(title, 'finishDisclosure'),
    releaseDisclosure: title => handleDisclosure(title, 'releaseDisclosure'),
    userInterruptionRevision: intent.revision,
    deferReturn,
    startFollowing: () => { releaseTailExtent(); startFollowing(); },
    stopFollowing: () => { setHold(undefined); stopFollowing(); },
    onScroll,
    onWheel,
    measureAfterLayout,
    flushLayout,
    prepareArrival: () => {
      if (!node || !canTrackTail() || options.preparing?.() || !(options.canFollowLatest?.() ?? true) || options.reducedMotionPreferred()
        || node.scrollHeight - node.clientHeight - node.scrollTop <= 1) return 0;
      pendingScroll = { ...pendingScroll, arrival: true };
      scheduleLayout();
      return FLOWER_TRANSCRIPT_SCROLL_TO_LATEST_MS;
    },
    scheduleTailScroll,
    scrollToBottom,
    dispose: () => {
      intent.detach();
      setStartSpace(0);
      followedAnswer = undefined;
      replyPosition = undefined;
      releaseTailExtent();
      clearAutomaticFold();
      disconnect?.();
      forgetEdge();
      setHold(undefined);
      setGesture(undefined);
      clearAnchor();
      endUserScroll();
      setReadingTailSpace(0);
      setStreamingTailSpace(0);
      releaseFrame = clearFrame(releaseFrame);
      layoutFrame = clearFrame(layoutFrame);
      cancelScheduledScroll();
      cancelSmoothScroll();
    },
  };
}

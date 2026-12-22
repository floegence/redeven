import { FlowerTurnHeader } from './FlowerTurnHeader';
import type { FlowerTimelineReceipt } from './flowerTimelineReceipt';
import { hasSelectedRange } from './flowerSelection';
import { createFlowerKeyedSubscriptions, createFlowerMembershipSubscriptions, createFlowerEntrySubscriptions, createFlowerSequenceSubscriptions, createFlowerProcessSubscriptions } from './flowerPresentationSubscriptions';
import { For, Show, createEffect, createMemo, createSelector, createSignal, onCleanup, onMount, untrack, type Accessor, type JSX } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { createStore } from 'solid-js/store';
import { AlertCircle, AlertTriangle, CircleStop } from '@floegence/floe-webapp-core/icons';
import type { FlowerThreadSnapshot } from './contracts/flowerSurfaceContracts';
import type { HistoryReadingGap } from './historyReadingWindow';
import { historyProseWindow, type HistoryProseWindow } from './historyProseWindow';
import type { FlowerTurnProcessCopy } from './copy';
import type { FlowerTimelineEntry } from './flowerTimelineProjection';
import type { FlowerScrollTailController } from './flowerScrollTail';
import type { FlowerTurnDisclosureStore } from './flowerTurnDisclosure';
import { FlowerToolSequenceContext, FlowerToolSequenceNode } from './FlowerToolSequenceNode';
import { createFlowerSequenceTokens, createFlowerSequenceTurns, projectFlowerToolSequences, type FlowerToolSequence, type FlowerToolSequenceProjection } from './flowerToolSequences';
import { createFlowerActivityDisclosureMotion, flowerVisibleDisclosureCloseDuration } from './activityDisclosure';
import { createFlowerToolSequenceLayout } from './flowerToolSequenceLayout';
import { projectFlowerTurnProcess, projectFlowerHistorySections, type FlowerHistorySection, type FlowerTurnProcessProjection } from './flowerTurnPresentation';
import { createFlowerActivityTitleReveal, FlowerActivityTitleRevealContext } from './flowerActivityTitleReveal';

type TimelineProps = Readonly<{
  thread: FlowerThreadSnapshot | null | undefined;
  entries: readonly FlowerTimelineEntry[];
  failureNoticeVisible: boolean;
  runtimeID: string;
  scope: string;
  publishedRuns?: ReadonlySet<string>;
  choices: FlowerTurnDisclosureStore;
  scroll: FlowerScrollTailController;
  reducedMotion: Accessor<boolean>;
  liveConfirmed?: Accessor<boolean>;
  clock: Accessor<number>;
  visible: Accessor<boolean>;
  receipt?: FlowerTimelineReceipt;
  copy: FlowerTurnProcessCopy;
  errorStatusLabel?: string;
  readingBreaks?: ReadonlySet<string>;
  outlines?: ReadonlyMap<string, HistoryReadingGap>;
  sequenceGaps?: ReadonlyMap<string, HistoryReadingGap>;
  missingEvents?: readonly Readonly<{ after: number; before: number }>[];
  renderBefore?: (entry: Accessor<FlowerTimelineEntry>) => JSX.Element;
  renderHistoryBoundary?: (itemID: string, direction: 'before' | 'after') => JSX.Element;
  onDisclosure?: (openedRequest?: string, openedTurn?: string) => void;
  onSequenceDemand?: (group: FlowerToolSequence, expanded: boolean) => void;
  renderInside?: (entry: Accessor<FlowerTimelineEntry>) => JSX.Element;
  renderTurnAttachment?: (threadID: string, turnID: string, runID: string) => JSX.Element;
  renderEntry: (entry: Accessor<FlowerTimelineEntry>, visible: Accessor<boolean>) => JSX.Element;
  renderError?: (turnID: string, runID: string, statusLabel: string) => JSX.Element;
}>;

// Each section owns only measured geometry and offscreen layout. Disclosure, grouping and
// title policy remain owned by the single timeline, including across sections.
function HistorySection(props: Readonly<{ entries: readonly FlowerTimelineEntry[]; scroll: FlowerScrollTailController; sectionKey: string; children: JSX.Element }>) {
  const [layoutVisible, setLayoutVisible] = createSignal(true);
  const [height, setHeight] = createSignal<number>();
  let shell!: HTMLDivElement;
  let content!: HTMLDivElement;
  let near = true;
  let measuredWidth = 0;
  const protectedContent = () => {
    const selection = document.getSelection();
    return shell.contains(document.activeElement) || Boolean(hasSelectedRange(selection)
      && Array.from({ length: selection.rangeCount }, (_, i) => selection.getRangeAt(i)).some(range => range.intersectsNode(shell)));
  };
  const live = () => props.entries.some(entry => entry.type === 'message' && entry.message.live)
    || props.entries.some(entry => entry.type !== 'message' && entry.type !== 'parent_event' && entry.type !== 'context_compaction');
  const settle = () => setLayoutVisible(near || live() || protectedContent() || height() === undefined);
  createEffect(() => { void props.entries; setLayoutVisible(true); });
  onMount(() => {
    const intersection = new IntersectionObserver(records => { near = records[0].isIntersecting; settle(); },
      { root: props.scroll.viewport(), rootMargin: '1800px 0px' });
    intersection.observe(shell);
    const resize = new ResizeObserver(([entry]) => {
      const rect = entry.contentRect;
      if (!layoutVisible() || !rect.width) return;
      measuredWidth = rect.width;
      setHeight(rect.height);
      settle();
      // ResizeObserver runs after layout and before paint. Deferring this
      // correction to another animation frame exposes one frame of jumping.
      props.scroll.flushLayout(false);
    });
    resize.observe(content);
    const width = new ResizeObserver(([entry]) => {
      // Hidden Activity pages report zero width. Retain the measured sections
      // until a real width change requires another layout.
      const next = entry.contentRect.width;
      if (next && Math.abs(next - measuredWidth) > 1) setLayoutVisible(true);
    });
    width.observe(shell);
    document.addEventListener('selectionchange', settle);
    document.addEventListener('focusout', settle);
    onCleanup(() => { intersection.disconnect(); resize.disconnect(); width.disconnect();
      document.removeEventListener('selectionchange', settle); document.removeEventListener('focusout', settle); });
  });
  return <div ref={shell} data-flower-history-section={props.sectionKey} data-flower-history-mounted={layoutVisible() ? 'true' : 'false'}
    // Native skipping makes newly exposed content paintable before the
    // asynchronous intersection notification, including scrollbar jumps.
    style={{ 'content-visibility': layoutVisible() ? 'visible' : 'auto', 'contain-intrinsic-block-size': layoutVisible() || height() === undefined ? undefined : height() + 'px', 'overflow-anchor': 'none' }}>
    <div ref={content} style={{ display: 'flow-root' }}>{props.children}</div>
  </div>;
}

export function FlowerTurnTimeline(props: TimelineProps) {
  let restoration = props.receipt?.restoration;
  const liveArrival = createMemo(() => {
    void props.thread;
    void props.entries;
    const restored = restoration !== props.receipt?.restoration;
    restoration = props.receipt?.restoration;
    return !restored && (props.receipt?.live ?? true) && (props.liveConfirmed?.() ?? false) && !props.scroll.isPreparing();
  });
  const nodes = new Map<string, HTMLElement>();
  let timeline!: HTMLDivElement;
  onMount(() => {
    const viewport = props.scroll.viewport();
    if (!viewport) return;
    const measure = () => timeline.style.setProperty('--flower-detail-available-height', `${viewport.clientHeight * 0.65}px`);
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.height) measure();
    });
    observer.observe(viewport);
    measure();
    onCleanup(() => observer.disconnect());
  });
  const motions = new Set<string>();
  const [retainedRows, setRetainedRows] = createSignal<ReadonlySet<string>>(new Set());
  let layoutAnchor: HTMLElement | undefined;
  let gestureTarget: Element | undefined;
  let gestureFrame: number | undefined;
  let menuOwner: { turnID?: string; target: Element } | undefined;
  const threadID = createMemo(() => props.thread?.thread_id);
  const identity = (turnID: string) => JSON.stringify([props.runtimeID, threadID(), turnID]);
  const contentID = (key: string) => `flower-process-${encodeURIComponent(`${props.scope}:${threadID()}:${key}`)}`;
  const startGesture = (target: Element) => {
    if (gestureFrame !== undefined) cancelAnimationFrame(gestureFrame);
    gestureFrame = undefined;
    gestureTarget = target;
  };
  // Pointer release precedes the associated native click. Keep its owner
  // protected through that dispatch, then clear it on the next layout frame.
  const releaseGesture = () => {
    if (gestureFrame !== undefined) cancelAnimationFrame(gestureFrame);
    gestureFrame = requestAnimationFrame(() => { gestureTarget = undefined; gestureFrame = undefined; });
  };
  document.addEventListener('pointerup', releaseGesture, true);
  document.addEventListener('pointercancel', releaseGesture, true);
  document.addEventListener('keyup', releaseGesture, true);
  window.addEventListener('blur', releaseGesture);
  onCleanup(() => {
    document.removeEventListener('pointerup', releaseGesture, true);
    document.removeEventListener('pointercancel', releaseGesture, true);
    document.removeEventListener('keyup', releaseGesture, true);
    window.removeEventListener('blur', releaseGesture);
    if (gestureFrame !== undefined) cancelAnimationFrame(gestureFrame);
    if (layoutAnchor) props.scroll.releaseDisclosure(layoutAnchor);
  });

  const protectionFor = (turnID: string, scope: 'new-process' | 'turn' | 'sequence', protectVisible = false) => {
    const reading = protectVisible && !props.scroll.followingLatest();
    let visible: DOMRect | undefined;
    const selection = document.getSelection();
    return (row: HTMLElement | undefined) => {
      if (!row) return false;
      if (row.contains(document.activeElement) || gestureTarget && row.contains(gestureTarget)) return true;
      if (menuOwner?.turnID === turnID && (scope !== 'sequence' || row.contains(menuOwner.target)) && document.querySelector('[role="menu"]')) return true;
      if (row.querySelector('details[open]')) return true;
      if (row.querySelector('[data-flower-reading-paused]')) return true;
      for (const button of row.querySelectorAll('[aria-expanded="true"]')) {
        if (button.closest('.flower-thinking-disclosure') && (scope === 'new-process' || button.getAttribute('data-flower-manual-open') !== 'true')) continue;
        if (button.matches('.flower-tool-sequence-toggle') && button.getAttribute('data-flower-manual-open') !== 'true') continue;
        if (button.matches('.flower-activity-inline-button') && button.getAttribute('data-flower-manual-open') !== 'true') continue;
        return true;
      }
      if (hasSelectedRange(selection)) {
        for (let i = 0; i < selection.rangeCount; i += 1) {
          if (selection.getRangeAt(i).intersectsNode(row)) return true;
        }
      }
      if (!reading) return false;
      visible ??= props.scroll.viewport()?.getBoundingClientRect();
      const rect = row.getBoundingClientRect();
      return Boolean(visible && rect.bottom > visible.top && rect.top < visible.bottom);
    };
  };
  const preserveReadingAnchor = (processKeys: readonly string[]) => {
    if (props.scroll.followingLatest()) { props.scroll.beginAutomaticFold(() => motions.size > 0); return; }
    const bounds = props.scroll.viewport()?.getBoundingClientRect();
    if (!bounds) return;
    const hidden = new Set(processKeys);
    for (const [key, row] of nodes) {
      const rect = row.getBoundingClientRect();
      if (!hidden.has(key) && rect.bottom > bounds.top && rect.top < bounds.bottom) {
        layoutAnchor = row;
        props.scroll.preserveLayoutAnchor(row);
        return;
      }
    }
  };
  let previousProjection: { threadID?: string; value: FlowerTurnProcessProjection } | undefined;
  let insertedHeader: string | undefined;
  const processes = createMemo(() => {
    const current = props.thread;
    const threadID = current?.thread_id;
    const turns = props.publishedRuns?.size ? current?.turns?.filter(turn => !props.publishedRuns!.has(turn.run_id)) : current?.turns;
    const value = projectFlowerTurnProcess(props.entries, turns,
      current?.current_execution && ['running', 'waiting_user', 'waiting_approval'].includes(current.status)
        ? [current.current_execution.turn_id] : [], previousProjection && previousProjection.threadID === threadID ? previousProjection.value : undefined, {
        hasBefore: props.thread?.history_window?.has_before ?? false,
        hasAfter: props.thread?.history_window?.has_after ?? false,
        readingBreaks: props.readingBreaks, outlines: props.outlines, missingEvents: props.missingEvents,
      });
    // Protect newly classified process before any row can become inert or hidden.
    const previous = previousProjection;
    const turnID = current?.current_execution?.turn_id;
    insertedHeader = previous && previous.threadID === threadID && turnID && !previous.value.groups.get(turnID)?.summaryKey && untrack(liveArrival)
      ? value.groups.get(turnID)?.summaryKey : undefined;
    if (previous && previous.threadID === threadID) untrack(() => {
      for (const group of value.groups.values()) {
        const prior = previous.value.groups.get(group.turnID);
        if (prior === group) continue;
        if (prior?.summaryKey && prior.summaryKey !== group.summaryKey) {
          const button = nodes.get(prior.summaryKey)?.closest('.flower-turn-row')?.querySelector<HTMLButtonElement>('.flower-turn-summary-button');
          if (button && document.activeElement === button) {
            const top = button.getBoundingClientRect().top;
            queueMicrotask(() => {
              const next = group.summaryKey ? nodes.get(group.summaryKey)?.closest('.flower-turn-row')?.querySelector<HTMLButtonElement>('.flower-turn-summary-button') : undefined;
              if (!next?.isConnected) return;
              next.focus({ preventScroll: true });
              props.scroll.restoreReadingAnchor(next, top);
            });
          }
        }
        if (group.interleavedInputs && !previous.value.groups.get(group.turnID)?.interleavedInputs) {
          preserveReadingAnchor(group.processKeys);
        }
        // A live turn cannot hide its process rows. Inspect at the actual
        // folding boundary, when the user's current selection/focus matters.
        if (group.disclosure === 'none') continue;
        const newlyFoldable = group.processKeys.filter((key) => previous.value.rows.has(key) && !prior?.processMembers.has(key));
        if (!newlyFoldable.length) continue;
        const protectedRow = protectionFor(group.turnID, 'new-process', liveArrival());
        const protectedKeys = newlyFoldable.filter(key => protectedRow(nodes.get(key)));
        if (protectedKeys.length) {
          // A newly classified row may already contain the user's selection.
          // Keep that row visible without reopening the rest of a folded turn.
          setRetainedRows(previous => new Set([...previous, ...protectedKeys]));
        }
      }
    });
    previousProjection = { threadID, value };
    return value;
  });
  const sequenceIdentity = (key: string) => JSON.stringify([props.runtimeID, props.thread?.thread_id, 'tools', key]);
  const readingPage = createMemo<HistoryProseWindow<FlowerTimelineEntry>>((previous = { entries: [] }) => {
    const entries = props.entries, thread = threadID();
    if (!thread || !entries.length || !props.renderHistoryBoundary) return { thread, entries };
    return historyProseWindow(thread, entries, previous, entry => {
      if (entry.type !== 'message' || !entry.message.canonical_ordinal || entry.message.live || entry.message.body_pending?.kind !== 'text'
        || entry.message.body_pending.retained || !entry.blocks.some(block => block.type === 'content' && block.block_type !== 'thinking')) return;
      const group = processes().rows.get(entry.key);
      if (group?.processMembers.has(entry.key) && !props.choices.expanded(identity(group.turnID), group.disclosure)) return;
      return entry.message.id;
    });
  });
  const sections = createMemo<FlowerHistorySection[]>((previous = []) => projectFlowerHistorySections(readingPage().entries, props.thread, previous));
  const sectionKeys = createMemo(() => sections().map(section => section.key));
  const answerTail = createSelector(() => {
    const last = readingPage().entries.at(-1);
    if (readingPage().after || last?.type !== 'message' || last.message.role !== 'assistant') return;
    // Sealing a text item before a tool call does not end the run. Keep the
    // action space until a new row takes the tail or this run settles.
    if (!last.message.live && !(props.thread?.status === 'running' && last.message.run_id
      && last.message.run_id === props.thread.current_execution?.run_id
      && last.message.turn_id === props.thread.current_execution.turn_id)) return;
    const block = last.blocks.at(-1);
    if (block?.type === 'content' && block.block_type !== 'thinking') return last.key;
  });
  const subscribeSection = createFlowerKeyedSubscriptions(() => new Map(sections().map(section => [section.key, section.entries])), Object.is, true);
  const sequenceTokens = createFlowerSequenceTokens(() => props.entries);
  const sequenceTurns = createFlowerSequenceTurns(() => props.thread?.turns ?? []);
  let previousSequences: { threadID?: string; value: FlowerToolSequenceProjection } | undefined;
  const sequences = createMemo(() => {
    const previous = previousSequences?.threadID === props.thread?.thread_id ? previousSequences?.value : undefined;
    const next = projectFlowerToolSequences(props.entries, props.thread?.thread_id, sequenceTurns(), previous, props.readingBreaks, {
      hasBefore: props.thread?.history_window?.has_before ?? false,
      hasAfter: props.thread?.history_window?.has_after ?? false,
      missingEvents: props.missingEvents,
      sequenceGaps: props.sequenceGaps, compactions: props.thread?.context_compactions,
      workingExecution: props.liveConfirmed?.() && props.thread?.status === 'running' ? props.thread.current_execution : undefined,
    }, sequenceTokens());
    // The canonical first node may change on prepend. Share its choice so a
    // later navigation remount resolves the same manually controlled state.
    for (const group of next.groups.values()) {
      if (previous?.groups.get(group.key)?.nodeKeys[0] !== group.nodeKeys[0]) {
        props.choices.alias(sequenceIdentity(group.nodeKeys[0]), sequenceIdentity(group.key));
      }
    }
    if (previous) untrack(() => {
      for (const group of next.groups.values()) {
        if (previous.groups.has(group.key) || props.choices.manuallyControlled(sequenceIdentity(group.key))) continue;
        const addedKeys = new Set(group.nodeKeys.filter(key => !previous.members.has(key)));
        if (!addedKeys.size) continue;
        const inspectedNodes = [...addedKeys].flatMap(key => {
          const element = sequenceLayout.element(key);
          return element ? [element] : [];
        });
        const turnID = processes().rows.get(group.entryKeys[0])?.turnID ?? '';
        if (inspectedNodes.length && inspectedNodes.some(protectionFor(turnID, 'sequence'))) {
          props.choices.observe(sequenceIdentity(group.key), 'automatic');
          props.choices.reveal(sequenceIdentity(group.key));
        }
      }
    });
    if (previous && next !== previous) untrack(() => sequenceLayout.captureReading(next));
    previousSequences = { threadID: props.thread?.thread_id, value: next };
    return next;
  });
  const sequenceLayout = createFlowerToolSequenceLayout(sequences, props.scroll);
  createEffect(() => {
    const groups = processes();
    const animate = liveArrival();
    titleReveal.revealingEntries();
    const threadID = props.thread?.thread_id;
    const execution = props.thread?.current_execution;
    if (threadID && execution && props.thread?.status === 'running') {
      props.choices.observe(identity(execution.turn_id), 'none');
    }
    let cancelled = false;
    onCleanup(() => { cancelled = true; });
    // Let this snapshot mount its fresh titles before settling automatic folds.
    queueMicrotask(() => untrack(() => {
      if (cancelled) return;
      const revealing = titleReveal.revealingEntries();
      if (!threadID) return;
      for (const group of groups.groups.values()) {
        // Automatic folding must not hide a title that has just arrived.
        if (group.disclosure === 'automatic' && group.processKeys.some(key => revealing.has(key))) continue;
        props.choices.observe(identity(group.turnID), group.disclosure,
          () => {
            const protectedRow = protectionFor(group.turnID, 'turn', animate);
            return group.processKeys.some(key => protectedRow(nodes.get(key)));
          }, () => preserveReadingAnchor(group.processKeys), animate);
      }
    }));
  });

  const finishMotion = (key: string) => {
    motions.delete(key);
    if (motions.size === 0 && layoutAnchor) {
      props.scroll.finishDisclosure(layoutAnchor);
      layoutAnchor = undefined;
    }
    props.scroll.measureAfterLayout();
  };
  onMount(() => { onCleanup(props.scroll.registerDestination(sequenceLayout.prepareDestination)); });
  const subscribeProcess = createFlowerProcessSubscriptions(processes);
  const subscribeContinuation = createFlowerMembershipSubscriptions(() => sequences().continuingEntries);
  const subscribeGroupedEntry = createFlowerMembershipSubscriptions(() => sequences().groupedEntries);
  const [previewSlots, setPreviewSlot] = createStore<Record<string, HTMLSpanElement | undefined>>({});
  const demandedGroups = new Map<string, FlowerToolSequence>();
  const sequenceContext = {
    scroll: props.scroll,
    live: () => liveArrival() && !props.reducedMotion() && !props.scroll.isPreparing(),
    previewSlot: (key: string) => previewSlots[key],
    bindPreview: (key: string, slot: HTMLSpanElement) => {
      setPreviewSlot(key, slot);
      onCleanup(() => { if (previewSlots[key] === slot) setPreviewSlot(key, undefined); });
    },
    standaloneActive: createFlowerMembershipSubscriptions(() => sequences().standaloneActiveTools),
    demand: (group: FlowerToolSequence, expanded: boolean) => {
      // Prepending can register the new header before the old header releases.
      if (expanded) demandedGroups.set(group.key, group);
      else if (demandedGroups.get(group.key) === group) demandedGroups.delete(group.key);
      else return;
      props.onSequenceDemand?.(group, expanded);
    },
    ...sequenceLayout,
    subscribeProcess,
    subscribe: createFlowerSequenceSubscriptions(sequences),
    expanded: (group: FlowerToolSequence) => props.choices.manuallyExpanded(sequenceIdentity(group.key)),
    toggle: (group: FlowerToolSequence, button: HTMLButtonElement) => {
      props.onDisclosure?.();
      if (group.entryKeys.some(key => nodes.get(key)?.contains(document.activeElement))) button.focus({ preventScroll: true });
      const key = sequenceIdentity(group.key);
      const viewportTop = props.choices.manuallyExpanded(key) ? props.scroll.viewport()?.getBoundingClientRect().top : undefined;
      const restoreSummary = viewportTop !== undefined && button.getBoundingClientRect().top < viewportTop;
      props.scroll.activateDisclosure(button);
      props.choices.toggle(key, 'automatic');
      sequenceLayout.flushPlacement();
      if (restoreSummary) props.scroll.restoreReadingAnchor(button, viewportTop);
    },
    contentID: (key: string) => `flower-tool-sequence-${encodeURIComponent(`${props.scope}:${threadID()}:${key}`)}`,
    processExpanded: (turnID: string, disclosure: Parameters<typeof props.choices.expanded>[1]) => props.choices.expanded(identity(turnID), disclosure),
    copy: () => props.copy,
  };
  const titleReveal = createFlowerActivityTitleReveal({
    thread: () => props.thread, entries: () => props.entries,
    liveConfirmed: () => Boolean(props.liveConfirmed?.()) && !props.scroll.isPreparing(), reducedMotion: props.reducedMotion,
    restoration: () => props.receipt?.restoration ?? 0,
    prepareArrival: () => props.scroll.prepareArrival(),
    isVisible: key => {
      const member = sequences().members.get(key);
      return !member || member.active || sequenceContext.expanded(member.group);
    },
  });
  let inspected = new Set<string>();
  const omittedRows = createMemo<ReadonlySet<string>>((previous = new Set()) => {
    const projection = sequences(), turns = processes().rows;
    const retained = new Set<string>();
    for (const group of projection.groups.values()) {
      const open = sequenceContext.expanded(group);
      if (open || inspected.size) for (const key of group.entryKeys) if (open || inspected.has(key)) retained.add(key);
    }
    const omitted = new Set<string>();
    const revealing = titleReveal.revealingEntries();
    for (const key of projection.deferredRows) {
      const turn = turns.get(key);
      if (retained.has(key) || turn?.summaryKey === key || turn?.terminalKey === key || revealing.has(key)) continue;
      const node = nodes.get(key);
      if (node && (node.querySelector('.flower-thinking-disclosure') || untrack(() => protectionFor(turn?.turnID ?? '', 'new-process')(node)))) retained.add(key);
      else omitted.add(key);
    }
    inspected = retained;
    return previous.size === omitted.size && [...omitted].every(key => previous.has(key)) ? previous : omitted;
  });
  const row = (key: string, entry: Accessor<FlowerTimelineEntry>) => {
    const state = subscribeProcess(key);
    const continuation = subscribeContinuation(key);
    const groupedEntry = subscribeGroupedEntry(key);
    const sequenceMember = sequenceContext.subscribe(key);
    const group = () => processes().rows.get(key);
    const process = () => state()?.process ?? false;
    const turnExpanded = createMemo(() => !state() || props.choices.expanded(identity(state()!.turnID), state()!.disclosure));
    const expanded = createMemo(() => !process() || retainedRows().has(key) || turnExpanded());
    const ended = createMemo(() => {
      const current = state();
      const outcome = current?.outcome;
      const notice = props.failureNoticeVisible && props.thread?.current_execution;
      if (notice && current?.turnID === notice.turn_id && group()?.turn?.run_id === notice.run_id && (outcome === 'failed' || outcome === 'interrupted')) return '';
      return outcome && outcome !== 'completed' ? props.copy[outcome] : '';
    });
    // Historical rows can skip offscreen layout immediately. A row that was
    // live keeps its measured layout until the next transcript mount, so
    // completion cannot move the reading anchor before disclosure settles.
    const historical = untrack(() => state()?.historical ?? false);
    const settled = createMemo(() => historical && !process());
    // Decide protection and capture the anchor before inserting summary height.
    const summary = createMemo(() => Boolean(state()?.summary) && state()?.disclosure !== 'none'
      && props.choices.settled(identity(state()!.turnID)));
    const interactionCheckpoint = createMemo(() => {
      const current = entry();
      return state()?.interleavedInputs === true && current.type === 'message'
        && current.blocks.some((block) => block.type === 'input_response');
    });
    const rowReducedMotion = createMemo(() => props.reducedMotion() || props.scroll.isPreparing() || Boolean(state()?.immediateMotion)
      || Boolean(state() && !props.choices.motionEnabled(identity(state()!.turnID))));
    const motion = createFlowerActivityDisclosureMotion(expanded, {
      initialOpen: untrack(expanded),
      reducedMotion: rowReducedMotion,
      adaptive: true,
      closeMaxFrameMs: 1000 / 30,
      closeDurationMs: height => flowerVisibleDisclosureCloseDuration(height, props.scroll.viewport()?.clientHeight ?? height),
      closeEasing: 'cubic-bezier(0.32, 0, 0.2, 1)',
      onLayoutFrame: () => {
        if (motion.state() === 'opening' || motion.state() === 'closing') motions.add(key);
        props.scroll.measureAfterLayout();
      },
      onMotionEnd: () => finishMotion(key),
    });
    const toggle = (button: HTMLButtonElement) => {
      const current = group();
      if (!current || current.disclosure === 'none') return;
      const owner = entry();
      props.onDisclosure?.(!turnExpanded() && requestRow() && owner.type === 'message' ? owner.message.id : undefined, !turnExpanded() ? current.turnID : undefined);
      if (turnExpanded()) {
        const focus = document.activeElement;
        if (current.processKeys.some((id) => focus && nodes.get(id)?.contains(focus))) button.focus({ preventScroll: true });
      }
      layoutAnchor = button;
      props.scroll.activateDisclosure(button);
      props.choices.toggle(identity(current.turnID), current.disclosure);
      setRetainedRows(previous => new Set([...previous].filter(key => !current.processMembers.has(key))));
    };
    onCleanup(() => { nodes.delete(key); motions.delete(key); });
    // Retain inspected content while folded: reopening must preserve nested
    // disclosure choices, selections and the internal reading offset.
    const [contentMounted, setContentMounted] = createSignal(untrack(expanded));
    createEffect(() => { if (expanded()) setContentMounted(true); });
    const Content = () => {
      const content = untrack(() => props.renderEntry(entry, expanded));
      return <Show when={entry().type === 'parent_event' && sequenceMember()} fallback={content}>
        <FlowerToolSequenceNode nodeKey={key}>{content}</FlowerToolSequenceNode>
      </Show>;
    };
    const requestRow = createMemo(() => {
      const current = entry();
      return current.type === 'message' && current.message.role === 'user'
        && !current.blocks.some(block => block.type === 'input_response');
    });
    const Header = () => <Show when={state()?.summary?.turn}><FlowerTurnHeader
      group={state()!.summary!} copy={props.copy} errorStatusLabel={props.errorStatusLabel} tick={props.clock} visible={props.visible}
      connected={() => props.liveConfirmed?.() ?? true} viewport={props.scroll.viewport}
      animate={liveArrival} reducedMotion={props.reducedMotion} inserted={insertedHeader === key}
      status={props.thread?.current_execution?.turn_id === state()?.turnID ? props.thread?.status : undefined}
      sample={props.thread?.turn_clock} toggleable={summary()} expanded={turnExpanded()}
      controls={state()!.summary!.processKeys.filter(key => !omittedRows().has(key)).map(contentID).join(' ')} onToggle={toggle} /></Show>;
    const EndedLabel = () => <>
      <span class="flower-turn-ended-icon" aria-hidden="true">
        <Dynamic component={state()?.outcome === 'cancelled' ? CircleStop : state()?.outcome === 'interrupted' ? AlertCircle : AlertTriangle} size={16} />
      </span>
      <span class="flower-turn-ended-label">{ended()}</span>
    </>;
    return (
      <div class="flower-turn-row" data-flower-turn-id={state()?.turnID} data-flower-turn-process={process() ? 'true' : undefined}
        data-flower-input-checkpoint={interactionCheckpoint() ? 'true' : undefined}
        data-flower-row-message-id={entry().type === 'message' ? (entry() as Extract<FlowerTimelineEntry, { type: 'message' }>).message.id : undefined}
        data-flower-row-event-id={entry().type === 'parent_event' ? (entry() as Extract<FlowerTimelineEntry, { type: 'parent_event' }>).event.id : undefined}
        data-flower-row-decoration-id={entry().type === 'context_compaction' ? (entry() as Extract<FlowerTimelineEntry, { type: 'context_compaction' }>).decoration.decoration_id : undefined}
        data-flower-sequence-continues={continuation() ? 'true' : undefined}
        data-flower-grouped-entry={groupedEntry() ? '' : undefined}
        data-flower-turn-settled={settled() ? 'true' : undefined}>
        <Show when={!requestRow()}><Header /></Show>
        <div id={contentID(key)} class="flower-turn-row-viewport" ref={motion.bindViewport}
          data-state={motion.state()} aria-hidden={!expanded() ? 'true' : undefined} inert={!expanded()}
          style={{ height: motion.height(), display: motion.state() === 'closed' ? 'none' : undefined }}>
          <div class="flower-turn-row-content" data-flower-answer-tail={answerTail(key) ? '' : undefined}
            ref={(node) => { motion.bindContent(node); nodes.set(key, node); }}
            onPointerDown={(event) => startGesture(event.target as Element)}
            onKeyDown={(event) => startGesture(event.target as Element)}
            onContextMenu={event => { menuOwner = { turnID: state()?.turnID, target: event.target as Element }; }}>
            {props.renderInside?.(entry)}<Show when={contentMounted()}><Content /></Show>
          </div>
        </div>
        <Show when={requestRow()}><Header /></Show>
        <Show when={props.renderTurnAttachment && props.thread && state()?.summary?.turn?.run_id} keyed>{run =>
          props.renderTurnAttachment!(props.thread!.thread_id, state()!.turnID, run)}
        </Show>
        <Show when={ended()}>
          <div class="flower-turn-ended" role="status">
            <Show when={props.renderError && state()?.failureRunID} fallback={<EndedLabel />}>
              {runID => props.renderError!(state()!.turnID, runID(), ended())}
            </Show>
          </div>
        </Show>
      </div>
    );
  };
  return <FlowerActivityTitleRevealContext.Provider value={titleReveal}><FlowerToolSequenceContext.Provider value={sequenceContext}><div class="flower-turn-timeline" ref={timeline}>
    <Show when={readingPage().before} keyed>{id => props.renderHistoryBoundary!(id, 'before')}</Show>
    <For each={sectionKeys()}>{sectionKey => {
      const section = subscribeSection(sectionKey);
      const subscribeEntry = createFlowerEntrySubscriptions(() => section()!);
      const keys = createMemo(() => {
        const omitted = omittedRows();
        return section()!.map(entry => entry.key).filter(key => !omitted.has(key));
      });
      return <HistorySection sectionKey={sectionKey} entries={section()!} scroll={props.scroll}><For each={keys()}>{key => {
        const subscribed = subscribeEntry(key);
        const entry = () => subscribed()!;
        return <>{props.renderBefore?.(entry)}{row(key, entry)}</>;
      }}</For></HistorySection>;
    }}</For>
    <Show when={readingPage().after} keyed>{id => props.renderHistoryBoundary!(id, 'after')}</Show>
  </div></FlowerToolSequenceContext.Provider></FlowerActivityTitleRevealContext.Provider>;
}

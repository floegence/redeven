import { createContext, createMemo, createEffect, createSignal, mapArray, onCleanup, onMount, untrack, useContext, type Accessor } from 'solid-js';
import { readPresentationValue } from './presentationIdentity';
import type { FlowerThreadSnapshot } from './contracts/flowerSurfaceContracts';
import type { FlowerTimelineEntry } from './flowerTimelineProjection';
import { flowerActivityIdentity } from './flowerActivityIdentity';
import { flowerToolCallPreviewIdentity } from './toolCallPreview';
import { animateFlowerFoldLabel } from './flowerFoldMotion';

// A bounded visual reveal, never a queue in front of incoming runtime facts.
const MAX_REVEAL_MS = 360;
const FRESH_WINDOW_MS = 450;
const titleEntranceSelector = '.flower-tool-sequence-preview, .flower-activity-inline-line, .flower-thinking-toggle';

function animateTitle(node: HTMLElement, width: number) {
  const steps = Math.max(6, Math.min(32, Math.ceil(width / 9)));
  return node.animate([{ clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0)' }],
    { duration: Math.min(MAX_REVEAL_MS, 120 + steps * 8), easing: `steps(${steps}, end)`, fill: 'backwards' });
}

export function bindReadingTitle(node: HTMLElement, identity: Accessor<string>, claim: (id: string) => boolean, enabled: Accessor<boolean>) {
  onMount(() => {
    const key = createMemo(identity);
    createEffect(() => {
      const fresh = claim(key());
      if (!enabled() || !fresh || window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden || !node.animate || node.closest('[inert], [hidden], .flower-reading-fold, .flower-turn-activity-preview')) return;
      const width = node.getBoundingClientRect().width;
      if (!width) return;
      const animation = animateTitle(node, width);
      onCleanup(() => animation.cancel());
    });
  });
}

export function createFlowerActivityTitleReveal(options: {
  thread: Accessor<FlowerThreadSnapshot | null | undefined>;
  entries: Accessor<readonly FlowerTimelineEntry[]>;
  liveConfirmed: Accessor<boolean>;
  reducedMotion: Accessor<boolean>;
  restoration: Accessor<number>;
  isVisible: (key: string) => boolean;
  prepareArrival: (key: string) => number;
}) {
  let threadID: string | undefined;
  let wasLive = false;
  let wasRunning = false;
  let restoration = options.restoration();
  type TitleEntry = { threadID?: string; turnID?: string; runID?: string; entryKey: string; keys: string[] };
  const added: TitleEntry[] = [], removed: TitleEntry[] = [];
  let currentTurn: string | undefined, currentRun: string | undefined;
  const known = new Map<string, { deadline: number; entryKey: string; owners: number }>();
  const [revision, setRevision] = createSignal(0);
  const animations = new Map<string, {
    entryKey: string;
    node: HTMLElement;
    animation: Animation;
    entrance: Animation;
    report: (revealing: boolean) => void;
    cancel: () => void;
  }>();
  const finishAll = () => {
    for (const active of animations.values()) active.cancel();
    animations.clear();
    for (const arrival of known.values()) arrival.deadline = 0;
  };
  createEffect(() => { if (options.reducedMotion()) finishAll(); });
  // Entries own immutable title identities. Classify each mounted entry once;
  // growth and disclosure changes must not revisit every completed activity.
  const titleEntries = mapArray(options.entries, entry => {
    if (entry.type !== 'message') return undefined;
    const message = readPresentationValue(entry.message);
    const keys: string[] = [];
    for (const block of entry.blocks) {
      if (block.type === 'content' && block.block_type === 'thinking') keys.push(block.key);
      else if (block.type === 'tool_preview') keys.push(flowerToolCallPreviewIdentity(readPresentationValue(block.block.call)));
      else if (block.type === 'activity') {
        const activity = readPresentationValue(block.block);
        for (const item of activity.items) keys.push(flowerActivityIdentity({ threadID: activity.thread_id, turnID: activity.turn_id, runID: activity.run_id,
          itemID: item.kind === 'tool' && item.tool_id ? item.tool_id : item.item_id }));
      }
    }
    if (!keys.length) return undefined;
    const title = { threadID: message.thread_id, turnID: message.turn_id, runID: message.run_id, entryKey: entry.key, keys };
    added.push(title);
    onCleanup(() => removed.push(title));
    return title;
  });
  const arrivals = createMemo(() => {
    const thread = options.thread();
    const entries = titleEntries();
    const live = options.liveConfirmed();
    const restored = restoration !== options.restoration();
    restoration = options.restoration();
    const currentThreadID = thread?.thread_id;
    const sameThread = Boolean(threadID && threadID === currentThreadID);
    const reset = !sameThread || !live || restored;
    if (reset) { finishAll(); known.clear(); }
    const execution = thread?.current_execution;
    const turnID = execution?.turn_id, runID = execution?.run_id;
    const now = performance.now();
    const rebuild = reset || turnID !== currentTurn || runID !== currentRun;
    const fresh = !restored && sameThread && wasLive && live && !document.hidden && (thread?.status === 'running' || wasRunning);
    const matches = (entry: TitleEntry | undefined): entry is TitleEntry => Boolean(entry && execution && entry.threadID === currentThreadID
      && entry.turnID === turnID && entry.runID === runID);
    const unowned: string[] = [];
    if (rebuild) {
      for (const [key, arrival] of known) { arrival.owners = 0; unowned.push(key); }
    } else for (const entry of removed) {
      if (!matches(entry)) continue;
      for (const key of entry.keys) if (--known.get(key)!.owners === 0) unowned.push(key);
    }
    for (const entry of rebuild ? entries : added) {
      if (!matches(entry)) continue;
      for (const key of entry.keys) {
        const prior = known.get(key);
        // Visibility is checked at admission and again against the real node
        // when claimed. It is not a dependency of every historical arrival.
        if (prior) prior.owners++;
        else known.set(key, { entryKey: entry.entryKey, owners: 1, deadline: fresh && untrack(() => options.isVisible(key)) ? now + FRESH_WINDOW_MS : 0 });
      }
    }
    for (const key of unowned) if (!known.get(key)?.owners) known.delete(key);
    added.length = removed.length = 0;
    currentTurn = turnID;
    currentRun = runID;
    threadID = currentThreadID;
    wasLive = live;
    wasRunning = thread?.status === 'running';
    return known;
  });
  onMount(() => {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const onPreference = () => { if (media?.matches) finishAll(); };
    const onVisibility = () => { if (document.hidden) finishAll(); };
    media?.addEventListener('change', onPreference);
    document.addEventListener('visibilitychange', onVisibility);
    onCleanup(() => {
      media?.removeEventListener('change', onPreference);
      document.removeEventListener('visibilitychange', onVisibility);
    });
  });
  onCleanup(finishAll);
  return {
    revealingEntries(): ReadonlySet<string> {
      revision();
      return new Set([...animations.values()].map(active => active.entryKey));
    },
    reveal(key: string, node: HTMLElement, report: (revealing: boolean) => void): () => void {
      const pending = arrivals();
      const trigger = node.closest<HTMLElement>(titleEntranceSelector) ?? node;
      const release = () => {
        // Preview promotion may bind the same call to a replacement node in
        // this update. Transfer its original timing instead of replaying it.
        queueMicrotask(() => {
          const active = animations.get(key);
          if (active?.node === node && !node.isConnected) active.cancel();
        });
      };
      const existing = animations.get(key);
      if (existing) {
        existing.report(false);
        existing.node = node;
        (existing.animation.effect as KeyframeEffect).target = node;
        (existing.entrance.effect as KeyframeEffect).target = trigger;
        existing.report = report;
        report(true);
        return release;
      }
      const arrival = pending.get(key);
      const deadline = arrival?.deadline ?? 0;
      // Claim once even when hidden, so opening old disclosures never replays.
      if (arrival) arrival.deadline = 0;
      if (deadline <= performance.now() || !options.liveConfirmed() || options.reducedMotion()
        || document.hidden || !untrack(() => options.isVisible(key)) || node.closest('[inert]') || !node.getClientRects().length || !node.animate) {
        report(false);
        return () => {};
      }
      const width = node.getBoundingClientRect().width;
      if (width <= 0) { report(false); return () => {}; }
      report(true);
      const folded = trigger.classList.contains('flower-tool-sequence-preview');
      const animation = folded ? animateFlowerFoldLabel(node) : animateTitle(node, width);
      // Keep the complete row measurable and accessible while placement and
      // both viewport owners make room. Nothing paints at the stale position.
      animation.pause();
      const entrance = trigger.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 80, fill: 'backwards' });
      entrance.pause();
      const active = { entryKey: arrival!.entryKey, node, animation, entrance, report, cancel: () => {
        animations.delete(key);
        animation.cancel();
        entrance.cancel();
        active.report(false);
        setRevision(value => value + 1);
      } };
      animations.set(key, active);
      setRevision(value => value + 1);
      queueMicrotask(() => {
        if (animations.get(key) !== active) return;
        const delay = options.prepareArrival(key);
        animation.effect!.updateTiming({ delay });
        animation.play();
        if (folded && !delay) entrance.cancel();
        else { entrance.effect!.updateTiming({ delay }); entrance.play(); }
      });
      void Promise.allSettled([animation.finished, entrance.finished]).then(() => {
        if (animations.get(key) === active) active.cancel();
      });
      return release;
    },
  };
}

export const FlowerActivityTitleRevealContext = createContext<ReturnType<typeof createFlowerActivityTitleReveal>>();

export function useFlowerActivityTitleReveal(key: Accessor<string>, urgent: Accessor<boolean> = () => false) {
  const context = useContext(FlowerActivityTitleRevealContext);
  const [revealing, setRevealing] = createSignal(true);
  return {
    revealing,
    bind: (node: HTMLElement) => {
      let release: (() => void) | undefined;
      onMount(() => {
        release = context?.reveal(key(), node, setRevealing);
        if (!context) setRevealing(false);
      });
      createEffect(() => {
        // Urgent outcomes expose the row and actions immediately. Its title
        // still completes the same reveal without delaying runtime facts.
        if (urgent()) {
          const line = node.closest(titleEntranceSelector);
          for (const animation of line?.getAnimations() ?? []) {
            if ((animation.effect as KeyframeEffect).getKeyframes().some(frame => 'opacity' in frame)) animation.finish();
          }
        }
      });
      onCleanup(() => release?.());
    },
  };
}

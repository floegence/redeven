import { HistoryReadFailure, HistoryReadPending } from './FlowerHistoryLoading';
import { showCompaction } from './chat/flowerContextPresentation';
import { For, Show, batch, children, createEffect, createMemo, createSignal, createUniqueId, onCleanup, onMount, untrack, type Accessor, type JSX } from 'solid-js';
import { ChevronRight, FileText, Layers } from '@floegence/floe-webapp-core/icons';
import { readingIdentity, readingRoot, type createFlowerReadingDocument, type ReadingKey, type ReadingNode } from './flowerReadingDocument';
import { headingActive, publishedHeading, readingDraftHeadings, readingHeadings, type ReadingHeading } from './flowerReadingHeadings';
import type { FlowerScrollTailController } from './flowerScrollTail';
import type { FlowerSurfaceCopy } from './copy';
import { historyProseWindow, type HistoryProseWindow } from './historyProseWindow';
import { flowerDurationParts } from './flowerTurnPresentation';
import { blankAssistant, directReadingAnswer, foldableTurnActivity, projectReadingProcess, readingApprovalFact, readingToolPreviews, type ReadingDisplayNode } from './flowerReadingActivityGroups';
import { FlowerKeyedList } from './FlowerKeyedList';
import { FlowerThinkingRecord } from './FlowerThinkingRecord';
import { readingThinkingRecords } from './flowerThinkingRecords';
import { bindFlowerFoldSpace } from './flowerFoldMotion';
import { bindFlowerHeading } from './flowerHeadingFocus';
import { FlowerFoldStats, flowerFoldText } from './FlowerFoldStats';
import { ActivityInspectionScope, createActivityInspectionScope, createFlowerActivityDisclosureMotion, flowerVisibleDisclosureCloseDuration } from './activityDisclosure';

type Document = ReturnType<typeof createFlowerReadingDocument>;
type Props = Readonly<{
  document: Document;
  revision: Accessor<number>;
  liveReceipt?: boolean;
  activeExecution?: Readonly<{ turn_id: string; run_id: string; status?: string }>;
  currentFailure?: Readonly<{ turn_id: string; run_id: string; render: () => JSX.Element }>;
  scroll: FlowerScrollTailController;
  copy: FlowerSurfaceCopy['chat'];
  openDocument?: (target: { id: string; proposalID?: string }) => void;
  renderNode: (parent: ReadingKey, node: Accessor<ReadingNode>) => JSX.Element;
  renderHeading?: (heading: Accessor<ReadingHeading>) => JSX.Element;
  observedHeadings?: ReadonlyMap<string, ReadingHeading>;
  turnHeading?: ReadingHeading;
  activeProcess?: Readonly<{ id: string; rows: readonly ReadingDisplayNode[]; answerTail: boolean }>;
  pendingAnswers?: ReadonlyMap<string, NonNullable<ReadingDisplayNode['drafts']>>;
  renderDraft?: (entry: Accessor<NonNullable<ReadingDisplayNode['drafts']>[number]>) => JSX.Element;
  mixedDraft?: boolean;
  hasDraftWork?: boolean;
  draftApprovalIDs?: readonly string[];
  preserveLiveText?: (node: ReadingNode) => boolean;
  activeCounts?: (row: ReadingDisplayNode) => Pick<ReadingDisplayNode, 'tool_count' | 'failure_count' | 'canceled_count'>;
  renderFailure?: (turnID: string, runID: string, label: string) => JSX.Element;
  renderTurnAttachment?: (turnID: string, runID: string) => JSX.Element;
  renderBodyBoundary?: (parent: ReadingKey, node: ReadingNode, direction: 'before' | 'after') => JSX.Element;
}>;

function PageBoundary(props: Props & { parent: ReadingKey; direction: 'before' | 'after'; folding?: boolean }) {
  const [failed, setFailed] = createSignal(false);
  let marker!: HTMLButtonElement;
  let observer: IntersectionObserver | undefined;
  let pending = false;
  const read = async () => {
    // Closing moves the page marker through the viewport. Ignore even
    // callbacks that were queued before the marker was unobserved.
    if (pending || props.folding || !marker.isConnected) return;
    pending = true;
    setFailed(false);
    try {
      await props.document.read(props.parent, props.direction);
      if (observer && marker.isConnected && props.document.hasMore(props.parent, props.direction)) {
        observer.unobserve(marker);
        queueMicrotask(() => { if (marker.isConnected && !props.folding) observer?.observe(marker); });
      }
    }
    catch { setFailed(true); }
    finally { pending = false; }
  };
  onMount(() => {
    const viewport = props.scroll.viewport();
    if (!viewport) return;
    observer = new IntersectionObserver(records => {
      if (failed() || !records.some(record => record.isIntersecting)) return;
      const fits = viewport.scrollHeight <= viewport.clientHeight + 1;
      if (fits && !props.document.canPrefetch(props.parent)) return;
      if (!fits && props.direction === 'before' && props.scroll.followingLatest()) return;
      void read();
    }, { root: viewport, rootMargin: '320px 0px' });
    createEffect(() => {
      props.scroll.followingLatest();
      observer?.unobserve(marker);
      if (!props.folding) observer?.observe(marker);
    });
    onCleanup(() => { observer?.disconnect(); observer = undefined; });
  });
  return <><Show when={failed() && !props.folding}><HistoryReadFailure retry={() => void read()} /></Show>
  <button ref={marker} type="button" class="flower-history-gap-button" onClick={() => void read()}
    data-flower-reading-boundary={props.direction} aria-busy={(props.revision(), props.document.loading(props.parent))}>
    {props.direction === 'before' ? props.copy.history.older : props.copy.history.newer}
  </button></>;
}

function SiblingList(props: Props & { parent: ReadingKey; directSequence?: string; folding?: boolean; atProcessEnd?: boolean; trackRow: (node: HTMLElement) => void }) {
  const loaded = createMemo<readonly ReadingNode[]>((previous = []) => {
    if (props.folding) return previous;
    props.revision();
    return props.document.rows(props.parent);
  });
  const missingBefore = createMemo(() => (props.revision(), props.document.hasMore(props.parent, 'before')));
  const missingAfter = createMemo(() => (props.revision(), props.document.hasMore(props.parent, 'after')));
  const openTail = createMemo(() => {
    const last = loaded().at(-1), active = props.activeExecution;
    return last?.item?.kind === 'thinking' && !!active && active.turn_id === last.turn_id && active.run_id === last.run_id
      && (props.parent.kind !== 'sequence' || !!props.atProcessEnd);
  });
  const records = createMemo(() => readingThinkingRecords(loaded(), missingBefore(), missingAfter() || openTail(),
    { parent: props.parent, generation: props.document.generation() }));
  const rows = createMemo<readonly ReadingDisplayNode[]>((previous = []) => {
    if (props.folding) return previous;
    props.revision();
    if (props.parent.kind === 'process' && props.activeProcess?.id === props.parent.id) {
      return props.activeProcess.rows;
    }
    if (props.parent.kind === 'process') return projectReadingProcess(props.document, props.parent).rows;
    return loaded().filter(node => (!node.compaction || showCompaction(node.compaction))
      && node.item?.kind !== 'thinking' && (props.parent.kind !== 'sequence' || !blankAssistant(node))) as readonly ReadingDisplayNode[];
  });
  const byKey = createMemo(() => new Map(rows().map(row => [readingIdentity(row.key), row])));
  type Edge = { key: string; node: ReadingNode };
  const prose = createMemo<HistoryProseWindow<Edge>>((previous = { entries: [] }) => {
    const entries = [...byKey()].map(([key, node]) => ({ key, node }));
    const scope = readingIdentity(props.parent);
    const initial = props.document.initial(props.parent);
    const index = initial ? entries.findIndex(row => row.key === readingIdentity(initial)) : -1;
    const seed = index < 0 ? Math.max(0, entries.length - 1) : index;
    // A suffix of a Markdown reply has no reliable block context. Keep the
    // visible boundary in charge of reads until the document can publish it.
    const pending = (row: Edge) => row.node.item?.body && row.node.item.kind !== 'thinking'
      && (row.node.item.kind === 'assistant' || !row.node.textRange)
      && !props.preserveLiveText?.(row.node) ? row.key : undefined;
    if (!previous.entries.length && entries[seed] && pending(entries[seed])) {
      return { thread: scope, entries: [], before: entries[seed].key };
    }
    return historyProseWindow(scope, entries, previous, pending, seed);
  });
  const list = createMemo((previous: { keys: string[]; atTail: boolean } | undefined) => {
    const keys = prose().entries.map(row => row.key), prior = previous?.keys ?? [], tail = prior.at(-1);
    const boundary = tail ? keys.indexOf(tail) : -1;
    const atTail = props.document.initialized(props.parent) && !props.document.hasMore(props.parent, 'after');
    return { keys, prior, atTail, appendFrom: previous?.atTail && atTail && (!tail || boundary >= 0) ? boundary + 1 : keys.length };
  });
  const edge = (direction: 'before' | 'after') => {
    const id = prose()[direction];
    return id ? byKey().get(id) : undefined;
  };
  const deferredRows = new Map<Element, () => void>();
  let observer: IntersectionObserver | undefined;
  const observe = (element: Element, mount: () => void) => {
    deferredRows.set(element, mount);
    observer ??= new IntersectionObserver(records => {
      const visible = records.filter(record => record.isIntersecting && deferredRows.has(record.target));
      if (!visible.length) return;
      props.scroll.preserveLayoutAnchor();
      batch(() => {
        for (const record of visible) {
          const show = deferredRows.get(record.target);
          observer?.unobserve(record.target);
          deferredRows.delete(record.target);
          show?.();
        }
      });
      props.scroll.flushLayout(false);
    }, { root: props.scroll.viewport(), rootMargin: '400px 0px' });
    observer.observe(element);
    onCleanup(() => { observer?.unobserve(element); deferredRows.delete(element); });
  };
  onCleanup(() => observer?.disconnect());
  return <>
    <Show when={edge('before')} keyed fallback={<Show when={missingBefore()}><PageBoundary {...props} direction="before" /></Show>}>{node => props.renderBodyBoundary?.(props.parent, node, 'before')}</Show>
    <For each={list().keys}>{(id, index) => {
      const row = createMemo(() => byKey().get(id)!);
      const height = props.document.retainedRowHeights?.get(id);
      if (height) {
        const [visible, setVisible] = createSignal(false);
        let slot!: HTMLDivElement;
        onMount(() => observe(slot, () => setVisible(true)));
        return <Show when={visible()} fallback={<div ref={element => { slot = element; props.trackRow(element); }} data-flower-reading-node={id} aria-hidden="true" style={{ height: `${height}px` }} />}>{renderRow(id, row)}</Show>;
      }
      const placement = list(), position = index();
      const promoted = row().key.kind === 'sequence' && placement.prior[position] === readingIdentity({ kind: 'item', id: row().key.id });
      return renderRow(id, row, promoted ? 'replace' : position >= placement.appendFrom ? 'insert' : undefined);
    }}</For>
    <Show when={edge('after')} keyed fallback={<Show when={missingAfter()}><PageBoundary {...props} direction="after" /></Show>}>{node => props.renderBodyBoundary?.(props.parent, node, 'after')}</Show>
  </>;

  function renderRow(id: string, row: Accessor<ReadingDisplayNode>, arrival?: 'insert' | 'replace') {
      const key = row().key;
      if (key.kind === 'item' && row().item?.kind === 'thinking') return null;
      const enabled = () => Boolean(props.liveReceipt && !props.scroll.isPreparing() && !props.scroll.reducedMotionPreferred());
      if (key.kind !== 'sequence' && key.kind !== 'process') {
        const trackItem = (node: HTMLElement) => {
          props.trackRow(node);
          const draft = row().drafts?.some(entry => entry.blocks.some(block => block.type === 'activity' || block.type === 'tool_preview'));
          if (!row().tool && !draft) return;
          const fresh = props.document.claimTitle(key.id) || Boolean(arrival && draft);
          bindFlowerHeading(() => node.querySelector<HTMLElement>('.flower-activity-inline-title') ?? undefined, {
            change: row, arriving: fresh, enabled: () => enabled() && !props.folding,
          });
        };
        const published = () => {
          const rendered = untrack(() => props.renderNode(props.parent, row));
          const content = children(() => rendered);
          const notes = () => row()?.tool ? records().get(key.id) : undefined;
          return <Show when={content()}>{visible => <div ref={trackItem} data-flower-reading-node={id}>
            <FlowerThinkingRecord record={notes()?.before} copy={props.copy} />
            {visible()}
            <FlowerThinkingRecord record={notes()?.after} copy={props.copy} />
          </div>}</Show>;
        };
        return <Show when={row().drafts?.[0]} fallback={published()}>{entry => <div ref={trackItem} data-flower-reading-node={id} data-flower-reading-draft={entry().message.id}>{props.renderDraft?.(entry)}</div>}</Show>;
      }
      const controls = createUniqueId();
      const sequence = key.kind === 'sequence';
      const [failed, setFailed] = createSignal(false);
      const [closing, setClosing] = createSignal(false);
      const execution = () => props.activeExecution?.turn_id === row().turn_id && props.activeExecution?.run_id === row().run_id ? props.activeExecution : undefined;
      const activeTurn = () => sequence ? undefined : execution();
      const members = createMemo(() => {
        if (sequence) return;
        props.revision();
        if (!props.document.initialized(key) || props.document.hasMore(key, 'before') || props.document.hasMore(key, 'after')) return;
        return activeTurn() && props.activeProcess?.id === key.id ? props.activeProcess.rows : projectReadingProcess(props.document, key).rows;
      });
      const mixed = () => Boolean(activeTurn() && props.mixedDraft);
      const activityOnly = () => !mixed() && members()?.every(foldableTurnActivity);
      const approvalCount = createMemo(() => {
        const rows = members();
        if (!rows) return;
        const approved = new Set(rows.filter(member => ((member.tool?.facts ?? 0) & readingApprovalFact) !== 0).map(member => member.key.id));
        if (activeTurn() && props.draftApprovalIDs?.some(id => !approved.has(id))) return;
        return approved.size;
      });
      const soleSequence = () => !mixed() && members()?.length === 1 && members()![0].key.kind === 'sequence' ? members()![0] : undefined;
      const inspection = createActivityInspectionScope();
      const directSequence = createMemo<boolean>(previous => {
        if (!sequence) return false;
        if (inspection.inspected()) return previous;
        return props.directSequence === key.id || row().tool_count === 1 && !row().incomplete && !row().drafts?.length && !row().parts;
      }, false);
      const expanded = () => {
        props.revision();
        if (closing()) return false;
        if (!sequence && props.document.automatic(key)) {
          if (props.document.manuallyClosed(key)) return false;
          if (!inspection.inspected() && (activityOnly() || !props.document.initialized(key) && !failed())) return false;
        }
        return directSequence() || props.document.expanded(key);
      };
      const turn = createMemo(() => {
        props.revision();
        const source = row();
        if (sequence || !source.turn_id) return;
        const facts = props.document.turn(props.parent, source.turn_id);
        return facts?.run_id === source.run_id ? facts : undefined;
      });
      const duration = (milliseconds: number) => flowerDurationParts(milliseconds).map(part => props.copy.turnProcess[part.unit](part.count)).join(' ') || props.copy.turnProcess.lessThanSecond;
      const timing = () => {
        const facts = turn();
        if (facts?.ended_at) return props.copy.turnProcess.timingDetail(duration(facts.work_duration_ms), duration(facts.waiting_ms));
      };
      const currentFailure = () => {
        const notice = props.currentFailure;
        if (!sequence && notice && notice.turn_id === row().turn_id && notice.run_id === row().run_id) return notice;
      };
      const counts = createMemo<Pick<ReadingDisplayNode, 'tool_count' | 'failure_count' | 'canceled_count'>>(() => row().incomplete ? {} : props.activeCounts?.(row()) ?? row());
      const canceledCount = () => {
        if (sequence) return counts().canceled_count;
        const complete = members();
        if (!complete || counts().tool_count === undefined) return;
        return complete.reduce((sum, member) => sum + (member.canceled_count ?? Number(member.tool?.status === 'canceled')), counts().canceled_count ?? 0);
      };
      const fields = createMemo(() => {
        props.revision();
        const facts = turn();
        const copy = props.copy.turnProcess;
        const cause = facts?.cancellation_source;
        const stopped = cause && Object.hasOwn(copy.stopSource, cause)
          ? copy.stopSource[cause as keyof typeof copy.stopSource] : `${copy.cancelled} · ${copy.stopSource.unknown}`;
        const activeStatus = activeTurn()?.status;
        const progress = activeStatus === 'waiting_approval' ? copy.waitingApproval : activeStatus === 'waiting_user' ? copy.waitingUser : copy.inProgress;
        const status = !facts || !facts.outcome ? progress : facts.outcome === 'failed' ? copy.failedShort
          : facts.outcome === 'cancelled' ? stopped : facts.outcome === 'interrupted' ? copy.interruptedShort : copy.completed;
        const { tool_count, failure_count } = counts();
        const separateOutcome = currentFailure() || (facts?.has_failure && props.renderFailure);
        const approvals = approvalCount();
        return {
          status: sequence ? copy.continuousTools : separateOutcome ? '' : status,
          time: facts?.ended_at ? copy.total(duration(facts.elapsed_ms)) : '',
          calls: tool_count ? copy.toolCalls(tool_count) : '',
          approvals: approvals ? props.copy.approvalCount(approvals) : '',
          failed: failure_count ? copy.failedCalls(failure_count) : '',
          canceled: canceledCount() ? copy.canceledCalls(canceledCount()!) : '',
        };
      });
      const label = createMemo(() => flowerFoldText(fields()) || (expanded() ? props.copy.turnProcess.collapse : props.copy.turnProcess.expand));
      const open = async (direction: 'before' | 'after' = 'after', automatic = false) => {
        setFailed(false);
        try {
          if (sequence) props.document.expandSequence(props.parent, key);
          else await props.document.open(props.parent, key, direction, automatic);
        }
        catch { setFailed(true); }
      };
      createEffect(() => {
        props.revision();
        const source = row();
        const facts = source.turn_id ? props.document.turn(props.parent, source.turn_id) : undefined;
        const active = props.activeExecution;
        if (!sequence && active && active.turn_id === source.turn_id && active.run_id === source.run_id
          && facts && !facts.outcome && facts.run_id === active.run_id && !props.document.expanded(key) && !props.document.manuallyClosed(key)) untrack(() => void open(props.scroll.followingLatest() ? 'before' : 'after', true));
      });
      const close = () => batch(() => {
        setFailed(false);
        if (activeTurn() && activityOnly()) props.document.foldActivities(key);
        else props.document.close(key);
        setClosing(false);
      });
      let trigger: HTMLButtonElement | undefined;
      const turnPreview = createMemo(() => {
        const rows = activeTurn() && !expanded() ? members() : undefined;
        const last = rows?.at(-1);
        if (!rows || !last || last.turn_id !== row().turn_id || last.run_id !== row().run_id) return;
        const heading = (node: ReadingDisplayNode) => readingHeadings(readingToolPreviews(node),
          readingDraftHeadings(node.drafts ?? []), props.observedHeadings)[0];
        const preview = heading(last);
        if (!activityOnly() || preview && headingActive(preview)) return preview;
        const observed = props.turnHeading;
        if (observed && headingActive(observed)) return observed;
        // An approval can split parallel calls into separate groups. Only a
        // current member may prove that an earlier call is still active.
        for (let i = rows.length - 2; i >= 0; i--) {
          const member = rows[i];
          if (member.turn_id !== last.turn_id || member.run_id !== last.run_id) break;
          const earlier = heading(member);
          if (earlier && headingActive(earlier)) return earlier;
        }
        return preview ?? observed;
      });
      const bodyVisible = createMemo(() => !closing() && (Boolean(turnPreview()) || expanded() && (sequence || props.document.initialized(key))));
      const automaticFold = createMemo(() => !sequence && !bodyVisible() && !activeTurn() && props.document.automatic(key)
        && Boolean(members()?.length) && activityOnly() && !currentFailure() && !turn()?.has_failure && !document.hidden && !props.scroll.isPreparing());
      const immediate = () => typeof Element.prototype.animate !== 'function' || props.scroll.reducedMotionPreferred() || props.scroll.isPreparing();
      const retainPreview = () => closing() && Boolean(turnPreview());
      let body!: HTMLDivElement;
      const finish = () => {
        if (closing()) close();
        if (trigger) props.scroll.finishDisclosure(trigger);
        trigger = undefined;
      };
      const motion = createFlowerActivityDisclosureMotion(bodyVisible, {
        initialOpen: untrack(bodyVisible), reducedMotion: immediate, adaptive: true,
        animateOpen: () => Boolean(trigger || turnPreview() && enabled() && !document.hidden),
        animateClose: () => Boolean(trigger || automaticFold()),
        resizeKey: () => {
          props.revision();
          const group = sequence ? row() : soleSequence();
          if (!expanded()) return 'preview';
          if (directSequence()) return undefined;
          if (!group) return 'members';
          return (group.parts ?? [group]).map(part => props.document.initialized(part.key) ? 'ready' : props.document.loading(part.key) ? 'pending' : 'idle').join();
        },
        retainPreview,
        collapsedHeight: () => retainPreview() ? trigger!.offsetHeight + parseFloat(getComputedStyle(body).paddingBlockStart) : 0,
        openDurationMs: sequence ? undefined : 220,
        onBeforeClose: () => {
          if (automaticFold() || closing()) props.scroll.beginAutomaticFold(() => motion.state() === 'closing', automaticFold() ? body : undefined);
        },
        closePresentation: current => {
          const last = automaticFold() && members()?.at(-1);
          if (!last || !body) return current;
          const identity = readingIdentity(last.key);
          const activity = Array.from(body.children).find(child => child.getAttribute('data-flower-reading-node') === identity);
          const extent = activity ? activity.getBoundingClientRect().bottom - body.getBoundingClientRect().top : body.offsetHeight;
          return extent > 0 && extent < current.height ? { ...current, height: extent } : current;
        },
        closeDurationMs: height => flowerVisibleDisclosureCloseDuration(height, props.scroll.viewport()?.clientHeight ?? height),
        get closeEasing() { return automaticFold() ? 'cubic-bezier(0.4, 0, 0.3, 1)' : undefined; },
        get closeFadeOffset() { return automaticFold() ? 0.28 : undefined; },
        closeMaxFrameMs: 1000 / 30,
        onMotionEnd: finish,
      });
      const displayedPreview = createMemo<ReadingHeading | undefined>(previous => automaticFold() && motion.mounted() ? previous : closing() ? undefined : turnPreview());
      const pending = createMemo(() => !sequence && expanded() && !props.document.initialized(key) && props.document.loading(key));
      onCleanup(() => { if (trigger) props.scroll.releaseDisclosure(trigger); });
      const toggle = (button: HTMLButtonElement) => {
        props.scroll.activateDisclosure(button);
        trigger = button;
        if (closing()) {
          if (!sequence && props.document.automatic(key)) void open();
          setClosing(false);
        } else if (!expanded()) {
          void open();
          if (immediate()) finish();
        }
        else if (motion.mounted() && !immediate() && !(row().parts ?? [row()]).some(part => props.document.loading(part.key))) setClosing(true);
        else { close(); finish(); }
      };
      const action = () => sequence ? (expanded() ? props.copy.turnProcess.collapseTools : props.copy.turnProcess.expandTools)
        : (expanded() ? props.copy.turnProcess.collapse : props.copy.turnProcess.expand);
      const preview = createMemo(() => {
        const source = row(), active = props.activeExecution;
        if (!expanded() && sequence && props.renderHeading && active && source.turn_id === active.turn_id && source.run_id === active.run_id) return source.sequence_previews;
      });
      const headings = createMemo<readonly ReadingHeading[]>((previous = []) => {
        if (props.folding) return previous;
        return expanded() || !props.activeExecution ? [] : readingHeadings(preview(), readingDraftHeadings(row().drafts ?? []), props.observedHeadings);
      });
      const hasSequencePreview = () => headings().length > 0;
      const presentation = createMemo(() => {
        if (sequence) return directSequence() ? 'direct' : 'disclosed';
        props.revision();
        if (closing() || !props.document.automatic(key) || props.document.manuallyClosed(key)) return 'disclosed';
        if (failed() || currentFailure() || turn()?.outcome || turn()?.has_failure || counts().tool_count || counts().failure_count) return 'disclosed';
        const active = activeTurn();
        if (active && (props.hasDraftWork || active.status === 'waiting_approval' || active.status === 'waiting_user')) return 'disclosed';
        const complete = members();
        if (complete?.length === 0 || props.document.loading(key) && !props.document.initialized(key)) return 'hidden';
        return complete && !props.pendingAnswers?.has(key.id) && directReadingAnswer(row(), complete) ? 'direct' : 'disclosed';
      });
      // An empty process already owns its slot before the first live work
      // creates a visible turn button. Its initial history stays static.
      let mounted = false;
      onMount(() => { mounted = true; });
      const summaryKey = () => hasSequencePreview() ? headings() : label();
      const statsEnabled = () => enabled() && !currentFailure() && !turn()?.has_failure
        && !['waiting_approval', 'waiting_user'].includes(activeTurn()?.status ?? '');
      const bindSummary = (node: HTMLElement) => bindFlowerHeading(() => node, {
        change: summaryKey, enabled: statsEnabled, expanded, arriving: Boolean((arrival || mounted && !sequence) && execution()),
      });
      const lines = createMemo(() => presentation() === 'disclosed' ? 1 : 0);
      const group = <div ref={props.trackRow} hidden={presentation() === 'hidden'} data-flower-reading-node={id} data-flower-turn-id={!sequence ? row().turn_id : undefined} class={sequence ? 'flower-tool-sequence-node' : 'flower-turn-row'}>
        <Show when={pending()}><HistoryReadPending /></Show>
        <Show when={failed() && !closing() && !props.folding}><HistoryReadFailure retry={() => sequence ? setFailed(false) : void open()} /></Show>
        <For each={sequence && expanded() && !props.folding ? (row().parts ?? [row()]).filter(part => part.key.kind === 'sequence').map(part => part.key.id) : []}>{partID => {
          const key = { kind: 'sequence' as const, id: partID };
          createEffect(() => { if (!failed()) untrack(() => void props.document.loadMembers(props.parent, key).catch(() => setFailed(true))); });
          onCleanup(() => props.document.releaseMembers(key));
          return null;
        }}</For>
        <div class="flower-reading-fold" ref={node => bindFlowerFoldSpace(node, {
          // A paused reader needs a single anchored height change. The header
          // can temporarily appear onscreen while the draft changes parents.
          lines, enabled: () => enabled() && props.scroll.followingLatest(), expanded, active: () => Boolean(execution()),
          appended: arrival === 'insert', gap: () => [node.parentElement!, 'marginBlockStart'],
        })}>
        <Show when={presentation() === 'disclosed'}><div class={sequence ? 'flower-tool-sequence-header' : 'flower-turn-summary'} data-flower-turn-header={sequence ? undefined : row().turn_id}>
          <button type="button" data-flower-disclosure-trigger class={sequence ? 'flower-tool-sequence-toggle' : 'flower-turn-summary-button'}
            aria-expanded={expanded()} aria-controls={controls} title={timing()} aria-description={timing()} aria-label={hasSequencePreview() ? undefined : `${action()}: ${label()}`}
            onClick={event => toggle(event.currentTarget)}>
            <Show when={sequence} fallback={<><span class="flower-turn-header-label" ref={bindSummary}><span class="flower-turn-header-details"><FlowerFoldStats turn fields={flowerFoldText(fields()) ? fields() : { status: label() }} /></span></span>
              <ChevronRight class="flower-turn-summary-chevron" aria-hidden="true" /></>}>
              <Show when={expanded()}><span class="flower-tool-sequence-rail" aria-hidden="true" /></Show>
              <span class="flower-tool-sequence-summary" ref={bindSummary} data-preview={headings().some(headingActive) ? 'active' : headings().length ? 'recent' : undefined}>
                <Show when={hasSequencePreview()} fallback={<><Layers class="flower-tool-sequence-icon" aria-hidden="true" />
                  <span class="flower-tool-sequence-label"><FlowerFoldStats fields={{ calls: fields().calls || props.copy.turnProcess.continuousTools,
                    failed: fields().failed, canceled: fields().canceled }} />
                  </span></>}><span class="flower-visually-hidden">{action()}: </span><span class="flower-tool-sequence-current">
                  <FlowerKeyedList each={headings()} identity={heading => heading.id}>{heading =>
                    <span class="flower-tool-sequence-preview" ref={() => props.document.claimTitle(heading().id)} data-flower-sequence-preview={heading().id}>{props.renderHeading?.(heading)}</span>}
                  </FlowerKeyedList>
                </span></Show>
                <ChevronRight class="flower-tool-sequence-chevron" aria-hidden="true" />
              </span>
            </Show>
          </button>
        </div></Show>
        </div>
        <div id={controls} ref={motion.bindViewport} data-motion={motion.state()} hidden={!motion.mounted()} inert={closing() || !expanded() && !turnPreview()} aria-busy={pending()}
          class={sequence ? 'flower-tool-sequence-body' : 'flower-reading-process-viewport'}
          style={{ height: motion.height(), overflow: motion.state() === 'open' ? undefined : 'clip' }}>
          <Show when={motion.mounted()}><div ref={node => { body = node; motion.bindContent(node); }} class={sequence ? 'flower-reading-sequence-content' : 'flower-reading-process-body'}
            data-flower-direct-answer={!sequence && presentation() === 'direct' ? '' : undefined}
            data-flower-answer-tail={!sequence && props.activeProcess?.id === key.id && props.activeProcess.answerTail ? '' : undefined}>
            <Show when={displayedPreview()} fallback={<ActivityInspectionScope.Provider value={inspection.hold}>{renderMembers()}</ActivityInspectionScope.Provider>}>{heading =>
              <div class="flower-turn-activity-preview"><span class="flower-tool-sequence-preview" ref={node => {
                const fresh = props.document.claimTitle(heading().id) || Boolean(mounted && members()?.at(-1)?.drafts?.length);
                bindFlowerHeading(() => node, { change: heading, enabled: statsEnabled, expanded,
                  arriving: Boolean(execution() && !trigger && (arrival || fresh)) });
              }}>{props.renderHeading?.(heading)}</span></div>}
            </Show>
          </div></Show>
        </div>
        <Show when={!sequence && props.openDocument}>
          <For each={row().documents}>{doc => (
            <button type="button" class="flower-document-result" data-flower-document-result
              onClick={() => props.openDocument?.({ id: doc.id, proposalID: doc.proposal_id })}>
              <FileText class="h-4 w-4" aria-hidden="true" />
              <span title={doc.title}>{doc.title || props.copy.toolActivity.docsOpen}</span>
              <strong>{doc.proposal_id ? props.copy.toolActivity.docsReview : props.copy.toolActivity.docsOpen}</strong>
              <ChevronRight class="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}</For>
        </Show>
        <Show when={!sequence && props.renderTurnAttachment && row().turn_id && row().run_id} keyed>{run =>
          props.renderTurnAttachment!(row().turn_id!, run)}
        </Show>
        <Show when={currentFailure()} fallback={
          <Show when={turn()?.has_failure && props.renderFailure}>{renderFailure => renderFailure()(row().turn_id!, turn()!.run_id,
            turn()!.outcome === 'failed' ? props.copy.runErrorTitle : props.copy.turnProcess.interrupted)}</Show>
        }>{notice => notice().render()}</Show>
      </div>;
      if (sequence) return group;
      return <>{group}<For each={props.pendingAnswers?.get(key.id)}>{entry =>
        <div data-flower-reading-draft={entry.message.id}>{props.renderDraft?.(() => entry)}</div>}
      </For></>;

      function renderMembers() {
        return <>
          <Show when={row().parts} fallback={childRows(row)}>{parts => <For each={parts().map(part => readingIdentity(part.key))}>{partID => {
            const part = createMemo(() => parts().find(part => readingIdentity(part.key) === partID)!);
            if (part().key.kind !== 'sequence') return renderRow(partID, part);
            return childRows(part);
          }}</For>}</Show>
          <Show when={sequence && (props.revision(), !props.document.hasMore(row().parts?.at(-1)?.key ?? key, 'after'))}><FlowerKeyedList each={row().drafts ?? []} identity={entry => entry.key}>{entry =>
            <div data-flower-reading-draft={entry().message.id}>{props.renderDraft?.(entry)}</div>}</FlowerKeyedList></Show>
        </>;
      }

      function childRows(node: Accessor<ReadingNode>) {
        const pending = () => { props.revision(); return !props.folding && !closing() && node().key.kind === 'sequence' && !props.document.initialized(node().key); };
        return <>
          <Show when={pending()}>
            <FlowerKeyedList each={props.renderHeading ? node().sequence_previews?.map(tool => publishedHeading(tool, execution() ? props.observedHeadings?.get(tool.item_id) : undefined)) ?? [] : []} identity={heading => heading.id}>{heading =>
              <div class="flower-tool-sequence-preview" data-flower-member-preview={heading().id}>{props.renderHeading!(heading)}</div>}
            </FlowerKeyedList>
            <Show when={(props.revision(), props.document.loading(node().key))}><HistoryReadPending /></Show>
          </Show>
          <SiblingList {...props} parent={node().key} folding={props.folding || automaticFold() || closing()}
            atProcessEnd={row() === rows().at(-1) && (!row().parts || node() === row().parts!.at(-1))}
            directSequence={node().key.kind === 'process' && !automaticFold() ? soleSequence()?.key.id : undefined} />
        </>;
      }
  }
}

export function FlowerReadingTimeline(props: Props) {
  const rows = new Set<HTMLElement>();
  const outside = new Set<HTMLElement>();
  const sizes = new WeakMap<Element, number>();
  let visibility: IntersectionObserver | undefined, sizing: ResizeObserver | undefined;
  const trackRow = (node: HTMLElement) => {
    rows.add(node);
    sizing?.observe(node);
    visibility?.observe(node);
    onCleanup(() => {
      rows.delete(node);
      outside.delete(node);
      visibility?.unobserve(node);
      sizing?.unobserve(node);
    });
  };
  onMount(() => {
    const owner = props.document;
    const viewport = props.scroll.viewport();
    if (!viewport) return;
    const update = (records: IntersectionObserverEntry[]) => {
      for (const record of records) {
        const node = record.target as HTMLElement;
        if (record.isIntersecting || !rows.has(node)) outside.delete(node);
        else outside.add(node);
      }
    };
    visibility = new IntersectionObserver(update, { root: viewport, rootMargin: '320px 0px' });
    sizing = new ResizeObserver(records => {
      for (const record of records) sizes.set(record.target, record.borderBoxSize[0]?.blockSize ?? 0);
    });
    for (const node of rows) { visibility.observe(node); sizing.observe(node); }
    owner.trackRows(() => {
      update(visibility!.takeRecords());
      const heights = new Map<string, number>();
      for (const node of outside) {
        const height = sizes.get(node);
        if (height) heights.set(node.dataset.flowerReadingNode!, height);
      }
      return heights;
    });
    onCleanup(() => { owner.trackRows(); sizing?.disconnect(); visibility?.disconnect(); });
  });
  return <div class="flower-turn-timeline flower-reading-timeline"><SiblingList {...props} parent={readingRoot} trackRow={trackRow} /></div>;
}

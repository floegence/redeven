import { composerAction, FlowerComposerActions, threadExecutionBlocksRecovery, type ComposerAction } from './composer/FlowerComposerActions';
import { FlowerRequestDeadlineError, withFlowerRequestDeadline } from './requestDeadline';
import { rediProgressScene } from './icons/rediScene';
import { FlowerProgressIndicator } from './chat/FlowerProgressIndicator';
import { flowerRunProgress } from './flowerLiveProgress';
import { flowerLiveProgressLabel } from './flowerLiveProgressLabel';
import { For, Show, batch, createEffect, createMemo, createSignal, onCleanup, untrack, type Accessor, type JSX } from 'solid-js';
import { Dynamic } from 'solid-js/web';
import { Button, Checkbox, ConfirmDialog } from '@floegence/floe-webapp-core/ui';
import { Check, ChevronDown, ChevronLeft, Copy, ExternalLink, Pencil, Plus, Refresh, Trash, Workflow, X } from '@floegence/floe-webapp-core/icons';
import { CircleAlert, CircleCheck, CircleStop, Eye, LoaderCircle, MessageCircle, MessageCircleReply, ShieldQuestionMark } from 'lucide-solid';
import { FlowerThreadWave } from './FlowerThreadWave';
import { StatusDisclosure, StatusRows } from './FlowerThreadStatus';
import { FlowerSideResizeHandle } from './FlowerSideResizeHandle';
import { fmtFlowerShortTime } from './flowerTimestamp';
import { flowerInteractionTime } from './threads/threadListModel';
import type { FlowerAttachmentStagingScope, FlowerSurfaceAdapter, FlowerThreadSnapshot } from './contracts/flowerSurfaceContracts';
import { createFlowerAttachmentController } from './attachments/createFlowerAttachmentController';
import { sideMessageAttachmentPath } from '../host/messageAttachmentPath';
import { FlowerMessageImage } from './chat/FlowerMessageImage';
import { createSubmittedImages, previewUploadID } from './attachments/submittedImages';
import type { FlowerAttachmentPreviewSource } from './attachments/FlowerAttachmentPreviewWindow';
import { observeSideConversation, type SideDetail } from './sideConversationObservation';
import type { FlowerSurfaceCopy } from './copy';
import { FlowerSideReading } from './FlowerSideReading';
import { createFlowerSendMotion } from './flowerSendMotion';
import { createFlowerMotionPreference } from './flowerMotionPreference';
import { bindFlowerComposerMotion } from './composer/bindFlowerComposerMotion';
import { createFlowerTimelineReceipt } from './flowerTimelineReceipt';
import { activeFlowerReadingExecution, createFlowerReadingSession, isSettlingFlowerReply } from './flowerReadingSession';
import { FlowerReplyOutcome, FlowerTurnError } from './FlowerTurnError';
import { FlowerFailureRetry, FlowerInlineFailure } from './FlowerInlineFailure';
import { hasVisibleFlowerText } from './authoredText';
import { FlowerUserMessageActions, type UserMessageEditScope } from './chat/FlowerUserMessageActions';
import { FlowerMarkdownBlock } from './chat/markdown/FlowerMarkdownBlock';
import { FlowerComposerEntry, FlowerComposerFooter, FlowerMessageBubble } from './chat/FlowerConversationPresentation';
import { composerQueueShortcut, FlowerComposerTextarea, submitComposerOnEnter } from './composer/FlowerComposerTextarea';
import { createFlowerTranscriptScroll } from './flowerTranscriptViewport';
import { FlowerScrollToLatest } from './FlowerScrollToLatest';
import { createHistoryLoadingScope, FlowerHistoryFailure, FlowerHistoryLoading, HistoryLoadingContext } from './FlowerHistoryLoading';
import { createActivityReadQueue } from './activityReadQueue';
import { transcriptPassage } from './chat/transcriptPassage';
import { FlowerContextMenu } from './FlowerContextMenu';
import { useTranscriptEditingLabels, useTranscriptLauncher } from './GlobalFlowerContextMenu';
import { captureTranscriptLink, TranscriptLinkActions, type TranscriptLink } from './chat/TranscriptLinkActions';
import { writeTextToClipboard } from './clipboard';
import { flowerDraftContextAction, flowerDraftPrompt } from './composer/flowerDraftReferenceModel';
import { FlowerPassageQuoteDialog } from './composer/FlowerPassageQuoteDialog';
import { createFlowerComposerDraftCoordinator, type FlowerComposerDraftReference } from './composer/createFlowerComposerDraftCoordinator';
import { consumeFlowerComposerInput } from './composer/consumeFlowerComposerInput';
import { observedTurnRequestKeys } from './transportOutbox';
import { freezeSideTurn, sideFirstMessageKey, type FrozenSideTurn, type SideFollowUp, type SidePassage } from './sideConversation';

export type SideSelection = Readonly<{ itemID: string; text: string; sourceSHA256: string; label: string }>;
type DraftPassage = SideSelection & Readonly<{ reuse?: boolean }>;
type SideQuote = Extract<FlowerComposerDraftReference, {kind:'snapshot'}>;
type SideDraft = {
  question: string;
  passages: readonly DraftPassage[];
  quotes: readonly SideQuote[];
  files: readonly File[];
  copyFiles?: boolean;
  workspaceBusy?: boolean;
  scope?: FlowerAttachmentStagingScope;
  first?: FrozenSideTurn;
  next?: SideFollowUp;
  changed?: DraftPassage;
  busy?: boolean;
  deliveryError?: string;
};
type Location = Readonly<{ parent: string; child: string | null }>;
type SidePendingPresentation = Readonly<{ parent: string; child: string; title: string; host: FlowerSurfaceAdapter }>;
type SideDeletionStatus = Readonly<{ parent: string; child: string; title: string; host: FlowerSurfaceAdapter; status: 'deleting' | 'unconfirmed' | 'not_deleted' | 'confirmed' | 'conflict' }>;

const sideStatusIcons = {
  idle: MessageCircle,
  running: FlowerThreadWave,
  waiting_user: MessageCircleReply,
  waiting_approval: ShieldQuestionMark,
  failed: CircleAlert,
  success: CircleCheck,
  canceled: CircleStop,
  read_only: Eye,
  syncing: LoaderCircle,
};

function SideRowContent(props: {
  title: string;
  status: FlowerThreadSnapshot['status'] | 'syncing';
  label: string;
  children?: JSX.Element;
}) {
  return <>
    <span class="flower-side-row-icon" data-status={props.status} aria-hidden="true"><Dynamic component={sideStatusIcons[props.status]} /></span>
    <span class="flower-side-row-title" title={props.title}>{props.title}</span>
    <span class="flower-side-row-meta">
      <span class="flower-side-status" data-status={props.status}>{props.label}</span>
      {props.children}
    </span>
  </>;
}

export function createFlowerSideConversations(options: {
  parent: Accessor<string>; parentModel: Accessor<string>; canCreate: Accessor<boolean>; adapter: Accessor<FlowerSurfaceAdapter>; copy: Accessor<FlowerSurfaceCopy>;
  contextOnlyAvailable?: Accessor<boolean>;
  showParentStatus?: () => void;
  presentRunError?: (error: FlowerThreadSnapshot['error']) => string;
  editScope?: () => UserMessageEditScope;
  renderTool?: (row: import('./privateActivityScope').PrivateActivityRow) => import('solid-js').JSX.Element;
  openImage?: (source: FlowerAttachmentPreviewSource) => void;
  clock?: Accessor<number>;
  today?: Accessor<Date>;
  launcher?: () => HTMLElement | undefined;
  selectionPending?: Accessor<boolean>;
  visible?: Accessor<boolean>;
  activityReads?: ReturnType<typeof createActivityReadQueue>;
}) {
  const copy = options.copy;
  const activityReads = options.activityReads ?? createActivityReadQueue();
  const [place, setPlace] = createSignal<Location>();
  const draftKey = (p: Location) => JSON.stringify([p.parent, p.child]);
  const destinations = new Map<string, Location>();
  const [motion, setMotion] = createSignal<'open' | 'close'>();
  const mounted = () => place()?.parent === options.parent();
  const active = () => mounted() && motion() !== 'close' && !options.selectionPending?.();
  const [rows, setRows] = createSignal<readonly FlowerThreadSnapshot[]>([]);
  const rowsByID = createMemo(() => new Map(rows().map(row => [row.thread_id, row])));
  const [confirmedEmpty, setConfirmedEmpty] = createSignal(false);
  const [pendingPresentations, setPendingPresentations] = createSignal<readonly SidePendingPresentation[]>([]);
  const [deletionStatuses, setDeletionStatuses] = createSignal<readonly SideDeletionStatus[]>([]);
  const [cursor, setCursor] = createSignal('');
  const [listLoading, setListLoading] = createSignal(false);
  const [loadedDetail, setDetail] = createSignal<SideDetail>();
  // Parent selection can change before the effect that restores its destination runs.
  const detail = createMemo(() => mounted() ? loadedDetail() : undefined);
  const progress = createMemo(() => {
    const view = detail();
    if (!view || view.current.activity !== 'active' || place()?.child !== view.thread.thread_id) return null;
    return flowerRunProgress(view.thread);
  });
  const [revision, tick] = createSignal(0);
  const [reload, refresh] = createSignal(0);
  const [listRevision, setListRevision] = createSignal(0);
  let listRead: AbortController | undefined;
  let listGeneration = 0;
  const refreshList = () => {
    setConfirmedEmpty(false);
    listGeneration += 1;
    listRead?.abort();
    setListRevision(value => value + 1);
  };
  const [admitted, setAdmitted] = createSignal<readonly { key: string; text: string; sentAt: number; files: readonly File[] }[]>([]);
  const images = createMemo(() => { options.adapter(); return createSubmittedImages(); });
  const rememberImages = (key: string, ids: readonly string[], files: readonly File[]) => {
    files.forEach((file, index) => { if (file.type.startsWith('image/') && ids[index]) images().remember(key, ids[index]!, file); });
  };
  const localImages = (files: readonly File[]) => <For each={files.filter(file => file.type.startsWith('image/'))}>{file => {
    const load = async () => file;
    return <FlowerMessageImage src={file.name} alt={file.name} name={file.name} localImage={file} staged load={load} unavailableLabel={copy().chat.media.unavailable}
      thumbnail={!options.openImage} onOpen={() => options.openImage?.({id: crypto.randomUUID(), name: file.name, mimeType: file.type, load})} />;
  }}</For>;
  const [readError, setReadError] = createSignal('');
  const [actionError, setProblem] = createSignal('');
  const [listError, setListError] = createSignal('');
  const problem = () => actionError() || (place()?.child === null ? listError() : '');
  const [moreBusy, setMoreBusy] = createSignal(false);
  const [deletion, setDeletion] = createSignal<{source: Location; child: string; title: string; host: FlowerSurfaceAdapter}>();
  const [incoming, setIncoming] = createSignal<SideSelection>();
  const [loading, setLoading] = createSignal(false);
  const [retrying, setRetrying] = createSignal<Location>();
  const launch = useTranscriptLauncher();
  const editingLabels = useTranscriptEditingLabels();
  const [menu, setMenu] = createSignal<{place: Location; text: string; x:number; y:number; restore:HTMLElement; link?: TranscriptLink}>();
  const [editor, setEditor] = createSignal<{place: Location; quote: SideQuote}>();
  let focusReturn: HTMLElement | undefined;
  let panel: HTMLElement | undefined;
  let textarea: HTMLTextAreaElement | undefined;
  const timeline = createFlowerTimelineReceipt();
  const visibleReader = () => active() && !loading() && (options.visible?.() ?? !document.hidden);
  const historyLoading = createHistoryLoadingScope(loading);
  const sendMotion = createFlowerSendMotion();
  const reducedMotion = createFlowerMotionPreference();
  const scroll = createFlowerTranscriptScroll({
    columnHost: () => panel,
    document: () => reading.current()?.document,
    reducedMotionPreferred: reducedMotion,
    liveContentGrowing: () => visibleReader() && detail()?.current.activity === 'active',
  });
  onCleanup(() => scroll.dispose());
  const readingChild = createMemo(() => detail()?.thread.thread_id ?? '');
  const readingAPI = createMemo(() => {
    const target = place();
    if (target?.child && target.child === readingChild()) return options.adapter().sideConversations?.reading(target.parent, target.child);
  });
  const execution = () => activeFlowerReadingExecution(detail()?.thread);
  const reading = createFlowerReadingSession(readingChild, readingAPI, scroll, options.adapter, execution,
    child => draftKey({ parent: options.parent(), child }));
  createEffect(() => {
    reading.revision();
    const owner = reading.current();
    if (!owner?.prepared || owner.restored || !visibleReader()) return;
    queueMicrotask(() => {
      if (owner === reading.current() && visibleReader() && !owner.restored) reading.restorePosition();
    });
  });
  const [readMarker,setReadMarker] = createSignal<HTMLElement>();
  const receiptScope = () => ({seen:new Map<string,number>(), marking:new Set<string>()});
  let receipts = receiptScope();
  let fileInput: HTMLInputElement | undefined;
  let disposed = false;
  const coordinator = createFlowerComposerDraftCoordinator();
  const submissions = new Map<string, SideDraft & { sentAt: number; nonce: string }>();
  onCleanup(() => {disposed = true; drafts.clear(); submissions.clear(); coordinator.dispose();});
  const drafts = new Map<string, SideDraft>();
  const draftFor = (p: Location) => {
    const key = draftKey(p);
    let draft = drafts.get(key);
    if (!draft) {
      const session = coordinator.open(key);
      draft = {
        get question() { return session.snapshot().value.text; },
        set question(text) { session.mutate(value => ({...value, text})); },
        get quotes() { return session.snapshot().value.references.filter((ref): ref is SideQuote => ref.kind === 'snapshot'); },
        set quotes(references) { session.mutate(value => ({...value, references})); },
        passages: [], files: [],
      };
      drafts.set(key, draft);
    }
    return draft;
  };
  const draft = () => { revision(); const p = place(); return p && p.child !== null ? draftFor(p) : undefined; };
  const submission = () => { revision(); const p = place(); return p && submissions.get(draftKey(p)); };
  const failedSubmission = () => { const sent = submission(); return sent?.deliveryError && (sent.first || sent.next) ? sent : undefined; };
  const delivery = () => {
    if (submission()?.busy) return 'sending';
    if (!detail() && loading() && admitted().length) return 'syncing';
  };
  const changed = () => tick(n => n + 1);
  const refreshAll = () => { refreshList(); refresh(n => n + 1); };
  const clear = () => { setProblem(''); setDeletion(undefined); setIncoming(undefined); setMenu(undefined); setEditor(undefined); setAdmitted([]); };
  const current = (p: Location) => !disposed && active() && place() === p;
  const sameDeleteTarget = (state: SideDeletionStatus, target: Pick<SideDeletionStatus, 'parent' | 'child' | 'host'>) =>
    state.parent === target.parent && state.child === target.child && state.host === target.host;
  const deletionStatusFor = (parent: string, child: string, host = options.adapter()) =>
    deletionStatuses().find(state => state.parent === parent && state.child === child && state.host === host);
  const setDeletionStatus = (target: Pick<SideDeletionStatus, 'parent' | 'child' | 'title' | 'host'>, status?: SideDeletionStatus['status']) => {
    setDeletionStatuses(previous => {
      const remaining = previous.filter(state => !sameDeleteTarget(state, target));
      return status ? [...remaining, {...target, status}] : remaining;
    });
  };
  const visiblePendingPresentations = createMemo(() => pendingPresentations().filter(presentation =>
    presentation.parent === options.parent() && presentation.host === options.adapter()
      && !rowsByID().has(presentation.child)));
  const titlesByID = createMemo(() => {
    const titles = new Map(visiblePendingPresentations().map(item => [item.child, item.title]));
    for (const [id, row] of rowsByID()) titles.set(id, row.title || copy().threadList.untitled);
    return titles;
  });
  const applySideList = (parent: string, host: FlowerSurfaceAdapter, page: {threads: readonly FlowerThreadSnapshot[]; next_cursor?: string}, source: 'refresh' | 'verification') => batch(() => {
    const listed = new Set(page.threads.map(row => row.thread_id));
    const complete = !page.next_cursor;
    setPendingPresentations(previous => previous.filter(presentation => presentation.host !== host || presentation.parent !== parent || !listed.has(presentation.child)));
    let conflict = false;
    let settledIssue = false;
    const nextStatuses = deletionStatuses().flatMap(state => {
      if (state.host !== host || state.parent !== parent) return [state];
      const isListed = listed.has(state.child);
      if (state.status === 'deleting') return [state];
      if (state.status === 'confirmed') {
        if (isListed) {
          conflict = true;
          return [{...state, status:'conflict' as const}];
        }
        if (!complete) return [state];
        settledIssue = true;
        return [];
      }
      if (state.status === 'conflict') {
        if (isListed) { conflict = true; return [state]; }
        if (!complete) return [state];
        settledIssue = true;
        return [];
      }
      if (state.status === 'unconfirmed') {
        if (!isListed) {
          if (!complete) return [state];
          settledIssue = true;
          return [];
        }
        if (source === 'refresh') {
          settledIssue = true;
          return [{...state, status:'not_deleted' as const}];
        }
        return [state];
      }
      if (!isListed) {
        if (!complete) return [state];
        settledIssue = true;
        return [];
      }
      return [state];
    });
    setDeletionStatuses(nextStatuses);
    const hidden = new Set(nextStatuses.filter(state => state.parent === parent && state.host === host
      && (state.status === 'confirmed' || state.status === 'conflict')).map(state => state.child));
    setRows(page.threads.filter(row => !hidden.has(row.thread_id)));
    setCursor(page.next_cursor || '');
    setConfirmedEmpty(complete && page.threads.length === 0);
    if (conflict && options.parent() === parent && options.adapter() === host) setProblem(copy().threadList.sideDeleteConflict);
    else if (settledIssue && options.parent() === parent && options.adapter() === host
      && [copy().threadList.sideDeleteConflict, copy().threadList.sideDeleteUnconfirmed].includes(problem())) setProblem('');
  });
  const releaseSubmissionScope = async (sent: SideDraft, api: NonNullable<FlowerSurfaceAdapter['sideConversations']>) => {
    const scope = sent.scope;
    sent.scope = undefined;
    if (scope) await api.attachments?.releaseAttachmentStagingScope(scope).catch(() => { /* Unreleased staging expires. */ });
  };
  const navigate = (p: Location) => batch(() => {
    const outgoing = place();
    if (outgoing?.child && deletionStatusFor(outgoing.parent, outgoing.child)?.status !== 'confirmed') reading.remember();
    if (!active()) setMotion('open');
    if (p.child === null) refreshList();
    clear(); setDetail(undefined); destinations.set(p.parent, p); setPlace(p);
  });
  const returnToList = () => {
    const child = place()?.child;
    const list = {parent: options.parent(), child: null};
    navigate(list);
    queueMicrotask(() => {
      if (!current(list)) return;
      const trigger = child ? panel?.querySelector<HTMLElement>(`[data-side-id="${CSS.escape(child)}"] .flower-side-row`) : panel?.querySelector<HTMLElement>('.flower-side-new');
      (trigger ?? panel)?.focus({preventScroll:true});
      trigger?.scrollIntoView({block:'nearest'});
    });
  };
  const openList = (el: HTMLElement) => { const parent = options.parent(); if (!parent) return; focusReturn = el; navigate({ parent, child: null }); };
  const openDraft = (selection?: SideSelection, el?: HTMLElement) => {
    const parent = options.parent(); if (!parent || (!options.canCreate() && !submissions.get(draftKey({parent,child:''}))?.first)) return;
    if (el) focusReturn = el;
    const previous = place();
    const p = active() && previous?.child === '' ? previous : {parent, child: ''};
    if (p !== previous) navigate(p);
    const d = draftFor(p);
    if (selection && (d.question || d.passages.length || d.files.length || submissions.has(draftKey(p)) || d.busy)) setIncoming(selection);
    else if (selection) d.passages = [selection];
    changed(); queueMicrotask(() => { if (current(p)) textarea?.focus({preventScroll:true}); });
  };
  const close = () => {
    const p = place();
    if (!p || !active()) return;
    const target = focusReturn?.isConnected && !focusReturn.closest('[inert]') ? focusReturn : options.launcher?.();
    reading.remember();
    destinations.delete(p.parent);
    focusReturn = undefined;
    setMotion('close');
    target?.focus({preventScroll:true});
    const finish = () => {
      if (disposed || place() !== p || motion() !== 'close') return;
      clear(); setPlace(undefined); setDetail(undefined);
    };
    const transitions = panel?.getAnimations?.().filter(animation => animation instanceof CSSTransition) ?? [];
    if (transitions.length) void Promise.allSettled(transitions.map(animation => animation.finished)).then(finish);
    else finish();
  };
  const errorLabel = (e: unknown) => e instanceof Error && e.message || copy().chat.loadErrorTitle;
  const fail = (e: unknown) => setProblem(errorLabel(e));
  const editLocked = () => { const d = draft(); return !d || d.busy || detail()?.thread.status === 'read_only' || options.adapter().canMutate === false; };
  const quoteLocked = () => editLocked() || loading() || !detail() || detail()?.thread.status === 'read_only';
  const hasQuestion = (d?: SideDraft) => Boolean(d && (hasVisibleFlowerText(d.question) || d.quotes.length || d.files.length || d.passages.length));
  const openMenu = (event: MouseEvent | KeyboardEvent) => {
    if (event.defaultPrevented) return;
    const p = place(), target = event.target, viewport = event.currentTarget;
    if (!p || p.child === null || !current(p) || !(target instanceof Element) || !(viewport instanceof HTMLElement)) return;
    const selection = window.getSelection(), anchor = selection?.anchorNode;
    const origin = event instanceof KeyboardEvent && !selection?.isCollapsed && anchor && viewport.contains(anchor)
      ? (anchor instanceof Element ? anchor : anchor.parentElement) : target;
    if (!origin || !viewport.contains(origin)) return;
    const row = origin.closest<HTMLElement>('.flower-side-message');
    const text = detail() ? transcriptPassage(selection, origin, row) : '';
    event.preventDefault(); event.stopPropagation();
    const link = captureTranscriptLink(target, options.adapter().messageLink, editingLabels?.());
    const rect = (link?.element ?? origin).getBoundingClientRect();
    setMenu({place:p, text, link, restore:link?.element ?? viewport, x:event instanceof MouseEvent ? event.clientX : rect.left, y:event instanceof MouseEvent ? event.clientY : rect.top});
  };
  const editPassage = () => {
    const selected = menu(); setMenu(undefined);
    if (!selected || !current(selected.place) || quoteLocked()) return;
    const label = copy().threadList.quotedText;
    setEditor({place:selected.place, quote:{local_id:crypto.randomUUID(), kind:'snapshot', label,
      snapshot:{kind:'text', label, text:selected.text}, quoteComment:''}});
  };
  const quoteView = () => {
    const edit = editor();
    return edit && {owner:edit.place, text:edit.quote.snapshot.text, comment:edit.quote.quoteComment ?? '',
      editing:draft()?.quotes.some(q => q.local_id === edit.quote.local_id) === true};
  };
  const saveQuote = () => {
    const edit = editor();
    if (!edit || !current(edit.place) || quoteLocked() || !edit.quote.quoteComment?.trim()) return;
    const d = draftFor(edit.place), q = edit.quote;
    d.quotes = d.quotes.some(ref => ref.local_id === q.local_id) ? d.quotes.map(ref => ref.local_id === q.local_id ? q : ref) : [...d.quotes,q];
    setEditor(undefined); changed(); queueMicrotask(() => {if (current(edit.place)) textarea?.focus({preventScroll:true});});
  };
  let listParent: string | undefined;
  let listHost = options.adapter();
  createEffect(() => {
    const parent = options.parent(), host = options.adapter(), adapter = host.sideConversations; listRevision();
    const generation = ++listGeneration;
    const hostChanged = listHost !== host;
    const ownerChanged = listParent !== parent || hostChanged;
    listParent = parent; listHost = host;
    listRead?.abort(); const read = new AbortController(); listRead = read;
    const ownsRead = () => !read.signal.aborted && listRead === read && listGeneration === generation
      && options.parent() === parent && options.adapter() === host;
    if (hostChanged) {
      setPendingPresentations([]); setDeletionStatuses([]);
      destinations.clear(); drafts.clear(); submissions.clear(); coordinator.reset(); receipts = receiptScope();
    }
    if (hostChanged || (ownerChanged && untrack(place)?.parent !== parent)) {
      focusReturn = undefined;
      setMotion(undefined);
      clear(); setDetail(undefined);
      setPlace(parent && adapter ? destinations.get(parent) : undefined);
    }
    if (ownerChanged) { setRows([]); setConfirmedEmpty(false); }
    setCursor(''); setMoreBusy(false); setListError('');
    if (parent && adapter) {
      setListLoading(true);
      void adapter.list(parent, '', read.signal).then(page => {
        if (ownsRead()) applySideList(parent, host, page, 'refresh');
      }).catch(e => { if (ownsRead()) setListError(errorLabel(e)); })
        .finally(() => { if (ownsRead()) setListLoading(false); });
    } else {
      setListLoading(false);
    }
    onCleanup(() => read.abort());
  });
  const emptyIndex = () => confirmedEmpty() && !visiblePendingPresentations().length && !problem();
  createEffect(() => {
    const list = place();
    if (!list || !active() || list.child !== null || listLoading() || !emptyIndex()
      || !options.canCreate() || options.adapter().canMutate === false) return;
    const entry = {parent:list.parent, child:''};
    untrack(() => navigate(entry));
    queueMicrotask(() => {
      if (current(entry) && document.activeElement === panel) textarea?.focus({preventScroll:true});
    });
  });
  const more = async (source?: HTMLButtonElement) => {
    const controller = listRead, generation = listGeneration, parent = options.parent(), host = options.adapter(), after = cursor(), adapter = host.sideConversations;
    if (!controller || !after || !adapter || moreBusy()) return;
    setMoreBusy(true);
    setListError('');
    try {
      const page = await adapter.list(parent, after, controller.signal);
      if (controller.signal.aborted || controller !== listRead || generation !== listGeneration || options.parent() !== parent || options.adapter() !== host) return;
      const card = source?.matches(':focus-visible') ? source.closest('.flower-status-card') : undefined;
      const previous = titlesByID();
      const known = new Map([...rows(), ...page.threads].map(row => [row.thread_id, row]));
      applySideList(parent, host, {threads:[...known.values()], next_cursor:page.next_cursor}, 'refresh');
      if (card) {
        const first = page.threads.find(row => !previous.has(row.thread_id) && titlesByID().has(row.thread_id));
        if (first) card.querySelector<HTMLButtonElement>(`[data-status-side-id="${CSS.escape(first.thread_id)}"]`)?.focus();
      }
    } catch (e) {
      if (!controller.signal.aborted) setListError(errorLabel(e));
    } finally {
      if (!controller.signal.aborted) setMoreBusy(false);
    }
  };
  createEffect(() => {
    const p = place(), adapter = options.adapter().sideConversations; reload();
    setReadError('');
    if (!p?.child || !active() || !adapter) {setLoading(false); return;}
    setLoading(true);
    const reader = observeSideConversation(adapter, p.parent, p.child, (view, live, publication) => {
      if (!current(p)) return;
      const key = draftKey(p), sent = submissions.get(key), command = sent?.next;
      if (sent && command && view.current.thread_id === p.child && observedTurnRequestKeys(view.current).has(command.client_request_id)) {
        submissions.delete(key);
        rememberImages(command.client_request_id, command.input.attachments?.map(item => item.attachment_id) ?? [], sent.files);
        if (!view.current.queue?.some(turn => turn.request_key === command.client_request_id)) {
          setAdmitted(rows => [...rows, {key:command.client_request_id, text:command.input.text, sentAt:sent.sentAt, files:sent.files}]);
        }
        void releaseSubmissionScope(sent, adapter);
        changed();
      }
      const previous = detail()?.current;
      if (previous?.thread_id === view.current.thread_id && previous.activity === 'active'
        && isSettlingFlowerReply(previous.run_id, view.current.run_id, view.current)) scroll.preserveReplyPosition();
      timeline.observe(live);
      setDetail(view);
      reading.publish(publication, live);
      setLoading(false);
    }, error => {
      if (!current(p)) return;
      reading.forget(draftKey(p));
      setAdmitted([]); setMenu(undefined); setEditor(undefined); setDetail(undefined); setLoading(false);
      setReadError(errorLabel(error));
    }, () => {
      // A transport interruption retires the observer, not the authorized reader.
      if (current(p)) setLoading(true);
    });
    onCleanup(() => reader.close());
  });
  createEffect(() => {
    const p=place(), view=detail(), marker=readMarker(), mark=options.adapter().sideConversations?.markRead;
    if (!p?.child || !view || !marker || !mark || !visibleReader() || menu() || editor() || deletion() || problem()) return;
    const {seen,marking} = receipts;
    const status=view.thread.read_status;
    const revision=status.snapshot.activity_revision, key=draftKey(p);
    if (view.openingActivityRevision!==revision || !status.is_unread
      || !Number.isSafeInteger(revision) || revision<=Math.max(status.read_state.last_seen_activity_revision,seen.get(key)??0)) return;
    let visible=false;
    const token=JSON.stringify([key,revision]);
    const confirm=()=>{
      if (!visible || !marker.isConnected || !current(p) || detail()!==view || document.visibilityState!=='visible' || !document.hasFocus() || marking.has(token) || (seen.get(key)??0)>=revision) return;
      const box=marker.getBoundingClientRect();
      const bounds=scroll.viewport()?.getBoundingClientRect();
      if(!bounds || box.width<=0 || box.height<=0 || box.top<Math.max(0,bounds.top) || box.bottom>Math.min(innerHeight,bounds.bottom) || box.left<Math.max(0,bounds.left) || box.right>Math.min(innerWidth,bounds.right)) return;
      if(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)!==marker) { occlusion.observe(document.body,{subtree:true,attributes:true,childList:true}); return; }
      occlusion.disconnect();
      marking.add(token);
      void mark(p.parent,p.child!,revision).then(confirmed=>seen.set(key,Math.max(seen.get(key)??0,confirmed))).catch(()=>{}).finally(()=>marking.delete(token));
    };
    let frame=0;
    const occlusion=new MutationObserver(()=>{if(!frame) frame=requestAnimationFrame(()=>{frame=0;confirm();});});
    // In a scaled host, Chromium subtracts rounded viewport coordinates. A
    // fully visible 1px tail can report 0.99997. Keep the outer visibility
    // check, then require the exact local bounds and unobstructed hit above.
    const full=0.9999;
    const observer=new IntersectionObserver(entries=>{visible=(entries.at(-1)?.intersectionRatio??0)>=full;confirm();},{threshold:[full,1]});
    observer.observe(marker); document.addEventListener('visibilitychange',confirm); globalThis.addEventListener('focus',confirm);
    onCleanup(()=>{visible=false;observer.disconnect();occlusion.disconnect();cancelAnimationFrame(frame);document.removeEventListener('visibilitychange',confirm);globalThis.removeEventListener('focus',confirm);});
  });
  const emptyEditor = (d: SideDraft) => !d.question && !d.files.length && !d.quotes.length && !d.passages.length;
  const restoreSubmission = (p: Location, sent: SideDraft) => {
    const key = draftKey(p), editor = draftFor(p);
    if (submissions.get(key) !== sent || !emptyEditor(editor)) return;
    editor.question = sent.question; editor.quotes = sent.quotes; editor.files = sent.files;
    editor.passages = sent.passages; editor.changed = sent.changed;
    editor.copyFiles = sent.copyFiles; editor.workspaceBusy = sent.workspaceBusy;
    submissions.delete(key); changed();
  };
  const submit = async (retry = false, submissionMode: 'steer' | 'queue' = 'steer') => {
    const p = place(), host = options.adapter(), api = host.sideConversations;
    if (!p || !current(p) || p.child === null || loading() || !api || host.canMutate === false) return;
    const key = draftKey(p), authoring = draftFor(p), previous = submissions.get(key);
    if (retry ? !previous || (!previous.first && !previous.next) : !!previous) return;
    const d = previous ?? {...authoring, sentAt: Date.now(), nonce: crypto.randomUUID()};
    if (!hasQuestion(d) || d.busy || d.changed || resuming() || stopPending() || incoming() || editor() || (p.child && !d.next && quoteLocked())) return;
    if (!previous) {
      authoring.workspaceBusy = false;
      d.workspaceBusy = false;
      const session = coordinator.open(key), snapshot = session.snapshot();
      session.mutate(value => ({ ...value, ...consumeFlowerComposerInput(session, {text:d.question, revision:snapshot.text_revision, references:d.quotes}) }));
      authoring.passages = []; authoring.files = [];
      sendMotion.begin(`user:${d.nonce}`);
      submissions.set(key, d);
    }
    d.busy = true; d.deliveryError = undefined; changed(); setProblem('');
    if (p.child) void reading.latest({ send: true });
    let dispatched = false;
    const recovering = !!(d.first || d.next);
    const model = () => p.child ? detail()?.thread.model_id : options.parentModel();
    const modelID = model();
    const contextOnly = options.contextOnlyAvailable?.() && !d.copyFiles;
    const valid = () => current(p) && !loading() && host === options.adapter() && host.canMutate !== false && modelID === model();
    try {
      const nonce = d.nonce;
      let ids: string[] = [];
      if (!d.first && !d.next && d.files.length) {
        const files = d.files, attachments = api.attachments;
        if (!attachments || !modelID || (!p.child && !options.canCreate())) return;
        const capability = await attachments.loadAttachmentCapability(modelID);
        if (!valid()) return;
        if (capability.model_id !== modelID) throw new Error(copy().attachments.unavailable);
        const target = p.child || `side-draft:${p.parent}:${nonce}`;
        d.scope = await attachments.createAttachmentStagingScope(target, {kind:p.child ? 'thread' : 'draft'});
        if (d.scope.target_id !== target) throw new Error(copy().attachments.unavailable);
        if (!valid()) return;
        const upload = createFlowerAttachmentController({capability, stagingScope:d.scope, upload:attachments.uploadAttachment});
        try {
          upload.addFiles(files, 'file');
          await upload.waitForIdle();
          if (!valid()) return;
          ids = upload.snapshot().items.flatMap(item => item.status === 'staged_ready' && item.staged ? [item.staged.attachment_id] : []);
          if (ids.length !== files.length) throw new Error(copy().attachments.errorUploadFailed);
        } finally {upload.dispose();}
      }
      if (!p.child) {
        if (!d.first) {
          if (!options.canCreate()) return;
          const question = d.question, selections = d.passages;
          const passages: SidePassage[] = selections.map(s => ({ item_id:s.itemID, label:s.label, text:s.text, source_sha256:s.sourceSHA256, reuse_snapshot:s.reuse === true }));
          d.first = await freezeSideTurn(p.parent, {
            question, passages, nonce, attachment_ids: ids,
            ...(contextOnly ? {context_only: true} : {}),
            storage_generation: await host.resolveStorageGeneration?.() ?? '', staging_scope_id: d.scope?.staging_scope_id ?? '',
          });
        }
        const key = await sideFirstMessageKey(d.first.client_request_id);
        sendMotion.transfer(nonce, key);
        if (!valid()) return;
        dispatched = true;
        const first = d.first;
        const ack = await withFlowerRequestDeadline(() => api.start(p.parent, first, d.scope), copy().chat.sendUnknownDescription);
        if (submissions.get(draftKey(p)) !== d) return;
        submissions.delete(draftKey(p));
        setPendingPresentations(previous => [...previous.filter(item => item.host !== host || item.parent !== p.parent || item.child !== ack.child_id),
          {parent:p.parent, child:ack.child_id, title:first.question.trim() || copy().threadList.untitled, host}]);
        const dest = {parent:p.parent, child:ack.child_id};
        if (destinations.get(p.parent) === p) destinations.set(p.parent, dest);
        authoring.copyFiles = false;
        const destDraft = draftFor(dest);
        if (emptyEditor(destDraft)) {
          destDraft.question = authoring.question; destDraft.quotes = authoring.quotes;
          destDraft.passages = authoring.passages; destDraft.files = authoring.files;
          authoring.question = ''; authoring.quotes = []; authoring.passages = []; authoring.files = [];
        }
        if (current(p) && options.adapter() === host) {
          navigate(dest);
          rememberImages(key, d.first.attachment_ids, d.files);
          setAdmitted([{key, text:d.first.question, sentAt:d.sentAt, files:d.files}]);
        }
      } else {
        d.next ??= { storage_generation: await host.resolveStorageGeneration?.() ?? '', client_request_id: nonce, submission_mode: submissionMode, ...(d.scope ? {staging_scope_id:d.scope.staging_scope_id} : {}), input: {text: flowerDraftPrompt(d.question,d.quotes), context_action:flowerDraftContextAction(d.quotes,copy().chat.titleFallback), ...(ids.length ? {attachments:ids.map(attachment_id => ({attachment_id}))} : {})} };
        if (!valid()) return;
        dispatched = true;
        const child = p.child, next = d.next;
        await withFlowerRequestDeadline(() => api.send(p.parent, child, next, d.scope), copy().chat.sendUnknownDescription);
        if (submissions.get(draftKey(p)) !== d) return;
        submissions.delete(draftKey(p));
        if (current(p) && options.adapter() === host) {
          const sent = {key:d.next.client_request_id, text:d.next.input.text, sentAt:d.sentAt, files:d.files};
          rememberImages(sent.key, d.next.input.attachments?.map(item => item.attachment_id) ?? [], d.files);
          setAdmitted(rows => [...rows,sent]);
        }
      }
      await releaseSubmissionScope(d, api);
      if (p.parent === options.parent() && options.adapter() === host) refreshList();
    } catch (e) {
      if (submissions.get(key) !== d) return;
      if (dispatched && d.first && e && typeof e === 'object' && 'code' in e && 'status' in e) {
        if (e.status === 409 && e.code === 'SIDE_PARENT_WORKSPACE_BUSY' && !d.first.context_only) {
          d.first = undefined;
          d.workspaceBusy = true;
          return;
        }
        if (e.status === 409 && e.code === 'SIDE_WORKING_FILES_NOT_PREPARED') {
          d.first = undefined;
          if (current(p)) setProblem([copy().threadList.sideFilesRejected, e instanceof Error ? e.message : ''].filter(Boolean).join('\n'));
          return;
        }
        if (e.status === 403 && e.code === 'SIDE_CREATION_DISABLED') d.first = undefined;
        else if (e.status === 409 && e.code === 'SIDE_PASSAGE_CHANGED') {
          const data = 'data' in e ? e.data : undefined;
          const index = data && typeof data === 'object' && 'passage_index' in data ? data.passage_index : undefined;
          if (typeof index === 'number' && Number.isSafeInteger(index) && index >= 0 && index < d.first.passages.length && d.passages[index]) {
            d.changed = d.passages[index];
            d.first = undefined;
          }
        }
      }
      if (dispatched && (d.first || d.next)) d.deliveryError = e instanceof FlowerRequestDeadlineError ? copy().chat.sendUnknownDescription : e instanceof Error ? e.message : copy().chat.loadErrorTitle;
      else if (!d.changed && current(p)) fail(e);
    } finally {
      if ((!d.first && !d.next) || (!dispatched && !recovering)) {
        d.first = undefined; d.next = undefined;
        // A fresh draft uses a new staging scope. Its editor need not wait for cleanup.
        void releaseSubmissionScope(d, api);
        if (!disposed && host === options.adapter()) restoreSubmission(p, d);
      }
      d.busy = false; changed();
    }
  };
  const requestDelete = (child: string, title: string) => {
    const source = place(), host = options.adapter();
    const status = source && deletionStatusFor(source.parent, child, host)?.status;
    if (source && current(source) && host.canMutate !== false && status !== 'deleting' && status !== 'unconfirmed' && status !== 'confirmed' && status !== 'conflict') {
      setDeletion({source, child, title, host});
    }
  };
  const hasHTTPResponse = (error: unknown) => Boolean(error && typeof error === 'object' && 'status' in error
    && typeof error.status === 'number' && Number.isSafeInteger(error.status) && error.status > 0);
  const cleanupDeletedDraft = (target: Pick<SideDeletionStatus, 'parent' | 'child' | 'host'>) => {
    const key = draftKey({parent:target.parent, child:target.child});
    reading.forget(key);
    drafts.delete(key);
    submissions.delete(key);
    coordinator.open(key).clear();
    if (destinations.get(target.parent)?.child === target.child) destinations.set(target.parent, {parent:target.parent, child:null});
    setPendingPresentations(previous => previous.filter(item => item.parent !== target.parent || item.child !== target.child || item.host !== target.host));
  };
  const completeDeletion = (target: Pick<SideDeletionStatus, 'parent' | 'child' | 'title' | 'host'>) => {
    cleanupDeletedDraft(target);
    setDeletionStatus(target, 'confirmed');
    if (target.parent !== options.parent()) return;
    setRows(previous => previous.filter(row => row.thread_id !== target.child));
    const displayed = place();
    if (displayed?.child === target.child && current(displayed)) navigate({parent:target.parent,child:null});
    else refreshList();
  };
  const remove = async () => {
    const target = deletion();
    if (!target || !current(target.source) || target.host !== options.adapter()) return;
    const {host} = target, api = host.sideConversations, p = {parent: target.source.parent, child: target.child};
    if (!api || host.canMutate === false || draftFor(p).busy || submissions.get(draftKey(p))?.busy) return;
    const d = draftFor(p), identity = {parent:p.parent, child:p.child, title:target.title, host};
    d.busy = true; changed(); setProblem(''); setDeletionStatus(identity, 'deleting'); setDeletion(undefined);
    try {
      await api.remove(p.parent,p.child);
      if (disposed || host !== options.adapter() || drafts.get(draftKey(p)) !== d) return;
      completeDeletion(identity);
    } catch (error) {
      if (disposed || host !== options.adapter()) return;
      setDeletionStatus(identity, 'unconfirmed');
      if (p.parent === options.parent()) setProblem(copy().threadList.sideDeleteUnconfirmed);
      const generation = listGeneration;
      try {
        const page = await api.list(p.parent, '', new AbortController().signal);
        if (disposed || host !== options.adapter() || p.parent !== options.parent() || generation !== listGeneration) return;
        applySideList(p.parent, host, page, 'verification');
        const targetListed = page.threads.some(row => row.thread_id === p.child);
        if (!targetListed && !page.next_cursor) {
          cleanupDeletedDraft(identity);
          const displayed = place();
          if (displayed?.child === p.child && current(displayed)) navigate({parent:p.parent,child:null});
        } else {
          const rejected = targetListed && hasHTTPResponse(error);
          setDeletionStatus(identity, rejected ? 'not_deleted' : 'unconfirmed');
          setProblem(rejected && error instanceof Error ? error.message : copy().threadList.sideDeleteUnconfirmed);
        }
      } catch {
        if (options.parent() === p.parent && options.adapter() === host) setProblem(copy().threadList.sideDeleteUnconfirmed);
      }
    } finally {
      d.busy = false;
      if (deletionStatusFor(p.parent, p.child, host)?.status === 'deleting') setDeletionStatus(identity);
      if (!disposed && options.adapter() === host) changed();
    }
  };
  type StopTarget = {place: Location; child: string; turn: string; run: string};
  const stopTarget = createMemo<StopTarget | undefined>(previous => {
    const p = place(), view = detail()?.current;
    if (loading() || !p?.child || view?.activity !== 'active' || view.thread_id !== p.child || !view.turn_id || !view.run_id || options.adapter().canMutate === false) return;
    if (previous?.place === p && previous.turn === view.turn_id && previous.run === view.run_id) return previous;
    return {place: p, child: p.child, turn: view.turn_id, run: view.run_id};
  });
  const [stopping, setStopping] = createSignal<ReturnType<typeof stopTarget>>();
  const stopPending = () => !!stopping() && stopping()?.place === place();
  const stop = async (target: NonNullable<ReturnType<typeof stopTarget>>) => {
    const api = options.adapter().sideConversations;
    if (!api || target !== stopTarget() || stopping() === target) return;
    setStopping(target);
    try {
      await api.stop(target.place.parent, target.child, {expected_turn_id: target.turn, expected_run_id: target.run, client_request_id: crypto.randomUUID()});
      if (target === stopTarget()) refreshAll();
    } catch (e) { if (target === stopTarget()) fail(e); }
    finally { if (stopping() === target) setStopping(undefined); }
  };
  const occupied = () => Boolean(draft()?.question || hasQuestion(draft()));
  const resumeTarget = createMemo(() => {
    const p = place(), view = detail(), api = options.adapter().sideConversations;
    if (!p?.child || !current(p) || !api?.resume || !view || quoteLocked() || stopPending()
      || submission() || draft()?.next || draft()?.changed || incoming() || editor() || occupied()) return;
    const {thread, current: execution} = view;
    const revision = thread.settings_revision;
    if (thread.thread_id !== p.child || execution.thread_id !== p.child || execution.activity !== 'idle'
      || !execution.can_resume || !execution.turn_id || !execution.run_id || thread.read_only_reason
      || threadExecutionBlocksRecovery(thread) || revision == null || !Number.isSafeInteger(revision) || revision < 0) return;
    return {place: p, child: p.child, observation: view.observation, input: {
      turn_id: execution.turn_id, run_id: execution.run_id, expected_settings_revision: revision,
    }};
  });
  const [resumingChildren, setResumingChildren] = createSignal<ReadonlySet<string>>(new Set());
  const resuming = () => resumingChildren().has(place()?.child ?? '');
  const resume = async () => {
    const target = resumeTarget(), api = options.adapter().sideConversations;
    if (!target || !api?.resume || resuming()) return;
    setResumingChildren(previous => new Set(previous).add(target.child));
    try {
      await withFlowerRequestDeadline(() => api.resume!(target.place.parent, target.child, target.input), copy().chat.syncTimeout);
      if (current(target.place)) refreshAll();
    } catch (error) {
      if (current(target.place)) fail(error);
    } finally {
      setResumingChildren(previous => { const next = new Set(previous); next.delete(target.child); return next; });
    }
  };
  const primaryAction = () => composerAction({occupied: occupied(), canStop: !!stopTarget(), canResume: !!resumeTarget()});
  const actionTarget = (action: ComposerAction) => {
    if (action === 'resume') {
      const target = resumeTarget();
      return target && JSON.stringify([target.place, target.observation, target.input]);
    }
    return action === 'stop' ? stopTarget() : place();
  };
  const activateAction = (action: ComposerAction) => {
    if (action === 'resume') return void resume();
    const target = stopTarget();
    if (action === 'stop') { if (target) void stop(target); return; }
    if (action === 'send') void submit();
  };
  const sending = () => Boolean(submission()?.busy || draft()?.busy);
  const sendDisabled = () => !hasQuestion(draft()) || !!submission() || draft()?.busy === true || !!draft()?.changed || !!incoming()
    || (place()?.child ? quoteLocked() : !options.canCreate()) || options.adapter().canMutate === false;
  const replyFailure = (error: NonNullable<FlowerThreadSnapshot['error']>) => {
    const p = place(), api = options.adapter().sideConversations, execution = detail()?.current;
    if (!p?.child || !execution?.turn_id || !execution.run_id || !api) return <p role="alert">{options.presentRunError?.(error) || error.message}</p>;
    const child = p.child, turn = execution.turn_id, run = execution.run_id;
    const mayRetry = () => {
      const view = detail();
      return current(p) && !loading() && view?.current.turn_id === turn && view.current.run_id === run && view.thread.status === 'failed'
        && !view.thread.active_run_id && !view.thread.approval_pending && !view.thread.input_request && !view.thread.queued_turn_count
        && !view.thread.read_only_reason && options.adapter().canMutate !== false && !submission() && retrying() !== p;
    };
    const retry = async () => {
      if (!api.retryReply || !mayRetry()) return;
      setRetrying(p);
      try { await api.retryReply(p.parent, child, turn, run); if (current(p)) refreshAll(); }
      catch (cause) { if (current(p)) fail(cause); }
      finally { if (retrying() === p) setRetrying(undefined); }
    };
    return <FlowerReplyOutcome current class="flower-error-card flower-run-error" label={copy().chat.runErrorTitle}
      detailsLabel={copy().chat.runErrorDetails} closeLabel={copy().computer.close}
      action={<Show when={api.retryReply && /^(provider_|chatgpt_)/.test(error.code ?? '')}><FlowerFailureRetry disabled={!mayRetry()} loading={retrying() === p} onClick={() => void retry()}>{copy().chat.retryReply}</FlowerFailureRetry></Show>}>
      {() => <FlowerTurnError load={async signal => api.turnError ? await api.turnError(p.parent, child, turn, run, signal) ?? error : error}
        summary={value => options.presentRunError?.(value) || value.message} loadingLabel={copy().chat.history.loading}
        failedLabel={copy().chat.toolActivity.detailUnavailable} retryLabel={copy().chat.toolActivity.reloadDetails}
        copyLabel={copy().chat.runErrorCopyDetails} copiedLabel={copy().chat.messageCopied} onCopyError={fail}/>}
    </FlowerReplyOutcome>;
  };
  const sideDeletionMessage = (state: SideDeletionStatus, active = false) => {
    if (state.status === 'deleting') return active ? copy().threadList.sideDeletingActive : copy().threadList.sideDeleting;
    if (state.status === 'unconfirmed') return copy().threadList.sideDeleteUnconfirmed;
    if (state.status === 'not_deleted') return copy().threadList.sideDeleteNotCompleted;
    if (state.status === 'conflict') return copy().threadList.sideDeleteConflict;
    return '';
  };
  const LocalUserMessage = (row: { requestKey: string; text: string; sentAt: number; files: readonly File[]; children?: JSX.Element }) => {
    const [formatted, setFormatted] = createSignal(false);
    return <div class="flower-side-message flower-message-row flower-message-row-user" data-role="user" ref={el => sendMotion.bind(el, `user:${row.requestKey}`)}>
      <div class="flower-message-block-stack flower-message-block-stack-user">
        {localImages(row.files)}
        <FlowerMessageBubble user><Show when={formatted()} fallback={<div class="flower-message-plain-text">{row.text}</div>}>
          <FlowerMarkdownBlock content={row.text} userLineBreaks mediaEnabled={false} diagramLabels={copy().chat.diagram}
            copyCodeLabel={copy().chat.copyCode} codeCopiedLabel={copy().chat.codeCopied}/>
        </Show></FlowerMessageBubble>
        <FlowerUserMessageActions createdAt={row.sentAt} labels={copy().chat} formatted={formatted()}
          original={row.text ? () => row.text : undefined} toggle={row.text ? () => setFormatted(value => !value) : undefined} onError={fail}>
          {row.children}
        </FlowerUserMessageActions>
      </div>
    </div>;
  };
  const composingFirst = () => place()?.child === '' && !submission() && !admitted().length;
  const selectedChild = () => active() ? place()?.child : undefined;
  const openRow = (id: string, source?: HTMLButtonElement) => {
    const parent = options.parent();
    if (!parent || !titlesByID().has(id) || deletionStatusFor(parent, id)?.status === 'deleting') return;
    if (source) focusReturn = source;
    const previous = place();
    const next = active() && previous?.child === id ? previous : { parent, child: id };
    if (next !== previous) navigate(next);
    queueMicrotask(() => {
      if (current(next)) panel?.querySelector<HTMLButtonElement>('.flower-side-back')?.focus({preventScroll:true});
    });
  };
  const hasListAction = () => !!(cursor() || listError());
  const statusRows = () => <>
    <StatusRows items={titlesByID()} reducedMotion={reducedMotion}>{(title, id) =>
      <button type="button" class="flower-status-shortcut flower-status-side-row" data-status-side-id={id} title={title()}
        aria-current={selectedChild() === id ? 'true' : undefined}
        disabled={deletionStatusFor(options.parent(), id)?.status === 'deleting'}
        onClick={event => openRow(id, event.currentTarget)}>
        <MessageCircle aria-hidden="true"/>
        <span class="flower-thread-card-title"><span class="flower-thread-card-title-text">{title()}</span></span>
      </button>
    }</StatusRows>
    <StatusDisclosure open={hasListAction()} initialOpen={untrack(hasListAction)} reducedMotion={reducedMotion}>
      <button type="button" class="flower-status-shortcut flower-status-side-more" aria-disabled={moreBusy()} aria-busy={moreBusy()}
        title={listError() || undefined} onClick={event => cursor() ? void more(event.currentTarget) : refreshList()}>
        <Show when={listError()} fallback={<ChevronDown aria-hidden="true"/>}><Refresh aria-hidden="true"/></Show>
        <span>{listError() ? copy().taskFiles.retry : moreBusy() ? copy().threadList.sideSyncing : copy().threadList.sideMore}</span>
      </button>
    </StatusDisclosure>
  </>;
  const body = () => <aside class="flower-side-conversation" data-flower-private-transcript="" aria-label={copy().threadList.sideChats}
    data-side-motion={motion()} inert={!active()} aria-hidden={!active() ? 'true' : undefined} tabIndex={-1}
    ref={el => {
      panel = el;
      queueMicrotask(() => {
        if (panel === el && active() && motion() === 'open' && !el.contains(document.activeElement)) el.focus({preventScroll:true});
      });
    }}>
    <FlowerSideResizeHandle label={copy().threadList.sideChats} />
    <header>
      <Show when={place() && place()!.child !== null && (place()!.child || !emptyIndex())}><button type="button" class="flower-header-icon-button flower-side-back" aria-label={copy().threadList.sideChats} title={copy().threadList.sideChats} onClick={returnToList}><ChevronLeft class="h-4 w-4"/></button></Show>
      <h2>{composingFirst() || place()?.child === '' ? copy().threadList.newSideChat : detail()?.thread.title || copy().threadList.sideChats}</h2>
      <Show when={place()?.child === null && options.adapter().canMutate !== false && (rows().length || cursor() || visiblePendingPresentations().length || problem()) && (options.canCreate() || submissions.get(draftKey({parent:options.parent(),child:''}))?.first)}>
        <button type="button" class="flower-side-new" onClick={() => openDraft()}><Plus class="h-3.5 w-3.5"/>{copy().threadList.newSideChat}</button>
      </Show>
      <Show when={place()?.child && options.adapter().canMutate !== false}><button type="button" class="flower-header-icon-button" aria-label={copy().threadList.deleteMenuAction} title={copy().threadList.deleteMenuAction}
        disabled={['deleting','unconfirmed','confirmed','conflict'].includes(deletionStatusFor(place()!.parent, place()!.child!, options.adapter())?.status ?? '')}
        aria-busy={deletionStatusFor(place()!.parent, place()!.child!, options.adapter())?.status === 'deleting'}
        onClick={() => requestDelete(place()!.child!, detail()?.thread.title || copy().threadList.untitled)}><Trash class="h-4 w-4"/></button></Show>
      <button type="button" class="flower-header-icon-button flower-side-close" aria-label={copy().computer.close} title={copy().computer.close} onClick={close}><X class="h-4 w-4"/></button>
    </header>
    <Show when={problem()}><FlowerInlineFailure class="flower-side-failure" label={problem()!} detailsLabel={copy().chat.runErrorDetails} hasDetails={false}
      action={<FlowerFailureRetry onClick={() => {setProblem('');refreshAll();}}>{copy().threadList.refreshLabel}</FlowerFailureRetry>}>{problem()}</FlowerInlineFailure></Show>
    <Show when={place()?.child ? deletionStatusFor(place()!.parent, place()!.child!, options.adapter()) : undefined}>{state => <div class="flower-side-delete-progress"
      role={state().status === 'unconfirmed' ? 'alert' : 'status'} aria-live="polite" aria-busy={state().status === 'deleting'}>
      {sideDeletionMessage(state(), detail()?.thread.status === 'running')}
      <Show when={state().status === 'unconfirmed'}><Button size="sm" variant="ghost" onClick={() => {setProblem('');refreshAll();}}>{copy().threadList.refreshLabel}</Button></Show>
    </div>}</Show>
    <Show when={place() && place()!.child !== null} fallback={<div class="flower-side-list">
      <Show when={listLoading() && rows().length > 0}><div class="flower-side-list-status" role="status" aria-live="polite">{copy().threadList.sideSyncing}</div></Show>
      <Show when={visiblePendingPresentations().length > 0}><div class="flower-side-sync-note" role="status" aria-live="polite">
        <span>{copy().threadList.sideCreatedSyncing}</span>
        <Button size="sm" variant="ghost" onClick={() => {setProblem('');refreshList();}}>{copy().threadList.refreshLabel}</Button>
      </div></Show>
      <Show when={listLoading() && rows().length === 0 && visiblePendingPresentations().length === 0}><div class="flower-side-empty" role="status">{copy().chat.history.loading}</div></Show>
      <Show when={!listLoading() && emptyIndex() && (!options.canCreate() || options.adapter().canMutate === false)}><div class="flower-side-empty">{copy().threadList.sideEmpty}</div></Show>
      <ul aria-label={copy().threadList.sideChats}>
        <For each={visiblePendingPresentations()}>{presentation => <li data-side-sync-pending="" data-side-id={presentation.child}>
          <button type="button" class="flower-side-row" onClick={() => openRow(presentation.child)}>
            <SideRowContent title={presentation.title} status="syncing" label={copy().threadList.sideSyncing} />
          </button>
        </li>}</For>
        <For each={[...rowsByID().keys()]}>{id => <Show when={rowsByID().get(id)}>{row => {
          const state = () => deletionStatusFor(options.parent(), id, options.adapter());
          const busy = () => state()?.status === 'deleting';
          const message = () => state() && sideDeletionMessage(state()!, row().status === 'running');
          const deleteDisabled = () => busy() || state()?.status === 'unconfirmed' || state()?.status === 'confirmed' || state()?.status === 'conflict';
          const title = () => row().title || copy().threadList.untitled;
          return <li data-side-id={id} aria-busy={busy()}>
            <button type="button" class="flower-side-row" disabled={busy()} onClick={() => openRow(id)}>
              <SideRowContent title={title()} status={row().status} label={copy().threadList.statuses[row().status]}>
                <Show when={flowerInteractionTime(row())}>{stamp => <time dateTime={new Date(stamp()).toISOString()}>{fmtFlowerShortTime(stamp(), copy().threadList, options.today?.())}</time>}</Show>
                <Show when={message()}>{text => <span class="flower-side-delete-state" role={state()?.status === 'unconfirmed' ? 'alert' : 'status'} aria-live="polite">{text()}</span>}</Show>
              </SideRowContent>
            </button>
            <Show when={options.adapter().canMutate !== false}>
              <button type="button" class="flower-header-icon-button flower-side-delete" aria-label={copy().threadList.deleteMenuAction}
                aria-description={[title(), message()].filter(Boolean).join('. ')} title={copy().threadList.deleteMenuAction}
                disabled={deleteDisabled()} aria-busy={busy()} onClick={() => requestDelete(id, title())}>
                <Trash class="h-3.5 w-3.5"/>
              </button>
            </Show>
            <Show when={state()?.status === 'unconfirmed'}>
              <Button class="flower-side-delete-refresh" size="sm" variant="ghost" onClick={() => {setProblem('');refreshAll();}}>{copy().threadList.refreshLabel}</Button>
            </Show>
          </li>;
        }}</Show>}</For>
      </ul>
      <Show when={cursor()}><Button size="sm" variant="ghost" disabled={moreBusy()} onClick={() => void more()}>{copy().threadList.sideMore}</Button></Show>
    </div>}>
      <div class="flower-side-detail" data-first-entry={composingFirst() ? '' : undefined}>
      <div class="flower-transcript-region">
      <div class="flower-chat-notices">
        <Show when={readError()}>{message => <div class="flower-chat-notice flower-side-failure">
          <FlowerInlineFailure label={copy().chat.loadErrorTitle} detailsLabel={copy().chat.runErrorDetails}
            action={<FlowerFailureRetry onClick={() => refresh(n => n + 1)}>{copy().chat.handlerRetry}</FlowerFailureRetry>}>{message()}</FlowerInlineFailure>
        </div>}</Show>
        <FlowerHistoryFailure scope={historyLoading} session={reading} copy={copy().chat} />
        <Show when={!historyLoading.failed() && historyLoading.visible() && place()?.child}>
          <FlowerHistoryLoading label={detail() && loading() ? copy().threadList.sideSyncing : copy().chat.history.loading} />
        </Show>
      </div>
      <div class="flower-side-transcript" data-flower-transcript-menu="" ref={el => { scroll.bind(el); scroll.startFollowing(); onCleanup(() => scroll.bind(undefined)); }} tabIndex={composingFirst() ? -1 : 0} aria-busy={loading()} onScroll={scroll.onScroll} onWheel={scroll.onWheel} onPointerDown={scroll.onPointerDown} onTouchMove={scroll.onTouchMove} onContextMenu={openMenu} onKeyDown={e => {if(e.key==='ContextMenu' || e.key==='F10' && e.shiftKey) openMenu(e); else scroll.onKeyDown(e);}}>
        <div>
          <div class="flower-side-context">
            <Workflow aria-hidden="true" class="h-4 w-4"/>
            <Show when={composingFirst()}><h3>{copy().threadList.newSideChat}</h3></Show>
            <span>{place()?.child ? copy().threadList.sideContextSaved : copy().threadList.sideContext}</span>
            <Show when={composingFirst() && options.contextOnlyAvailable?.()}>
              <div class="flower-side-copy-files">
                <Checkbox size="sm" label={copy().threadList.sideCopyFiles} checked={draft()?.copyFiles === true}
                  disabled={editLocked() || !options.canCreate()} onChange={checked => {
                    const d = draft();
                    if (!d || editLocked()) return;
                    d.copyFiles = checked;
                    d.workspaceBusy = false;
                    changed();
                  }}/>
              </div>
            </Show>
          </div>
          <HistoryLoadingContext.Provider value={historyLoading}>
          <Show when={detail()}>{view => <FlowerSideReading sendMotion={sendMotion} activityReads={activityReads} visible={visibleReader} exportFile={options.adapter().exportFile} editScope={options.editScope?.()} onError={fail} child={view().thread.thread_id} view={view()} receipt={timeline.receipt()} scroll={scroll} copy={copy()} api={readingAPI()!} session={reading} execution={execution} tail={setReadMarker}
            renderTool={options.renderTool} renderImage={(src, name, messageID) => {
              const parent = place()!.parent, child = view().thread.thread_id, host = options.adapter();
              const request = messageID.replace(/^(?:user|steer):/u, ''), upload = previewUploadID(src);
              const load = async (signal: AbortSignal) => {
                if (!host.loadMessageAttachment || parent !== place()?.parent || child !== place()?.child || host !== options.adapter()) throw new Error(copy().chat.media.unavailable);
                return host.loadMessageAttachment({url:sideMessageAttachmentPath(src,parent,child),signal});
              };
              return <FlowerMessageImage src={src} name={name} alt={name} localImage={images().get(request,upload)} load={(_src, signal) => load(signal)}
                retryLabel={copy().attachments.retry} unavailableLabel={copy().chat.media.unavailable} onDecoded={() => images().release(request,upload)}
                thumbnail={!options.openImage} onOpen={() => options.openImage?.({id:src,name,mimeType:'image/*',load})}/>;
            }}
            runtimeID={options.adapter().runtime.runtime_id} clock={options.clock ?? Date.now}
            published={key => {if (admitted().some(row => row.key === key)) setAdmitted(rows => rows.filter(row => row.key !== key));}}/>}</Show>
          </HistoryLoadingContext.Provider>
          <For each={admitted()}>{row => <LocalUserMessage requestKey={row.key} text={row.text} sentAt={row.sentAt} files={row.files}/>}</For>
          <Show when={detail()?.thread.error} keyed>{replyFailure}</Show>
          <Show when={submission()}>{sent => <LocalUserMessage requestKey={sent().nonce} sentAt={sent().sentAt} files={sent().files}
            text={flowerDraftPrompt(sent().question,sent().quotes) || sent().files.map(f=>f.name).join(', ') || sent().passages.map(p=>p.text).join('\n')}>
            <Show when={!submission()?.busy && options.adapter().canMutate !== false}>
              <Show when={sent().first || sent().next} fallback={<button type="button" class="flower-queued-turn-action" aria-label={copy().chat.restoreSend} title={copy().chat.restoreSend} disabled={!emptyEditor(draft()!)} onClick={() => restoreSubmission(place()!,sent())}><Pencil aria-hidden="true"/></button>}>
                <Show when={!sent().deliveryError}><FlowerFailureRetry disabled={loading()} onClick={() => void submit(true)}>{copy().chat.retrySend}</FlowerFailureRetry></Show>
              </Show>
            </Show>
          </LocalUserMessage>}</Show>
          <Show when={failedSubmission()}>{sent => <FlowerInlineFailure class="flower-side-failure"
            label={copy().chat.sendUnknownDescription} detailsLabel={copy().chat.runErrorDetails}
            action={<FlowerFailureRetry disabled={loading()} loading={sent().busy} onClick={() => void submit(true)}>{copy().chat.retrySend}</FlowerFailureRetry>}>{sent().deliveryError}</FlowerInlineFailure>}</Show>
        </div>
        </div>
      <FlowerScrollToLatest visible={!!detail() && scroll.showLatest()} label={copy().chat.scrollToLatest}
        blocked={scroll.latestPointerBlocked()} onPointerDown={scroll.onPointerDown} onKeyDown={scroll.onKeyDown}
        activate={() => void reading.latest({ smooth: true })} />
      </div>
      <Show when={draft()?.workspaceBusy || submission()?.workspaceBusy}>
        <FlowerInlineFailure class="flower-side-failure flower-side-workspace-busy" label={copy().threadList.sideWorkspaceBusy}
          detailsLabel={copy().chat.runErrorDetails} hasDetails={false} action={<>
            <Show when={options.showParentStatus}><Button size="sm" variant="ghost" onClick={() => options.showParentStatus?.()}>{copy().threadList.sideViewTasks}</Button></Show>
            <Show when={!submission()}><FlowerFailureRetry disabled={sendDisabled()} onClick={() => void submit()}>{copy().chat.retrySend}</FlowerFailureRetry></Show>
          </>}>{null}</FlowerInlineFailure>
      </Show>
      <div class="flower-model-status-lane">
        <Show when={progress() || delivery()}>
          <FlowerProgressIndicator progress={progress()} scene={rediProgressScene(progress(), detail()?.thread.messages.at(-1))} delivery={delivery()} outputCopy={copy().chat.outputProgress}
            label={progress() ? flowerLiveProgressLabel(copy(), (options.clock ?? Date.now)(), progress()!.kind, progress()!.retry, progress()!.compaction)
              : delivery() === 'syncing' ? copy().chat.sendAcceptedSyncing : copy().chat.pendingSending} />
        </Show>
      </div>
      <div ref={surface => bindFlowerComposerMotion(surface, reducedMotion)} class="flower-side-compose flower-composer p-3" data-floe-input-surface="" data-floe-surface="inset" data-flower-bottom-mode="chat">
        <div class="flower-composer-content">
        <Show when={draft()?.quotes.length}><ul class="flower-side-files" aria-label={copy().threadList.quotedText}><For each={draft()?.quotes}>{q => <li>
          <button type="button" class="flower-side-quote-comment" title={q.quoteComment} disabled={quoteLocked()} onClick={() => {const p=place(); if(p?.child && current(p)) setEditor({place:p, quote:q});}}>{q.quoteComment}</button>
          <button type="button" disabled={quoteLocked()} aria-label={copy().chat.composerReferenceRemove(q.quoteComment || q.label)} onClick={() => {const d=draft(); if(d && !quoteLocked()){d.quotes=d.quotes.filter(ref=>ref!==q);changed();}}}><X class="h-3 w-3"/></button>
        </li>}</For></ul></Show>
        <Show when={draft()?.files.length}><ul class="flower-side-files" aria-label={copy().attachments.listLabel}><For each={draft()?.files}>{(file, index) => <li><span title={file.name}>{file.name}</span><button type="button" aria-label={`${copy().attachments.remove}: ${file.name}`} disabled={editLocked()} onClick={() => {
          const d = draft(); if (d && !editLocked()) {d.files = d.files.filter((_, i) => i !== index()); changed();}
        }}><X class="h-3.5 w-3.5"/></button></li>}</For></ul></Show>
        <For each={draft()?.passages}>{s => <div><blockquote>{s.text}<button type="button" aria-label={copy().threadList.cancel} disabled={editLocked()} onClick={() => {
          const d = draft(); if (!d || editLocked()) return;
          d.passages = d.passages.filter(v => v !== s); if (d.changed === s) d.changed = undefined; changed();
        }}><X class="h-3.5 w-3.5"/></button></blockquote>
          <Show when={draft()?.changed === s}><div class="flower-side-notice" role="alert">{copy().threadList.sideSourceChanged} <Button size="sm" disabled={editLocked()} onClick={()=>{
            const d = draft(); if (!d || editLocked() || d.changed !== s) return;
            d.passages = d.passages.map(v => v === s ? {...v, reuse:true} : v); d.changed = undefined; changed();
          }}><Check class="h-4 w-4"/>{copy().threadList.sideKeep}</Button></div></Show>
        </div>}</For>
        <Show when={incoming()}>{s => <div class="flower-side-notice"><blockquote>{s().text}</blockquote><Button size="sm" disabled={editLocked()} onClick={() => {const d=draft(); if(d){d.passages=[...d.passages,s()]; changed(); setIncoming(undefined);}}}>{copy().threadList.addToDraft}</Button> <Button size="sm" variant="ghost" onClick={()=>setIncoming(undefined)}>{copy().threadList.cancel}</Button></div>}</Show>
        <FlowerComposerEntry>
        <FlowerComposerTextarea bindEditor={el => {
          textarea = el;
          onCleanup(() => { if (textarea === el) textarea = undefined; });
        }} rows={1} placeholder={resumeTarget() ? copy().chat.resumePlaceholder : place()?.child ? copy().chat.composerPlaceholder(composerQueueShortcut()) : copy().chat.placeholder}
          aria-label={copy().chat.placeholder} readOnly={editLocked()} value={draft()?.question || ''}
          onInput={e => {const d=draft();if(d && !editLocked()){d.question=e.currentTarget.value; changed();}}}
          onEditorKeyDown={event => submitComposerOnEnter(event, mode => {
            if (primaryAction() === 'stop') activateAction('stop');
            else if (primaryAction() === 'send') void submit(false, mode);
          })} />
        </FlowerComposerEntry>
        <FlowerComposerFooter><div class="flower-model-stack"><Show when={options.adapter().sideConversations?.attachments && options.adapter().canMutate !== false}>
          <input type="file" multiple hidden ref={el => fileInput = el} onChange={e => {const d=draft(); if (d && !editLocked()) {d.files=[...d.files,...Array.from(e.currentTarget.files ?? [])]; changed();} e.currentTarget.value='';}}/>
          <button type="button" class="flower-composer-attachment-button" aria-label={copy().attachments.add} title={copy().attachments.add} disabled={editLocked()} onClick={() => fileInput?.click()}><Plus aria-hidden="true"/></button>
        </Show></div><div class="flower-side-compose-actions flower-composer-actions">
          <FlowerComposerActions action={primaryAction()} chat={copy().chat} sending={sending()} resuming={resuming()}
            disabled={stopPending() || resuming() || (primaryAction() === 'send' && sendDisabled())}
            canStop={!!stopTarget()} stopLabel={copy().chat.stop} stopping={stopPending()}
            target={actionTarget} activate={activateAction} /></div></FlowerComposerFooter>
        </div>
      </div>
      </div>
    </Show>
    <Show when={menu()}>{entry => <FlowerContextMenu localActionsOnly x={entry().x} y={entry().y} label={copy().threadList.quotedText} resolveRestore={()=>entry().restore} onClose={restore=>{const el=entry().restore;setMenu(undefined);if(restore!==false) el.focus({preventScroll:true});}}>
      <Show when={entry().link}>{link => <TranscriptLinkActions link={link()} copyPathLabel={copy().threadList.copyWorkingDirectory} close={() => { const el = entry().restore; setMenu(undefined); el.focus({preventScroll:true}); }} onError={fail}/>}</Show>
      <Show when={entry().text}><button type="button" role="menuitem" class="flower-thread-menu-item" disabled={quoteLocked()} onClick={editPassage}><Pencil class="h-3.5 w-3.5"/>{copy().threadList.quoteHere}</button></Show>
      <Show when={launch?.()}>{ask => <button type="button" role="menuitem" class="flower-thread-menu-item" onClick={() => {
        const origin = entry(); setMenu(undefined);
        if (!current(origin.place)) return;
        ask()({context: origin.text ? [{kind:'text_snapshot', content:origin.text, title:copy().threadList.quotedText}] : [],
          title:copy().threadList.askInNew, x:origin.x, y:origin.y});
      }}><ExternalLink class="h-3.5 w-3.5"/>{copy().threadList.askInNew}</button>}</Show>
      <button type="button" role="menuitem" class="flower-thread-menu-item" disabled={entry().place.child ? quoteLocked() : editLocked()} onClick={() => {
        const origin = entry();
        if (origin.text) return editPassage();
        setMenu(undefined);
        if (current(origin.place)) textarea?.focus({preventScroll:true});
      }}><Workflow class="h-3.5 w-3.5"/>{copy().threadList.askInSide}</button>
      <Show when={entry().text}><button type="button" role="menuitem" class="flower-thread-menu-item" onClick={()=>{const m=entry();setMenu(undefined);if(!current(m.place)||!detail())return;void writeTextToClipboard(m.text).catch(e=>{if(current(m.place))fail(e);});m.restore.focus({preventScroll:true});}}><Copy class="h-3.5 w-3.5"/>{copy().threadList.copySelectedText}</button></Show>
    </FlowerContextMenu>}</Show>
    <FlowerPassageQuoteDialog privateTranscript copy={copy()} owner={detail() ? place() : undefined} quote={quoteView()} disabled={quoteLocked()}
      onComment={comment => setEditor(edit => edit && {...edit, quote:{...edit.quote,quoteComment:comment}})} onSave={saveQuote} onClose={() => setEditor(undefined)} />
    <ConfirmDialog open={Boolean(deletion())} onOpenChange={open => {if (!open) setDeletion(undefined);}} variant="destructive" title={copy().threadList.deleteDialogTitle} confirmText={copy().threadList.deleteConfirm} onConfirm={()=>void remove()}>{copy().threadList.deleteDialogDescription(deletion()?.title || copy().threadList.untitled)}</ConfirmDialog>
  </aside>;
  const count = () => titlesByID().size ? String(titlesByID().size) + (cursor() ? '+' : '') : '';
  return {detail, scroll, reading, remember: reading.remember, readOnly: quoteLocked, refresh: refreshAll, focusComposer: () => textarea?.focus({preventScroll:true}), mounted, active, close, openList, openDraft, body, count, statusRows};
}

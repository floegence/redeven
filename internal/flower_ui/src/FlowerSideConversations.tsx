import { For, Show, createEffect, createSignal, onCleanup, untrack, type Accessor } from 'solid-js';
import { Button, ConfirmDialog } from '@floegence/floe-webapp-core/ui';
import { ArrowUp, Check, ChevronLeft, ChevronRight, Copy, ExternalLink, FileText, Pencil, Plus, Refresh, Trash, Workflow, X } from '@floegence/floe-webapp-core/icons';
import type { FlowerAttachmentStagingScope, FlowerSurfaceAdapter, FlowerThreadSnapshot } from './contracts/flowerSurfaceContracts';
import { createFlowerAttachmentController } from './attachments/createFlowerAttachmentController';
import { observeSideConversation, type SideDetail } from './sideConversationObservation';
import type { FlowerSurfaceCopy } from './copy';
import { FlowerSideReading } from './FlowerSideReading';
import { hasVisibleFlowerText } from './authoredText';
import { FlowerComposerEntry, FlowerComposerFooter, FlowerMessageBubble } from './chat/FlowerConversationPresentation';
import { createFlowerComposerAutosizeController } from './composer/createFlowerComposerAutosizeController';
import { createFlowerScrollTailController } from './flowerScrollTail';
import { transcriptPassage } from './chat/transcriptPassage';
import { FlowerContextMenu } from './FlowerContextMenu';
import { useTranscriptEditingLabels, useTranscriptLauncher } from './GlobalFlowerContextMenu';
import { captureTranscriptLink, TranscriptLinkActions, type TranscriptLink } from './chat/TranscriptLinkActions';
import { writeTextToClipboard } from './clipboard';
import { flowerDraftContextAction, flowerDraftPrompt } from './composer/flowerDraftReferenceModel';
import { FlowerPassageQuoteDialog } from './composer/FlowerPassageQuoteDialog';
import type { FlowerComposerDraftReference } from './composer/createFlowerComposerDraftCoordinator';
import { freezeSideTurn, sideFirstMessageKey, type FrozenSideTurn, type SideFollowUp, type SidePassage } from './sideConversation';

export type SideSelection = Readonly<{ itemID: string; text: string; sourceSHA256: string; label: string }>;
type DraftPassage = SideSelection & Readonly<{ reuse?: boolean }>;
type SideQuote = Extract<FlowerComposerDraftReference, {kind:'snapshot'}>;
type SideDraft = { question: string; passages: readonly DraftPassage[]; quotes: readonly SideQuote[]; files: readonly File[]; scope?: FlowerAttachmentStagingScope; first?: FrozenSideTurn; next?: SideFollowUp; changed?: DraftPassage; busy?: boolean };
type Location = Readonly<{ parent: string; child: string | null }>;

export function createFlowerSideConversations(options: {
  parent: Accessor<string>; parentModel: Accessor<string>; canCreate: Accessor<boolean>; adapter: Accessor<FlowerSurfaceAdapter>; copy: Accessor<FlowerSurfaceCopy>;
}) {
  const copy = options.copy;
  const [place, setPlace] = createSignal<Location>();
  const [rows, setRows] = createSignal<readonly FlowerThreadSnapshot[]>([]);
  const [cursor, setCursor] = createSignal('');
  const [detail, setDetail] = createSignal<SideDetail>();
  const [revision, tick] = createSignal(0);
  const [reload, refresh] = createSignal(0);
  const [listRevision, refreshList] = createSignal(0);
  const [admitted, setAdmitted] = createSignal<readonly { key: string; text: string }[]>([]);
  const [problem, setProblem] = createSignal('');
  const [moreBusy, setMoreBusy] = createSignal(false);
  const [confirmDelete, setConfirmDelete] = createSignal(false);
  const [incoming, setIncoming] = createSignal<SideSelection>();
  const [loading, setLoading] = createSignal(false);
  const launch = useTranscriptLauncher();
  const editingLabels = useTranscriptEditingLabels();
  const [menu, setMenu] = createSignal<{place: Location; text: string; x:number; y:number; restore:HTMLElement; link?: TranscriptLink}>();
  const [editor, setEditor] = createSignal<{place: Location; quote: SideQuote}>();
  let focusReturn: HTMLElement | undefined;
  let panel: HTMLElement | undefined;
  let textarea: HTMLTextAreaElement | undefined;
  const scroll = createFlowerScrollTailController({ reducedMotionPreferred: () => matchMedia('(prefers-reduced-motion: reduce)').matches,
    smoothContentGrowth: true, liveContentGrowing: () => detail()?.current.activity === 'active',
    requestAnimationFrame: cb => requestAnimationFrame(cb), cancelAnimationFrame: id => cancelAnimationFrame(id) });
  onCleanup(() => scroll.dispose());
  const [readMarker,setReadMarker] = createSignal<HTMLElement>();
  const receiptScope = () => ({seen:new Map<string,number>(), marking:new Set<string>()});
  let receipts = receiptScope();
  let fileInput: HTMLInputElement | undefined;
  let disposed = false;
  onCleanup(() => {disposed = true; drafts.clear();});
  const drafts = new Map<string, SideDraft>();
  const draftKey = (p: Location) => JSON.stringify([p.parent, p.child]);
  const draftFor = (p: Location) => {
    const key = draftKey(p);
    let draft = drafts.get(key);
    if (!draft) { draft = { question: '', passages: [], quotes: [], files: [] }; drafts.set(key, draft); }
    return draft;
  };
  const draft = () => { revision(); const p = place(); return p && p.child !== null ? draftFor(p) : undefined; };
  const changed = () => tick(n => n + 1);
  const refreshAll = () => refresh(n => n + 1);
  const clear = () => { setProblem(''); setConfirmDelete(false); setIncoming(undefined); setMenu(undefined); setEditor(undefined); setAdmitted([]); };
  const current = (p: Location) => !disposed && options.parent() === p.parent && place() === p;
  const navigate = (p: Location) => { clear(); setDetail(undefined); setPlace(p); };
  const openList = (el: HTMLElement) => { const parent = options.parent(); if (!parent) return; focusReturn = el; navigate({ parent, child: null }); };
  const openDraft = (selection?: SideSelection, el?: HTMLElement) => {
    const parent = options.parent(); if (!parent || (!options.canCreate() && !drafts.get(draftKey({parent,child:''}))?.first)) return;
    if (el) focusReturn = el;
    const p = { parent, child: '' }; navigate(p);
    const d = draftFor(p);
    if (selection && (d.question || d.passages.length || d.files.length || d.first || d.busy)) setIncoming(selection);
    else if (selection) d.passages = [selection];
    changed(); queueMicrotask(() => { if (current(p)) textarea?.focus({preventScroll:true}); });
  };
  const close = () => { clear(); setPlace(undefined); setDetail(undefined); if (focusReturn?.isConnected) focusReturn.focus({preventScroll:true}); };
  const fail = (e:unknown) => setProblem(e instanceof Error ? e.message : copy().chat.loadErrorTitle);
  const active = () => Boolean(place() && place()!.parent === options.parent());
  const editLocked = () => { const d = draft(); return !d || d.busy || Boolean(d.first || d.next) || options.adapter().canMutate === false; };
  const quoteLocked = () => editLocked() || !detail() || detail()?.thread.status === 'read_only';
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
  let listRead: AbortController | undefined;
  let hostOwner = options.adapter();
  createEffect(() => {
    const parent = options.parent(), host = options.adapter(), adapter = host.sideConversations; reload(); listRevision();
    listRead?.abort(); const read = new AbortController(); listRead = read;
    const old = untrack(place);
    if (hostOwner !== host) {
      hostOwner = host;
      drafts.clear(); receipts = receiptScope(); clear(); setPlace(undefined); setDetail(undefined);
    } else if (old && old.parent !== parent) { clear(); setPlace(undefined); setDetail(undefined); }
    setRows([]); setCursor(''); setMoreBusy(false);
    if (parent && adapter) void adapter.list(parent, '', read.signal).then(page => {
      if (!read.signal.aborted) { setRows(page.threads); setCursor(page.next_cursor || ''); }
    }).catch(e => { if (!read.signal.aborted && place()?.parent === parent) fail(e); });
    onCleanup(() => read.abort());
  });
  const more = async () => {
    const controller = listRead, parent = options.parent(), after = cursor(), adapter = options.adapter().sideConversations;
    if (!controller || !after || !adapter || moreBusy()) return;
    setMoreBusy(true);
    try { const page = await adapter.list(parent, after, controller.signal); if (!controller.signal.aborted) {
      setRows(prev => [...new Map([...prev, ...page.threads].map(row => [row.thread_id, row])).values()]); setCursor(page.next_cursor || '');
    }} catch(e) {if (!controller.signal.aborted) fail(e);} finally { if (!controller.signal.aborted) setMoreBusy(false); }
  };
  createEffect(() => {
    const p = place(), adapter = options.adapter().sideConversations, parent = options.parent(); reload();
    if (!p || !p.child || p.parent !== parent || !adapter) {setLoading(false); return;}
    setLoading(true);
    const reader = observeSideConversation(adapter, parent, p.child, view => {
      if (current(p)) {setDetail(view); setLoading(false);}
    }, error => { if (current(p)) { setAdmitted([]); setMenu(undefined); setEditor(undefined); setDetail(undefined); setLoading(false); fail(error); } }, () => {if(current(p)) { setLoading(true); setMenu(undefined); setEditor(undefined); setDetail(undefined); }});
    onCleanup(() => reader.close());
  });
  createEffect(() => {
    const p=place(), view=detail(), marker=readMarker(), mark=options.adapter().sideConversations?.markRead;
    if (!p?.child || !view || !marker || !mark || loading() || menu() || editor() || confirmDelete() || problem()) return;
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
    // Chromium can round a fully contained rectangle down by one Float32 ULP
    // at a fractional page scale. Use the actual box above to prove containment.
    const full=1-2**-23;
    const observer=new IntersectionObserver(entries=>{visible=(entries.at(-1)?.intersectionRatio??0)>=full;confirm();},{threshold:[full,1]});
    observer.observe(marker); document.addEventListener('visibilitychange',confirm); globalThis.addEventListener('focus',confirm);
    onCleanup(()=>{visible=false;observer.disconnect();occlusion.disconnect();cancelAnimationFrame(frame);document.removeEventListener('visibilitychange',confirm);globalThis.removeEventListener('focus',confirm);});
  });
  const submit = async () => {
    const p = place(), host = options.adapter(), api = host.sideConversations;
    if (!p || !current(p) || p.child === null || !api || host.canMutate === false) return;
    const d = draftFor(p); if (!hasQuestion(d) || d.busy || d.changed || incoming() || editor() || (p.child && !d.next && quoteLocked())) return;
    d.busy = true; changed(); setProblem('');
    let dispatched = false;
    const recovering = !!(d.first || d.next);
    const model = () => p.child ? detail()?.thread.model_id : options.parentModel();
    const modelID = model();
    const valid = () => current(p) && host === options.adapter() && host.canMutate !== false && modelID === model();
    const releaseScope = async () => {
      const scope = d.scope; d.scope = undefined;
      if (scope) await api.attachments?.releaseAttachmentStagingScope(scope).catch(() => { /* Unreleased staging expires. */ });
    };
    try {
      const nonce = crypto.randomUUID();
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
          d.first = await freezeSideTurn(p.parent, { question, passages, storage_generation: await host.resolveStorageGeneration?.() ?? '', nonce, attachment_ids: ids, staging_scope_id: d.scope?.staging_scope_id ?? '' });
        }
        const key = await sideFirstMessageKey(d.first.client_request_id);
        if (!valid()) return;
        dispatched = true;
        const ack = await api.start(p.parent, d.first, d.scope);
        if (drafts.get(draftKey(p)) === d) drafts.delete(draftKey(p));
        if (current(p) && options.adapter() === host) {
          navigate({parent:p.parent, child:ack.child_id});
          setAdmitted([{key, text:d.first.question}]);
        }
      } else {
        d.next ??= { storage_generation: await host.resolveStorageGeneration?.() ?? '', client_request_id: nonce, ...(d.scope ? {staging_scope_id:d.scope.staging_scope_id} : {}), input: {text: flowerDraftPrompt(d.question,d.quotes), context_action:flowerDraftContextAction(d.quotes,copy().chat.titleFallback), ...(ids.length ? {attachments:ids.map(attachment_id => ({attachment_id}))} : {})} };
        if (!valid()) return;
        dispatched = true;
        await api.send(p.parent, p.child, d.next, d.scope);
        if (drafts.get(draftKey(p)) === d) drafts.delete(draftKey(p));
        if (current(p) && options.adapter() === host) {
          const sent = {key:d.next.client_request_id, text:d.next.input.text};
          setAdmitted(rows => [...rows,sent]);
        }
      }
      await releaseScope();
      if (p.parent === options.parent() && options.adapter() === host) refreshList(n => n + 1);
    } catch (e) {
      if (dispatched && d.first && e && typeof e === 'object' && 'code' in e && 'status' in e) {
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
      if (!d.changed && current(p)) fail(e);
    } finally {
      if ((!d.first && !d.next) || (!dispatched && !recovering)) { d.first = undefined; d.next = undefined; await releaseScope(); }
      d.busy = false; changed();
    }
  };
  const remove = async () => {
    const p = place(), host = options.adapter(), api = host.sideConversations;
    if (!p?.child || !current(p) || !api || host.canMutate === false || draftFor(p).busy) return;
    const d = draftFor(p); d.busy = true; changed(); setConfirmDelete(false);
    try {
      await api.remove(p.parent,p.child);
      if (disposed || host !== options.adapter() || drafts.get(draftKey(p)) !== d) return;
      drafts.delete(draftKey(p));
      if (p.parent !== options.parent()) return;
      const displayed = place();
      if (displayed?.parent === p.parent && displayed.child === p.child) navigate({parent:p.parent,child:null});
      refreshList(n => n + 1);
    } catch (error) {
      if (current(p) && options.adapter() === host) fail(error);
    } finally {
      d.busy = false;
      if (!disposed && options.adapter() === host) changed();
    }
  };
  const stop = async () => {
    const p = place(), view = detail()?.current, api = options.adapter().sideConversations;
    if (!p?.child || !api || !view?.turn_id || !view.run_id || view.thread_id !== p.child || options.adapter().canMutate === false) return;
    try { await api.stop(p.parent,p.child,{expected_turn_id:view.turn_id,expected_run_id:view.run_id,client_request_id:crypto.randomUUID()}); if(current(p)) refreshAll(); }
    catch(e){if(current(p)) fail(e);}
  };
  const body = () => <aside class="flower-side-conversation" data-flower-private-transcript="" aria-label={copy().threadList.sideChats} ref={el => {panel=el; queueMicrotask(()=> {if(panel===el && !el.contains(document.activeElement)) el.focus({preventScroll:true});});}} tabIndex={-1}>
    <header><button type="button" class="flower-header-icon-button" aria-label={copy().settings.backToChat} title={copy().settings.backToChat} onClick={close}><ChevronLeft class="h-4 w-4"/></button>
      <h2>{place()?.child ? detail()?.thread.title || copy().threadList.sideChats : copy().threadList.sideChats}</h2>
      <Show when={place()?.child !== null}><button type="button" class="flower-header-icon-button" aria-label={copy().threadList.sideChats} title={copy().threadList.sideChats} onClick={() => navigate({parent:options.parent(),child:null})}><Workflow class="h-4 w-4"/></button></Show>
      <Show when={place()?.child && options.adapter().canMutate !== false}><button type="button" class="flower-header-icon-button" aria-label={copy().threadList.deleteMenuAction} title={copy().threadList.deleteMenuAction} onClick={() => setConfirmDelete(true)}><Trash class="h-4 w-4"/></button></Show>
    </header>
    <Show when={problem()}><div class="flower-side-notice" role="alert">{problem()} <button type="button" class="flower-header-icon-button" aria-label={copy().threadList.refreshLabel} onClick={() => {setProblem('');refreshAll();}}><Refresh class="h-4 w-4"/></button></div></Show>
    <Show when={place()?.child !== null} fallback={<div class="flower-side-list">
      <Show when={options.canCreate() || (options.adapter().canMutate !== false && drafts.get(draftKey({parent:options.parent(),child:''}))?.first)}><Button size="sm" variant="ghost" onClick={() => openDraft()}><Plus class="h-4 w-4"/>{copy().threadList.newSideChat}</Button></Show>
      <For each={rows()}>{row => <button type="button" class="flower-side-row" onClick={() => navigate({parent:options.parent(),child:row.thread_id})}><span>{row.title || copy().threadList.untitled}</span><small>{copy().threadList.statuses[row.status]}</small><ChevronRight class="h-4 w-4"/></button>}</For>
      <Show when={cursor()}><Button size="sm" variant="ghost" disabled={moreBusy()} onClick={() => void more()}>{copy().threadList.sideMore}</Button></Show>
    </div>}>
      <div class="flower-side-transcript" data-flower-transcript-menu="" ref={el => { scroll.bind(el); scroll.startFollowing(); onCleanup(() => scroll.bind(undefined)); }} tabIndex={0} aria-busy={loading()} onScroll={scroll.onScroll} onWheel={scroll.onWheel} onPointerDown={scroll.onPointerDown} onTouchMove={scroll.onTouchMove} onContextMenu={openMenu} onKeyDown={e => {if(e.key==='ContextMenu' || e.key==='F10' && e.shiftKey) openMenu(e); else scroll.onKeyDown(e);}}>
        <div>
          <div class="flower-side-context"><Workflow class="h-4 w-4"/><span>{place()?.child ? copy().threadList.sideContextSaved : copy().threadList.sideContext}</span></div>
          <Show when={detail()}>{view => <FlowerSideReading parent={place()!.parent} child={view().thread.thread_id} view={view()} scroll={scroll} copy={copy()} api={options.adapter().sideConversations!} tail={setReadMarker}
            published={key => {if (admitted().some(row => row.key === key)) setAdmitted(rows => rows.filter(row => row.key !== key));}}/>}</Show>
          <For each={admitted()}>{row => <div class="flower-side-message flower-message-row flower-message-row-user" data-role="user"><div class="flower-message-block-stack flower-message-block-stack-user"><FlowerMessageBubble user><div class="flower-message-plain-text">{row.text}</div></FlowerMessageBubble></div></div>}</For>
          <Show when={detail()?.thread.error}>{error => <p role="alert" class="flower-side-notice">{error().message}</p>}</Show>
        </div>
      </div>
      <div class="flower-side-compose flower-composer p-3" data-floe-input-surface="" data-floe-surface="inset" data-flower-bottom-mode="chat">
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
        <textarea ref={el => {
          textarea = el;
          const autosize = createFlowerComposerAutosizeController(el);
          createEffect(() => { draft()?.question; autosize.schedule(); });
          onCleanup(() => { autosize.dispose(); if (textarea === el) textarea = undefined; });
        }} class="w-full flower-body-copy leading-6 text-foreground placeholder:text-muted-foreground" rows={1} placeholder={copy().chat.placeholder} aria-label={copy().chat.placeholder} readOnly={editLocked()} value={draft()?.question || ''}
          onInput={e => {const d=draft();if(d && !editLocked()){d.question=e.currentTarget.value; changed();}}}
          onKeyDown={e => {if(e.key==='Enter' && !e.isComposing && !e.shiftKey && !e.repeat){e.preventDefault();void submit();}}}/>
        </FlowerComposerEntry>
        <FlowerComposerFooter><div class="flower-model-stack"><Show when={options.adapter().sideConversations?.attachments && options.adapter().canMutate !== false}>
          <input type="file" multiple hidden ref={el => fileInput = el} onChange={e => {const d=draft(); if (d && !editLocked()) {d.files=[...d.files,...Array.from(e.currentTarget.files ?? [])]; changed();} e.currentTarget.value='';}}/>
          <button type="button" class="flower-composer-attachment-button" aria-label={copy().attachments.add} title={copy().attachments.add} disabled={editLocked()} onClick={() => fileInput?.click()}><Plus aria-hidden="true"/></button>
        </Show></div><div class="flower-side-compose-actions flower-composer-actions"><Show when={detail()?.current.activity==='active'}><Button size="sm" variant="ghost" disabled={options.adapter().canMutate === false} onClick={()=>void stop()}>{copy().chat.stop}</Button></Show>
          <Button size="icon" class="flower-composer-submit rounded-full" variant="primary" icon={ArrowUp} aria-label={copy().chat.send} title={copy().chat.send} disabled={!hasQuestion(draft()) || draft()?.busy || !!draft()?.changed || !!incoming() || (place()?.child ? !draft()?.next && quoteLocked() : !draft()?.first && !options.canCreate()) || options.adapter().canMutate === false} onClick={()=>void submit()}/></div></FlowerComposerFooter>
        </div>
      </div>
    </Show>
    <Show when={menu()}>{entry => <FlowerContextMenu localActionsOnly x={entry().x} y={entry().y} label={copy().threadList.quotedText} resolveRestore={()=>entry().restore} onClose={restore=>{const el=entry().restore;setMenu(undefined);if(restore!==false) el.focus({preventScroll:true});}}>
      <Show when={entry().link}>{link => <TranscriptLinkActions link={link()} close={() => { const el = entry().restore; setMenu(undefined); el.focus({preventScroll:true}); }} onError={fail}/>}</Show>
      <Show when={entry().text}><button type="button" role="menuitem" class="flower-thread-menu-item" disabled={quoteLocked()} onClick={editPassage}><Pencil class="h-3.5 w-3.5"/>{copy().threadList.quoteHere}</button></Show>
      <Show when={launch?.()}>{ask => <button type="button" role="menuitem" class="flower-thread-menu-item" onClick={() => {
        const origin = entry(); setMenu(undefined);
        if (!current(origin.place)) return;
        ask()({context: origin.text ? {kind:'text_snapshot', content:origin.text, title:copy().threadList.quotedText} : undefined,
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
    <ConfirmDialog open={confirmDelete()} onOpenChange={setConfirmDelete} variant="destructive" title={copy().threadList.deleteDialogTitle} confirmText={copy().threadList.deleteConfirm} onConfirm={()=>void remove()}>{copy().threadList.deleteDialogDescription(detail()?.thread.title || copy().threadList.untitled)}</ConfirmDialog>
  </aside>;
  return {active, close, openList, openDraft, body, count:()=>rows().length ? `${rows().length}${cursor()?'+':''}` : ''};
}

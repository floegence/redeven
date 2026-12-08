import { For, Show, createEffect, createMemo, createSignal, createUniqueId, on, onCleanup, untrack } from 'solid-js';
import { secureRandomUUID } from '@floegence/floe-webapp-core';
import { Button, SurfaceAnchoredLayer } from '@floegence/floe-webapp-core/ui';
import { ArrowUp, ChevronRight, Plus, Refresh, X, XCircle } from '@floegence/floe-webapp-core/icons';
import { FileItemIcon } from '@floegence/floe-webapp-core/file-browser';
import type { FlowerSurfaceCopy } from '../copy';
import type { FlowerAttachmentCapability, FlowerAttachmentStagingScope, FlowerSurfaceAdapter } from '../contracts/flowerSurfaceContracts';
import { flowerComposerDraftAttachments, type FlowerComposerDraftReference, type FlowerComposerDraftSession } from './createFlowerComposerDraftCoordinator';
import type { FlowerAttachmentController, FlowerAttachmentItem } from '../attachments/createFlowerAttachmentController';
import { FlowerAttachmentLane } from '../attachments/FlowerAttachmentLane';
import { FLOWER_INLINE_TEXT_CODE_POINT_LIMIT, decideFlowerTextPaste, inspectFlowerText, replaceFlowerTextSelection } from '../attachments/flowerAttachmentModel';
import { hasVisibleFlowerText } from '../authoredText';
import { FlowerContextIcon } from '../icons/FlowerContextIcon';
import { createFlowerComposerAutosizeController, type FlowerComposerAutosizeController } from './createFlowerComposerAutosizeController';
import { createFlowerComposerReferenceIndex, normalizeFlowerComposerReferencePath, type FlowerComposerReferenceCandidate, type FlowerComposerReferenceSearchState } from './flowerComposerReferenceIndex';
import { findFlowerComposerReferenceToken, replaceFlowerComposerReferenceToken } from './flowerComposerReferenceToken';
import { flowerDraftReferenceDescription, flowerDraftReferenceIdentity } from './flowerDraftReferenceModel';

// The ordinary composer stays mounted. This instance owns only the source-row
// edit session; focus, async resources and submit never switch its target.
export function FlowerMessageEditor(props: {
  session: FlowerComposerDraftSession;
  controller: FlowerAttachmentController;
  itemID: string;
  state: 'editing' | 'submitting' | 'unknown';
  error?: string;
  copy: FlowerSurfaceCopy;
  adapter: FlowerSurfaceAdapter;
  workingDirectory: string;
  listWorkingFiles?: (root: string) => Promise<readonly { path: string }[]> | undefined;
  capability: FlowerAttachmentCapability | null;
  readOnly: boolean;
  reducedMotion: boolean;
  canStop: boolean;
  inputRef: (input: HTMLTextAreaElement) => void;
  onFocus: () => void;
  onCancel: () => void;
  onSubmit: () => void;
  ensureStaging: () => Promise<FlowerAttachmentStagingScope>;
  onAttachFiles: (files: readonly File[], source: 'file' | 'paste' | 'drop', localID?: string) => void;
  onRetryAttachment: (localID: string) => void;
  onPreviewAttachment: (item: FlowerAttachmentItem) => void;
  loadAdmittedPreview: (url: string, signal: AbortSignal) => Promise<Blob>;
  onPreviewReference: (reference: FlowerComposerDraftReference) => void;
  notifyError: (message: string) => void;
}) {
  const session = props.session, controller = props.controller;
  const [draft, setDraft] = createSignal(session.snapshot());
  const [attachments, setAttachments] = createSignal(controller.snapshot());
  const [focused, setFocused] = createSignal(false);
  const [composing, setComposing] = createSignal(false);
  const [selection, setSelection] = createSignal({ start: 0, end: 0 });
  const [dragging, setDragging] = createSignal(false);
  const [search, setSearch] = createSignal<FlowerComposerReferenceSearchState>({ status: 'idle', generation: 0 });
  const [dismissed, setDismissed] = createSignal('');
  const [activeIndex, setActiveIndex] = createSignal(0);
  const [announcement, setAnnouncement] = createSignal('');
  let field!: HTMLTextAreaElement;
  let root!: HTMLDivElement;
  let picker!: HTMLInputElement;
  let addButton!: HTMLButtonElement;
  let reselectID: string | undefined;
  let pickerFocusOwner: Element | null = null;
  let disposed = false;
  let autosize: FlowerComposerAutosizeController | undefined;
  const removeButtons = new Map<string, HTMLButtonElement>();
  const menuID = `flower-edit-references-${createUniqueId()}`;
  const frozen = () => props.state !== 'editing' || props.readOnly;
  const canAttach = () => !disposed && !frozen() && attachments().capability?.enabled === true
    && Boolean(props.adapter.uploadAttachment && props.adapter.createAttachmentStagingScope);
  const overLimit = () => (inspectFlowerText(draft().value.text)?.codePoints ?? 0) > FLOWER_INLINE_TEXT_CODE_POINT_LIMIT;
  const sendDisabled = () => props.readOnly || props.state === 'submitting' || props.state !== 'unknown' && (
    composing() || overLimit() || attachments().items.some(item => item.status !== 'staged_ready')
    || !hasVisibleFlowerText(draft().value.text) && !draft().value.references.some(reference => reference.kind !== 'page_context') && !attachments().items.length);
  const sendLabel = () => props.state === 'unknown' ? props.copy.chat.messageEditRetry
    : props.canStop ? props.copy.chat.messageEditStopSend : props.copy.chat.messageEditSend;
  const unsubscribeDraft = session.subscribe(setDraft);
  const unsubscribeAttachments = controller.subscribe(snapshot => {
    setAttachments(snapshot);
    const projected = flowerComposerDraftAttachments(snapshot.items);
    if (JSON.stringify(session.snapshot().value.attachments) !== JSON.stringify(projected)) {
      session.mutate(value => ({ ...value, attachments: projected }));
    }
  });
  const capability = createMemo(() => props.capability);
  createEffect(() => { const next = capability(); untrack(() => controller.setCapability(next)); });
  createEffect(on(() => draft().value.text, () => autosize?.schedule()));
  onCleanup(() => { disposed = true; unsubscribeDraft(); unsubscribeAttachments(); autosize?.dispose(); });
  const update = (text: string) => {
    if (disposed || frozen()) { field.value = draft().value.text; return; }
    if (!inspectFlowerText(text)) { field.value = draft().value.text; props.notifyError(props.copy.attachments.invalidText); return; }
    session.mutate(value => ({ ...value, text }));
    setDismissed(''); autosize?.schedule();
  };
  const syncSelection = () => setSelection({ start: field.selectionStart, end: field.selectionEnd });
  const restoreSelection = (start: number, end = start, owner: Element | null = document.activeElement) => {
    queueMicrotask(() => {
      if (disposed || !field.isConnected || document.activeElement !== owner && document.activeElement !== document.body && document.activeElement !== field) return;
      field.focus({ preventScroll: true }); field.setSelectionRange(start, end); syncSelection();
    });
  };
  const openPicker = (localID?: string) => {
    reselectID = localID;
    pickerFocusOwner = root.contains(document.activeElement) ? document.activeElement : field;
    picker.click();
  };
  const stage = (files: readonly File[], source: 'file' | 'paste' | 'drop', localID?: string) => {
    if (!disposed && !frozen() && files.length) props.onAttachFiles(files, source, localID);
  };
  const restoreLongText = async (localID: string) => {
    if (frozen()) return;
    const before = session.snapshot(), start = field.selectionStart, end = field.selectionEnd, owner = document.activeElement;
    try {
      const text = await controller.restoreLongText(localID);
      if (disposed || frozen() || session.snapshot().revision !== before.revision) return;
      const restored = replaceFlowerTextSelection(before.value.text, text, start, end);
      update(restored.value); controller.remove(localID);
      restoreSelection(restored.selectionStart, restored.selectionEnd, owner);
    } catch { if (!disposed) props.notifyError(props.copy.attachments.restoreFailed); }
  };
  const paste = (event: ClipboardEvent) => {
    if (frozen()) { event.preventDefault(); return; }
    if (composing()) return;
    const files = Array.from(event.clipboardData?.files ?? []);
    if (files.length) { if (canAttach()) { event.preventDefault(); void stage(files, 'paste'); } return; }
    if (!canAttach()) return;
    const payload = event.clipboardData?.getData('text/plain') ?? '';
    if (!payload) return;
    const decision = decideFlowerTextPaste({ value: field.value, payload, selectionStart: field.selectionStart, selectionEnd: field.selectionEnd });
    event.preventDefault();
    if (decision.kind === 'reject_ill_formed') { props.notifyError(props.copy.attachments.invalidText); return; }
    if (decision.kind !== 'attach_payload') { update(decision.value); restoreSelection(decision.selectionStart, decision.selectionEnd); return; }
    const retained = replaceFlowerTextSelection(field.value, payload, field.selectionStart, field.selectionEnd);
    const owner = document.activeElement;
    update(retained.value); restoreSelection(retained.selectionStart, retained.selectionEnd);
    const revision = session.snapshot().text_revision;
    void (async () => {
      try {
        await props.ensureStaging();
        if (disposed || frozen() || session.snapshot().text_revision !== revision) return;
        const added = attachments().capability?.supports_long_text ? controller.addLongText(decision.payload) : { kind: 'rejected' as const };
        if (added.kind !== 'accepted') { props.notifyError(props.copy.attachments.unavailable); return; }
        await controller.waitForIdle();
        if (disposed || frozen() || session.snapshot().text_revision !== revision
          || controller.snapshot().items.find(item => item.local_id === added.local_id)?.status !== 'staged_ready') {
          controller.cancel(added.local_id); return;
        }
        update(decision.value); restoreSelection(decision.selectionStart, decision.selectionEnd, owner);
      } catch { if (!disposed) props.notifyError(props.copy.attachments.unavailable); }
    })();
  };
  const index = props.adapter.listWorkingDirectoryEntries ? createFlowerComposerReferenceIndex({
    listWorkingFiles: root => props.listWorkingFiles?.(root),
    listDirectory: path => props.adapter.listWorkingDirectoryEntries!({ path, showHidden: false }), onStateChange: setSearch,
  }) : null;
  onCleanup(() => index?.dispose());
  const token = createMemo(() => !frozen() && focused() && !composing() && index && props.workingDirectory
    ? findFlowerComposerReferenceToken({ text: draft().value.text, selectionStart: selection().start, selectionEnd: selection().end }) : undefined);
  const signature = () => JSON.stringify([token(), props.workingDirectory]);
  const searchReferences = () => {
    const current = token();
    if (!current || signature() === dismissed()) { index?.softAbort(); return; }
    void index?.search({ cacheKey: props.adapter.runtime.runtime_id, rootPath: props.workingDirectory, query: current.query });
  };
  createEffect(searchReferences);
  const candidates = () => { const current = search(); return current.status === 'idle' ? [] : current.candidates; };
  createEffect(() => { candidates(); setActiveIndex(0); });
  const menuVisible = () => Boolean(token() && signature() !== dismissed() && search().status !== 'idle');
  createEffect(() => {
    const position = activeIndex();
    if (menuVisible() && candidates().length) queueMicrotask(() => {
      if (!disposed && menuVisible()) document.getElementById(`${menuID}-${position}`)?.scrollIntoView({ block: 'nearest' });
    });
  });
  const chooseReference = (candidate: FlowerComposerReferenceCandidate, complete = false) => {
    const current = token(); if (!current || frozen()) return;
    if (complete) {
      const rootPath = normalizeFlowerComposerReferencePath(props.workingDirectory).replace(/\/$/u, '') + '/';
      const path = normalizeFlowerComposerReferencePath(candidate.path);
      const text = `@${path.startsWith(rootPath) ? path.slice(rootPath.length) : candidate.label}${candidate.kind === 'directory' ? '/' : ''}`;
      const value = draft().value.text;
      update(value.slice(0, current.range.start) + text + value.slice(current.range.end));
      restoreSelection(current.range.start + text.length); return;
    }
    const replacement = replaceFlowerComposerReferenceToken(draft().value.text, current.range);
    const reference: FlowerComposerDraftReference = { local_id: `flower_ref_${secureRandomUUID()}`, kind: candidate.kind,
      path: normalizeFlowerComposerReferencePath(candidate.path), label: candidate.label };
    const existing = draft().value.references.some(item => flowerDraftReferenceIdentity(item) === flowerDraftReferenceIdentity(reference));
    session.mutate(value => ({ ...value, text: replacement.text, references: existing ? value.references : [...value.references, reference] }));
    setAnnouncement(existing ? props.copy.chat.composerReferenceExists(reference.path) : props.copy.chat.composerReferenceAdded(reference.path));
    index?.softAbort(); restoreSelection(replacement.cursor);
  };
  const removeReference = (reference: FlowerComposerDraftReference, position: number) => {
    if (frozen()) return;
    const owner = document.activeElement;
    const result = session.mutate(value => ({ ...value, references: value.references.filter(item => item.local_id !== reference.local_id) }));
    queueMicrotask(() => {
      if (disposed || document.activeElement !== owner && document.activeElement !== document.body) return;
      const next = result.snapshot.value.references[position] ?? result.snapshot.value.references[position - 1];
      (next ? removeButtons.get(next.local_id) ?? field : field).focus({ preventScroll: true });
    });
  };
  const keyDown = (event: KeyboardEvent) => {
    if (event.isComposing || composing() || event.keyCode === 229) return;
    if (menuVisible()) {
      if (event.key === 'Escape') { event.preventDefault(); setDismissed(signature()); index?.softAbort(); return; }
      if (!event.altKey && !event.ctrlKey && !event.metaKey && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
        event.preventDefault(); setActiveIndex(value => Math.max(0, Math.min(candidates().length - 1, value + (event.key === 'ArrowDown' ? 1 : -1)))); return;
      }
      const candidate = candidates()[activeIndex()];
      if (!event.shiftKey && (event.key === 'Enter' || event.key === 'Tab' || event.key === 'ArrowRight' && candidate?.kind === 'directory')) {
        if (candidate) { event.preventDefault(); chooseReference(candidate, event.key !== 'Enter'); return; }
        if (search().status === 'loading') { event.preventDefault(); return; }
      }
    }
    if (event.key === 'Escape') { event.preventDefault(); if (!frozen()) props.onCancel(); return; }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      if (!sendDisabled()) props.onSubmit();
      else if (!frozen() && !hasVisibleFlowerText(draft().value.text) && !attachments().items.length && !draft().value.references.length) props.notifyError(props.copy.chat.enterMessageBeforeSending);
    }
  };
  return <div ref={root} class="flower-composer p-3 flower-message-editor" data-floe-input-surface="" data-floe-surface="inset"
    data-flower-message-editing={props.itemID} data-flower-reduced-motion={props.reducedMotion ? 'true' : undefined}
    data-flower-bottom-mode="chat" data-flower-text-entry="true" data-flower-attachment-drag={dragging() ? 'true' : undefined}
    onFocusIn={props.onFocus}
    onClick={event => { if (!(event.target instanceof Element) || event.target.closest('textarea,input,button,a,[role="option"]')) return; field.focus({ preventScroll: true }); }}
    onDragEnter={event => { if (event.dataTransfer?.types.includes('Files')) { event.preventDefault(); if (canAttach()) setDragging(true); } }}
    onDragOver={event => { if (event.dataTransfer?.types.includes('Files')) { event.preventDefault(); event.dataTransfer.dropEffect = canAttach() ? 'copy' : 'none'; } }}
    onDragLeave={event => { if (!root.contains(event.relatedTarget as Node | null)) setDragging(false); }}
    onDrop={event => { setDragging(false); if (!event.dataTransfer?.types.includes('Files')) return; event.preventDefault(); if (canAttach()) stage(Array.from(event.dataTransfer.files), 'drop'); else props.notifyError(props.copy.attachments.unavailable); }}>
    <div class="flower-composer-content">
      <Show when={props.error}>{error => <p class="flower-message-edit-error" role="alert">{error()}</p>}</Show>
      <input ref={picker} class="flower-visually-hidden" type="file" multiple tabIndex={-1} aria-hidden="true"
        onChange={event => { const files = Array.from(event.currentTarget.files ?? []); event.currentTarget.value = ''; const localID = reselectID; reselectID = undefined; void stage(files, 'file', localID); restoreSelection(selection().start, selection().end, pickerFocusOwner); }}
        onCancel={() => { reselectID = undefined; restoreSelection(selection().start, selection().end, pickerFocusOwner); }} />
      <span class="flower-visually-hidden" aria-live="polite" aria-atomic="true">{announcement()}</span>
      <Show when={draft().value.references.length}>
        <div class="flower-composer-reference-lane" role="list" aria-label={props.copy.chat.composerReferencesLabel}>
          <For each={draft().value.references}>{(reference, position) => <div class="flower-composer-reference-chip" role="listitem" title={flowerDraftReferenceDescription(reference)} data-reference-kind={reference.kind}>
            <Show when={reference.kind === 'page_context' || reference.kind === 'thread' || reference.kind === 'snapshot'} fallback={<>
              <span class="flower-composer-reference-chip-icon" aria-hidden="true"><FileItemIcon size={18} item={{ name: reference.label, type: reference.kind === 'directory' ? 'folder' : 'file' }} class="size-[18px] shrink-0" /></span>
              <span class="flower-composer-reference-chip-label">{reference.label}</span>
            </>}><button type="button" class="flower-composer-reference-chip-preview" title={reference.label} onClick={() => props.onPreviewReference(reference)}>
              <FlowerContextIcon tone={reference.kind === 'snapshot' ? reference.snapshot.kind === 'text' ? 'snapshot' : reference.snapshot.kind : reference.kind === 'thread' ? 'thread' : 'page_context'} name={reference.label} />
              <span class="flower-composer-reference-chip-label">{reference.label}</span>
            </button></Show>
            <button ref={element => { removeButtons.set(reference.local_id, element); onCleanup(() => removeButtons.delete(reference.local_id)); }}
              type="button" class="flower-composer-reference-chip-remove" aria-label={props.copy.chat.composerReferenceRemove(flowerDraftReferenceDescription(reference))}
              title={props.copy.chat.composerReferenceRemove(flowerDraftReferenceDescription(reference))} disabled={frozen()} onClick={() => removeReference(reference, position())}><XCircle class="h-3.5 w-3.5" aria-hidden="true" /></button>
          </div>}</For>
        </div>
      </Show>
      <Show when={attachments().items.length}><FlowerAttachmentLane items={attachments().items} copy={props.copy.attachments} disabled={frozen()}
        loadAdmittedPreview={props.loadAdmittedPreview} onRetry={localID => { if (!frozen()) props.onRetryAttachment(localID); }} onReselect={openPicker}
        onCancel={localID => { if (!frozen()) controller.cancel(localID); }} onRemove={localID => { if (!frozen()) controller.remove(localID); }}
        onRestore={localID => void restoreLongText(localID)} onPreview={props.onPreviewAttachment} onFocusFallback={() => addButton.focus({ preventScroll: true })} /></Show>
      <Show when={overLimit()}><div class="flower-composer-over-limit" role="status">{props.copy.attachments.overLimit(FLOWER_INLINE_TEXT_CODE_POINT_LIMIT)}</div></Show>
      <div class="flower-composer-entry"><textarea ref={element => { field = element; props.inputRef(element); autosize = createFlowerComposerAutosizeController(element); }}
        class="w-full flower-body-copy leading-6 text-foreground placeholder:text-muted-foreground" placeholder={props.copy.chat.messageEditTitle}
        aria-label={props.copy.chat.messageEditTitle} value={draft().value.text} readOnly={frozen()} aria-haspopup="listbox"
        aria-autocomplete={index ? 'list' : undefined} aria-expanded={menuVisible() ? 'true' : undefined} aria-controls={menuVisible() ? menuID : undefined}
        aria-activedescendant={menuVisible() && candidates().length ? `${menuID}-${activeIndex()}` : undefined}
        onFocus={() => { setFocused(true); syncSelection(); }} onBlur={() => setFocused(false)}
        onInput={event => { update(event.currentTarget.value); syncSelection(); }} onSelect={syncSelection} onKeyUp={syncSelection}
        onPaste={paste} onKeyDown={keyDown} onCompositionStart={() => setComposing(true)} onCompositionEnd={event => { setComposing(false); update(event.currentTarget.value); syncSelection(); }} /></div>
      <div class="flower-composer-footer"><div class="flower-model-stack">
        <button ref={addButton} type="button" class="flower-composer-attachment-button" disabled={!canAttach()}
          aria-label={canAttach() ? props.copy.attachments.add : props.copy.attachments.unavailable} title={canAttach() ? props.copy.attachments.add : props.copy.attachments.unavailable}
          onClick={() => openPicker()}><Plus aria-hidden="true" /></button>
      </div><div class="flower-composer-actions">
        <Button variant="ghost" size="icon" icon={X} class="rounded-full" data-flower-message-edit-cancel aria-label={props.copy.threadList.cancel} title={props.copy.threadList.cancel} disabled={props.state !== 'editing'} onClick={props.onCancel} />
        <Button variant="primary" size="icon" icon={ArrowUp} class="flower-composer-submit rounded-full" data-flower-primary-action="send"
          aria-label={sendLabel()} title={sendLabel()} disabled={sendDisabled()} loading={props.state === 'submitting'} onClick={props.onSubmit} />
      </div></div>
    </div>
    <Show when={menuVisible()}><SurfaceAnchoredLayer anchor={field} gap={8} class="flower-composer-reference-layer" data-flower-floating-layer="true">
      <div id={menuID} class="flower-composer-reference-menu floe-floating-menu" data-floe-surface="floating" role="listbox" aria-label={props.copy.chat.composerReferencesLabel} aria-busy={search().status === 'loading'}>
        <Show when={search().status === 'loading' && !candidates().length}><div class="flower-composer-reference-status" role="status">{props.copy.chat.composerReferenceLoading}</div></Show>
        <Show when={search().status === 'empty'}><div class="flower-composer-reference-status" role="status">{props.copy.chat.composerReferenceEmpty}</div></Show>
        <Show when={search().status === 'error'}><div class="flower-composer-reference-status" role="status">{props.copy.chat.composerReferenceError}
          <button type="button" class="flower-composer-reference-retry" aria-label={props.copy.attachments.retry} onPointerDown={event => event.preventDefault()} onClick={() => { index?.invalidate(); searchReferences(); }}><Refresh class="h-4 w-4" /></button>
        </div></Show>
        <For each={candidates()}>{(candidate, position) => <div class="flower-composer-reference-option" data-active={activeIndex() === position() ? 'true' : 'false'} data-kind={candidate.kind} onPointerEnter={() => setActiveIndex(position())}>
          <button type="button" class="flower-composer-reference-option-main" id={`${menuID}-${position()}`} role="option" tabIndex={-1} aria-selected={activeIndex() === position()}
            onPointerDown={event => event.preventDefault()} onClick={() => chooseReference(candidate)}>
            <span class="flower-composer-reference-option-icon" aria-hidden="true"><FileItemIcon size={18} item={{ name: candidate.label, type: candidate.kind === 'directory' ? 'folder' : 'file' }} /></span>
            <span class="flower-composer-reference-option-copy"><span class="flower-composer-reference-option-name">{candidate.label}</span><Show when={candidate.relativeParent}><span class="flower-composer-reference-option-path">{candidate.relativeParent}</span></Show></span>
          </button><Show when={candidate.kind === 'directory'} fallback={<span class="flower-composer-reference-option-hint" aria-hidden="true">Tab</span>}>
            <button type="button" class="flower-composer-reference-enter" aria-label={props.copy.chat.composerReferenceBrowseDirectory(candidate.label)} onPointerDown={event => event.preventDefault()} onClick={() => chooseReference(candidate, true)}><ChevronRight class="h-4 w-4" /></button>
          </Show>
        </div>}</For>
      </div>
    </SurfaceAnchoredLayer></Show>
  </div>;
}

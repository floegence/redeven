import type { TessivenOpenRequest } from './navigation';
import { createFlowerAskScope, type RegisterFlowerAsk } from "../../flower_ui/src/FlowerAskScope";
import { Table2 } from 'lucide-solid';
import type { JSX } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { secureRandomUUID, usePersisted } from '@floegence/floe-webapp-core';
import {
  For,
  Suspense,
  batch,
  Show,
  createEffect,
  createMemo,
  createSignal,
  lazy,
  on,
  onCleanup,
  untrack,
} from 'solid-js';
import { Button, Dialog, Dropdown, SegmentedControl, Select } from '@floegence/floe-webapp-core/ui';
import { createGraphLayoutEngine } from '@floegence/floe-webapp-core/graph';
import {
  ArrowLeft,
  Clock,
  Download,
  FileCode,
  MoreHorizontal,
  Plus,
  Search,
  Grid,
  Tag as TagIcon,
} from '@floegence/floe-webapp-core/icons';
import {
  TessivenFlowerPanel,
  type CanvasFlowerRequest,
  type CanvasFlowerSurfaceProps,
} from './TessivenFlowerPanel';
import type { GraphBrowseState } from './TessivenGraph';
import type { FlowerEmbeddedConversation } from '../../flower_ui/src/FlowerSurface';
import { tessivenFlowerIntent } from './flower';
import type { ContextActionEnvelope } from '../../flower_ui/src/contextActionWire';
import { toRenderVersion } from './presentation';
import { TessivenIcon } from './TessivenIcon';
import { TessivenDocumentDialog } from './TessivenDocumentDialog';
import { TessivenLibrary, type LibraryAction } from './TessivenLibrary';
import { TessivenTagsDialog } from './TessivenTagsDialog';
import { compareDocuments, type Difference } from './projection';
import { TessivenResourceDialog } from './TessivenResourceDialog';
import { TessivenRuntimesDialog } from './TessivenRuntimesDialog';
import type {
  Canvas,
  Instance,
  SaveResult,
  Selection,
  TessivenText,
  TessivenTransport,
  Version,
  VersionSummary,
} from './types';
import './tessiven.css';

type Library = { canvases: Canvas[]; tags?: string[]; next_cursor?: string };

const TessivenGraph = lazy(() => import('./TessivenGraph').then(module => ({ default: module.TessivenGraph })));

export function TessivenPage(props: {
  registerAsk?: RegisterFlowerAsk;
  registerPageContext?: (read: () => Readonly<Record<string, unknown>>) => void;
  transport: TessivenTransport;
  ready?: boolean;
  t: TessivenText;
  locale?: string;
  visible?: boolean;
  canWrite: boolean;
  standalone?: boolean;
  renderFlower: (props: CanvasFlowerSurfaceProps) => JSX.Element;
  onOpenService: (
    opening: { app_path: string; forward: unknown },
    runtime: string,
  ) => void | Promise<void>;
  openRequest?: TessivenOpenRequest | null;
}) {
  let thumbnailLayoutEngine: ReturnType<typeof createGraphLayoutEngine> | undefined;
  const getThumbnailLayoutEngine = () => thumbnailLayoutEngine ??= createGraphLayoutEngine();
  onCleanup(() => thumbnailLayoutEngine?.dispose());
  const [libraryState, setLibrary] = createStore<Library>({ canvases: [] });
  const library = () => libraryState;
  const [libraryView, setLibraryView] = usePersisted<string>('tessiven.library.view', 'cards');
  const [tagFilter, setTagFilter] = createSignal('');
  const [tagTarget, setTagTarget] = createSignal<Canvas>();
  const [tagError, setTagError] = createSignal('');
  const browseStates = new Map<string, GraphBrowseState>();
  const [query, setQuery] = createSignal('');
  const [archived, setArchived] = createSignal(false);
  const [canvas, setCanvas] = createSignal<Canvas>();
  const [version, setVersion] = createSignal<Version>();
  const [conversations, setConversations] = createSignal<readonly { thread_id: string; title: string }[]>([]);
  const [browseHistory, setBrowseHistory] = createSignal(false);
  const [history, setHistory] = createSignal<VersionSummary[]>([]);
  const [historyOpen, setHistoryOpen] = createSignal(false);
  const [sourceOpen, setSourceOpen] = createSignal(false);
  const [deleteTarget, setDeleteTarget] = createSignal<Canvas>();
  const [deleteError, setDeleteError] = createSignal('');
  const [differences, setDifferences] = createSignal<Difference[] | null>(null);
  const [locate, setLocate] = createSignal<string>();
  const [runtimesOpen,setRuntimesOpen]=createSignal(false);
  const [runtimeRef,setRuntimeRef]=createSignal<string>();
  const [instance, setInstance] = createSignal<Instance>();
  const [error, setError] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [loading, setLoading] = createSignal(true);
  const [openingCanvas, setOpeningCanvas] = createSignal(false);
  const [conversationFocus, setConversationFocus] = createSignal<TessivenOpenRequest>();
  const [streamError, setStreamError] = createSignal(false);
  props.registerPageContext?.(() => ({ canvas_id: canvas()?.id, version: version()?.number, query: query(), archived: archived(), tag: tagFilter(), view: libraryView() }));
  let libraryGeneration = 0,
    viewGeneration = 0,
    refreshGeneration = 0,
    disposed = false;
  const [editorID, setEditorID] = createSignal('');
  let pendingDraftID: string | undefined;
  const canCreate = () => !disposed && props.canWrite && props.ready !== false;
  let flowerSelectionNonce = 0;
  const historical = () =>
    browseHistory() ||
    !!canvas()?.archived ||
    !!canvas()?.deleting ||
    version()?.number !== canvas()?.latest_version;
  const emptyCanvas = () => {
    const doc = version()?.document;
    return (
      !!doc &&
      ![doc.nodes, doc.services, doc.resources].some((items) => items?.length)
    );
  };
  const selection = (): Selection | null =>
    version()
      ? {
          canvas_id: version()!.canvas_id,
          version_id: version()!.number,
          object_refs: [],
        }
      : null;

  const [flowerSessions, setFlowerSessions] = createSignal<
    {
      id: string;
      request: () => CanvasFlowerRequest;
      update: (value: CanvasFlowerRequest) => void;
      prepareTurn?: FlowerEmbeddedConversation['prepareTurn'];
    }[]
  >([]);

  const flowerSession = createMemo<ReturnType<typeof flowerSessions>[number] | undefined>(previous =>
    flowerSessions().find(session => session.id === editorID()) ?? (previous && flowerSessions().includes(previous) ? previous : undefined),
  );
  const flowerRequest = () => flowerSession()?.request();
  const canvasSession = (id: string | undefined) => flowerSessions().find(session => session.request().selection?.canvas_id === id && id !== undefined);

  function selectionLabels(value: Selection) {
    const doc = version()?.document;
    return Object.fromEntries(value.object_refs.map((id) => {
      const item = (doc?.instances ?? []).find((item) => item.id === id);
      return [id,
        item?.name ??
        (item &&
          doc?.services?.find((service) => service.id === item.serviceRef)
            ?.name) ??
        [
          ...(doc?.nodes ?? []),
          ...(doc?.groups ?? []),
          ...(doc?.services ?? []),
          ...(doc?.resources ?? []),
        ].find((item) => item.id === id)?.name ??
        id
      ];
    }));
  }

  function askSelection(value: Selection, prompt?: string) {
    const next = {
      selection: value,
      labels: selectionLabels(value),
      prompt,
      nonce: ++flowerSelectionNonce,
      flower_thread_id: canvas()?.flower_thread_id,
    };
    const existing = flowerSessions().find(
      (session) => session.request().selection?.canvas_id === value.canvas_id,
    );
    if (existing) existing.update({ ...next, scope: existing.request().scope });
    else {
      const [request, update] = createSignal(next);
      setFlowerSessions((sessions) => [
        ...sessions,
        { id: value.canvas_id, request, update },
      ]);
    }

  }
  async function loadConversations(canvasID: string) {
    const result = await request<{ threads: { thread_id: string; title: string }[] }>('GET', `/canvases/${encodeURIComponent(canvasID)}/flower-threads`);
    if (!disposed && canvas()?.id === canvasID) setConversations(result.threads);
  }
  createEffect(on(() => canvas()?.id, id => {
    setConversations([]);
    if (id && !canvas()?.deleting) void loadConversations(id).catch(cause => { if (!disposed && canvas()?.id === id) setError(message(cause)); });
  }));
  createEffect(on(() => [canvas()?.id, canvas()?.flower_thread_id] as const, ([id, threadID]) => {
    const session = canvasSession(id);
    if (session && session.request().flower_thread_id !== threadID) session.update({ ...session.request(), flower_thread_id: threadID });
  }));
  async function bindFlowerThread(canvasID: string, threadID: string) {
    const session = canvasSession(canvasID);
    if (session?.request().flower_thread_id === threadID) return;
    try { await request('POST', `/canvases/${encodeURIComponent(canvasID)}/flower-thread`, { thread_id: threadID }); }
    catch (cause) { throw new Error(message(cause)); }
    const current = await request<Canvas>('GET', `/canvases/${encodeURIComponent(canvasID)}`);
    if (disposed) return;
    setCanvas(previous => previous?.id === canvasID ? current : previous);
    if (session) session.update({ ...session.request(), flower_thread_id: current.flower_thread_id });
    await loadConversations(canvasID);
  }
  const acceptFlowerRequest = (submitted: CanvasFlowerRequest, _threadID: string) => {
    const session = flowerSessions().find(item => item.id === (submitted.scope ?? submitted.selection?.canvas_id));
    if (!session) return;
    const current = session.request();
    if (!current.selection) return;
    if (current.nonce === submitted.nonce
      && (!submitted.selection || (current.selection.version_id === submitted.selection.version_id
      && current.selection.object_refs.length === submitted.selection.object_refs.length
      && current.selection.object_refs.every((id, index) => id === submitted.selection!.object_refs[index])))) {
      session.update({ ...current, selection: { ...current.selection, object_refs: [] }, labels: {}, prompt: undefined });
    }
    // Admission already selects the conversation. A delayed receipt must only
    // read current authority; posting it back could reactivate an older thread.
    void request<Canvas>('GET', `/canvases/${encodeURIComponent(current.selection.canvas_id)}`).then(next => {
      if (disposed) return;
      setCanvas(previous => previous?.id === next.id ? next : previous);
      if (session.request().flower_thread_id !== next.flower_thread_id) session.update({ ...session.request(), flower_thread_id: next.flower_thread_id });
      return loadConversations(next.id);
    }).catch(cause => { if (!disposed) setError(message(cause)); });
  };
  const ask = (prompt?: string) => {
    const value = selection();
    if (value) askSelection(value, prompt);
    else if (editorID() && flowerSession()) flowerSession()!.update({ ...flowerRequest()!, prompt, nonce: ++flowerSelectionNonce });
  };
  const askDisabled = () => !props.canWrite || props.ready === false || props.visible === false || busy() || openingCanvas() || !!canvas()?.deleting;
  const askScope = createFlowerAskScope(() => ({
    disabled: askDisabled(),
    prepare: () => {
      const owner = editorID();
      const value = selection();
      const frozen = value ? { ...value, object_refs: [...value.object_refs] } : undefined;
      return () => {
        if (disposed || editorID() !== owner || askDisabled()) return;
        if (!owner) createCanvas();
        if (frozen) askSelection(frozen);
        else ask();
      };
    },
  }), props.registerAsk);
  const removeFlowerReference = (objectRef: string) => {
    const session = canvasSession(canvas()?.id);
    if (!session?.request().selection) return;
    const previous = session.request();
    const selection = { ...previous.selection!, object_refs: previous.selection!.object_refs.filter(id => id !== objectRef) };
    session.update({ ...previous, selection, labels: selectionLabels(selection), prompt: undefined });
  };
  createEffect(() => {
    const current = version();
    if (!current) return;
    untrack(() => {
      const session = canvasSession(current.canvas_id);
      if (!session) {
        const [request, update] = createSignal<CanvasFlowerRequest>({
          selection: { canvas_id: current.canvas_id, version_id: current.number, object_refs: [] },
          labels: {}, nonce: 0, flower_thread_id: currentCanvasFlowerThread(current.canvas_id),
        });
        setFlowerSessions(sessions => [...sessions, { id: current.canvas_id, request, update }]);
        return;
      }
      if (session.request().selection?.version_id === current.number) return;
      const previous = session.request();
      session.update({
        ...previous,
        prompt: undefined,
        selection: { ...previous.selection!, version_id: current.number },
            labels: selectionLabels(previous.selection!),
        flower_thread_id: currentCanvasFlowerThread(current.canvas_id),
      });
    });
  });
  function currentCanvasFlowerThread(canvasID: string) {
    return canvas()?.id === canvasID ? canvas()?.flower_thread_id : undefined;
  }
  const message = (cause: unknown) => {
    const code = cause && typeof cause === 'object' ? ((cause as { code?: string }).code ?? (cause as { error_code?: string }).error_code) : undefined;
    if (code === 'TESSIVEN_ORGANIZATION_CONFLICT') return props.t('organizationConflict');
    if (code === 'TESSIVEN_CONVERSATION_BUSY') return props.t('conversationBusy');
    if (code === 'TESSIVEN_DELETING') return props.t('deletingNotice');
    if (code === 'TESSIVEN_CONVERSATION_INACTIVE') return props.t('conversationInactive');
    return cause instanceof Error ? cause.message : String(cause);
  };
  const request = props.transport.request;
  async function action<T>(fn: () => Promise<T>): Promise<T | undefined> {
    if (busy()) return;
    setBusy(true);
    setError('');
    try {
      return await fn();
    } catch (cause) {
      if (!disposed) setError(message(cause));
    } finally {
      if (!disposed) setBusy(false);
    }
  }
  async function loadLibrary(append = false) {
    const generation = ++libraryGeneration;
    const search = new URLSearchParams({
      query: query(),
      archived: String(archived()),
      ...(tagFilter() ? { tag: tagFilter() } : {}),
    });
    if (append && library().next_cursor)
      search.set('cursor', library().next_cursor!);
    try {
      const result = await request<Library>('GET', `/canvases?${search}`);
      if (generation === libraryGeneration && !disposed) {
        setLibrary(reconcile({
          ...result,
          canvases: append
            ? [...new Map([...library().canvases, ...result.canvases].map(item => [item.id, item])).values()]
            : result.canvases,
        }));
      }
    } catch (cause) {
      if (generation === libraryGeneration && !disposed)
        setError(message(cause));
    } finally {
      if (generation === libraryGeneration && !disposed) setLoading(false);
    }
  }
  async function openCanvas(id: string, number?: number, focus?: TessivenOpenRequest) {
    const generation = ++viewGeneration;
    setError('');
    setOpeningCanvas(true);
    setConversationFocus(undefined);
    try {
      const [nextCanvas, nextVersion] = await Promise.all([
        request<Canvas>('GET', `/canvases/${encodeURIComponent(id)}`),
        request<Version>(
          'GET',
          `/canvases/${encodeURIComponent(id)}/versions/${number ?? 'latest'}`,
        ),
      ]);
      if (disposed || generation !== viewGeneration) return;
      batch(() => {
        setCanvas(nextCanvas);
        setVersion(nextVersion);
        setEditorID(canvasSession(nextCanvas.id)?.id ?? nextCanvas.id);
        setConversationFocus(focus);
      });
      setBrowseHistory(number !== undefined);
      setInstance(undefined);
      setDifferences(null);
      setLocate(undefined);
    } catch (cause) {
      if (!disposed && generation === viewGeneration) setError(message(cause));
    } finally {
      if (!disposed && generation === viewGeneration) setOpeningCanvas(false);
    }
  }
  async function refresh() {
    void loadLibrary();
    const current = canvas();
    if (!current) return;
    const view = viewGeneration,
      refresh = ++refreshGeneration;
    try {
      const next = await request<Canvas>('GET', `/canvases/${current.id}`);
      if (disposed || view !== viewGeneration || refresh !== refreshGeneration)
        return;
      setCanvas(next);
      if (!next.deleting) void loadConversations(next.id).catch(cause => { if (!disposed && canvas()?.id === next.id) setError(message(cause)); });
      // Follow Flower saves in the current view. Explicit history stays pinned.
      if (
        !browseHistory() &&
        !next.archived &&
        next.latest_version !== version()?.number
      ) {
        const saved = await request<Version>(
          'GET',
          `/canvases/${next.id}/versions/${next.latest_version}`,
        );
        if (
          disposed ||
          view !== viewGeneration ||
          refresh !== refreshGeneration ||
          browseHistory()
        )
          return;
        setVersion(saved);
        setInstance(undefined);
      }
    } catch (cause) {
      if (disposed || view !== viewGeneration || refresh !== refreshGeneration) return;
      const code = cause && typeof cause === 'object' ? ((cause as { code?: string }).code ?? (cause as { error_code?: string }).error_code) : undefined;
      if (code === 'TESSIVEN_NOT_FOUND') {
        setFlowerSessions(sessions => sessions.filter(session => session.request().selection?.canvas_id !== current.id));
        browseStates.delete(current.id);
        back();
      } else setError(message(cause));
    }
  }
  let unsubscribe: (() => void) | undefined;
  function connect() {
    unsubscribe?.();
    setStreamError(false);
    unsubscribe = props.transport.subscribe(
      () => {
        setStreamError(false);
        void refresh();
      },
      () => setStreamError(true),
    );
  }
  createEffect(() => {
    if (props.ready === false) return;
    untrack(connect);
    onCleanup(() => { unsubscribe?.(); unsubscribe = undefined; });
  });
  onCleanup(() => {
    disposed = true;
    libraryGeneration++;
    viewGeneration++;
    unsubscribe?.();
  });
  createEffect(() => {
    if (props.ready === false) return;
    query();
    archived();
    tagFilter();
    libraryGeneration++;
    const timer = setTimeout(() => void loadLibrary(), 150);
    onCleanup(() => clearTimeout(timer));
  });
  let openedRequest: typeof props.openRequest;
  createEffect(() => {
    const target = props.openRequest;
    if (props.ready === false || !target || (target.canvasID === openedRequest?.canvasID && target.version === openedRequest.version && target.threadID === openedRequest.threadID && target.nonce === openedRequest.nonce)) return;
    openedRequest = { ...target };
    untrack(() => void openCanvas(target.canvasID, target.version, target));
  });
  function back() {
    viewGeneration++;
    setOpeningCanvas(false);
    setEditorID('');
    setCanvas(undefined);
    setVersion(undefined);
    setError('');
  }
  function createCanvas() {
    if (!props.canWrite || props.ready === false || busy()) return;
    if (!pendingDraftID) {
      const intent = { request_id: secureRandomUUID(), title: props.t('untitled') };
      const id = `draft:${intent.request_id}`;
      const [read, update] = createSignal<CanvasFlowerRequest>({ selection: null, scope: id, labels: {}, nonce: 0 });
      let saved: SaveResult | undefined;
      let creating: Promise<SaveResult> | undefined;
      const prepareTurn: NonNullable<FlowerEmbeddedConversation['prepareTurn']> = async input => {
        if (!canCreate()) throw new Error(props.t('createUnavailable'));
        if (input.thread_id || input.tessiven_canvas_id) return input;
        if (!saved) {
          creating ??= request<SaveResult>('POST', '/canvases', intent);
          try { saved = await creating; } finally { creating = undefined; }
          if (!disposed) {
            const selection = { canvas_id: saved.canvas.id, version_id: saved.version.number, object_refs: [] };
            batch(() => {
              update({ ...read(), selection });
              if (editorID() === id) { setCanvas(saved!.canvas); setVersion(saved!.version); }
            });
            if (pendingDraftID === id) pendingDraftID = undefined;
            void loadLibrary();
          }
        }
        if (!canCreate()) throw new Error(props.t('createUnavailable'));
        const context = tessivenFlowerIntent({ canvas_id: saved.canvas.id, version_id: saved.version.number, object_refs: [] }, props.t).context_action!;
        return { ...input, tessiven_canvas_id: saved.canvas.id, context_action: {
          ...context, context: [...context.context, ...((input.context_action as ContextActionEnvelope | undefined)?.context ?? [])],
        } };
      };
      pendingDraftID = id;
      setFlowerSessions(sessions => [...sessions, { id, request: read, update, prepareTurn }]);
    }
    viewGeneration++;
    batch(() => {
      setOpeningCanvas(false);
      setCanvas(undefined);
      setVersion(undefined);
      setEditorID(pendingDraftID!);
      setBrowseHistory(false);
      setInstance(undefined);
      setDifferences(null);
      setLocate(undefined);
      setError('');
    });
  }
  async function archive(current = canvas()) {
    if (!current || !props.canWrite) return;
    await action(async () => {
      await request('POST', `/canvases/${current.id}/archive`, {
        expected_version: current.latest_version,
        archived: !current.archived,
      });
      if (canvas()?.id === current.id) back();
      await loadLibrary();
    });
  }
  async function organize(current: Canvas, patch: { pinned?: boolean; tags?: string[] }) {
    let updated: Canvas;
    try { updated = await request<Canvas>('POST', `/canvases/${encodeURIComponent(current.id)}/organization`, {
      expected_revision: current.organization?.revision ?? 0, ...patch,
    }); } catch (cause) { await loadLibrary(); throw cause; }
    if (disposed) return;
    if (canvas()?.id === updated.id) setCanvas(updated);
    await loadLibrary();
  }
  function libraryAction(actionID: LibraryAction, current: Canvas) {
    if (actionID === 'open') { void openCanvas(current.id); return; }
    if (!props.canWrite || props.ready === false || busy()) return;
    if (actionID === 'delete') { confirmDelete(current); return; }
    if (current.deleting) return;
    if (actionID === 'archive') void archive(current);
    if (actionID === 'pin') return action(() => organize(current, { pinned: !current.organization?.pinned }));
    if (actionID === 'tags') {
      setTagError('');
      setTagTarget({ ...current, organization: current.organization ? { ...current.organization, tags: [...current.organization.tags] } : undefined });
    }
  }
  async function saveTags(tags: string[]) {
    const target = tagTarget();
    if (!target || !props.canWrite || props.ready === false || busy()) return;
    setBusy(true); setTagError('');
    try { await organize(target, { tags }); if (!disposed) setTagTarget(undefined); }
    catch (cause) { if (!disposed) setTagError(message(cause)); }
    finally { if (!disposed) setBusy(false); }
  }
  function confirmDelete(current: Canvas) {
    setDeleteError('');
    setDeleteTarget({ ...current });
  }
  async function deleteCanvas() {
    const target = deleteTarget();
    if (!target || !props.canWrite || busy()) return;
    setBusy(true);
    setDeleteError('');
    setError('');
    try {
      await request('POST', `/canvases/${target.id}/delete`, { expected_version: target.latest_version });
      if (disposed) return;
      setFlowerSessions(sessions => sessions.filter(session => session.request().selection?.canvas_id !== target.id));
      browseStates.delete(target.id);
      if (canvas()?.id === target.id) back();
      setDeleteTarget(undefined);
      await loadLibrary();
    } catch (cause) {
      if (disposed) return;
      const code = cause && typeof cause === 'object' ? ((cause as { code?: string }).code ?? (cause as { error_code?: string }).error_code) : undefined;
      setDeleteError(code === 'TESSIVEN_CONVERSATION_BUSY' ? props.t('deleteBusy') : code === 'TESSIVEN_VERSION_CONFLICT' ? props.t('deleteConflict') : props.t('deleteFailed'));
      void refresh();
    } finally {
      if (!disposed) setBusy(false);
    }
  }
  async function loadHistory(append = false) {
    const current = canvas();
    if (!current) return;
    await action(async () => {
      const before = append ? history().at(-1)?.number : undefined;
      const values = await request<VersionSummary[]>(
        'GET',
        `/canvases/${current.id}/versions${before ? `?before=${before}` : ''}`,
      );
      setHistory((previous) => (append ? [...previous, ...values] : values));
      setHistoryOpen(true);
    });
  }
  async function compare(number: number) {
    const current = version();
    if (!current) return;
    await action(async () => {
      const other = await request<Version>(
        'GET',
        `/canvases/${current.canvas_id}/versions/${number}`,
      );
      setDifferences(compareDocuments(other.document, current.document));
      setHistoryOpen(false);
    });
  }
  function download() {
    const current = version();
    if (!current) return;
    const url = URL.createObjectURL(
      new Blob([current.document_yaml], { type: 'application/yaml' }),
    );
    const link = document.createElement('a');
    link.href = url;
    link.download = `${current.canvas_id}-v${current.number}.yaml`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const [objectSearch, setObjectSearch] = createSignal('');
  const [objectsOpen, setObjectsOpen] = createSignal(false);
  const objects = createMemo(() => {
    const doc = version()?.document;
    if (!doc) return [];
    return (
      [
        'nodes',
        'groups',
        'services',
        'instances',
        'resources',
        'relations',
        'evidence',
      ] as const
    )
      .flatMap((kind) =>
        (doc[kind] ?? []).map((value) => ({
          id: value.id,
          name: 'name' in value ? value.name : value.id,
          kind,
        })),
      )
      .filter((value) =>
        `${value.name} ${value.id}`
          .toLocaleLowerCase()
          .includes(objectSearch().toLocaleLowerCase()),
      );
  });
  const date = (time: number) =>
    new Date(time).toLocaleDateString(props.locale, {
      month: 'short',
      day: 'numeric',
    });
  return (
    <section ref={askScope} class="tessiven" aria-label="Tessiven">
      <header
        class={`tessiven-toolbar redeven-resource-header${props.standalone ? ' tessiven-toolbar--standalone' : ''}`}
        data-redeven-desktop-titlebar-drag-region={props.standalone ? 'true' : undefined}
        data-redeven-desktop-window-titlebar={props.standalone ? 'true' : undefined}
        data-redeven-desktop-window-titlebar-content={props.standalone ? 'true' : undefined}
      >
        <div class="tessiven-title">
          <Show
            when={editorID() || archived()}
            fallback={<TessivenIcon kind="tessiven" />}
          >
            <button
              class="tessiven-icon-button"
              onClick={() => {
                back();
                setArchived(false);
              }}
              aria-label={props.t('library')}
              title={props.t('library')}
            >
              <ArrowLeft />
            </button>
          </Show>
          <div class="tessiven-heading">
            <h1 title={version()?.document.metadata.title}>
              {version()?.document.metadata.title ??
                (editorID() ? props.t('untitled') : archived() ? props.t('showArchived') : 'Tessiven')}
            </h1>
            <Show when={version()}>
              <button
                class="tessiven-version-link"
                title={props.t('history')}
                onClick={() => void loadHistory()}
              >
                {props.t('version', { version: version()?.number ?? 0 })}
              </button>
            </Show>
          </div>
          <Show when={version()?.source === 'example'}>
            <span class="tessiven-badge" title={props.t('exampleNotice')}>
              {props.t('example')}
            </span>
          </Show>
        </div>
        <div class="tessiven-actions">
 <Button size="sm" variant="ghost" onClick={()=>{setRuntimeRef(undefined);setRuntimesOpen(true);}}>{props.t('runtimePanel')}</Button>
          <Show when={!editorID()}>
            <label class="tessiven-search" data-floe-input-surface>
              <Search />
              <input
                aria-label={props.t('searchCanvases')}
                placeholder={props.t('searchCanvases')}
                value={query()}
                onInput={(event) => setQuery(event.currentTarget.value)}
              />
            </label>
            <Button
              size="sm"
              disabled={!props.canWrite || props.ready === false || busy()}
              loading={busy()}
              onClick={() => void createCanvas()}
            >
              <Plus class="h-4 w-4" />
              {props.t('newCanvas')}
            </Button>
            <Dropdown
              align="end"
              triggerClass="tessiven-icon-button"
              triggerAriaLabel={props.t('libraryMenu')}
              trigger={<MoreHorizontal />}
              items={[
                {
                  id: 'archive',
                  label: props.t(archived() ? 'library' : 'showArchived'),
                },
              ]}
              onSelect={() => {
                setArchived(!archived());
                setQuery('');
                setTagFilter('');
              }}
            />
          </Show>
          <Show when={version()}>
            <button
              class="tessiven-icon-button"
              title={props.t('findObject')}
              aria-label={props.t('findObject')}
              onClick={() => setObjectsOpen(true)}
            >
              <Search />
            </button>
            <Dropdown
              align="end"
              triggerClass="tessiven-icon-button"
              triggerAriaLabel={props.t('canvasMenu')}
              trigger={<MoreHorizontal />}
              items={[
                {
                  id: 'source',
                  label: props.t('viewSource'),
                  icon: () => <FileCode class="h-4 w-4" />,
                },
                {
                  id: 'export',
                  label: props.t('export'),
                  icon: () => <Download class="h-4 w-4" />,
                },
                { id: 'lifecycle-separator', label: '', separator: true },
                {
                  id: 'archive',
                  label: props.t(canvas()?.archived ? 'unarchive' : 'archive'),
                  disabled: !props.canWrite || busy() || canvas()?.deleting,
                },
                { id: 'delete', label: props.t(canvas()?.deleting ? 'retryDelete' : 'deleteCanvas'), tone: 'danger', disabled: !props.canWrite || busy() },
              ]}
              onSelect={(id) => {
                if (id === 'source') setSourceOpen(true);
                else if (id === 'export') download();
                else if (id === 'archive') void archive();
                else if (canvas()) confirmDelete(canvas()!);
              }}
            />
          </Show>
        </div>
      </header>
      <Show when={error()}>
        <div role="alert" class="tessiven-error">
          {error()}
        </div>
      </Show>
      <Show when={streamError()}>
        <div class="tessiven-notice" role="status">
          <span>{props.t('connectionLost')}</span>
          <Button size="sm" variant="ghost" onClick={connect}>
            {props.t('reconnect')}
          </Button>
        </div>
      </Show>
      <Show when={canvas() && historical()}>
        <div class="tessiven-notice">
          <Clock class="h-4 w-4" />
          <span>
            {props.t(canvas()?.deleting ? 'deletingNotice' : canvas()?.archived ? 'archivedNotice' : 'historyNotice')}
          </span>
          <Show when={!canvas()?.archived && !canvas()?.deleting}>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void openCanvas(canvas()!.id)}
            >
              {props.t('latest')}
            </Button>
          </Show>
        </div>
      </Show>
      <div class="tessiven-body">
        <main class="tessiven-content">
          <Show
            when={!editorID()}
            fallback={
              <div class="tessiven-workspace">
                <Show when={version()} keyed fallback={<div class="tessiven-canvas" role="region" aria-label={props.t('canvasLabel')} />}>
                  {(current) => (
                    <Suspense fallback={<div class="tessiven-canvas" role="region" aria-label={props.t('canvasLabel')} aria-busy="true" />}>
                      <TessivenGraph
                        browseState={browseStates.get(current.canvas_id)}
                        onBrowseState={(state) => browseStates.set(current.canvas_id, state)}
                        visible={props.visible}
                        version={toRenderVersion(current)}
                        historical={historical()}
                        t={props.t}
                        onAsk={askSelection}
                        onInspect={setInstance}
                        onInspectRuntime={ref => { setRuntimeRef(ref); setRuntimesOpen(true); }}
                        locate={locate()}
                      />
                    </Suspense>
                  )}
                </Show>
              </div>
            }
          >
            <div class="tessiven-library" aria-busy={loading() || openingCanvas()}>
              <div class="tessiven-library-controls">
                <div class="tessiven-tag-filter"><TagIcon aria-hidden="true" /><Select ariaLabel={props.t('filterTags')} value={tagFilter()} onChange={setTagFilter} class="tessiven-tag-select"
                  options={[{ value: '', label: props.t('allTags') }, ...Array.from(new Set([...(library().tags ?? []), ...(tagFilter() ? [tagFilter()] : [])])).map(tag => ({ value: tag, label: tag }))]}
                  search={{ label: props.t('filterTags'), placeholder: props.t('filterTags') }} /></div>
                <SegmentedControl size="sm" class="tessiven-library-views" aria-label={props.t('libraryView')} value={libraryView() === 'table' ? 'table' : 'cards'} onChange={setLibraryView}
                  options={[{ value: 'cards', label: props.t('cardView'), icon: Grid }, { value: 'table', label: props.t('tableView'), icon: Table2 }]} />
              </div>
              <Show when={openingCanvas()}><span class="sr-only" role="status">{props.t('loading')}</span></Show>
              <Show
                when={!loading()}
                fallback={
                  <div class="tessiven-library-skeleton" role="status">
                    {props.t('loading')}
                  </div>
                }
              >
                <Show
                  when={library().canvases.length}
                  fallback={
                    <div class="tessiven-empty">
                      <Search />
                      <h3>
                        {props.t(query() || tagFilter() ? 'noMatches' : 'emptyLibraryTitle')}
                      </h3>
                      <p>{props.t(query() || tagFilter() ? 'searchHint' : 'emptyLibrary')}</p>
                    </div>
                  }
                >
                  <TessivenLibrary canvases={library().canvases} view={libraryView()} t={props.t} locale={props.locale}
                    transport={props.transport} layoutEngine={getThumbnailLayoutEngine()} canWrite={props.canWrite && props.ready !== false}
                    busy={busy()} visible={props.visible !== false && !editorID()} onAction={libraryAction} />
                  <Show when={library().next_cursor}>
                    <Button
                      variant="ghost"
                      onClick={() => void loadLibrary(true)}
                    >
                      {props.t('loadMore')}
                    </Button>
                  </Show>
                </Show>
              </Show>
            </div>
          </Show>
        </main>
        <Show when={flowerRequest()}>
          <TessivenFlowerPanel
            request={flowerRequest()!}
            focusThread={conversationFocus()?.canvasID === flowerRequest()?.selection?.canvas_id ? conversationFocus() : undefined}
            initialComposer={(!flowerRequest()!.selection || emptyCanvas()) && !flowerRequest()!.flower_thread_id}
            prepareTurn={flowerSession()?.prepareTurn}
            initialContent={<div class="tessiven-welcome-content">
              <div class="tessiven-welcome-mark"><TessivenIcon kind="tessiven" /></div>
              <h2>{props.t('emptyCanvasTitle')}</h2>
              <div class="tessiven-prompt-examples" role="group" aria-label={props.t('promptExamples')}>
                <For each={['commerce', 'saas', 'connectedServices']}>
                  {key => <button type="button" title={props.t('usePrompt')} onClick={() => ask(props.t(`${key}Prompt`))}>
                    <span class="tessiven-prompt-text">{props.t(`${key}Suggestion`)}</span>
                  </button>}
                </For>
              </div>
            </div>}
            onRemoveReference={removeFlowerReference}
            visible={props.visible !== false && !!editorID() && !canvas()?.deleting}
            t={props.t}
            renderSurface={props.renderFlower}
            conversations={conversations()}
            onSelectConversation={threadID => bindFlowerThread(flowerRequest()!.selection!.canvas_id, threadID)}
            onAccepted={acceptFlowerRequest}
          />
        </Show>
      </div>
      <TessivenTagsDialog target={tagTarget()} suggestions={library().tags ?? []} t={props.t} visible={props.visible !== false}
        canWrite={props.canWrite && props.ready !== false} busy={busy()} error={tagError()} onClose={() => setTagTarget(undefined)} onSave={tags => void saveTags(tags)} />
      <Dialog
        open={props.visible !== false && !!deleteTarget()}
        onOpenChange={open => { if (!open && !busy()) setDeleteTarget(undefined); }}
        closeLabel={props.t('close')}
        title={props.t('deleteTitle', { title: deleteTarget()?.title ?? '' })}
        bodyDescription={props.t('deleteDescription')}
        class="tessiven-delete-dialog"
        footer={<>
          <Button variant="ghost" disabled={busy()} onClick={() => setDeleteTarget(undefined)}>{props.t('cancel')}</Button>
          <Button variant="destructive" loading={busy()} disabled={!props.canWrite || busy()} onClick={() => void deleteCanvas()}>{props.t('deleteCanvas')}</Button>
        </>}
      >
        <p class="tessiven-delete-scope">{props.t('deleteResourceNotice')}</p>
        <Show when={deleteError()}><p class="tessiven-error" role="alert">{deleteError()}</p></Show>
      </Dialog>
      <TessivenDocumentDialog
        open={props.visible !== false && sourceOpen()}
        onOpenChange={setSourceOpen}
        version={version()}
        t={props.t}
        onDownload={download}
      />
      <Dialog
        closeLabel={props.t('close')}
        open={props.visible !== false && historyOpen()}
        onOpenChange={setHistoryOpen}
        class="tessiven-history-dialog"
        title={props.t('history')}
      >
        <div class="tessiven-history">
          <For each={history()}>
            {(item) => (
              <article class="tessiven-version-row">
                <div>
                  <strong>
                    {props.t('version', { version: item.number })}
                  </strong>
                  <small>
                    {date(item.created_at)} · {props.t(`source.${item.source}`)}
                  </small>
                  <p>
                    {item.source === 'example'
                      ? props.t('exampleDescription')
                      : item.source === 'created'
                        ? props.t('emptyCanvasDescription')
                        : item.summary}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setHistoryOpen(false);
                    void openCanvas(item.canvas_id, item.number);
                  }}
                >
                  {props.t('view')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => void compare(item.number)}
                >
                  {props.t('compare')}
                </Button>
              </article>
            )}
          </For>
          <Show when={history().length >= 100 && history().length % 100 === 0}>
            <Button onClick={() => void loadHistory(true)}>
              {props.t('loadMore')}
            </Button>
          </Show>
        </div>
      </Dialog>
      <Dialog
        closeLabel={props.t('close')}
        open={props.visible !== false && differences() !== null}
        onOpenChange={(open) => {
          if (!open) setDifferences(null);
        }}
        class="tessiven-history-dialog"
        title={props.t('compare')}
        bodyDescription={props.t('compareDescription')}
      >
        <div class="tessiven-history">
          <Show
            when={differences()?.length}
            fallback={<p>{props.t('noChanges')}</p>}
          >
            <For each={differences() ?? []}>
              {(item) => (
                <button
                  class="tessiven-diff"
                  disabled={
                    item.change === 'removed' ||
                    ['metadata', 'presentation'].includes(item.kind)
                  }
                  onClick={() => {
                    setLocate(item.id);
                    setDifferences(null);
                  }}
                >
                  <span>{props.t(`change.${item.change}`)}</span>
                  <strong>{item.id}</strong>
                  <small>{props.t(`collection.${item.kind}`)}</small>
                </button>
              )}
            </For>
          </Show>
        </div>
      </Dialog>
      <Dialog
        closeLabel={props.t('close')}
        open={props.visible !== false && objectsOpen()}
        onOpenChange={setObjectsOpen}
        class="tessiven-history-dialog"
        title={props.t('findObject')}
      >
        <div class="tessiven-object-search">
          <label class="tessiven-search" data-floe-input-surface>
            <Search />
            <input
              aria-label={props.t('searchObjects')}
              placeholder={props.t('searchObjects')}
              value={objectSearch()}
              onInput={(event) => setObjectSearch(event.currentTarget.value)}
            />
          </label>
          <div class="tessiven-object-results">
            <For each={objects().slice(0, 100)}>
              {(item) => (
                <button
                  class="tessiven-diff"
                  onClick={() => {
                    setLocate(item.id);
                    setObjectsOpen(false);
                  }}
                >
                  <strong>{item.name}</strong>
                  <small>{props.t(`collection.${item.kind}`)}</small>
                </button>
              )}
            </For>
          </div>
          <Show when={objects().length > 100}>
            <p>{props.t('refineSearch')}</p>
          </Show>
        </div>
      </Dialog>
      <Show when={props.visible !== false && runtimesOpen()}>
        <TessivenRuntimesDialog
          transport={props.transport}
          t={props.t}
          canWrite={props.canWrite}
          runtimeRef={runtimeRef()}
          onClose={() => setRuntimesOpen(false)}
        />
      </Show>
      <Show when={props.visible !== false && instance()} keyed>
        {(value) => (
          <TessivenResourceDialog
            instance={value}
            version={version()!}
            historical={historical()}
            transport={props.transport}
            t={props.t}
            locale={props.locale}
            onClose={() => setInstance(undefined)}
            onOpen={props.onOpenService}
          />
        )}
      </Show>
    </section>
  );
}

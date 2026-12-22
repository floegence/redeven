import { sameDesign, type Board } from './board';
import { sameBook, mergeBooks, validSize, type Workbook } from './workbook';
import { createClientId } from '../utils/clientId';
import { mergeRevision, type Roster, type Cursor, type Role, type Person } from './collaboration';
import { batch, createEffect, createMemo, createSignal, on, onCleanup } from 'solid-js';
import {
  fetchSessionHTTP,
  fetchSessionJSON,
  isSessionEventAuthorizationError,
  readSessionEvents,
} from '../services/sessionHTTP';
import { firstHeading, headingTitle } from './structure';
import { bytes } from './documentText';
import type { SheetLabel } from '../i18n/locales/docsSheets';
import type { TeamLabel } from '../i18n/locales/docsTeams';
import type { enUS } from '../i18n/locales';

export type DocsWorkspace = ReturnType<typeof createDocsWorkspace>;
export type Label = keyof typeof enUS.docs | TeamLabel | SheetLabel;
export type Content = { title: string; markdown: string; board?: Board; workbook?: Workbook };
export type DocumentRequest = { scope: string } & import('../services/documentNavigation').DocumentIntent;
export type Proposal = Content & { id: string; base_revision: number };
export type Folder = { id: string; name: string };
export type Space = Folder & { role: Role; version: number; folders: (Folder & { role: Role })[] };
export type SpaceChange = {
  workbook?: Workbook;
  action: string;
  id?: string;
  version?: number;
  name?: string;
  folder?: string;
  grant?: string;
  scope?: string;
  role?: string;
  document?: string;
  base?: number;
  code?: string;
};
export type Placement = { folder?: string; pinned?: boolean; favorite?: boolean };
export type Summary = Placement & {
  dashboard?: boolean;
  spreadsheet?: boolean;
  space?: string;
  team_folder?: string;
  author?: Person;
  kind?: Label;
  pending?: number;
  role?: Role;
  grant?: string;
  floor?: number;
  shared?: boolean;
  visited?: number;
  proposal_id?: string;
  id: string;
  title: string;
  revision: number;
  updated: number;
  editable: boolean;
  owner: boolean;
  archived: boolean;
};
export type Snapshot = Summary & Content;
export type Span = { start: number; end: number };
export type EditTarget = { range?: Span; selection?: string; excerpt?: string; replace: (markdown: string) => boolean };
const root = '/_redeven_proxy/api/docs';
const same = (a: Content, b: Content) =>
  a.title === b.title && a.markdown === b.markdown && sameBook(a.workbook, b.workbook) && sameDesign(a.board, b.board);
const payload = ({ title, markdown, workbook, board }: Content) => ({ content: { title, markdown }, workbook, board });
export const limit = 512 * 1024;

// Keep the acknowledged snapshot separate from the live draft. An acknowledgement
// never rewrites the editor, even if it arrives while the user is still typing.
export function createDocsWorkspace(options: {
  scope: string;
  ready: () => boolean;
  writable: () => boolean;
  visible: () => boolean;
}) {
  const headers = { 'X-Redeven-Docs-Scope': options.scope };
  const client = createClientId();
  const [roster, setRoster] = createSignal<Roster>();
  const [changed, setChanged] = createSignal(0);
  let patch: ((before: string, after: string) => boolean) | undefined;
  let uncertain = false;
  // An accepted suggestion belongs to its exact reviewed base. Keep this
  // barrier through a failed write and any further typing until confirmed.
  let publishing = false;
  let barrier = 0;
  const [gridTask, setGridTask] = createSignal(false);
  const request = <T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal) =>
    fetchSessionJSON<T>(root + path, {
      method,
      headers,
      signal,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const [spaces, setSpaces] = createSignal<Space[]>([]);
  const [unread, setUnread] = createSignal(0);
  const [suggesting, setSuggesting] = createSignal(false);
  const [folders, setFolders] = createSignal<Folder[]>([]);
  const [library, setLibrary] = createSignal<Summary[]>([]);
  const [loaded, setLoaded] = createSignal(false);
  const [head, setHead] = createSignal<Snapshot>();
  const [draft, setDraft] = createSignal<Content>({ title: '', markdown: '' });
  const [remote, setRemote] = createSignal<Snapshot>();
  const [saving, setSaving] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [offline, setOffline] = createSignal(false);
  const [failure, setFailure] = createSignal<Label>();
  const [epoch, setEpoch] = createSignal(0);
  const [composing, setComposing] = createSignal(false);
  const dirty = createMemo(() => !!head() && !same(head()!, draft()));
  const editable = () =>
    (!!head()?.editable || (suggesting() && head()?.role === 'commenter' && !head()?.archived)) &&
    (!remote() || (remote()?.grant === head()?.grant && !!remote()?.editable)) &&
    options.writable() &&
    options.ready() &&
    !busy();
  const together = () => !!roster()?.peers.length;
  const streamKey = createMemo(() =>
    !options.ready() || !options.visible()
      ? undefined
      : !head() || head()!.archived
        ? ''
        : head()!.id + '/' + (head()!.grant ?? ''),
  );
  const cursor = (id: string, value: Cursor) =>
    request('/' + id + '/cursor', 'POST', { ...value, client }, lifetime.signal);
  const lifetime = new AbortController();
  let sequence = 0;
  let timer: number | undefined, deadline: number | undefined;
  let writing: Promise<boolean> | undefined;
  let pendingRefresh = false;
  let review = false;
  let resumeAfterValidation = false;
  let pendingCreate: { id: string; content: Content; folder?: string } | undefined;
  const stopTimer = () => {
    clearTimeout(timer);
    clearTimeout(deadline);
    timer = undefined;
    deadline = undefined;
  };
  const current = () => !lifetime.signal.aborted && options.ready();
  // Never infer ownership of a saved name from equality with a heading.
  // A new draft can follow typing past its first autosave, until explicitly named.
  let followHeading = false;
  function display(snapshot?: Snapshot) {
    cancelOpen();
    followHeading = !snapshot?.title;
    stopTimer();
    sequence++;
    resumeAfterValidation = false;
    batch(() => {
      uncertain = false;
      publishing = false;
      setSuggesting(false);
      setHead(snapshot);
      setDraft({
        title: snapshot?.title ?? '',
        markdown: snapshot?.markdown ?? '',
        workbook: snapshot?.workbook,
        board: snapshot?.board,
      });
      setFailure(undefined);
      setRemote(undefined);
      setEpoch((n) => n + 1);
    });
  }
  function remember(doc: Snapshot) {
    const { markdown: _, workbook: _book, board: _design, ...row } = doc;
    setLibrary((rows) => [row, ...rows.filter((item) => item.id !== doc.id)]);
  }
  function denied(error: unknown) {
    return isSessionEventAuthorizationError(error) || (error as { status?: number })?.status === 404;
  }
  function retire() {
    display();
    setFailure('missing');
  }
  // An SSE invalidation can race the refresh awaited by the folder or space
  // picker. Both callers must see the confirmed library before selecting it.
  let refreshing: Promise<void> | undefined;
  let again = false;
  function refresh(): Promise<void> {
    if (refreshing) {
      again = true;
      return refreshing;
    }
    const drain = async () => {
      try {
        do {
          again = false;
          await refreshOnce();
        } while (again && current());
      } finally {
        refreshing = undefined;
      }
    };
    refreshing = drain();
    return refreshing;
  }
  async function refreshOnce() {
    if (!current()) return;
    if (busy() || writing || composing() || gridTask()) {
      pendingRefresh = true;
      return;
    }
    pendingRefresh = false;
    const seq = ++sequence;
    const valid = () => current() && seq === sequence;
    try {
      const {
        items: rows,
        folders: groups,
        spaces: teams,
        unread: count,
      } = await request<{ items: Summary[]; folders: Folder[]; spaces: Space[]; unread: number }>(
        '/library',
        'GET',
        undefined,
        lifetime.signal,
      );
      if (!valid()) return;
      batch(() => {
        setChanged((n) => n + 1);
        setSpaces(teams ?? []);
        setUnread(count ?? 0);
        setFolders(groups);
        setLibrary(rows);
        setLoaded(true);
      });
      const previous = head();
      if (!previous) return;
      const row = rows.find((item) => item.id === previous.id);
      if (!row) {
        retire();
        return;
      }
      if (
        row.revision === previous.revision &&
        row.editable === previous.editable &&
        row.grant === previous.grant &&
        row.role === previous.role
      ) {
        // Only resume an interrupted save once the server confirms its base.
        if (resumeAfterValidation && editable() && !remote()) {
          resumeAfterValidation = false;
          setFailure(undefined);
          schedule();
        }
        return;
      }
      const next = await request<Snapshot>('/' + row.id, 'GET', undefined, lifetime.signal);
      if (!valid()) return;
      if (composing() || writing || busy() || gridTask()) {
        pendingRefresh = true;
        return;
      }
      if (next.revision < previous.revision) return;
      resumeAfterValidation = false;
      // Keep the focused editor and its undo stack on live revisions. A
      // restore, role change, active review or ambiguous edit is a barrier.
      if (
        !review &&
        !remote() &&
        !uncertain &&
        !publishing &&
        !suggesting() &&
        next.floor &&
        next.floor <= previous.revision &&
        next.grant === previous.grant &&
        next.role === previous.role
      ) {
        const local = draft();
        const merged: Content | undefined = dirty()
          ? mergeRevision(previous, local, next)
          : { title: next.title, markdown: next.markdown };
        if (merged && previous.board && local.board && next.board) {
          const mine = !sameDesign(previous.board, local.board);
          if (mine && !sameDesign(previous.board, next.board) && !sameDesign(local.board, next.board)) {
            stopTimer();
            setRemote(next);
            return;
          }
          merged.board = mine ? local.board : next.board;
        }
        if (merged && previous.workbook && local.workbook && next.workbook) {
          merged.workbook = mergeBooks(previous.workbook, local.workbook, next.workbook);
          if (!merged.workbook) {
            stopTimer();
            setRemote(next);
            return;
          }
        }
        if (
          merged &&
          bytes(merged.markdown) <= limit &&
          (merged.markdown === local.markdown || !patch || patch(local.markdown, merged.markdown))
        ) {
          batch(() => {
            if (merged.title !== local.title) followHeading = !merged.title;
            setHead(next);
            setDraft(merged);
            setFailure(undefined);
          });
          schedule();
          return;
        }
      }
      if (!dirty() && !review) display(next);
      else if (!review && same(next, draft())) {
        uncertain = false;
        publishing = false;
        setHead(next);
        setRemote(undefined);
        setFailure(undefined);
      } else {
        stopTimer();
        setRemote(next);
      }
    } catch (e) {
      if (valid()) {
        if (denied(e)) {
          setLibrary([]);
          setFolders([]);
          setSpaces([]);
          setUnread(0);
          retire();
        } else setFailure('failed');
      }
    }
  }
  function reviewing(active: boolean) {
    review = active;
    const next = remote();
    if (!review && next && !dirty()) display(next);
  }
  function schedule() {
    clearTimeout(timer);
    if (suggesting() || !dirty() || remote() || composing() || !editable() || resumeAfterValidation) {
      stopTimer();
      return;
    }
    timer = window.setTimeout(() => void save(), together() ? 210 : 800);
    deadline ??= window.setTimeout(() => void save(), together() ? 750 : 5000);
  }
  function update(patch: Partial<Content>, structural = false, richHeading?: () => string) {
    if (!editable()) return;
    cancelOpen();
    if (structural) {
      barrier++;
      publishing = true;
    }
    if (patch.title !== undefined) followHeading = !patch.title;
    else if (
      followHeading &&
      patch.markdown !== undefined &&
      !head()?.spreadsheet &&
      !head()?.dashboard &&
      !suggesting()
    ) {
      const heading = richHeading ? richHeading() : firstHeading(patch.markdown);
      patch = { ...patch, title: headingTitle(heading) };
    }
    setDraft((value) => ({ ...value, ...patch }));
    if (!dirty()) publishing = false;
    setFailure(undefined);
    schedule();
  }
  function compose(value: boolean) {
    if (value) cancelOpen();
    setComposing(value);
    if (value) stopTimer();
    else {
      schedule();
      if (pendingRefresh) void refresh();
    }
  }
  function save(): Promise<boolean> {
    if (writing) return writing;
    stopTimer();
    const base = head(),
      content = draft();
    if (!base || !dirty()) return Promise.resolve(true);
    if (suggesting() || !editable() || remote() || composing() || resumeAfterValidation) return Promise.resolve(false);
    if (bytes(content.markdown) > limit || (content.workbook && !validSize(content.workbook))) {
      setFailure('large');
      return Promise.resolve(false);
    }
    setSaving(true);
    setFailure(undefined);
    resumeAfterValidation = false;
    sequence++;
    const fence = barrier;
    writing = request<Snapshot>(
      '/' + base.id,
      'PUT',
      { base_revision: base.revision, ...payload(content), live: !publishing, grant: base.grant },
      lifetime.signal,
    )
      .then((saved) => {
        if (head() !== base || !current()) return false;
        uncertain = false;
        if (fence === barrier) publishing = false;
        setHead(saved);
        remember(saved);
        return true;
      })
      .catch((error: unknown) => {
        if (head() === base && current()) {
          const status = (error as { status?: number }).status;
          if (isSessionEventAuthorizationError(error)) retire();
          else {
            uncertain = status !== 409 && status !== 404;
            if (uncertain) setFailure('failed');
            // The dashboard revision can still be current when its source was revoked or reshaped.
            // Suspend autosave until the user rebinds it or resolves an actual head conflict.
            else if (content.board) setFailure(status === 404 ? 'sheetSourceMissing' : 'sheetSourceChanged');
            pendingRefresh = true;
          }
        }
        return false;
      })
      .finally(() => {
        writing = undefined;
        setSaving(false);
        if (pendingRefresh) void refresh();
        if (dirty() && !failure()) schedule();
      });
    return writing;
  }
  async function flush() {
    if (composing() || remote() || busy() || gridTask()) return false;
    if (writing && !(await writing)) return false;
    return !dirty() || ((await save()) && !dirty());
  }
  async function navigate(load: () => Promise<Snapshot>, copy = false) {
    if (
      busy() ||
      composing() ||
      !current() ||
      (!copy && !(await flush())) ||
      busy() ||
      !current() ||
      (!copy && dirty())
    )
      return false;
    cancelOpen();
    setBusy(true);
    sequence++;
    setFailure(undefined);
    try {
      const next = await load();
      if (!current()) return false;
      display(next);
      remember(next);
      return true;
    } catch (e) {
      if (current()) {
        setFailure(denied(e) ? 'missing' : 'failed');
        pendingRefresh = true;
      }
      return false;
    } finally {
      setBusy(false);
      if (pendingRefresh) void refresh();
    }
  }
  function create(copy = false, suggestion?: Content, folder?: string, workbook?: Workbook, title = '', board?: Board) {
    if (!options.writable() || !current()) return Promise.resolve(false);
    if (pendingCreate && library().some((row) => row.id === pendingCreate!.id)) pendingCreate = undefined;
    if (suggestion && (dirty() || !editable())) return Promise.resolve(false);
    const content = suggestion
      ? { title: suggestion.title, markdown: suggestion.markdown }
      : copy
        ? draft()
        : { title, markdown: '', workbook, board };
    if (bytes(content.markdown) > limit) {
      setFailure('large');
      return Promise.resolve(false);
    }
    // Reuse the same create identity after a lost response.
    if (!pendingCreate || pendingCreate.folder !== folder || !same(pendingCreate.content, content))
      pendingCreate = { id: createClientId(), content, folder };
    const target = pendingCreate;
    return navigate(
      () => request('/' + target.id, 'PUT', { base_revision: 0, ...payload(content), folder }, lifetime.signal),
      copy,
    ).then((ok) => {
      if (ok) pendingCreate = undefined;
      return ok;
    });
  }
  const entry = () => library().find((row) => row.id === head()?.id);
  const destination = (filter: string) => {
    const space = spaces().find((s) => 's:' + s.id === filter || s.folders.some((f) => 'f:' + f.id === filter));
    if (!space) return;
    const folder = space.folders.find((f) => 'f:' + f.id === filter);
    return { space, folder, role: folder?.role ?? space.role };
  };
  async function changeSpace(change: SpaceChange) {
    const result = await request<{ id: string; invitation?: { code: string } }>(
      '/spaces',
      'POST',
      change,
      lifetime.signal,
    );
    await refresh();
    return result;
  }
  function createInSpace(filter: string, workbook?: Workbook, board?: Board, name?: string) {
    const target = destination(filter);
    if (!target || !['owner', 'editor'].includes(target.role) || !options.writable()) return Promise.resolve(false);
    const id = createClientId();
    return navigate(async () => {
      await request(
        '/spaces',
        'POST',
        {
          action: 'new',
          ...(board ? { board, name } : { workbook }),
          id: target.space.id,
          version: target.space.version,
          folder: target.folder?.id,
          document: id,
        },
        lifetime.signal,
      );
      pendingRefresh = true;
      return request('/' + id, 'GET', undefined, lifetime.signal);
    });
  }
  let attempt: { id: string; content: Content } | undefined;
  async function startSuggestion() {
    const base = head();
    if (
      !base ||
      base.archived ||
      (!base.editable && base.role !== 'commenter') ||
      !options.writable() ||
      !(await flush()) ||
      head() !== base ||
      remote()
    )
      return false;
    attempt = undefined;
    setSuggesting(true);
    return true;
  }
  function cancelSuggestion() {
    if (suggesting() && !busy()) display(remote() ?? head());
  }
  async function submitSuggestion() {
    const base = head(),
      content = draft();
    if (!base || !suggesting() || busy() || !editable() || composing() || remote() || !dirty()) return false;
    if (bytes(content.markdown) > limit) {
      setFailure('large');
      return false;
    }
    if (!attempt || !same(attempt.content, content)) attempt = { id: createClientId(), content };
    setBusy(true);
    sequence++;
    try {
      await request(
        '/' + base.id + '/revisions',
        'POST',
        { action: 'submit', id: attempt.id, grant: base.grant, base: base.revision, content },
        lifetime.signal,
      );
      if (!current() || head() !== base) return false;
      display(base);
      return true;
    } catch {
      if (current()) setFailure('failed');
      return false;
    } finally {
      setBusy(false);
      void refresh();
    }
  }
  async function organize(id: string, patch: Placement & { visit?: boolean }) {
    if (!options.writable() || !current()) return false;
    try {
      await request('/' + id + '/organize', 'POST', patch, lifetime.signal);
      if (!current()) return false;
      await refresh();
      return true;
    } catch {
      if (current()) void refresh();
      return false;
    }
  }
  async function changeFolder(id: string, previous: string, name?: string) {
    if (!options.writable() || !current()) return false;
    try {
      await request('/folders/' + id, name === undefined ? 'DELETE' : 'PUT', { previous, name }, lifetime.signal);
      if (!current()) return false;
      await refresh();
      return true;
    } catch {
      if (current()) void refresh();
      return false;
    }
  }
  // Commit only positions from a persisted, revision-bound review. Keep the
  // editor mounted and let the editor record this as one reversible action.
  async function applyCells(
    thread: { id: string; total: number; revision: number },
    selected: number[],
    commit: (book: Workbook) => void,
  ) {
    const base = head();
    if (
      gridTask() ||
      !base?.workbook ||
      base.revision !== thread.revision ||
      !editable() ||
      composing() ||
      remote() ||
      dirty() ||
      writing ||
      !current() ||
      !selected.length
    )
      return false;
    setBusy(true);
    sequence++;
    try {
      const saved = await request<Snapshot>(
        '/' + base.id,
        'PUT',
        {
          base_revision: base.revision,
          grant: base.grant,
          cell_review: { thread: thread.id, total: thread.total, selected },
        },
        lifetime.signal,
      );
      if (!current() || head() !== base || !saved.workbook) return false;
      const book = saved.workbook;
      batch(() => {
        commit(book);
        setHead(saved);
        setDraft({ title: saved.title, markdown: '', workbook: book });
        remember(saved);
        setFailure(undefined);
      });
      return true;
    } catch (e) {
      if (denied(e)) retire();
      else pendingRefresh = true;
      return false;
    } finally {
      setBusy(false);
      if (pendingRefresh) void refresh();
    }
  }
  async function importExcel(file: File, signal: AbortSignal) {
    return fetchSessionJSON<Workbook>(root + '/xlsx', {
      method: 'POST',
      headers,
      body: await file.arrayBuffer(),
      signal,
    });
  }
  async function exportExcel() {
    const id = head()?.id;
    if (!id || !(await flush()) || head()?.id !== id || !current()) return;
    const snapshot = head()!;
    const response = await fetchSessionHTTP(root + '/' + id + '/xlsx/' + snapshot.revision, {
      headers,
      signal: lifetime.signal,
    });
    if (!response.ok) throw new Error();
    const blob = await response.blob();
    if (current() && head() === snapshot && !dirty()) return blob;
  }
  function mutate(change: { archived: boolean } | { restore: number }) {
    const base = head();
    if (!base || dirty() || !options.writable()) return Promise.resolve(false);
    return navigate(() =>
      request('/' + base.id, 'PUT', { base_revision: base.revision, grant: base.grant, ...change }, lifetime.signal),
    );
  }
  const proposalID = () => library().find((row) => row.id === head()?.id)?.proposal_id;
  function resolveProposal(p: Proposal, accept: boolean, selected?: number[]) {
    const base = head();
    if (
      !base ||
      !editable() ||
      dirty() ||
      (accept && (remote() || selected?.length === 0)) ||
      p.id !== proposalID() ||
      (accept && base.revision !== p.base_revision)
    )
      return Promise.resolve(false);
    return navigate(
      () =>
        accept
          ? request(
              '/' + base.id,
              'PUT',
              { base_revision: p.base_revision, proposal_id: p.id, selected_changes: selected },
              lifetime.signal,
            )
          : request('/' + base.id + '/proposal/' + p.id, 'DELETE', undefined, lifetime.signal),
      !accept,
    );
  }
  function applyJoint(id: string, review: string, selected: Record<string, number[]>) {
    if (!editable() || head()?.id !== id || dirty() || remote()) return Promise.resolve(false);
    return navigate(() => request('/' + id + '/joint', 'PUT', { id: review, selected }, lifetime.signal));
  }
  // Reads leave the current surface live. Only a write takes the exclusive
  // busy lock. A newer choice, a local edit or a change of session wins.
  let opening: AbortController | undefined;
  function cancelOpen() {
    opening?.abort();
    opening = undefined;
  }
  async function open(id: string) {
    cancelOpen();
    const read = (opening = new AbortController());
    const valid = () =>
      opening === read && current() && !busy() && !composing() && !gridTask() && !remote() && !dirty();
    try {
      if (!(await flush()) || !valid()) return false;
      const next = await request<Snapshot>('/' + id, 'GET', undefined, read.signal);
      if (!valid() || next.id !== id) return false;
      batch(() => {
        display(next);
        remember(next);
      });
      return true;
    } catch (error) {
      if (valid()) {
        setFailure(denied(error) ? 'missing' : 'failed');
        void refresh();
      }
      return false;
    } finally {
      if (opening === read) opening = undefined;
    }
  }
  const join = (code: string) => navigate(() => request('/join', 'POST', { code }, lifetime.signal));
  const unload = (e: BeforeUnloadEvent) => {
    if (dirty() || saving()) {
      e.preventDefault();
      e.returnValue = true;
    }
  };
  window.addEventListener('beforeunload', unload);
  onCleanup(() => {
    cancelOpen();
    lifetime.abort();
    stopTimer();
    window.removeEventListener('beforeunload', unload);
  });
  createEffect(
    on(streamKey, (key) => {
      setRoster();
      if (key === undefined) {
        if (current()) void save();
        else if (dirty()) resumeAfterValidation = true;
        return;
      }
      const stream = new AbortController();
      let reconnect: number | undefined;
      let delay = 1000;
      async function observe() {
        try {
          for await (const frame of readSessionEvents(
            root + (key ? '/' + key.split('/')[0] + '/events/' + client : '/events'),
            {
              method: 'GET',
              headers,
              signal: stream.signal,
            },
          )) {
            if (stream.signal.aborted) return;
            if (frame.event === 'presence') {
              setRoster(JSON.parse(frame.data) as Roster);
              continue;
            }
            if (frame.data) {
              if (offline() && dirty()) resumeAfterValidation = true;
              delay = 1000;
              setOffline(false);
              void refresh();
            }
          }
        } catch (error) {
          if (stream.signal.aborted) return;
          if (isSessionEventAuthorizationError(error)) {
            setLibrary([]);
            setFolders([]);
            setSpaces([]);
            setUnread(0);
            retire();
            return;
          }
        }
        if (!stream.signal.aborted) {
          setRoster();
          setOffline(true);
          void refresh();
          reconnect = window.setTimeout(() => void observe(), delay);
          delay = Math.min(15000, delay * 2);
        }
      }
      void refresh();
      void observe();
      onCleanup(() => {
        stream.abort();
        clearTimeout(reconnect);
      });
    }),
  );
  createEffect(
    on(options.ready, (ready) => {
      if (!ready) {
        cancelOpen();
        stopTimer();
        resumeAfterValidation = dirty();
      } else if (dirty() && !options.visible()) void refresh();
    }),
  );
  const rejectedBoard = () =>
    head()?.dashboard &&
    !remote() &&
    dirty() &&
    !saving() &&
    (failure() === 'sheetSourceMissing' || failure() === 'sheetSourceChanged')
      ? head()
      : undefined;
  return {
    entry,
    spaces,
    unread,
    destination,
    changeSpace,
    createInSpace,
    suggesting,
    startSuggestion,
    submitSuggestion,
    cancelSuggestion,
    roster,
    changed,
    cursor,
    bindPatch: (fn: typeof patch) => {
      patch = fn;
    },
    folders,
    organize,
    changeFolder,
    library,
    request,
    loaded,
    head,
    draft,
    dirty,
    editable,
    epoch,
    remote,
    saving,
    busy,
    failure,
    offline,
    composing,
    compose,
    reviewing,
    refresh,
    update,
    flush,
    open,
    cancelOpen,
    join,
    create,
    proposalID,
    resolveProposal,
    applyJoint,
    gridTask,
    setGridTask: (pending: boolean) => {
      setGridTask(pending);
      if (!pending && pendingRefresh) void refresh();
    },
    applyCells,
    importExcel,
    exportExcel,
    mutate,
    publishSuggestion: () => {
      publishing = dirty();
      return save();
    },
    save,
    setFailure,
    rejectedBoard,
    discard: () => {
      const latest = remote() ?? rejectedBoard();
      if (latest) display(latest);
    },
  };
}

import { createClientId } from '../utils/clientId';
import { mergeRevision, type Roster, type Cursor, type Role } from './collaboration';
import { batch, createEffect, createMemo, createSignal, on, onCleanup } from 'solid-js';
import { fetchSessionJSON, isSessionEventAuthorizationError, readSessionEvents } from '../services/sessionHTTP';
import { bytes } from './documentText';
import type { enUS } from '../i18n/locales';

export type DocsWorkspace = ReturnType<typeof createDocsWorkspace>;
export type Label = keyof typeof enUS.docs;
export type Content = { title: string; markdown: string };
export type DocumentRequest = { scope: string; id: string; proposalID?: string };
export type Proposal = Content & { id: string; base_revision: number };
export type Folder = { id: string; name: string };
export type Placement = { folder?: string; pinned?: boolean; favorite?: boolean };
export type Summary = Placement & {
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
export type EditTarget = { range?: Span; selection?: string; replace: (markdown: string) => boolean };
const root = '/_redeven_proxy/api/docs';
const same = (a: Content, b: Content) => a.title === b.title && a.markdown === b.markdown;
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
  const request = <T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal) =>
    fetchSessionJSON<T>(root + path, {
      method,
      headers,
      signal,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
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
  const dirty = () => !!head() && !same(head()!, draft());
  const editable = () =>
    !!head()?.editable &&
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
  function display(snapshot?: Snapshot) {
    stopTimer();
    sequence++;
    resumeAfterValidation = false;
    batch(() => {
      uncertain = false;
      publishing = false;
      setHead(snapshot);
      setDraft({ title: snapshot?.title ?? '', markdown: snapshot?.markdown ?? '' });
      setFailure(undefined);
      setRemote(undefined);
      setEpoch((n) => n + 1);
    });
  }
  function remember(doc: Snapshot) {
    const { markdown: _, ...row } = doc;
    setLibrary((rows) => [row, ...rows.filter((item) => item.id !== doc.id)]);
  }
  function denied(error: unknown) {
    return isSessionEventAuthorizationError(error) || (error as { status?: number })?.status === 404;
  }
  function retire() {
    display();
    setFailure('missing');
  }
  async function refresh() {
    if (!current()) return;
    if (busy() || writing || composing()) {
      pendingRefresh = true;
      return;
    }
    pendingRefresh = false;
    const seq = ++sequence;
    const valid = () => current() && seq === sequence;
    try {
      const { items: rows, folders: groups } = await request<{ items: Summary[]; folders: Folder[] }>(
        '/library',
        'GET',
        undefined,
        lifetime.signal,
      );
      if (!valid()) return;
      batch(() => {
        setChanged((n) => n + 1);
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
      if (composing() || writing || busy()) {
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
        next.floor &&
        next.floor <= previous.revision &&
        next.grant === previous.grant &&
        next.role === previous.role
      ) {
        const local = draft();
        const merged = dirty() ? mergeRevision(previous, local, next) : { title: next.title, markdown: next.markdown };
        if (
          merged &&
          bytes(merged.markdown) <= limit &&
          (merged.markdown === local.markdown || !patch || patch(local.markdown, merged.markdown))
        ) {
          batch(() => {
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
    if (!dirty() || remote() || composing() || !editable() || resumeAfterValidation) {
      stopTimer();
      return;
    }
    timer = window.setTimeout(() => void save(), together() ? 210 : 800);
    deadline ??= window.setTimeout(() => void save(), together() ? 750 : 5000);
  }
  function update(patch: Partial<Content>) {
    if (!editable()) return;
    setDraft((value) => ({ ...value, ...patch }));
    if (!dirty()) publishing = false;
    setFailure(undefined);
    schedule();
  }
  function compose(value: boolean) {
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
    if (!editable() || remote() || composing() || resumeAfterValidation) return Promise.resolve(false);
    if (bytes(content.markdown) > limit) {
      setFailure('large');
      return Promise.resolve(false);
    }
    setSaving(true);
    setFailure(undefined);
    resumeAfterValidation = false;
    sequence++;
    writing = request<Snapshot>(
      '/' + base.id,
      'PUT',
      { base_revision: base.revision, content, live: !publishing, grant: base.grant },
      lifetime.signal,
    )
      .then((saved) => {
        if (head() !== base || !current()) return false;
        uncertain = false;
        publishing = false;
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
    if (composing() || remote() || busy()) return false;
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
  function create(copy = false, suggestion?: Content, folder?: string) {
    if (!options.writable() || !current()) return Promise.resolve(false);
    if (pendingCreate && library().some((row) => row.id === pendingCreate!.id)) pendingCreate = undefined;
    if (suggestion && (dirty() || !editable())) return Promise.resolve(false);
    const content = suggestion
      ? { title: suggestion.title, markdown: suggestion.markdown }
      : copy
        ? draft()
        : { title: '', markdown: '' };
    if (bytes(content.markdown) > limit) {
      setFailure('large');
      return Promise.resolve(false);
    }
    // Reuse the same create identity after a lost response.
    if (!pendingCreate || pendingCreate.folder !== folder || !same(pendingCreate.content, content))
      pendingCreate = { id: createClientId(), content, folder };
    const target = pendingCreate;
    return navigate(
      () => request('/' + target.id, 'PUT', { base_revision: 0, content, folder }, lifetime.signal),
      copy,
    ).then((ok) => {
      if (ok) pendingCreate = undefined;
      return ok;
    });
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
  function mutate(change: { archived: boolean } | { restore: number }) {
    const base = head();
    if (!base || dirty() || !options.writable()) return Promise.resolve(false);
    return navigate(() => request('/' + base.id, 'PUT', { base_revision: base.revision, ...change }, lifetime.signal));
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
  const open = (id: string) => navigate(() => request('/' + id, 'GET', undefined, lifetime.signal));
  const join = (code: string) => navigate(() => request('/join', 'POST', { code }, lifetime.signal));
  const unload = (e: BeforeUnloadEvent) => {
    if (dirty() || saving()) {
      e.preventDefault();
      e.returnValue = true;
    }
  };
  window.addEventListener('beforeunload', unload);
  onCleanup(() => {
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
        stopTimer();
        resumeAfterValidation = dirty();
      } else if (dirty() && !options.visible()) void refresh();
    }),
  );
  return {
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
    join,
    create,
    proposalID,
    resolveProposal,
    applyJoint,
    mutate,
    publishSuggestion: () => {
      publishing = dirty();
      return save();
    },
    save,
    setFailure,
    discard: () => {
      const latest = remote();
      if (latest) display(latest);
    },
  };
}

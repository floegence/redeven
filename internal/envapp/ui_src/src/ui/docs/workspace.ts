import { createClientId } from '../utils/clientId';
import { batch, createEffect, createSignal, on, onCleanup } from 'solid-js';
import { fetchSessionJSON, isSessionEventAuthorizationError, readSessionEvents } from '../services/sessionHTTP';
import { bytes } from './documentText';
import type { enUS } from '../i18n/locales';

export type DocsWorkspace = ReturnType<typeof createDocsWorkspace>;
export type Label = keyof typeof enUS.docs;
export type Content = { title: string; markdown: string };
export type DocumentRequest = { scope: string; id: string; proposalID?: string };
export type Proposal = Content & { id: string; base_revision: number };
export type Summary = {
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
export type EditTarget = { range?: string; selection?: string; replace: (markdown: string) => boolean };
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
  const request = <T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal) =>
    fetchSessionJSON<T>(root + path, {
      method,
      headers,
      signal,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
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
  const editable = () => !!head()?.editable && options.writable() && options.ready() && !busy();
  const lifetime = new AbortController();
  let sequence = 0;
  let timer: number | undefined, deadline: number | undefined;
  let writing: Promise<boolean> | undefined;
  let pendingRefresh = false;
  let review = false;
  let resumeAfterValidation = false;
  let pendingCreate: { id: string; content: Content } | undefined;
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
      setHead(snapshot);
      setDraft({ title: snapshot?.title ?? '', markdown: snapshot?.markdown ?? '' });
      setFailure(undefined);
      setRemote(undefined);
      setEpoch((n) => n + 1);
    });
  }
  function remember(doc: Snapshot) {
    const { id, title, revision, updated, editable, owner, archived, proposal_id } = doc;
    setLibrary((rows) => [
      { id, title, revision, updated, editable, owner, archived, proposal_id },
      ...rows.filter((row) => row.id !== id),
    ]);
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
      const rows = await request<Summary[]>('', 'GET', undefined, lifetime.signal);
      if (!valid()) return;
      batch(() => {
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
      if (row.revision === previous.revision && row.editable === previous.editable) {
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
      if (!dirty() && !review) display(next);
      else if (!review && same(next, draft())) {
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
    timer = window.setTimeout(() => void save(), 800);
    deadline ??= window.setTimeout(() => void save(), 5000);
  }
  function update(patch: Partial<Content>) {
    if (!editable()) return;
    setDraft((value) => ({ ...value, ...patch }));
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
    writing = request<Snapshot>('/' + base.id, 'PUT', { base_revision: base.revision, content }, lifetime.signal)
      .then((saved) => {
        if (head() !== base || !current()) return false;
        setHead(saved);
        remember(saved);
        return true;
      })
      .catch((error: unknown) => {
        if (head() === base && current()) {
          if (denied(error)) retire();
          else {
            setFailure('failed');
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
  function create(copy = false, suggestion?: Content) {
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
    if (!pendingCreate || !same(pendingCreate.content, content)) pendingCreate = { id: createClientId(), content };
    const target = pendingCreate;
    return navigate(() => request('/' + target.id, 'PUT', { base_revision: 0, content }, lifetime.signal), copy).then(
      (ok) => {
        if (ok) pendingCreate = undefined;
        return ok;
      },
    );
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
    on(
      () => options.ready() && options.visible(),
      (visible) => {
        if (!visible) {
          if (current()) void save();
          else if (dirty()) resumeAfterValidation = true;
          return;
        }
        const stream = new AbortController();
        let reconnect: number | undefined;
        let delay = 1000;
        async function observe() {
          try {
            for await (const frame of readSessionEvents(root + '/events', {
              method: 'GET',
              headers,
              signal: stream.signal,
            })) {
              if (stream.signal.aborted) return;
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
              retire();
              return;
            }
          }
          if (!stream.signal.aborted) {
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
      },
    ),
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
    mutate,
    save,
    setFailure,
    discard: () => {
      const latest = remote();
      if (latest) display(latest);
    },
  };
}

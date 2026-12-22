import { batch, createEffect, createSignal, For, onCleanup, Show, untrack } from 'solid-js';
import { Button, Dialog, Dropdown } from '@floegence/floe-webapp-core/ui';
import { CircleStop, ChevronDown, ExternalLink } from 'lucide-solid';
import type { SplitWorkspaceEdge } from '@floegence/floe-webapp-core/layout';
import { terminalSharingText } from '../i18n/locales/terminalSharing';
import { RediIcon } from '../icons/RediIcon';
import { useI18n } from '../i18n';
import { useEnvContext } from '../pages/EnvContext';
import { prepareLocalApiRequestInit, readApiJSONResponse } from '../services/localApi';
import { fetchSessionHTTP } from '../services/sessionHTTP';

type Task = { thread_id: string; turn_id: string; can_input: boolean; title?: string };
type Grant = Task & { can_operate: boolean; input: boolean; revision: string; pending?: boolean };
type Binding = Pick<Task, 'thread_id' | 'turn_id'> & { revision?: string };
type Link = {
  shared_thread?: string;
  unavailable?: boolean;
  revision?: string;
  threads: string[];
  title: string;
  can_operate: boolean;
  occupied: boolean;
  stopped?: Record<string, string>;
};
type State = {
  linked?: Record<string, Link>;
  revision: string;
  sessions: Record<string, Grant>;
};
export type TerminalEligibility = {
  can_input: boolean;
  thread_id: string;
  title?: string;
  occupied: boolean;
};
export type TerminalSharing = ReturnType<typeof createTerminalSharing>;

const sharingRequest = async <T,>(
  project: string | undefined,
  action: string,
  fields: object,
  signal?: AbortSignal,
) => {
  const init = await prepareLocalApiRequestInit({
    method: 'POST',
    signal,
    body: JSON.stringify({ action, project_id: project, ...fields }),
  });
  const res = await fetchSessionHTTP('/_redeven_proxy/api/ai/terminal-sharing', init);
  return (await readApiJSONResponse<T>(res)).data;
};

type Feed = ReturnType<typeof createFeed>;
const environments = new WeakMap<object, Map<string, Feed>>();
function createFeed(project: string | undefined) {
  const listeners = new Set<(state?: State, stoppedID?: string) => void>();
  let current: State | undefined;
  let controller: AbortController;
  let retry: ReturnType<typeof setTimeout> | undefined;
  const publish = (next?: State, stoppedID?: string) => {
    current = next;
    batch(() => listeners.forEach((listener) => listener(next, stoppedID)));
  };
  async function watch(signal: AbortSignal, revision = '') {
    try {
      const next = await sharingRequest<State>(project, 'watch', { revision }, signal);
      if (signal.aborted) return;
      if (next.revision !== revision) publish(next);
      if (!signal.aborted) void watch(signal, next.revision);
    } catch {
      if (signal.aborted) return;
      publish();
      if (!signal.aborted) retry = setTimeout(() => void watch(signal), 2500);
    }
  }
  function close() {
    controller?.abort();
    clearTimeout(retry);
  }
  function refresh(next?: State, stoppedID?: string) {
    close();
    controller = new AbortController();
    publish(next, stoppedID);
    void watch(controller.signal);
  }
  refresh();
  return {
    listeners,
    get current() {
      return current;
    },
    close,
    refresh,
    notifyStop: (id: string) => publish(current, id),
  };
}

export function createTerminalSharing(enabled: () => boolean, project: () => string | undefined) {
  const env = useEnvContext();
  const i18n = useI18n();
  const copy = () => terminalSharingText[i18n.locale()];
  const [sessions, setSessions] = createSignal<Record<string, Grant>>({});
  const [linked, setLinked] = createSignal<Record<string, Link>>({});
  const [known, setKnown] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal('');
  const [stopped, setStopped] = createSignal(new Set<string>());
  const [closing, setClosing] = createSignal<{ id: string; revision: string; close: () => void }>();
  const scope = () => JSON.stringify([env.flowerScopeKey?.() ?? env.env_id(), project()]);
  const request = <T,>(action: string, fields: object, signal?: AbortSignal) =>
    sharingRequest<T>(project(), action, fields, signal);
  createEffect(() => {
    scope();
    setStopped(new Set<string>());
    setSessions({});
    setLinked({});
    setClosing(undefined);
    setKnown(false);
    setFailed('');
    createEffect(() => {
      if (!enabled()) {
        setKnown(false);
        return;
      }
      // All visible hosts for this environment/project share one long poll.
      // A detached view never keeps another subscriber's connection alive.
      const key = scope();
      const projectID = project();
      const feeds = environments.get(env) ?? new Map<string, Feed>();
      environments.set(env, feeds);
      let feed = feeds.get(key);
      if (!feed) {
        feed = createFeed(projectID);
        feeds.set(key, feed);
      }
      const source = feed;
      const update = (state?: State, stoppedID?: string) =>
        batch(() => {
          if (state) {
            setSessions(state.sessions);
            // A stop from another window must detach an open composer too.
            for (const [id, link] of Object.entries(state.linked ?? {})) {
              const previous = untrack(linked)[id];
              if ((link.revision && !link.shared_thread && previous?.revision !== link.revision) ||
                  (link.stopped && !link.shared_thread && !previous?.stopped)) {
                setStopped((ids) => new Set(ids).add(id));
              }
              if (link.shared_thread && previous?.revision !== link.revision) resetStop(id);
            }
            setLinked(state.linked ?? {});
          }
          setKnown(!!state);
          if (stoppedID) setStopped((ids) => new Set(ids).add(stoppedID));
        });
      source.listeners.add(update);
      update(source.current);
      onCleanup(() => {
        source.listeners.delete(update);
        if (!source.listeners.size) {
          source.close();
          feeds.delete(key);
        }
      });
    });
  });
  const grant = (id: string) => sessions()[id];
  function resetStop(id: string) {
    setStopped((ids) => {
      if (!ids.has(id)) return ids;
      const next = new Set(ids);
      next.delete(id);
      return next;
    });
  }
  // The per-turn grant is the sole authority for model I/O. Idle bindings
  // identify a conversation and a revocable relationship, never a turn.
  const binding = (id: string): Binding | undefined => {
    const g = grant(id);
    const link = linked()[id];
    if (g?.pending || !link?.shared_thread || !link.revision) return g;
    // Stop targets consent even if the current turn finishes in flight.
    return { thread_id: link.shared_thread, turn_id: '', revision: link.revision };
  };
  const change = async (
    id: string,
    action: 'control' | 'observe' | 'stop' | 'share' | 'transfer',
    task: Binding,
  ) => {
    if (busy()) return false;
    const key = scope();
    const source = environments.get(env)?.get(key);
    const before = source?.current;
    setBusy(true);
    setFailed('');
    try {
      const next = await request<State>(action, {
        terminal_ref: id,
        thread_id: task.thread_id,
        turn_id: task.turn_id,
        revision: task.revision,
      });
      if (key !== scope() || !source || source !== environments.get(env)?.get(key)) return false;
      // A watch may have advanced while this HTTP reply was in flight. Never
      // resurrect an older grant or overwrite unrelated grants.
      if (source.current !== before && source.current?.revision !== next.revision) {
        const current = source.current;
        if (!current || current.sessions[id]?.revision !== next.sessions[id]?.revision ||
            current.linked?.[id]?.revision !== next.linked?.[id]?.revision) return false;
        // The watch can confirm removal before Stop returns. Keep the newer
        // snapshot, but still detach the composer in every subscribed pane.
        if (action === 'stop' && !current.sessions[id]) source.notifyStop(id);
        return true;
      }
      source.refresh(next, action === 'stop' ? id : undefined);
      return true;
    } catch {
      if (key === scope()) {
        setFailed(id);
        environments.get(env)?.get(key)?.refresh();
      }
      return false;
    } finally {
      setBusy(false);
    }
  };
  const stoppedTurn = (id: string, thread: string) => linked()[id]?.stopped?.[thread];
  const reconnect = (id: string, thread: string) => {
    const turn = stoppedTurn(id, thread);
    const link = linked()[id];
    if (!known() || !link?.revision || link.occupied || !link.threads.includes(thread) || link.shared_thread === thread) return;
    void change(id, link.shared_thread ? 'transfer' : 'share', { thread_id: thread, turn_id: turn ?? '', revision: link.revision });
  };
  const confirmClose = (id: string, close: () => void) => {
    const revision = binding(id)?.revision;
    if (revision) setClosing({ id, close, revision });
    else close();
  };
  const DialogView = () => (
    <Dialog
      open={!!closing()}
      onOpenChange={(open) => {
        if (!open) setClosing(undefined);
      }}
      title={copy().end}
    >
      <Show when={closing()}>
        {(item) => (
          <>
            <p class="text-sm text-muted-foreground">{copy().endNotice}</p>
            <Show when={failed() === item().id}>
              <p role="alert">{copy().failed}</p>
            </Show>
            <div class="mt-4 flex flex-wrap justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setClosing(undefined)}>
                {i18n.t('common.actions.cancel')}
              </Button>
              <For each={['stop', 'end']}>
                {(action) => (
                  <Button
                    size="sm"
                    variant={action === 'stop' ? 'outline' : 'primary'}
                    disabled={busy() || !known()}
                    onClick={async () => {
                      const target = item(),
                        g = binding(target.id);
                      if (g?.revision && g.revision !== target.revision) {
                        setFailed(target.id);
                        setClosing({ ...target, revision: g.revision });
                        return;
                      }
                      if (action === 'stop' && g && !(await change(target.id, 'stop', g))) return;
                      if (closing() !== target) return;
                      setClosing(undefined);
                      if (action === 'end') target.close();
                    }}
                  >
                    {action === 'stop' ? copy().stop : copy().end}
                  </Button>
                )}
              </For>
            </div>
          </>
        )}
      </Show>
    </Dialog>
  );
  const label = (id: string) => {
    const current = binding(id);
    if (!current) return i18n.t('terminal.askFlower');
    if (!known()) return copy().unknown;
    if (grant(id)?.pending) return copy().waiting;
    if (linked()[id]?.unavailable) return copy().unavailable;
    return grant(id) ? copy().shared : copy().bound;
  };
  const Controls = (props: {
    id: string;
    directions: { id: SplitWorkspaceEdge; label: string; disabled?: boolean; disabledReason?: string; icon: () => import('solid-js').JSX.Element }[];
    disabled: boolean;
    ask: (edge: SplitWorkspaceEdge) => void;
  }) => {
    const target = () => binding(props.id);
    const items = () => {
      const g = target();
      const chat = {
        id: 'chat',
        label: copy().chat,
        icon: () => <ExternalLink data-redi-command="" size={14} />,
      };
      const disabled = busy() || !known();
      const commands = g
        ? [
            chat,
            { id: 'stop', label: copy().stop, icon: () => <CircleStop size={14} />, disabled },
          ]
        : [];
      return [
        ...commands,
        ...(commands.length && props.directions.length ? [{ id: 'divider', separator: true, label: '' }] : []),
        ...props.directions.map((item) => ({ ...item, disabled: props.disabled || item.disabled })),
      ];
    };
    const choose = (item: string) => {
      const g = target();
      setFailed('');
      if (item === 'chat') {
        const current = target();
        if (current) {
          if (project()) props.ask('bottom');
          else env.openFlowerConversation(current.thread_id);
        }
        return;
      }
      if (item === 'stop') {
        if (g) void change(props.id, item, g);
        return;
      }
      const direction = props.directions.find((d) => d.id === item);
      if (direction && !direction.disabled && !props.disabled) props.ask(direction.id);
    };
    const triggerLabel = () => label(props.id);
    const trigger = () => (
      <button
        type="button"
        class="tr-trigger"
        data-terminal-share={props.id}
        title={triggerLabel()}
        aria-label={triggerLabel()}
        disabled={!target() && props.disabled}
        onClick={() => {
          if (project() && !target()) props.ask('bottom');
        }}
      >
        <RediIcon size={16} scene={grant(props.id) ? 'working' : 'listen'} still={!grant(props.id)} />
        <span>{triggerLabel()}</span>
        <Show when={!project() || target()}>
          <ChevronDown size={11} />
        </Show>
      </button>
    );
    return (
      <Show when={props.id}>
        <div
          class="tr-controls"
          data-thread-id={grant(props.id)?.thread_id}
          data-turn-id={grant(props.id)?.turn_id}
          data-terminal-bound={target() ? '' : undefined}
          data-terminal-shared={grant(props.id) ? '' : undefined}
        >
          <Show when={!project() || target()} fallback={trigger()}>
            <Dropdown
              align="end"
              items={items}
              onSelect={choose}
              trigger={trigger()}
              disabled={!target() && props.disabled}
            />
          </Show>
          <Show when={failed() === props.id}>
            <button type="button" role="alert" title={copy().failed} onClick={() => props.ask('bottom')}>
              !
            </button>
          </Show>
        </div>
      </Show>
    );
  };
  return {
    Controls,
    DialogView,
    sessions,
    linked,
    label,
    screen: (id: string, thread: string, g: Grant | undefined, after: number, signal: AbortSignal) =>
      request<string>(
        g ? 'screen' : 'linked_screen',
        { terminal_ref: id, thread_id: thread, turn_id: g?.turn_id, revision: g?.revision, after_sequence: after },
        signal,
      ),
    scope,
    known,
    failed,
    project,
    grant,
    binding,
    change,
    busy,
    copy,
    confirmClose,
    stoppedTurn,
    reconnect,
    resetStop,
    stopped: (id: string) => stopped().has(id),
    inspect: (id: string, signal: AbortSignal) => request<TerminalEligibility>('inspect', { terminal_ref: id }, signal),
    choices: (signal: AbortSignal) => request<Task[]>('choices', {}, signal),
  };
}

import { batch, createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
import { Button, Dialog, Dropdown } from '@floegence/floe-webapp-core/ui';
import { CircleStop, Keyboard, ChevronDown, ExternalLink, Eye, CornerDownLeft, Play } from 'lucide-solid';
import type { SplitWorkspaceEdge } from '@floegence/floe-webapp-core/layout';
import { terminalSharingText } from '../i18n/locales/terminalSharing';
import { RediIcon } from '../icons/RediIcon';
import { useI18n } from '../i18n';
import { useTerminalSettingsAttachments } from '../services/terminalSettingsTargets';
import { useEnvContext } from '../pages/EnvContext';
import { prepareLocalApiRequestInit, readApiJSONResponse } from '../services/localApi';
import { fetchSessionHTTP } from '../services/sessionHTTP';

type Task = { thread_id: string; turn_id: string; can_input: boolean; title?: string };
type Grant = Task & { can_operate: boolean; input: boolean; revision: string; pending?: boolean };
type Handoff = Pick<Task, 'thread_id' | 'turn_id'> & {
  id: string;
  title: string;
  terminal_ref: string;
  pausing: boolean;
  detached: boolean;
  stopped: boolean;
  can_reshare: boolean;
  deadline: number;
};
type Link = { threads: string[]; title: string; can_operate: boolean; occupied: boolean };
type State = { linked?: Record<string, Link>; waits?: Handoff[]; revision: string; sessions: Record<string, Grant> };
export type TerminalEligibility = { can_input: boolean; thread_id: string; title?: string; occupied: boolean };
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
  const attachments = useTerminalSettingsAttachments();
  const i18n = useI18n();
  const copy = () => terminalSharingText[i18n.locale()];
  const [sessions, setSessions] = createSignal<Record<string, Grant>>({});
  const [linked, setLinked] = createSignal<Record<string, Link>>({});
  const [waits, setWaits] = createSignal<Handoff[]>([]);
  const waitFor = (id: string) => waits().find((w) => w.terminal_ref === id && !w.detached);
  const waitLabel = (id: string) => (waitFor(id)?.pausing ? copy().pausing : copy().paused);
  const held = (id: string) => waits().some((h) => h.thread_id === grant(id)?.thread_id);
  const rediState = (id: string) => (held(id) ? copy().held : copy().writing);
  const giveLabel = (id: string) => {
    const h = waitFor(id);
    if (!h) return copy().give;
    return waits().some((w) => w.thread_id === h.thread_id && w.id !== h.id) ? copy().giveBack : copy().resume;
  };
  const [known, setKnown] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal('');
  const [unconfirmed, setUnconfirmed] = createSignal('');
  const failure = (id: string) => (unconfirmed() === id ? copy().unconfirmed : copy().failed);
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
    setWaits([]);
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
            setLinked(state.linked ?? {});
            setWaits(state.waits ?? []);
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
  const resetStop = (id: string) =>
    setStopped((ids) => {
      if (!ids.has(id)) return ids;
      const next = new Set(ids);
      next.delete(id);
      return next;
    });
  const change = async (
    id: string,
    action: string,
    task: Task | Handoff,
    runtime?: import('./TerminalSessionRuntime').TerminalSessionRuntimeActions | null,
  ) => {
    if (busy()) return false;
    const key = scope();
    const source = environments.get(env)?.get(key);
    const before = source?.current;
    setBusy(true);
    setFailed('');
    setUnconfirmed('');
    let confirming = action === 'give' || action === 'reshare';
    const wait = 'id' in task ? task : waitFor(id);
    try {
      let fence: false | { controller_epoch: number; generation: number } = false;
      if (confirming) {
        // Flush the actual keyboard (pane or floating editor). Never activate a
        // different view to return it. With no local controller the server can
        // accept only an exact wait on an unoccupied keyboard.
        const owners = attachments?.entries().filter((entry) => entry.controllers().has(id)) ?? [];
        if (!runtime && owners.length > 1) throw new Error('Controller is changing');
        const owner = owners[0];
        if (!runtime && !owner && !wait) throw new Error('Missing input controller');
        if (runtime || owner) {
          const receipt = runtime ? runtime.flushInput() : owner?.flushInput?.(id);
          if (!receipt) throw new Error('Controller is not ready');
          let timeout: ReturnType<typeof setTimeout> | undefined;
          try {
            fence = await Promise.race([
              receipt,
              new Promise<false>((resolve) => {
                timeout = setTimeout(() => resolve(false), 5000);
              }),
            ]);
          } finally {
            clearTimeout(timeout);
          }
          if (!fence) throw new Error('Input not acknowledged');
        }
        if (
          key !== scope() ||
          !known() ||
          source !== environments.get(env)?.get(key) ||
          (wait &&
            !waits().some(
              (w) => w.id === wait.id && w.detached === wait.detached && (action !== 'reshare' || w.can_reshare),
            )) ||
          ('revision' in task && grant(id)?.revision !== task.revision)
        )
          throw new Error('Handoff changed');
      }
      confirming = false;
      const next = await request<State>(action, {
        ...(fence || {}),
        wait_id: 'id' in task ? task.id : action === 'give' ? wait?.id : undefined,
        terminal_ref: id,
        thread_id: task.thread_id,
        turn_id: task.turn_id,
        revision: 'revision' in task ? task.revision : undefined,
      });
      if (key !== scope() || !source || source !== environments.get(env)?.get(key)) return false;
      // A watch may have advanced while this HTTP reply was in flight. Never
      // resurrect an older keyboard owner or overwrite unrelated grants.
      if (source.current !== before && source.current?.revision !== next.revision) {
        const current = source.current;
        if (!current || current.sessions[id]?.revision !== next.sessions[id]?.revision) return false;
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
        if (confirming) setUnconfirmed(id);
        else environments.get(env)?.get(key)?.refresh();
      }
      return false;
    } finally {
      setBusy(false);
    }
  };
  const confirmClose = (id: string, close: () => void) => {
    if (grant(id)) setClosing({ id, close, revision: grant(id).revision });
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
                        g = grant(target.id);
                      if (g && g.revision !== target.revision) {
                        setFailed(target.id);
                        setClosing({ ...target, revision: g.revision });
                        return;
                      }
                      if (g && !(await change(target.id, 'stop', g))) return;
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
  const stoppedWait = (id: string) => {
    if (grant(id)) return;
    const matches = waits().filter((h) => h.stopped && h.terminal_ref === id);
    // Never choose between two conversations on the user's behalf.
    return matches.length === 1 ? matches[0] : undefined;
  };
  const label = (id: string) => {
    const current = grant(id);
    if (!current) return stoppedWait(id) ? copy().stopped : i18n.t('terminal.askFlower');
    if (!known()) return copy().unknown;
    if (current.pending) return copy().waiting;
    if (current.input) return rediState(id);
    return waitFor(id) ? waitLabel(id) : copy().reading;
  };
  const Controls = (props: {
    id: string;
    directions: { id: SplitWorkspaceEdge; label: string; icon: () => import('solid-js').JSX.Element }[];
    disabled: boolean;
    ask: (edge: SplitWorkspaceEdge) => void;
    runtime: () => import('./TerminalSessionRuntime').TerminalSessionRuntimeActions | undefined;
  }) => {
    const target = () => grant(props.id) ?? stoppedWait(props.id);
    const items = () => {
      const g = grant(props.id);
      const h = stoppedWait(props.id);
      const chat = { id: 'chat', label: copy().chat, icon: () => <ExternalLink data-redi-command="" size={14} /> };
      const disabled = busy() || !known();
      const commands = g
        ? [
            chat,
            ...(!g.input && g.can_input
              ? [{ id: 'give', label: giveLabel(props.id), icon: () => <CornerDownLeft size={14} />, disabled }]
              : []),
            ...(waitFor(props.id)
              ? [{ id: 'readonly', label: copy().keepKeys, icon: () => <Eye size={14} />, disabled }]
              : []),
            { id: 'stop', label: copy().stop, icon: () => <CircleStop size={14} />, disabled },
          ]
        : h
          ? [
              chat,
              ...(h.can_reshare
                ? [{ id: 'reshare', label: copy().reshare, icon: () => <CornerDownLeft size={14} />, disabled }]
                : []),
              {
                id: 'continue',
                label: waits().some((w) => w.thread_id === h.thread_id && w.id !== h.id)
                  ? copy().clearWait
                  : copy().without,
                icon: () => <Play size={14} />,
                disabled,
              },
            ]
          : [];
      return [
        ...commands,
        ...(commands.length && props.directions.length ? [{ id: 'divider', separator: true, label: '' }] : []),
        ...props.directions.map((item) => ({ ...item, disabled: props.disabled })),
      ];
    };
    const choose = (item: string) => {
      const g = grant(props.id);
      setFailed('');
      if (item === 'chat') {
        const current = target();
        if (current) {
          if (project()) props.ask('bottom');
          else env.openFlowerConversation(current.thread_id);
        }
        return;
      }
      if (item === 'reshare' || item === 'continue') {
        const h = stoppedWait(props.id);
        if (h) void change(props.id, item, h);
        return;
      }
      if (item === 'give' || item === 'readonly' || item === 'stop') {
        if (g) void change(props.id, item, g, props.runtime());
        return;
      }
      const direction = props.directions.find((d) => d.id === item);
      if (direction && !props.disabled) props.ask(direction.id);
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
        <Show when={!grant(props.id)?.input}>
          <RediIcon size={16} still />
          <span>{triggerLabel()}</span>
        </Show>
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
          data-terminal-control={grant(props.id) ? (grant(props.id).input ? 'redi' : 'human') : undefined}
        >
          <Show when={grant(props.id)?.input}>
            <button
              type="button"
              class="tr-take"
              title={triggerLabel() + ' · ' + copy().take}
              aria-label={copy().take}
              disabled={busy() || !known()}
              onClick={() => {
                const current = grant(props.id);
                if (current?.input) void change(props.id, 'take', current);
              }}
            >
              <span class="tr-state">
                <RediIcon size={18} scene={held(props.id) ? 'listen' : 'working'} />
              </span>
              <span class="tr-action">
                <Keyboard size={15} />
              </span>
            </button>
          </Show>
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
    waits,
    waitFor,
    waitLabel,
    label,
    giveLabel,
    rediState,
    held,
    screen: (id: string, thread: string, g: Grant | undefined, after: number, signal: AbortSignal) =>
      request<string>(
        g ? 'screen' : 'linked_screen',
        { terminal_ref: id, thread_id: thread, turn_id: g?.turn_id, revision: g?.revision, after_sequence: after },
        signal,
      ),
    scope,
    known,
    failed,
    failure,
    project,
    grant,
    change,
    busy,
    copy,
    confirmClose,
    resetStop,
    stopped: (id: string) => stopped().has(id),
    inspect: (id: string, signal: AbortSignal) => request<TerminalEligibility>('inspect', { terminal_ref: id }, signal),
    choices: (signal: AbortSignal) => request<Task[]>('choices', {}, signal),
    reserved: (id: string) => Boolean(grant(id)?.input),
  };
}

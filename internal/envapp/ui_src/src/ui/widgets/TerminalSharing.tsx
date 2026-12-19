import { batch, createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
import { Button, Dialog } from '@floegence/floe-webapp-core/ui';
import { Bot, CircleStop, Keyboard } from 'lucide-solid';
import { terminalSharingText } from '../i18n/locales/terminalSharing';
import { useI18n } from '../i18n';
import { useEnvContext } from '../pages/EnvContext';
import { prepareLocalApiRequestInit, readApiJSONResponse } from '../services/localApi';
import { fetchSessionHTTP } from '../services/sessionHTTP';

type Task = { thread_id: string; turn_id: string; can_input: boolean; title?: string };
type Grant = Task & { input: boolean; revision: string; pending?: boolean };
type State = { revision: string; sessions: Record<string, Grant> };
export type TerminalEligibility = { can_input: boolean; thread_id: string; title?: string; occupied: boolean };
export type TerminalSharing = ReturnType<typeof createTerminalSharing>;

export function createTerminalSharing(enabled: () => boolean, project: () => string | undefined) {
  const env = useEnvContext();
  const i18n = useI18n();
  const copy = () => terminalSharingText[i18n.locale()];
  const [sessions, setSessions] = createSignal<Record<string, Grant>>({});
  const [known, setKnown] = createSignal(false);
  const [selected, select] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal('');
  const [refresh, restart] = createSignal(0);
  const [stopped, setStopped] = createSignal(new Set<string>());
  const [closing, setClosing] = createSignal<{ id: string; revision: string; close: () => void }>();
  const scope = () => JSON.stringify([env.flowerScopeKey?.() ?? env.env_id(), project()]);
  const request = async <T,>(action: string, fields: object, signal?: AbortSignal) => {
    const init = await prepareLocalApiRequestInit({
      method: 'POST',
      signal,
      body: JSON.stringify({ action, project_id: project(), ...fields }),
    });
    const res = await fetchSessionHTTP('/_redeven_proxy/api/ai/terminal-sharing', init);
    return (await readApiJSONResponse<T>(res)).data;
  };
  createEffect(() => {
    scope();
    setStopped(new Set<string>());
    setSessions({});
    select('');
    setClosing(undefined);
    setKnown(false);
    setFailed('');
    createEffect(() => {
      refresh();
      if (!enabled()) {
        setKnown(false);
        return;
      }
      const controller = new AbortController();
      const signal = controller.signal;
      let retry: ReturnType<typeof setTimeout> | undefined;
      onCleanup(() => {
        controller.abort();
        clearTimeout(retry);
      });
      const watch = async (revision = '') => {
        try {
          const next = await request<State>('watch', { revision }, signal);
          if (signal.aborted) return;
          if (revision !== next.revision) setSessions(next.sessions);
          setKnown(true);
          void watch(next.revision);
        } catch {
          if (!signal.aborted) {
            setKnown(false);
            retry = setTimeout(() => void watch(), 2500);
          }
        }
      };
      void watch();
    });
  });
  const grant = (id: string) => sessions()[id];
  const show = (id: string) => {
    setFailed('');
    select(id);
  };
  const change = async (id: string, action: string, task: Task) => {
    if (busy()) return false;
    const key = scope();
    setBusy(true);
    setFailed('');
    try {
      const next = await request<State>(action, {
        terminal_ref: id,
        thread_id: task.thread_id,
        turn_id: task.turn_id,
        revision: 'revision' in task ? task.revision : undefined,
      });
      if (key !== scope()) return false;
      batch(() => {
        restart((n) => n + 1);
        setSessions(next.sessions);
        setKnown(true);
        if (action === 'stop') setStopped((ids) => new Set(ids).add(id));
        if (action === 'control' || action === 'observe')
          setStopped((ids) => {
            const next = new Set(ids);
            next.delete(id);
            return next;
          });
      });
      return true;
    } catch {
      if (key === scope()) {
        setFailed(id);
        setKnown(false);
        restart((n) => n + 1);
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
  const Controls = (props: { id: string }) => (
    <Show when={props.id}>
      <div
        class="tr-controls"
        data-thread-id={grant(props.id)?.thread_id}
        data-turn-id={grant(props.id)?.turn_id}
        data-terminal-control={grant(props.id) ? (grant(props.id).input ? 'redi' : 'human') : undefined}
      >
        <button
          type="button"
          class="tr-trigger"
          data-terminal-share={props.id}
          title={copy().share}
          aria-label={grant(props.id) ? undefined : copy().share}
          onClick={() => (selected() === props.id ? select('') : show(props.id))}
        >
          <Bot size={15} />
          <span>
            {!known() && grant(props.id)
              ? copy().unknown
              : grant(props.id)?.pending
                ? copy().waiting
                : grant(props.id)?.input
                  ? copy().writing
                  : grant(props.id)
                    ? copy().reading
                    : 'Redi'}
          </span>
        </button>
        <Show when={grant(props.id)}>
          {(g) => (
            <>
              <Show when={g().input}>
                <button
                  type="button"
                  class="tr-take"
                  title={copy().take}
                  aria-label={copy().take}
                  disabled={busy() || !known()}
                  onClick={() => void change(props.id, 'take', g())}
                >
                  <Keyboard size={14} />
                  <span>{copy().take}</span>
                </button>
              </Show>
              <button
                type="button"
                title={copy().stop}
                aria-label={copy().stop}
                disabled={busy() || !known()}
                onClick={() => void change(props.id, 'stop', g())}
              >
                <CircleStop size={15} />
              </button>
            </>
          )}
        </Show>
        <Show when={failed() === props.id}>
          <button type="button" role="alert" title={copy().failed} onClick={() => show(props.id)}>
            !
          </button>
        </Show>
      </div>
    </Show>
  );
  return {
    Controls,
    DialogView,
    show,
    selected,
    select,
    scope,
    known,
    failed,
    project,
    grant,
    change,
    busy,
    copy,
    confirmClose,
    stopped: (id: string) => stopped().has(id),
    inspect: (id: string, signal: AbortSignal) => request<TerminalEligibility>('inspect', { terminal_ref: id }, signal),
    choices: (signal: AbortSignal) => request<Task[]>('choices', {}, signal),
    reserved: (id: string) => Boolean(grant(id)?.input),
  };
}

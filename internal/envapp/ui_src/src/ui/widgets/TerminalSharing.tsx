import { terminalSharingText } from '../i18n/locales/terminalSharing';
import { createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
import { Button, Dialog } from '@floegence/floe-webapp-core/ui';
import { useI18n } from '../i18n';
import { useEnvContext } from '../pages/EnvContext';
import { prepareLocalApiRequestInit, readApiJSONResponse } from '../services/localApi';
import { fetchSessionHTTP } from '../services/sessionHTTP';

type Task = { thread_id: string; turn_id: string; can_input: boolean; title?: string };
type Grant = Task & { input: boolean; revision: string };
type State = { revision: string; sessions: Record<string, Grant> };

export function createTerminalSharing(enabled: () => boolean, project: () => string | undefined) {
  const env = useEnvContext();
  const i18n = useI18n();
  const copy = () => terminalSharingText[i18n.locale()];
  const [sessions, setSessions] = createSignal<Record<string, Grant>>({});
  const [selected, select] = createSignal('');
  const [tasks, setTasks] = createSignal<Task[]>();
  const [busy, setBusy] = createSignal(false);
  const [failed, setFailed] = createSignal(false);
  const [refresh, restart] = createSignal(0);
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
    const scope = [env.env_id(), project()];
    setSessions({});
    select('');
    if (!enabled() || !scope[0]) return;
    createEffect(() => {
      refresh();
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
          void watch(next.revision);
        } catch {
          if (!signal.aborted)
            retry = setTimeout(() => {
              void watch();
            }, 5000);
        }
      };
      void watch();
    });
  });
  const grant = (id: string) => sessions()[id];
  const show = (id: string) => {
    setFailed(false);
    select(id);
    setTasks(undefined);
    if (!grant(id))
      void request<Task[]>('choices', {}).then(
        (list) => {
          if (selected() === id) setTasks(list);
        },
        () => {
          if (selected() === id) setFailed(true);
        },
      );
  };
  const change = async (id: string, action: string, task: Task) => {
    if (busy()) return;
    setBusy(true);
    setFailed(false);
    const scope = env.env_id();
    const projectID = project();
    try {
      const next = await request<State>(action, {
        terminal_ref: id,
        thread_id: task.thread_id,
        turn_id: task.turn_id,
        revision: grant(id)?.revision,
      });
      if (scope !== env.env_id() || projectID !== project()) return;
      setSessions(next.sessions);
      select('');
    } catch {
      if (scope === env.env_id() && projectID === project()) {
        select(id);
        setFailed(true);
      }
    } finally {
      setBusy(false);
      restart((n) => n + 1);
    }
  };
  const Controls = (props: { id: string }) => (
    <Show when={props.id}>
      <Show
        when={grant(props.id)}
        fallback={
          <Button
            variant="ghost"
            size="sm"
            class="h-6 shrink-0 px-1.5 text-xs"
            data-terminal-share={props.id}
            aria-label={copy().share}
            title={copy().share}
            onClick={() => show(props.id)}
          >
            Redi
          </Button>
        }
      >
        {(g) => (
          <div class="flex shrink-0 items-center gap-0.5" data-terminal-control={g().input ? 'redi' : 'human'}>
            <Button
              size="sm"
              variant="ghost"
              class="h-6 bg-primary/10 px-1.5 text-xs text-primary"
              onClick={() => show(props.id)}
            >
              {g().input ? copy().writing : copy().reading}
            </Button>
            <Show when={g().input}>
              <Button
                size="sm"
                variant="outline"
                class="h-6 px-1.5 text-xs"
                disabled={busy()}
                onClick={() => void change(props.id, 'take', g())}
              >
                {copy().take}
              </Button>
            </Show>
          </div>
        )}
      </Show>
    </Show>
  );
  const DialogView = () => (
    <Dialog
      title={copy().share}
      open={Boolean(selected())}
      onOpenChange={(v) => {
        if (!v) select('');
      }}
    >
      <div class="flex flex-col gap-3 text-sm">
        <p class="text-muted-foreground">{copy().notice}</p>
        <Show when={failed()}>
          <p role="alert" class="text-destructive">
            {copy().failed}
          </p>
        </Show>
        <Show
          when={grant(selected())}
          fallback={
            <>
              <Show when={!tasks() && !failed()}>
                <p role="status">{i18n.t('common.status.loading')}</p>
              </Show>
              <Show when={tasks()?.length === 0}>
                <p>{copy().empty}</p>
              </Show>
              <For each={tasks()}>
                {(task) => (
                  <div class="flex flex-wrap items-center gap-2 rounded-md border border-border p-3">
                    <span class="min-w-24 flex-1 truncate font-medium" title={task.thread_id}>
                      {task.title || task.thread_id}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy()}
                      onClick={() => void change(selected(), 'observe', task)}
                    >
                      {copy().observe}
                    </Button>
                    <Show when={task.can_input}>
                      <Button size="sm" disabled={busy()} onClick={() => void change(selected(), 'control', task)}>
                        {copy().give}
                      </Button>
                    </Show>
                  </div>
                )}
              </For>
            </>
          }
        >
          {(g) => (
            <div class="flex flex-wrap justify-end gap-2">
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  const id = g().thread_id;
                  select('');
                  env.openFlowerConversation(id);
                }}
              >
                {copy().chat}
              </Button>
              <Button variant="outline" size="sm" disabled={busy()} onClick={() => void change(selected(), 'stop', g())}>
                {copy().stop}
              </Button>
              <Show when={g().can_input}>
                <Button
                  size="sm"
                  disabled={busy()}
                  onClick={() => void change(selected(), g().input ? 'take' : 'give', g())}
                >
                  {g().input ? copy().take : copy().give}
                </Button>
              </Show>
            </div>
          )}
        </Show>
      </div>
    </Dialog>
  );
  return { Controls, DialogView, show, copy, reserved: (id: string) => Boolean(grant(id)?.input) };
}

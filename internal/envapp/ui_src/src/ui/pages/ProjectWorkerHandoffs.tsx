import { createEffect, createMemo, createSignal, For, on, onCleanup, Show } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { ChevronDown, ChevronRight, Layers } from '@floegence/floe-webapp-core/icons';
import { useI18n } from '../i18n';
import { runText } from '../i18n/locales/projectRuns';
import { fetchSessionJSON } from '../services/sessionHTTP';
import type { WorkItem } from './ProjectDeliveryDialog';
import { ProjectWorkerMark, ProjectWorkerStatusIcon } from './ProjectIdentity';
import { projectWorkerName } from './ProjectRoleExtensions';

type Handoff = {
  turn_id: string; run_id: string; work_id: string; work_item_id: string; worker_agent_id: string; status: string;
};

type Options = {
  project: () => string;
  thread: () => string | undefined;
  items: () => WorkItem[];
  snapshot: () => number;
  unavailable: () => boolean;
  selected: () => string | undefined;
  status: (state: string) => string;
  inspect: (items: WorkItem[], attempt: string) => void;
};

export function ProjectWorkLink(props: {
  goal: string;
  agent?: string;
  state: string;
  status: string;
  selectedAttempt?: boolean;
  open: () => void;
}) {
  const attempt = () => props.selectedAttempt !== undefined;
  const label = () => [props.agent && projectWorkerName(props.agent), props.goal, props.status].filter(Boolean).join(' · ');
  return <button type="button" class="pr-work-link" classList={{'pr-handoff':attempt()}} data-state={props.state}
    title={attempt() ? label() : props.goal} aria-label={label()} aria-pressed={props.selectedAttempt} onClick={props.open}>
    <span class="pr-run-mark" aria-hidden="true"><Show when={props.agent} fallback={<Layers size={15} />}>
      {agent => <ProjectWorkerMark agent={agent()} />}
    </Show></span>
    <span class="pr-handoff-goal" dir="auto">{props.goal}</span>
    <span class="pr-handoff-status" aria-hidden="true">
      <Show when={attempt() || props.state === 'running'}><ProjectWorkerStatusIcon state={props.state} /></Show>
      <span>{props.status}</span>
    </span>
    <ChevronRight class="pr-handoff-arrow" size={14} aria-hidden="true" />
  </button>;
}

export function createWorkerHandoffs(options: Options) {
  const i18n = useI18n();
  const labels = () => runText[i18n.locale()];
  const [data, setData] = createStore<{ rows: Handoff[] }>({rows: []});
  const items = createMemo(() => new Map(options.items().map(item => [item.work_item_id, item])));
  const revision = createMemo(() => {
    const thread = options.thread();
    const linked = options.items().filter(item => thread && (item.last_run_id || item.queued_worker) &&
      (item.latest_thread_id === thread || item.execution_thread_id === thread || item.conversation_ids?.includes(thread)));
    return linked.length ? JSON.stringify(linked.map(item => [item.last_run_id, item.status, item.queued_worker?.work_id])) : '';
  });
  const [unavailable, setUnavailable] = createSignal(false);
  const [retry, setRetry] = createSignal(0);
  createEffect(on(options.snapshot, () => { if (unavailable()) setRetry(value => value + 1); }));
  createEffect(on([options.project, options.thread, revision, retry], ([project, thread, signature], previous) => {
    if (previous?.[0] !== project || previous?.[1] !== thread || !signature) {
      setData('rows', []);
      setUnavailable(false);
    }
    if (!thread || !signature) return;
    const abort = new AbortController();
    const url = '/_redeven_proxy/api/projects/' + project + '/worker-handoffs/' + encodeURIComponent(thread);
    void fetchSessionJSON<Handoff[]>(url, {signal: abort.signal, headers: {'X-Redeven-Project-ID': project}})
      .then(rows => {
        if (abort.signal.aborted) return;
        setData('rows', reconcile(rows, {key:'work_id'}));
        setUnavailable(false);
      }).catch(() => { if (!abort.signal.aborted) setUnavailable(true); });
    onCleanup(() => abort.abort());
  }));
  const groups = createMemo(() => {
    const index = new Map<string, Handoff[]>();
    for (const row of data.rows) {
      if (!items().has(row.work_item_id)) continue;
      const group = index.get(row.run_id);
      if (group) group.push(row);
      else index.set(row.run_id, [row]);
    }
    return index;
  });
  function Entry(props: {row: Handoff}) {
    const row = props.row;
    const item = () => items().get(row.work_item_id);
    const state = () => (unavailable() || options.unavailable()) && ['queued','running','accepted'].includes(row.status) ? 'unknown' : row.status;
    const status = () => state() === 'completed' ? labels().finished : options.status(state());
    return <ProjectWorkLink goal={item()?.goal ?? ''} state={state()} status={status()} agent={row.worker_agent_id}
      selectedAttempt={options.selected() === row.work_id} open={() => {
        const work = item();
        if (work) options.inspect([work], row.work_id);
      }} />;
  }
  return (thread: string, turn: string, run: string) => {
    const rows = createMemo(() => thread === options.thread() ? groups().get(run)?.filter(row => row.turn_id === turn) ?? [] : []);
    const [expanded, setExpanded] = createSignal(false);
    const visible = () => rows().length > 4 && !expanded() ? rows().slice(0, 3) : rows();
    return <Show when={rows().length}>
      <div class="pr-handoffs" role="group" aria-label={labels().title}>
        <For each={visible()}>{row => <Entry row={row} />}</For>
        <Show when={rows().length > 4}>
          <button type="button" class="pr-handoff-more" aria-expanded={expanded()} onClick={() => setExpanded(value => !value)}>
            {expanded() ? labels().collapse : labels().more.replace('{count}', String(rows().length - 3))}<ChevronDown size={13} />
          </button>
        </Show>
      </div>
    </Show>;
  };
}

import { createEffect, createMemo, createSignal, For, on, onCleanup, Show } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { Button } from '@floegence/floe-webapp-core/ui';
import { Refresh } from '@floegence/floe-webapp-core/icons';
import { useI18n } from '../i18n';
import { collaboration } from '../i18n/locales/projectExecution';
import { runText } from '../i18n/locales/projectRuns';
import { fetchSessionJSON } from '../services/sessionHTTP';
import { ProjectWorkerMark } from './ProjectIdentity';
import { projectWorkerName } from './ProjectRoleExtensions';

type Progress = { phase: 'worker' | 'verification'; since_ms: number; pid?: number; revision?: string };
type Attempt = {
  worker_model?: string; worker_tools?: string[];
  work_id: string; work_item_id: string; project_id: string; worker_agent_id: string; task: string;
  status: string; started_at_ms: number; ended_at_ms?: number; acknowledged: boolean; notice?: string; progress?: Progress;
};
type OutputPage = {chunks: {seq: number; text: string}[]; last_seq: number; has_more: boolean; complete: boolean; sealed: boolean};

export function ProjectRuns(props: {project: string; item: string; latest?: string; state?: string; acknowledged?: boolean; phase: (progress: Progress) => string; status: (status: string) => string}) {
  const i18n = useI18n();
  const labels = () => runText[i18n.locale()];
  const [data, setData] = createStore<{attempts?: Attempt[]}>({});
  const history = () => data.attempts;
  const [chosen, choose] = createSignal('');
  const [revision, refresh] = createSignal(0);
  const [failed, setFailed] = createSignal(false);
  const [output, setOutput] = createSignal('');
  const [partial, setPartial] = createSignal(false);
  const [outputFailed, setOutputFailed] = createSignal(false);
  const current = createMemo(() => history()?.find(run => run.work_id === chosen()) ?? history()?.[0]);
  const base = () => '/_redeven_proxy/api/projects/' + props.project + '/work-items/' + props.item + '/runs';
  const read = <Value,>(url: string, signal: AbortSignal, version?: string) => {
    const headers = new Headers({'X-Redeven-Project-ID':props.project});
    if (version) headers.set('X-Redeven-Run-Revision',version);
    return fetchSessionJSON<Value>(url, {signal,headers});
  };
  const time = (value: number) => new Date(value).toLocaleString(i18n.locale(),{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  const status = (run: Attempt) => run.status === 'completed' ? labels().finished : props.status(run.status);
  createEffect(on([revision, () => props.latest, () => props.state, () => props.acknowledged], () => {
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const load = async (version?: string) => {
      try {
        const runs = await read<Attempt[]>(base(),abort.signal,version);
        if (abort.signal.aborted) return;
        if (!runs.every(run => run.work_item_id === props.item && run.project_id === props.project)) throw new Error();
        setData('attempts', reconcile(runs, {key: 'work_id'}));
        setFailed(false);
        if (runs[0] && !runs[0].ended_at_ms) {
          const next = runs[0].progress?.revision;
          timer = setTimeout(() => void load(next), next ? 120 : 1200);
        }
      } catch {
        if (!abort.signal.aborted) {setFailed(true); setData('attempts', undefined);}
      }
    };
    void load();
    onCleanup(() => {abort.abort(); clearTimeout(timer);});
  }));
  const runID = createMemo(() => current()?.work_id);
  const outputVersion = createMemo(() => current()?.progress?.revision ?? current()?.status);
  const ended = createMemo(() => !!current()?.ended_at_ms);
  createEffect(on(runID, id => {
    setOutput('');
    setPartial(false);
    setOutputFailed(false);
    if (!id) return;
    const abort = new AbortController();
    const path = base() + '/' + id + '/';
    let cursor = 0;
    let loading = false;
    let pending = false;
    let sealCheck: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      if (loading) { pending = true; return; }
      loading = true;
      try {
        do {
          pending = false;
          const page = await read<OutputPage>(path + cursor, abort.signal);
          if (abort.signal.aborted) return;
          if (page.last_seq < cursor || (page.has_more && page.last_seq === cursor)) throw new Error();
          if (page.last_seq > cursor) setOutput(value => value + page.chunks.map(chunk => chunk.text).join(''));
          cursor = page.last_seq;
          setOutputFailed(false);
          setPartial(page.sealed && !page.complete);
          if (page.has_more) pending = true;
          else if (ended() && !page.sealed && !sealCheck) sealCheck = setTimeout(() => void load(), 500);
        } while (pending && !abort.signal.aborted);
      } catch {
        if (!abort.signal.aborted) setOutputFailed(true);
      } finally {
        loading = false;
      }
    };
    createEffect(on([outputVersion,revision], () => void load()));
    onCleanup(() => { abort.abort(); clearTimeout(sealCheck); });
  }));
  return <section class="pr-runs pr-enter" aria-label={labels().title}>
    <Show when={failed() || outputFailed()}><div role="alert">{i18n.t('projects.workFailed')}</div></Show>
    <Show when={!history() && !failed()}><span role="status">{i18n.t('common.status.loading')}</span></Show>
    <Show when={history()?.length === 0}>{labels().empty}</Show>
    <Show when={current()}>{run => <>
      <header>
        <ProjectWorkerMark agent={run().worker_agent_id} />
        <strong>{projectWorkerName(run().worker_agent_id)}</strong>
        <span class="pr-status" data-state={run().status}>{status(run())}</span>
        <Show when={run().progress?.pid}>{pid => <code>{i18n.t('runtimeMonitor.pid')} {pid()}</code>}</Show>
      </header>
      <p>{run().task}</p>
      <Show when={run().worker_model}>{model => <code class="pr-run-model">{model()}</code>}</Show>
      <Show when={run().worker_tools?.length}><ol class="pr-run-steps"><For each={run().worker_tools}>{tool => <li><code>{tool}</code></li>}</For></ol></Show>
      <div class="pr-run-facts" role="status">
        <span>{time(run().started_at_ms)}</span>
        <Show when={run().progress}>{progress => <span>{props.phase(progress())}</span>}</Show>
        <Show when={run().ended_at_ms}>{end => <>
          <span>{(Math.max(0,end()-run().started_at_ms)/1000).toLocaleString(i18n.locale(),{style:'unit',unit:'second',maximumFractionDigits:1})}</span>
          <span>{run().acknowledged ? labels().received : collaboration[i18n.locale()].pending}</span>
        </>}</Show>
      </div>
      <Show when={run().notice && (run().worker_agent_id !== 'redi' || run().status !== 'completed' || !output()) && run().notice}>{notice => <p>{notice()}</p>}</Show>
      <Show when={partial()}><span role="status">{labels().incomplete}</span></Show>
      <Show when={output()} fallback={<span>{labels().empty}</span>}><pre dir="auto">{output()}</pre></Show>
    </>}</Show>
    <Show when={(history()?.length ?? 0) > 1}>
      <For each={history()}>{(run,index) => <button type="button" aria-pressed={run.work_id === runID()} onClick={() => choose(index() ? run.work_id : '')}>
        <ProjectWorkerMark agent={run.worker_agent_id}/><span>{time(run.started_at_ms)}</span><span class="pr-status" data-state={run.status}>{status(run)}</span>
      </button>}</For>
    </Show>
    <Button variant="ghost" size="sm" onClick={() => refresh(value => value+1)}><Refresh size={14}/>{i18n.t('common.actions.refresh')}</Button>
  </section>;
}
